/**
 * Distributed Rate Limiter backed by Upstash Redis.
 * Works across Vercel serverless instances with automatic TTL expiration.
 * Falls back to an in-memory window store only in non-production / offline test runs.
 */

import { getRedisClient, type RedisLikeClient } from "./redisClient.ts";

export interface DbRateLimitResult {
  allowed: boolean;
  remaining: number;
  resetSeconds: number;
}

const MAX_FALLBACK_ENTRIES = 10_000;
const devRateLimitFallback = new Map<string, { count: number; resetAt: number }>();

const FAIL_CLOSED_PROD_PREFIXES = ["otp-verify:", "otp-send:", "whatsapp-login", "admin-auth"];

function isSensitiveRateLimitKey(identifier: string): boolean {
  return FAIL_CLOSED_PROD_PREFIXES.some((prefix) => identifier.startsWith(prefix));
}

function sweepExpiredFallbackEntries(now: number) {
  if (devRateLimitFallback.size < MAX_FALLBACK_ENTRIES) return;
  for (const [key, entry] of devRateLimitFallback.entries()) {
    if (now > entry.resetAt) devRateLimitFallback.delete(key);
  }
}

function checkInMemoryRateLimit(
  identifier: string,
  maxAttempts: number,
  windowSeconds: number
): DbRateLimitResult {
  const now = Date.now();
  sweepExpiredFallbackEntries(now);
  const existing = devRateLimitFallback.get(identifier);

  if (!existing || now > existing.resetAt) {
    if (!existing && devRateLimitFallback.size >= MAX_FALLBACK_ENTRIES) {
      const oldestKey = devRateLimitFallback.keys().next().value;
      if (oldestKey) devRateLimitFallback.delete(oldestKey);
    }
    devRateLimitFallback.set(identifier, {
      count: 1,
      resetAt: now + windowSeconds * 1000,
    });
    return {
      allowed: true,
      remaining: Math.max(0, maxAttempts - 1),
      resetSeconds: windowSeconds,
    };
  }

  const resetSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  if (existing.count >= maxAttempts) {
    return { allowed: false, remaining: 0, resetSeconds };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - existing.count),
    resetSeconds,
  };
}

/**
 * Checks and enforces a rate limit across serverless instances using Upstash Redis.
 */
export async function checkDbRateLimit(
  identifier: string,
  maxAttempts: number = 5,
  windowSeconds: number = 900,
  customRedis?: RedisLikeClient | null
): Promise<DbRateLimitResult> {
  const redisKey = `rl:${identifier}`;

  try {
    const redis = customRedis !== undefined ? customRedis : getRedisClient();

    if (!redis) {
      if (process.env.NODE_ENV === "production" && customRedis === undefined && isSensitiveRateLimitKey(identifier)) {
        console.error("[RateLimit:CriticalProdFailure] Redis client unavailable for sensitive endpoint:", identifier);
        return { allowed: false, remaining: 0, resetSeconds: 60 };
      }
      return checkInMemoryRateLimit(identifier, maxAttempts, windowSeconds);
    }

    const count = await redis.incr(redisKey);
    let resetSeconds = windowSeconds;

    if (count === 1) {
      await redis.expire(redisKey, windowSeconds);
    } else {
      const ttl = await redis.ttl(redisKey);
      if (ttl < 0) {
        await redis.expire(redisKey, windowSeconds);
        resetSeconds = windowSeconds;
      } else {
        resetSeconds = Math.max(1, ttl);
      }
    }

    if (count > maxAttempts) {
      return {
        allowed: false,
        remaining: 0,
        resetSeconds,
      };
    }

    return {
      allowed: true,
      remaining: Math.max(0, maxAttempts - count),
      resetSeconds,
    };
  } catch (err) {
    if (process.env.NODE_ENV === "production" && customRedis === undefined) {
      console.error("[RateLimit:ProdError] Redis rate limit error:", identifier, err);
      if (isSensitiveRateLimitKey(identifier)) {
        return { allowed: false, remaining: 0, resetSeconds: 60 };
      }
    } else {
      console.warn("[RateLimit] Redis rate limit fallback engaged:", err);
    }
    return checkInMemoryRateLimit(identifier, maxAttempts, windowSeconds);
  }
}

/**
 * Resets (deletes) the rate limit counter for an identifier.
 */
export async function resetDbRateLimit(
  identifier: string,
  customRedis?: RedisLikeClient | null
): Promise<void> {
  const redisKey = `rl:${identifier}`;
  try {
    const redis = customRedis !== undefined ? customRedis : getRedisClient();
    if (redis) {
      await redis.del(redisKey);
      return;
    }
  } catch (err) {
    console.warn("[RateLimit] Failed resetting Redis counter:", err);
  }
  devRateLimitFallback.delete(identifier);
}
