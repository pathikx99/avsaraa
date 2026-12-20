import crypto from "crypto";

export interface RefundIntentRecord {
  id: string;
  order_id: string;
  payment_id?: string | null;
  idempotency_key: string;
  mode: "razorpay" | "store_credit";
  amount: number;
  currency: string;
  status: "pending" | "settled" | "failed" | "ambiguous";
  provider_refund_id?: string | null;
  gift_card_id?: string | null;
  gift_card_code?: string | null;
  reason?: string | null;
  actor_email?: string | null;
  error_message?: string | null;
}

export interface RefundHooks {
  onClawback?: (order: {
    id: string;
    user_id?: string | null;
    shipping_address_snapshot?: Record<string, unknown> | null;
  }) => Promise<unknown>;
  onAuditLog?: (entry: {
    actorEmail?: string | null;
    action: string;
    entityType: "order";
    entityId?: string | null;
    summary: string;
    metadata?: Record<string, unknown>;
  }) => Promise<unknown>;
  onCriticalError?: (report: {
    scope: string;
    message: string;
    severity?: "error" | "critical";
    error?: unknown;
    meta?: Record<string, unknown>;
  }) => Promise<unknown>;
}

export interface ProcessOrderRefundParams {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any;
  orderId: string;
  mode: "razorpay" | "store_credit";
  amountRupees?: number | null;
  reason: string;
  actorEmail: string;
  idempotencyKey?: string | null;
  keyId?: string;
  keySecret?: string;
  fetchFn?: typeof fetch;
  hooks?: RefundHooks;
}

export interface ProcessOrderRefundResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Reconciles an existing pending/ambiguous Razorpay refund intent against Razorpay's refunds list
 * so timeouts or process crashes never double-refund a payment.
 */
export async function reconcilePendingRazorpayRefund(params: {
  intent: RefundIntentRecord;
  paymentTransactionId: string;
  keyId: string;
  keySecret: string;
  fetchFn?: typeof fetch;
}): Promise<{
  found: boolean;
  providerStatus?: "processed" | "pending" | "failed";
  providerRefundId?: string;
  raw?: unknown;
}> {
  const { intent, paymentTransactionId, keyId, keySecret, fetchFn = fetch } = params;
  try {
    const res = await fetchFn(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentTransactionId)}/refunds?count=25`,
      {
        method: "GET",
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
        },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return { found: false };
    const data = (await res.json().catch(() => null)) as {
      items?: Array<{
        id?: string;
        amount?: number;
        status?: string;
        notes?: Record<string, string>;
      }>;
    } | null;
    const items = Array.isArray(data?.items) ? data.items : [];
    const expectedPaise = Math.round(Number(intent.amount) * 100);
    const matched = items.find(
      (item) =>
        item?.notes?.refund_intent_id === intent.id ||
        (intent.provider_refund_id && item?.id === intent.provider_refund_id) ||
        (items.length === 1 && item?.amount === expectedPaise)
    );
    if (!matched?.id) return { found: false };
    const rawStatus = String(matched.status || "").toLowerCase();
    const providerStatus =
      rawStatus === "processed"
        ? "processed"
        : rawStatus === "failed"
        ? "failed"
        : "pending";
    return {
      found: true,
      providerStatus,
      providerRefundId: matched.id,
      raw: matched,
    };
  } catch {
    return { found: false };
  }
}

/**
 * Durable two-phase refund processor:
 * 1. Records a locked `order_refunds` intent (`pending`) BEFORE calling Razorpay or issuing credit.
 * 2. Leaves `orders.payment_status` as `Paid` until external settlement succeeds.
 * 3. Supports idempotent retries, reconciliation of `ambiguous` timeouts, partial refunds, and store credit.
 */
export async function processOrderRefundCore(
  params: ProcessOrderRefundParams
): Promise<ProcessOrderRefundResult> {
  const {
    supabase,
    orderId,
    mode,
    amountRupees,
    reason,
    actorEmail,
    keyId,
    keySecret,
    fetchFn = fetch,
    hooks,
  } = params;

  const { data: order, error } = await supabase
    .from("orders")
    .select("*, payments (*)")
    .eq("id", orderId)
    .maybeSingle();

  if (error || !order) {
    return { status: 404, body: { success: false, error: "Order not found." } };
  }

  const maxAmount = Number(order.total_amount || 0);
  if (amountRupees !== null && amountRupees !== undefined) {
    if (!Number.isFinite(amountRupees) || amountRupees <= 0) {
      return {
        status: 400,
        body: { success: false, error: "Refund amount must be a positive number." },
      };
    }
    if (amountRupees > maxAmount + 0.01) {
      return {
        status: 400,
        body: {
          success: false,
          error: `Refund amount (₹${amountRupees.toLocaleString("en-IN")}) cannot exceed order total (₹${maxAmount.toLocaleString("en-IN")}).`,
        },
      };
    }
  }
  const refundAmount =
    amountRupees !== null && amountRupees !== undefined
      ? Math.round(Math.min(amountRupees, maxAmount) * 100) / 100
      : maxAmount;

  if (refundAmount <= 0) {
    return { status: 400, body: { success: false, error: "Refundable amount must be greater than ₹0." } };
  }

  const paymentsList = Array.isArray(order.payments) ? order.payments : [];
  const paidPayment = paymentsList.find(
    (p: { status?: string; transaction_id?: string }) =>
      p.status === "Paid" && p.transaction_id && p.transaction_id.startsWith("pay_")
  ) as { id?: string; transaction_id?: string } | undefined;

  if (mode === "razorpay") {
    if (!keyId || !keySecret) {
      return {
        status: 500,
        body: { success: false, error: "Razorpay API credentials are not configured." },
      };
    }
    if (!paidPayment?.transaction_id) {
      return {
        status: 400,
        body: { success: false, error: "No captured Razorpay payment ID (pay_...) found on this order." },
      };
    }
  }

  const rawKey = typeof params.idempotencyKey === "string" ? params.idempotencyKey.trim().slice(0, 128) : "";

  let existingIntent: RefundIntentRecord | null = null;
  if (rawKey) {
    const { data: byKey } = await supabase
      .from("order_refunds")
      .select("*")
      .eq("idempotency_key", rawKey)
      .maybeSingle();
    existingIntent = (byKey as RefundIntentRecord | null) || null;
  } else {
    const { data: unresolved } = await supabase
      .from("order_refunds")
      .select("*")
      .eq("order_id", order.id)
      .in("status", ["pending", "ambiguous"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    existingIntent = (unresolved as RefundIntentRecord | null) || null;
  }

  if (existingIntent) {
    if (existingIntent.order_id !== order.id) {
      return {
        status: 409,
        body: {
          success: false,
          error: "This idempotency key is already associated with a different order.",
        },
      };
    }
    if (existingIntent.status === "settled") {
      return {
        status: 200,
        body: {
          success: true,
          idempotent: true,
          mode: existingIntent.mode,
          refundIntentId: existingIntent.id,
          idempotencyKey: existingIntent.idempotency_key,
          refundId: existingIntent.provider_refund_id || null,
          giftCardCode: existingIntent.gift_card_code || null,
          message:
            existingIntent.mode === "store_credit"
              ? `Store Credit ${existingIntent.gift_card_code} already issued.`
              : `Razorpay refund ${existingIntent.provider_refund_id || ""} already settled.`,
          order,
        },
      };
    }

    if (existingIntent.mode === "razorpay" && (existingIntent.status === "ambiguous" || existingIntent.status === "pending")) {
      if (!keyId || !keySecret || !paidPayment?.transaction_id) {
        return {
          status: 409,
          body: {
            success: false,
            ambiguous: true,
            refundIntentId: existingIntent.id,
            error: "Existing refund intent requires Razorpay reconciliation.",
          },
        };
      }
      const recon = await reconcilePendingRazorpayRefund({
        intent: existingIntent,
        paymentTransactionId: paidPayment.transaction_id,
        keyId,
        keySecret,
        fetchFn,
      });
      if (recon.found && recon.providerStatus === "processed") {
        const { data: settledRes } = await supabase.rpc("settle_refund_intent_atomic", {
          p_intent_id: existingIntent.id,
          p_status: "settled",
          p_provider_refund_id: recon.providerRefundId || null,
          p_gift_card_id: null,
          p_gift_card_code: null,
          p_error_message: null,
          p_raw_response: recon.raw || null,
        });
        const settledOrder = (settledRes as { order?: Record<string, unknown> } | null)?.order || order;
        if ((settledRes as { fully_refunded?: boolean } | null)?.fully_refunded && hooks?.onClawback) {
          await hooks
            .onClawback({
              id: order.id,
              user_id: order.user_id,
              shipping_address_snapshot: (order.shipping_address_snapshot as Record<string, unknown> | null) || null,
            })
            .catch(() => {});
        }
        return {
          status: 200,
          body: {
            success: true,
            reconciled: true,
            mode: "razorpay",
            refundIntentId: existingIntent.id,
            idempotencyKey: existingIntent.idempotency_key,
            refundId: recon.providerRefundId || null,
            message: `Reconciled settled Razorpay refund (${recon.providerRefundId}).`,
            order: settledOrder,
          },
        };
      }
      if (recon.found && recon.providerStatus === "pending") {
        return {
          status: 202,
          body: {
            success: false,
            ambiguous: true,
            refundIntentId: existingIntent.id,
            idempotencyKey: existingIntent.idempotency_key,
            refundId: recon.providerRefundId || null,
            error: "Refund is still processing at Razorpay. Do not issue another refund.",
          },
        };
      }
      if (recon.found && recon.providerStatus === "failed") {
        await supabase.rpc("settle_refund_intent_atomic", {
          p_intent_id: existingIntent.id,
          p_status: "failed",
          p_provider_refund_id: recon.providerRefundId || null,
          p_gift_card_id: null,
          p_gift_card_code: null,
          p_error_message: "Razorpay reported refund failed during reconciliation",
          p_raw_response: recon.raw || null,
        });
        if (rawKey) {
          return {
            status: 502,
            body: {
              success: false,
              refundIntentId: existingIntent.id,
              error: "Previous refund attempt failed at Razorpay. Submit a new idempotency key to retry.",
            },
          };
        }
      } else if (!rawKey) {
        return {
          status: 409,
          body: {
            success: false,
            ambiguous: true,
            refundIntentId: existingIntent.id,
            idempotencyKey: existingIntent.idempotency_key,
            error: "An unresolved refund intent exists for this order. Reconcile or pass its idempotencyKey.",
          },
        };
      }
    }
  }

  if (order.order_status !== "Cancelled") {
    return {
      status: 400,
      body: {
        success: false,
        error: "Only cancelled orders are eligible for refund/store-credit issuance (Active/delivered orders are Exchange Only).",
      },
    };
  }

  if (order.payment_status !== "Paid") {
    return {
      status: 400,
      body: { success: false, error: `Order payment status is "${order.payment_status}", not Paid.` },
    };
  }

  const idempotencyKey = rawKey || `rfnd_${order.id}_${mode}_${crypto.randomUUID()}`;

  const { data: intentResult, error: intentErr } = await supabase.rpc("create_refund_intent_atomic", {
    p_order_id: order.id,
    p_idempotency_key: idempotencyKey,
    p_mode: mode,
    p_amount: refundAmount,
    p_reason: reason,
    p_actor_email: actorEmail,
    p_payment_id: paidPayment?.id || null,
  });

  if (intentErr || !intentResult) {
    return {
      status: 500,
      body: { success: false, error: intentErr?.message || "Could not record durable refund intent." },
    };
  }

  const typedIntentRes = intentResult as {
    action?: string;
    intent?: RefundIntentRecord;
    remaining?: number;
    payment_status?: string;
  };

  if (typedIntentRes.action === "invalid_order_status") {
    return { status: 400, body: { success: false, error: "Only cancelled orders are eligible for refund." } };
  }
  if (typedIntentRes.action === "invalid_payment_status") {
    return {
      status: 400,
      body: { success: false, error: `Order payment status is "${typedIntentRes.payment_status}", not Paid.` },
    };
  }
  if (typedIntentRes.action === "exceeds_total") {
    return {
      status: 409,
      body: {
        success: false,
        error: `Refund amount exceeds remaining refundable balance (₹${Number(typedIntentRes.remaining || 0).toLocaleString("en-IN")}).`,
      },
    };
  }

  const intent = typedIntentRes.intent;
  if (!intent) {
    return { status: 500, body: { success: false, error: "Failed to initialize refund intent." } };
  }

  if (typedIntentRes.action === "existing") {
    if (intent.order_id !== order.id) {
      return {
        status: 409,
        body: {
          success: false,
          error: "This idempotency key is already associated with a different order.",
        },
      };
    }
    if (intent.status === "settled") {
      return {
        status: 200,
        body: {
          success: true,
          idempotent: true,
          mode: intent.mode,
          refundIntentId: intent.id,
          idempotencyKey: intent.idempotency_key,
          refundId: intent.provider_refund_id || null,
          giftCardCode: intent.gift_card_code || null,
          order,
        },
      };
    }
    if (intent.status === "pending" || intent.status === "ambiguous") {
      return {
        status: 409,
        body: {
          success: false,
          ambiguous: intent.status === "ambiguous",
          refundIntentId: intent.id,
          idempotencyKey: intent.idempotency_key,
          error: "A refund with this idempotency key is already in progress. Do not retry with a new key.",
        },
      };
    }
  }

  if (mode === "store_credit") {
    const creditCode = `AVS-CR-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const snap = (order.shipping_address_snapshot || {}) as Record<string, unknown>;
    const { data: card, error: cardErr } = await supabase
      .from("gift_cards")
      .insert({
        code: creditCode,
        initial_balance: refundAmount,
        balance: refundAmount,
        recipient_email: typeof snap.email === "string" ? snap.email : null,
        recipient_name: typeof snap.recipient_name === "string" ? snap.recipient_name : null,
        issued_for_order_id: order.id,
        is_active: true,
        notes: `Store credit for cancelled order ${order.order_number}: ${reason}`,
      })
      .select()
      .single();

    if (cardErr || !card) {
      await supabase.rpc("settle_refund_intent_atomic", {
        p_intent_id: intent.id,
        p_status: "failed",
        p_provider_refund_id: null,
        p_gift_card_id: null,
        p_gift_card_code: null,
        p_error_message: cardErr?.message || "Failed to insert gift card",
        p_raw_response: null,
      });
      return {
        status: 500,
        body: { success: false, error: "Could not issue store credit (ensure gift_cards migration is applied)." },
      };
    }

    const { data: settled, error: settleCardErr } = await supabase.rpc("settle_refund_intent_atomic", {
      p_intent_id: intent.id,
      p_status: "settled",
      p_provider_refund_id: null,
      p_gift_card_id: card.id,
      p_gift_card_code: creditCode,
      p_error_message: null,
      p_raw_response: { gift_card_id: card.id, code: creditCode },
    });

    if (settleCardErr) {
      if (hooks?.onCriticalError) {
        await hooks.onCriticalError({
          scope: "admin.orders.refund.store_credit_settle_failed",
          severity: "critical",
          message: `Store credit ${creditCode} created for order #${order.order_number}, but failed to settle refund intent ${intent.id}.`,
          error: settleCardErr,
          meta: { orderId: order.id, refundIntentId: intent.id, giftCardId: card.id },
        });
      }
      return {
        status: 500,
        body: {
          success: false,
          ambiguous: true,
          refundIntentId: intent.id,
          idempotencyKey,
          giftCardCode: creditCode,
          error: "Store credit was created but ledger settlement failed. Reconcile before retrying.",
        },
      };
    }

    if ((settled as { fully_refunded?: boolean } | null)?.fully_refunded && hooks?.onClawback) {
      await hooks
        .onClawback({
          id: order.id,
          user_id: order.user_id,
          shipping_address_snapshot: snap,
        })
        .catch(() => {});
    }

    if (hooks?.onAuditLog) {
      await hooks.onAuditLog({
        actorEmail,
        action: "order.refund.store_credit",
        entityType: "order",
        entityId: order.id,
        summary: `Issued ₹${refundAmount} store credit (${creditCode}) for cancelled order #${order.order_number}`,
        metadata: { refundIntentId: intent.id, idempotencyKey, amount: refundAmount },
      });
    }

    const { data: reloadedOrder } = await supabase
      .from("orders")
      .select("*, order_items (*), payments (*)")
      .eq("id", order.id)
      .maybeSingle();

    return {
      status: 200,
      body: {
        success: true,
        mode: "store_credit",
        refundIntentId: intent.id,
        idempotencyKey,
        giftCard: card,
        message: `Store Credit ${creditCode} (₹${refundAmount.toLocaleString("en-IN")}) issued.`,
        order: reloadedOrder || (settled as { order?: unknown } | null)?.order || order,
      },
    };
  }

  try {
    const rzpRes = await fetchFn(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paidPayment!.transaction_id!)}/refund`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
          "Content-Type": "application/json",
          "X-Razorpay-Idempotency": idempotencyKey,
        },
        body: JSON.stringify({
          amount: Math.round(refundAmount * 100),
          notes: {
            order_number: order.order_number,
            reason,
            refund_intent_id: intent.id,
          },
        }),
        signal: AbortSignal.timeout(8000),
      }
    );

    const rzpJson = (await rzpRes.json().catch(() => ({}))) as {
      id?: string;
      status?: string;
      error?: { description?: string };
    };

    if (!rzpRes.ok || !rzpJson?.id) {
      const isDeterministicClientErr = rzpRes.status >= 400 && rzpRes.status < 500;
      const errMsg = rzpJson?.error?.description || `Razorpay refund returned HTTP ${rzpRes.status}.`;
      await supabase.rpc("settle_refund_intent_atomic", {
        p_intent_id: intent.id,
        p_status: isDeterministicClientErr ? "failed" : "ambiguous",
        p_provider_refund_id: null,
        p_gift_card_id: null,
        p_gift_card_code: null,
        p_error_message: errMsg,
        p_raw_response: rzpJson,
      });

      if (!isDeterministicClientErr && hooks?.onCriticalError) {
        await hooks.onCriticalError({
          scope: "admin.orders.refund.ambiguous",
          severity: "critical",
          message: `Ambiguous Razorpay refund response for order #${order.order_number}: ${errMsg}`,
          meta: { orderId: order.id, refundIntentId: intent.id, idempotencyKey },
        });
      }

      return {
        status: isDeterministicClientErr ? 502 : 504,
        body: {
          success: false,
          ambiguous: !isDeterministicClientErr,
          refundIntentId: intent.id,
          idempotencyKey,
          error: isDeterministicClientErr
            ? errMsg
            : "Razorpay refund outcome is uncertain. Order remains Paid; retry with the same idempotencyKey to reconcile.",
        },
      };
    }

    const providerStatus = String(rzpJson.status || "").toLowerCase();
    const isStillProcessing = providerStatus === "pending" || providerStatus === "created";
    const { data: settled, error: settleErr } = await supabase.rpc("settle_refund_intent_atomic", {
      p_intent_id: intent.id,
      p_status: isStillProcessing ? "ambiguous" : "settled",
      p_provider_refund_id: rzpJson.id,
      p_gift_card_id: null,
      p_gift_card_code: null,
      p_error_message: isStillProcessing ? "Razorpay refund accepted and awaiting processed settlement." : null,
      p_raw_response: rzpJson,
    });

    if (settleErr) {
      if (hooks?.onCriticalError) {
        await hooks.onCriticalError({
          scope: "admin.orders.refund.settle_failed",
          severity: "critical",
          message: `Razorpay refund ${rzpJson.id} succeeded for order #${order.order_number}, but failed to settle refund intent ${intent.id}.`,
          error: settleErr,
          meta: { orderId: order.id, refundIntentId: intent.id, providerRefundId: rzpJson.id },
        });
      }
      return {
        status: 500,
        body: {
          success: false,
          ambiguous: true,
          refundIntentId: intent.id,
          idempotencyKey,
          refundId: rzpJson.id,
          error: "Razorpay accepted refund but ledger settlement failed. Retry with the same idempotencyKey to reconcile.",
        },
      };
    }

    if (isStillProcessing) {
      return {
        status: 202,
        body: {
          success: true,
          pending: true,
          mode: "razorpay",
          refundIntentId: intent.id,
          idempotencyKey,
          refundId: rzpJson.id,
          fullyRefunded: false,
          message: `Razorpay refund (${rzpJson.id}) is processing. Order will transition to Refunded once settled.`,
          order,
        },
      };
    }

    if ((settled as { fully_refunded?: boolean } | null)?.fully_refunded && hooks?.onClawback) {
      await hooks
        .onClawback({
          id: order.id,
          user_id: order.user_id,
          shipping_address_snapshot: (order.shipping_address_snapshot as Record<string, unknown> | null) || null,
        })
        .catch(() => {});
    }

    if (hooks?.onAuditLog) {
      await hooks.onAuditLog({
        actorEmail,
        action: "order.refund.razorpay",
        entityType: "order",
        entityId: order.id,
        summary: `Issued ₹${refundAmount} Razorpay refund (${rzpJson.id}) for cancelled order #${order.order_number}`,
        metadata: { refundIntentId: intent.id, idempotencyKey, providerRefundId: rzpJson.id, amount: refundAmount },
      });
    }

    const { data: reloadedOrder } = await supabase
      .from("orders")
      .select("*, order_items (*), payments (*)")
      .eq("id", order.id)
      .maybeSingle();

    return {
      status: 200,
      body: {
        success: true,
        mode: "razorpay",
        refundIntentId: intent.id,
        idempotencyKey,
        refundId: rzpJson.id,
        fullyRefunded: Boolean((settled as { fully_refunded?: boolean } | null)?.fully_refunded),
        message: `Razorpay refund of ₹${refundAmount.toLocaleString("en-IN")} settled.`,
        order: reloadedOrder || (settled as { order?: unknown } | null)?.order || order,
      },
    };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : "Razorpay refund timeout or network error";
    await supabase.rpc("settle_refund_intent_atomic", {
      p_intent_id: intent.id,
      p_status: "ambiguous",
      p_provider_refund_id: null,
      p_gift_card_id: null,
      p_gift_card_code: null,
      p_error_message: errMsg,
      p_raw_response: null,
    });
    if (hooks?.onCriticalError) {
      await hooks.onCriticalError({
        scope: "admin.orders.refund.timeout",
        severity: "critical",
        message: `Razorpay refund timed out for order #${order.order_number}; intent marked ambiguous`,
        error: err,
        meta: { orderId: order.id, refundIntentId: intent.id, idempotencyKey },
      });
    }
    return {
      status: 504,
      body: {
        success: false,
        ambiguous: true,
        refundIntentId: intent.id,
        idempotencyKey,
        error: "Razorpay refund timed out. Order remains Paid; retry with the same idempotencyKey to reconcile safely.",
      },
    };
  }
}
