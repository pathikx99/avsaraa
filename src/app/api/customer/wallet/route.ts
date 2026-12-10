import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { escapeIlikePattern } from "@/lib/rewardsAndGiftCards";

/**
 * Returns the authenticated customer's Reward Points wallet summary,
 * points earn/redemption history from their orders, and active Gift Cards assigned to their email.
 */
export async function GET() {
  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const adminClient = getAdminSupabaseClient();

    const [{ data: profile }, { data: orders }] = await Promise.all([
      adminClient
        .from("profiles")
        .select("reward_points, membership_tier, email")
        .eq("id", user.id)
        .maybeSingle(),
      adminClient
        .from("orders")
        .select("id, order_number, total_amount, payment_status, reward_points_used, shipping_address_snapshot, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);

    const userEmail = (profile?.email || user.email || "").trim().toLowerCase();
    let giftCards: Array<{
      id: string;
      code: string;
      initial_balance: number;
      balance: number;
      is_active: boolean;
      expires_at: string | null;
      notes: string | null;
      created_at: string;
    }> = [];

    if (userEmail && !userEmail.endsWith("@phone.avsaraa.in")) {
      const { data: cards } = await adminClient
        .from("gift_cards")
        .select("id, code, initial_balance, balance, is_active, expires_at, notes, created_at")
        .ilike("recipient_email", escapeIlikePattern(userEmail))
        .order("created_at", { ascending: false });
      if (Array.isArray(cards)) {
        giftCards = cards;
      }
    }

    const ledger = (orders || []).map((o) => {
      const snap = (o.shipping_address_snapshot || {}) as Record<string, unknown>;
      const redeemed = Number(o.reward_points_used ?? snap.reward_points_used ?? 0);
      const earned =
        o.payment_status === "Paid"
          ? Math.max(0, Math.floor(Number(o.total_amount || 0) / 100))
          : 0;
      return {
        order_id: o.id,
        order_number: o.order_number,
        total_amount: Number(o.total_amount || 0),
        payment_status: o.payment_status,
        points_earned: earned,
        points_redeemed: redeemed,
        created_at: o.created_at,
      };
    });

    return NextResponse.json({
      success: true,
      rewardPoints: Math.max(0, Number(profile?.reward_points || 0)),
      membershipTier: profile?.membership_tier || "Standard",
      giftCards,
      ledger,
    });
  } catch (err) {
    console.error("Customer wallet GET error:", err);
    return NextResponse.json({ success: false, error: "Failed to load wallet data." }, { status: 500 });
  }
}
