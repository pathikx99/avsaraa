import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { Coupon } from "@/types/order";
import { validateCsrfOrigin } from "@/lib/csrf";
import { recordAdminAuditLog } from "@/lib/auditLogger";
import {
  enrichCoupon,
  saveCouponMetadata,
  removeCouponMetadata,
} from "@/lib/couponManager";

export async function GET() {
  try {
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const supabaseAdmin = getAdminSupabaseClient();

    try {
      const { data: coupons, error } = await supabaseAdmin
        .from("coupons")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) {
        console.warn("Coupons query error:", error.message);
        return NextResponse.json({
          success: true,
          coupons: [],
          notice: error.message,
        });
      }

      const couponList = (coupons || []).map((c) => enrichCoupon(c as Coupon));

      return NextResponse.json({
        success: true,
        coupons: couponList,
      });
    } catch (err: unknown) {
      console.warn("Coupons query exception:", err);
      return NextResponse.json({
        success: true,
        coupons: [],
      });
    }
  } catch (err: unknown) {
    console.error("Admin coupons GET unhandled error:", err);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred while fetching promo coupons." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const supabaseAdmin = getAdminSupabaseClient();
    const body = await request.json();

    const rawCode = (body.code || "").trim().toUpperCase();
    const discountType: "percentage" | "fixed" | "free_shipping" =
      body.discount_type === "free_shipping"
        ? "free_shipping"
        : body.discount_type === "fixed"
        ? "fixed"
        : "percentage";
    const isFreeShipping = discountType === "free_shipping";
    const discountValue = isFreeShipping ? 0 : Number(body.discount_value);
    const minOrderAmount = body.min_order_amount === undefined || body.min_order_amount === null || body.min_order_amount === ""
      ? 0
      : Number(body.min_order_amount);
    const maxDiscountAmount = body.max_discount_amount !== undefined && body.max_discount_amount !== null && body.max_discount_amount !== ""
      ? Number(body.max_discount_amount)
      : null;
    const usageLimit = body.usage_limit !== undefined && body.usage_limit !== null && body.usage_limit !== ""
      ? Number(body.usage_limit)
      : null;
    const perUserLimit = body.per_user_limit !== undefined && body.per_user_limit !== null && body.per_user_limit !== ""
      ? Number(body.per_user_limit)
      : 1;

    let validUntil: string | null = null;
    if (body.valid_until !== undefined && body.valid_until !== null && String(body.valid_until).trim() !== "") {
      const parsedTs = Date.parse(String(body.valid_until));
      if (!Number.isFinite(parsedTs)) {
        return NextResponse.json(
          { success: false, error: "Expiry date (valid_until) must be a valid date." },
          { status: 400 }
        );
      }
      validUntil = new Date(parsedTs).toISOString();
    }

    if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0) {
      return NextResponse.json(
        { success: false, error: "Minimum order amount cannot be negative." },
        { status: 400 }
      );
    }
    if (maxDiscountAmount !== null && (!Number.isFinite(maxDiscountAmount) || maxDiscountAmount <= 0)) {
      return NextResponse.json(
        { success: false, error: "Maximum discount amount must be greater than ₹0." },
        { status: 400 }
      );
    }
    if (usageLimit !== null && (!Number.isInteger(usageLimit) || usageLimit < 1)) {
      return NextResponse.json(
        { success: false, error: "Usage limit must be a positive whole number." },
        { status: 400 }
      );
    }
    if (!Number.isInteger(perUserLimit) || perUserLimit < 1) {
      return NextResponse.json(
        { success: false, error: "Per-user redemption limit must be at least 1." },
        { status: 400 }
      );
    }

    if (!rawCode || rawCode.length < 3 || rawCode.length > 30) {
      return NextResponse.json(
        { success: false, error: "Coupon code must be between 3 and 30 characters." },
        { status: 400 }
      );
    }

    if (!/^[A-Z0-9_-]+$/.test(rawCode)) {
      return NextResponse.json(
        { success: false, error: "Coupon code can only contain letters, numbers, hyphens, and underscores." },
        { status: 400 }
      );
    }

    if (!isFreeShipping && (isNaN(discountValue) || discountValue <= 0)) {
      return NextResponse.json(
        { success: false, error: "Discount value must be a positive number." },
        { status: 400 }
      );
    }

    if (discountType === "percentage" && discountValue > 100) {
      return NextResponse.json(
        { success: false, error: "Percentage discount cannot exceed 100%." },
        { status: 400 }
      );
    }

    const insertPayload: Record<string, unknown> = {
      code: rawCode,
      discount_type: discountType,
      discount_value: discountValue,
      min_order_amount: minOrderAmount,
      max_discount_amount: maxDiscountAmount,
      is_active: true,
      usage_limit: usageLimit,
      valid_until: validUntil,
      per_user_limit: perUserLimit,
    };

    let newCoupon: unknown = null;
    let { data, error: insertError } = await supabaseAdmin
      .from("coupons")
      .insert(insertPayload)
      .select()
      .single();

    if (insertError && insertError.message?.toLowerCase().includes("per_user_limit")) {
      delete insertPayload.per_user_limit;
      const retry = await supabaseAdmin
        .from("coupons")
        .insert(insertPayload)
        .select()
        .single();
      data = retry.data;
      insertError = retry.error;
    }

    // Database check constraint fallback: if DB table enforces CHECK (discount_type IN ('percentage', 'fixed'))
    if (
      insertError &&
      isFreeShipping &&
      (insertError.code === "23514" ||
        insertError.message?.toLowerCase().includes("check") ||
        insertError.message?.toLowerCase().includes("constraint"))
    ) {
      insertPayload.discount_type = "fixed";
      insertPayload.discount_value = 250; // standard delivery amount fallback
      const fallbackRetry = await supabaseAdmin
        .from("coupons")
        .insert(insertPayload)
        .select()
        .single();
      data = fallbackRetry.data;
      insertError = fallbackRetry.error;
    }

    if (insertError) {
      if (insertError.code === "23505") {
        return NextResponse.json(
          { success: false, error: `Coupon code '${rawCode}' already exists.` },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { success: false, error: insertError.message || "Failed to create coupon." },
        { status: 500 }
      );
    }
    newCoupon = data;

    // Persist per_user_limit and is_free_shipping in metadata
    saveCouponMetadata(rawCode, perUserLimit, isFreeShipping);
    const enriched = enrichCoupon(newCoupon as Coupon);

    await recordAdminAuditLog(supabaseAdmin, {
      actorEmail: getAdminActorEmail(auth),
      action: "coupon.create",
      entityType: "coupon",
      entityId: enriched.id || null,
      summary: `Created coupon ${rawCode} (${discountType}${isFreeShipping ? "" : ` ${discountValue}`})`,
      metadata: { code: rawCode, discountType, discountValue, usageLimit, perUserLimit },
    });

    return NextResponse.json({
      success: true,
      coupon: enriched,
      message: `Coupon '${rawCode}' created successfully.`,
    });
  } catch (err: unknown) {
    console.error("Admin coupons POST error:", err);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred while creating coupon." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const supabaseAdmin = getAdminSupabaseClient();
    const body = await request.json();
    const {
      id,
      code,
      discount_type,
      is_active,
      discount_value,
      min_order_amount,
      max_discount_amount,
      usage_limit,
      valid_until,
      per_user_limit,
    } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Coupon ID is required." },
        { status: 400 }
      );
    }

    const { data: existingRow } = await supabaseAdmin
      .from("coupons")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (!existingRow) {
      return NextResponse.json(
        { success: false, error: "Coupon not found." },
        { status: 404 }
      );
    }

    const existingEnriched = enrichCoupon(existingRow as Coupon);
    const updates: Record<string, unknown> = {};

    let nextCode = existingEnriched.code;
    if (code !== undefined) {
      const cleanCode = String(code || "").trim().toUpperCase();
      if (!cleanCode || cleanCode.length < 3 || cleanCode.length > 30) {
        return NextResponse.json(
          { success: false, error: "Coupon code must be between 3 and 30 characters." },
          { status: 400 }
        );
      }
      if (!/^[A-Z0-9_-]+$/.test(cleanCode)) {
        return NextResponse.json(
          { success: false, error: "Coupon code can only contain letters, numbers, hyphens, and underscores." },
          { status: 400 }
        );
      }
      updates.code = cleanCode;
      nextCode = cleanCode;
    }

    const nextType: "percentage" | "fixed" | "free_shipping" =
      discount_type === "free_shipping"
        ? "free_shipping"
        : discount_type === "fixed"
        ? "fixed"
        : discount_type === "percentage"
        ? "percentage"
        : existingEnriched.discount_type;

    const isFreeShipping = nextType === "free_shipping";

    if (discount_type !== undefined) {
      updates.discount_type = nextType;
      if (isFreeShipping) {
        updates.discount_value = 0;
      }
    }

    if (!isFreeShipping && discount_value !== undefined) {
      const numVal = Number(discount_value);
      if (isNaN(numVal) || numVal <= 0) {
        return NextResponse.json(
          { success: false, error: "Discount value must be a positive number." },
          { status: 400 }
        );
      }
      if (nextType === "percentage" && numVal > 100) {
        return NextResponse.json(
          { success: false, error: "Percentage discount cannot exceed 100%." },
          { status: 400 }
        );
      }
      updates.discount_value = numVal;
    }

    if (typeof is_active === "boolean") updates.is_active = is_active;
    if (min_order_amount !== undefined) {
      const nextMin = min_order_amount === null || min_order_amount === "" ? 0 : Number(min_order_amount);
      if (!Number.isFinite(nextMin) || nextMin < 0) {
        return NextResponse.json({ success: false, error: "Minimum order amount cannot be negative." }, { status: 400 });
      }
      updates.min_order_amount = nextMin;
    }
    if (max_discount_amount !== undefined) {
      if (max_discount_amount === null || max_discount_amount === "") {
        updates.max_discount_amount = null;
      } else {
        const nextMax = Number(max_discount_amount);
        if (!Number.isFinite(nextMax) || nextMax <= 0) {
          return NextResponse.json({ success: false, error: "Maximum discount amount must be greater than ₹0." }, { status: 400 });
        }
        updates.max_discount_amount = nextMax;
      }
    }
    if (usage_limit !== undefined) {
      if (usage_limit === null || usage_limit === "") {
        updates.usage_limit = null;
      } else {
        const nextLimit = Number(usage_limit);
        if (!Number.isInteger(nextLimit) || nextLimit < 1) {
          return NextResponse.json({ success: false, error: "Usage limit must be a positive whole number." }, { status: 400 });
        }
        updates.usage_limit = nextLimit;
      }
    }
    if (valid_until !== undefined) {
      if (!valid_until) {
        updates.valid_until = null;
      } else {
        const parsedTs = Date.parse(String(valid_until));
        if (!Number.isFinite(parsedTs)) {
          return NextResponse.json({ success: false, error: "Expiry date (valid_until) must be a valid date." }, { status: 400 });
        }
        updates.valid_until = new Date(parsedTs).toISOString();
      }
    }
    if (per_user_limit !== undefined) {
      const nextPerUser = Number(per_user_limit);
      if (!Number.isInteger(nextPerUser) || nextPerUser < 1) {
        return NextResponse.json({ success: false, error: "Per-user limit must be at least 1." }, { status: 400 });
      }
      updates.per_user_limit = nextPerUser;
    }

    let updatedCoupon: Coupon | null = null;
    if (Object.keys(updates).length > 0) {
      let { data, error: updateError } = await supabaseAdmin
        .from("coupons")
        .update(updates)
        .eq("id", id)
        .select()
        .single();

      if (updateError && updateError.message?.toLowerCase().includes("per_user_limit")) {
        delete updates.per_user_limit;
        const retry = await supabaseAdmin
          .from("coupons")
          .update(updates)
          .eq("id", id)
          .select()
          .single();
        data = retry.data;
        updateError = retry.error;
      }

      if (
        updateError &&
        isFreeShipping &&
        (updateError.code === "23514" ||
          updateError.message?.toLowerCase().includes("check") ||
          updateError.message?.toLowerCase().includes("constraint"))
      ) {
        updates.discount_type = "fixed";
        updates.discount_value = 250;
        const fallbackRetry = await supabaseAdmin
          .from("coupons")
          .update(updates)
          .eq("id", id)
          .select()
          .single();
        data = fallbackRetry.data;
        updateError = fallbackRetry.error;
      }

      if (updateError) {
        if (updateError.code === "23505") {
          return NextResponse.json(
            { success: false, error: `Coupon code '${nextCode}' already exists.` },
            { status: 409 }
          );
        }
        return NextResponse.json(
          { success: false, error: updateError.message || "Failed to update coupon." },
          { status: 500 }
        );
      }
      updatedCoupon = data as Coupon;
    } else {
      updatedCoupon = existingRow as Coupon;
    }

    if (updatedCoupon) {
      if (existingEnriched.code !== nextCode) {
        removeCouponMetadata(existingEnriched.code);
      }
      const nextPerUser =
        per_user_limit !== undefined && Number(per_user_limit) > 0
          ? Number(per_user_limit)
          : existingEnriched.per_user_limit || 1;
      saveCouponMetadata(nextCode, nextPerUser, isFreeShipping);
    }

    const enriched = updatedCoupon ? enrichCoupon(updatedCoupon) : null;

    await recordAdminAuditLog(supabaseAdmin, {
      actorEmail: getAdminActorEmail(auth),
      action: "coupon.update",
      entityType: "coupon",
      entityId: id,
      summary: `Updated coupon ${nextCode}`,
      metadata: {
        before: { code: existingEnriched.code, is_active: existingEnriched.is_active, discount_value: existingEnriched.discount_value },
        after: { code: nextCode, is_active: updatedCoupon?.is_active, discount_value: updatedCoupon?.discount_value },
      },
    });

    return NextResponse.json({
      success: true,
      coupon: enriched,
      message: "Coupon updated successfully.",
    });
  } catch (err: unknown) {
    console.error("Admin coupons PATCH error:", err);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred while updating coupon." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const supabaseAdmin = getAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    let id = searchParams.get("id");

    if (!id) {
      try {
        const body = await request.json();
        id = body?.id;
      } catch {
        // body might not be present in DELETE
      }
    }

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Coupon ID is required." },
        { status: 400 }
      );
    }

    // Fetch code to cleanup metadata
    const { data: coup } = await supabaseAdmin.from("coupons").select("code").eq("id", id).maybeSingle();

    const { error: deleteError } = await supabaseAdmin
      .from("coupons")
      .delete()
      .eq("id", id);

    if (deleteError) {
      return NextResponse.json(
        { success: false, error: deleteError.message || "Failed to delete coupon." },
        { status: 500 }
      );
    }

    if (coup?.code) {
      removeCouponMetadata(coup.code);
    }

    await recordAdminAuditLog(supabaseAdmin, {
      actorEmail: getAdminActorEmail(auth),
      action: "coupon.delete",
      entityType: "coupon",
      entityId: id,
      summary: `Deleted coupon ${coup?.code || id}`,
    });

    return NextResponse.json({
      success: true,
      message: "Coupon deleted successfully.",
    });
  } catch (err: unknown) {
    console.error("Admin coupons DELETE error:", err);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred while deleting coupon." },
      { status: 500 }
    );
  }
}
