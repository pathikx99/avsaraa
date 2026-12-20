export function matchesCapture(
  payment: unknown, orderId: string, paymentId: string, total: number
): boolean {
  if (!payment || typeof payment !== "object") return false;
  const p = payment as Record<string, unknown>;
  const paise = Math.round(total * 100);
  return Number.isSafeInteger(paise) && paise > 0 &&
    /^pay_[a-zA-Z0-9_]+$/.test(paymentId) && p.id === paymentId &&
    Boolean(orderId) && p.order_id === orderId && p.currency === "INR" &&
    p.status === "captured" && p.captured === true && p.amount === paise &&
    p.amount_refunded === 0;
}

export async function fetchCapture(
  key: string, secret: string, orderId: string, paymentId: string, total: number,
  request = fetch
): Promise<boolean> {
  if (!key || !secret) throw new Error("Missing Razorpay credentials");
  if (!/^pay_[a-zA-Z0-9_]+$/.test(paymentId)) return false;
  const response = await request(`https://api.razorpay.com/v1/payments/${paymentId}`, {
    headers: { Authorization: `Basic ${Buffer.from(key + ":" + secret).toString("base64")}` },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Payment lookup unavailable");
  return matchesCapture(await response.json(), orderId, paymentId, total);
}
