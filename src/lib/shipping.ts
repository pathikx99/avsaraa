import {
  computeChargeableWeight,
  computeVolumetricWeight,
  isValidGujaratPincode,
  isValidIndianPincode,
  STANDARD_COURIER_FEE,
} from "./financials.ts";

export interface PackagingDimension {
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  deadWeightKg: number;
  surfaceOnly?: boolean;
  category?: string;
}

export interface ServiceabilityResult {
  pincode: string;
  serviceable: boolean;
  city: string;
  state: string;
  estimatedDeliveryDays: number;
  courierPartner: string;
  codAvailable: boolean;
  rate: number;
  chargeableWeightKg: number;
  source: "shiprocket_api" | "cache" | "fallback_matrix";
}

// In-Memory Warm Process Cache (bounded against memory exhaustion)
const MAX_SERVICEABILITY_CACHE_ENTRIES = 2_000;
const memoryServiceabilityCache = new Map<
  string,
  { data: ServiceabilityResult; cachedAt: number }
>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 Hours
let cachedServiceabilityToken: { token: string; expiresAt: number } | null = null;

async function getLiveShiprocketToken(): Promise<string | null> {
  if (process.env.SHIPROCKET_API_TOKEN?.trim()) {
    return process.env.SHIPROCKET_API_TOKEN.trim();
  }
  if (cachedServiceabilityToken && cachedServiceabilityToken.expiresAt > Date.now() + 60_000) {
    return cachedServiceabilityToken.token;
  }
  const email = process.env.SHIPROCKET_EMAIL?.trim();
  const password = process.env.SHIPROCKET_PASSWORD?.trim();
  if (!email || !password || email.includes("your_") || password.includes("your_")) {
    return null;
  }
  try {
    const res = await fetch("https://apiv2.shiprocket.in/v1/external/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (data?.token) {
      cachedServiceabilityToken = {
        token: String(data.token),
        expiresAt: Date.now() + 8 * 24 * 60 * 60 * 1000,
      };
      return cachedServiceabilityToken.token;
    }
  } catch {
    // Graceful fallback to matrix
  }
  return null;
}

/**
 * Calculates chargeable weight for parcel
 */
export function calculateParcelWeights(dimensions: PackagingDimension): {
  deadWeightKg: number;
  volumetricWeightKg: number;
  chargeableWeightKg: number;
} {
  const vol = computeVolumetricWeight(
    dimensions.lengthCm,
    dimensions.breadthCm,
    dimensions.heightCm
  );
  const chargeable = computeChargeableWeight(
    dimensions.deadWeightKg,
    dimensions.lengthCm,
    dimensions.breadthCm,
    dimensions.heightCm
  );
  return {
    deadWeightKg: dimensions.deadWeightKg,
    volumetricWeightKg: vol,
    chargeableWeightKg: chargeable,
  };
}

/**
 * Two-tier Cached Serviceability Checker
 * Layer 1: In-memory process cache (0ms)
 * Layer 2: Live Shiprocket Serviceability API v2 -> deterministic fallback matrix
 */
export async function getShiprocketServiceability(
  deliveryPincode: string,
  dimensions?: Partial<PackagingDimension>
): Promise<ServiceabilityResult> {
  const cleanPin = String(deliveryPincode || "").trim();
  const isSurfaceRequired = Boolean(dimensions?.surfaceOnly || dimensions?.category === "Perfumes");
  const pkg: PackagingDimension = {
    lengthCm: dimensions?.lengthCm || (dimensions?.category === "Jewelry" ? 18 : dimensions?.category === "Perfumes" ? 16 : 35),
    breadthCm: dimensions?.breadthCm || (dimensions?.category === "Jewelry" ? 14 : dimensions?.category === "Perfumes" ? 12 : 28),
    heightCm: dimensions?.heightCm || (dimensions?.category === "Jewelry" ? 6 : dimensions?.category === "Perfumes" ? 8 : 8),
    deadWeightKg: dimensions?.deadWeightKg || (dimensions?.category === "Jewelry" ? 0.2 : dimensions?.category === "Perfumes" ? 0.35 : 0.65),
    surfaceOnly: isSurfaceRequired,
    category: dimensions?.category,
  };

  const { chargeableWeightKg } = calculateParcelWeights(pkg);
  const isValidPin = isValidIndianPincode(cleanPin);

  if (!isValidPin) {
    return {
      pincode: cleanPin.slice(0, 10),
      serviceable: false,
      city: "Unknown",
      state: "Unknown",
      estimatedDeliveryDays: 0,
      courierPartner: "None",
      codAvailable: false,
      rate: 0,
      chargeableWeightKg,
      source: "fallback_matrix",
    };
  }

  const cacheKey = `pincode:${cleanPin}:${chargeableWeightKg}:${isSurfaceRequired ? "surface" : "air"}`;

  // Check Layer 1: In-memory Process Cache
  const cached = memoryServiceabilityCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return { ...cached.data, source: "cache" };
  }

  // Layer 2A: Live Shiprocket Serviceability API when credentials are configured
  const token = await getLiveShiprocketToken();
  if (token) {
    try {
      const pickupPin = (process.env.SHIPROCKET_PICKUP_PINCODE || "395007").trim();
      const qs = new URLSearchParams({
        pickup_postcode: pickupPin,
        delivery_postcode: cleanPin,
        cod: "1",
        weight: String(Math.max(0.2, chargeableWeightKg)),
      });
      const res = await fetch(
        `https://apiv2.shiprocket.in/v1/external/courier/serviceability/?${qs.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (res.ok) {
        const json = await res.json().catch(() => null);
        const rawCouriers = json?.data?.available_courier_companies;
        if (Array.isArray(rawCouriers) && rawCouriers.length > 0) {
          type SrCourier = {
            courier_name?: string;
            estimated_delivery_days?: string | number;
            cod?: number;
            rate?: number;
            is_surface?: boolean;
            mode?: number;
          };
          const couriers = rawCouriers as SrCourier[];
          const modeFiltered = isSurfaceRequired
            ? couriers.filter((c) => c.is_surface === true || Number(c.mode) === 0 || /surface/i.test(String(c.courier_name || "")))
            : couriers;
          const pool = modeFiltered.length > 0 ? modeFiltered : couriers;
          const sorted = [...pool].sort(
            (a, b) =>
              (Number(a.estimated_delivery_days) || 99) - (Number(b.estimated_delivery_days) || 99) ||
              (Number(a.rate) || 999) - (Number(b.rate) || 999)
          );
          const best = sorted[0];
          const firstWithCity = couriers[0] as SrCourier & { city?: string; state?: string };
          const etdDays = Math.max(1, parseInt(String(best?.estimated_delivery_days || "4"), 10) || 4);
          const liveResult: ServiceabilityResult = {
            pincode: cleanPin,
            serviceable: true,
            city: String(firstWithCity?.city || (isValidGujaratPincode(cleanPin) ? "Gujarat" : "India")),
            state: String(firstWithCity?.state || (isValidGujaratPincode(cleanPin) ? "Gujarat" : "India")),
            estimatedDeliveryDays: isSurfaceRequired ? Math.max(etdDays, 4) : etdDays,
            courierPartner: String(best?.courier_name || (isSurfaceRequired ? "Shiprocket Surface Cargo" : "Shiprocket Express")),
            codAvailable: couriers.some((c) => Number(c.cod) === 1),
            rate: STANDARD_COURIER_FEE,
            chargeableWeightKg,
            source: "shiprocket_api",
          };
          if (!memoryServiceabilityCache.has(cacheKey) && memoryServiceabilityCache.size >= MAX_SERVICEABILITY_CACHE_ENTRIES) {
            const oldestKey = memoryServiceabilityCache.keys().next().value;
            if (oldestKey) memoryServiceabilityCache.delete(oldestKey);
          }
          memoryServiceabilityCache.set(cacheKey, { data: liveResult, cachedAt: Date.now() });
          return liveResult;
        }
      }
    } catch {
      // Fall through to deterministic matrix cleanly
    }
  }

  // Validate Pan-India 6-digit pincode & regional tier
  const isGujarat = isValidGujaratPincode(cleanPin);

  let result: ServiceabilityResult;

  if (isGujarat) {
    const isLocalHub = cleanPin.startsWith("395");
    const isAhmedabad = cleanPin.startsWith("380");
    result = {
      pincode: cleanPin,
      serviceable: true,
      city: isLocalHub ? "Gujarat Express Hub" : isAhmedabad ? "Ahmedabad" : "Gujarat",
      state: "Gujarat",
      estimatedDeliveryDays: isLocalHub ? 1 : 2,
      courierPartner: isLocalHub ? "Avsaraa White Glove Dedicated" : "Blue Dart Express",
      codAvailable: true,
      rate: STANDARD_COURIER_FEE,
      chargeableWeightKg,
      source: "fallback_matrix",
    };
  } else if (isValidPin) {
    const cityMap: Array<[string, string, string, number]> = [
      ["11", "Delhi NCR", "Delhi", 3],
      ["40", "Mumbai", "Maharashtra", 3],
      ["41", "Pune", "Maharashtra", 3],
      ["56", "Bengaluru", "Karnataka", 4],
      ["50", "Hyderabad", "Telangana", 4],
      ["60", "Chennai", "Tamil Nadu", 4],
      ["70", "Kolkata", "West Bengal", 4],
      ["30", "Jaipur", "Rajasthan", 3],
    ];
    const matched = cityMap.find(([prefix]) => cleanPin.startsWith(prefix));
    result = {
      pincode: cleanPin,
      serviceable: true,
      city: matched ? matched[1] : "Serviceable City (Pan-India)",
      state: matched ? matched[2] : "India",
      estimatedDeliveryDays: (matched ? matched[3] : 5) + (isSurfaceRequired ? 2 : 0),
      courierPartner: isSurfaceRequired ? "Shiprocket Surface Cargo" : "Shiprocket Air Express",
      codAvailable: true,
      rate: STANDARD_COURIER_FEE,
      chargeableWeightKg,
      source: "fallback_matrix",
    };
  } else {
    result = {
      pincode: cleanPin,
      serviceable: false,
      city: "Unknown",
      state: "Unknown",
      estimatedDeliveryDays: 0,
      courierPartner: "None",
      codAvailable: false,
      rate: 0,
      chargeableWeightKg,
      source: "fallback_matrix",
    };
  }

  // Store into bounded memory cache (LRU/FIFO eviction)
  if (!memoryServiceabilityCache.has(cacheKey) && memoryServiceabilityCache.size >= MAX_SERVICEABILITY_CACHE_ENTRIES) {
    const oldestKey = memoryServiceabilityCache.keys().next().value;
    if (oldestKey) {
      memoryServiceabilityCache.delete(oldestKey);
    }
  }
  memoryServiceabilityCache.set(cacheKey, { data: result, cachedAt: Date.now() });

  return result;
}
