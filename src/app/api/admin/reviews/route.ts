import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { ProductReview } from "@/types/review";
import { validateCsrfOrigin } from "@/lib/csrf";
import { invalidateProductsCache } from "@/app/api/products/route";
import { recordAdminAuditLog } from "@/lib/auditLogger";

const VALID_REVIEW_STATUSES = ["published", "pending", "hidden", "flagged"] as const;
const SAFE_PHOTO_REGEX = /^(\/images\/|https?:\/\/)/i;

function sanitizeReviewPhotos(photos: unknown): string[] {
  if (!Array.isArray(photos)) return [];
  return photos
    .filter(
      (p): p is string =>
        typeof p === "string" &&
        p.trim().length > 0 &&
        SAFE_PHOTO_REGEX.test(p.trim()) &&
        !p.toLowerCase().includes(".svg") &&
        !p.toLowerCase().includes("javascript:") &&
        !p.toLowerCase().includes("data:")
    )
    .map((p) => p.trim())
    .slice(0, 5);
}

export async function GET(request: Request) {
  try {
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.error || "Admin authentication required" },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const productId = searchParams.get("productId");

    const supabaseAdmin = getAdminSupabaseClient();
    let query = supabaseAdmin
      .from("product_reviews")
      .select("*")
      .order("created_at", { ascending: false });

    if (status && status !== "ALL") {
      query = query.eq("status", status);
    }
    if (productId && productId !== "ALL") {
      query = query.eq("product_id", productId);
    }

    const { data, error } = await query.limit(1000);

    if (error) {
      console.warn("Reviews query database notice:", error.message);
      return NextResponse.json({
        success: true,
        reviews: [],
        notice: error.message,
      });
    }

    return NextResponse.json({
      success: true,
      reviews: (data as ProductReview[]) || [],
    });
  } catch (err: unknown) {
    console.error("Reviews GET exception:", err);
    return NextResponse.json({ success: false, error: "An unexpected error occurred while fetching reviews." }, { status: 500 });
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
      return NextResponse.json(
        { success: false, error: auth.error || "Admin authentication required" },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(request.url);
    let reviewId = searchParams.get("id");

    if (!reviewId) {
      try {
        const body = await request.json();
        reviewId = body.id;
      } catch {
        // query param is primary
      }
    }

    if (!reviewId) {
      return NextResponse.json(
        { success: false, error: "Review ID is required for deletion." },
        { status: 400 }
      );
    }

    const supabaseAdmin = getAdminSupabaseClient();
    const { error } = await supabaseAdmin
      .from("product_reviews")
      .delete()
      .eq("id", reviewId);

    if (error) {
      console.error("Supabase review deletion error:", error);
      return NextResponse.json({ success: false, error: "Failed to delete review." }, { status: 500 });
    }

    invalidateProductsCache();
    await recordAdminAuditLog(supabaseAdmin, {
      actorEmail: getAdminActorEmail(auth),
      action: "review.delete",
      entityType: "product",
      entityId: reviewId,
      summary: `Deleted review ${reviewId}`,
    });

    return NextResponse.json({
      success: true,
      message: "Customer review removed successfully.",
      deletedId: reviewId,
    });
  } catch (err: unknown) {
    console.error("Review DELETE exception:", err);
    return NextResponse.json({ success: false, error: "An unexpected error occurred while deleting review." }, { status: 500 });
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
      return NextResponse.json(
        { success: false, error: auth.error || "Admin authentication required" },
        { status: auth.status }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON request body." }, { status: 400 });
    }

    const {
      product_id,
      product_name,
      customer_name,
      customer_city = null,
      customer_email = null,
      rating,
      title = null,
      comment,
      photos = [],
      verified_purchase = true,
      status = "published",
    } = body as Record<string, unknown>;

    if (!product_id || typeof product_id !== "string" || !product_id.trim()) {
      return NextResponse.json({ success: false, error: "Please select a product for this review." }, { status: 400 });
    }
    if (!customer_name || typeof customer_name !== "string" || customer_name.trim().length < 2) {
      return NextResponse.json({ success: false, error: "Customer name must be at least 2 characters." }, { status: 400 });
    }
    const numRating = Number(rating);
    if (!Number.isFinite(numRating) || numRating < 1 || numRating > 5) {
      return NextResponse.json({ success: false, error: "Rating must be between 1 and 5." }, { status: 400 });
    }
    if (comment !== undefined && comment !== null && typeof comment !== "string") {
      return NextResponse.json({ success: false, error: "Review comment must be text." }, { status: 400 });
    }
    if (typeof comment === "string" && comment.length > 3500) {
      return NextResponse.json({ success: false, error: "Review comment must be 3,000 characters or fewer." }, { status: 400 });
    }
    const normalizedComment = typeof comment === "string" ? comment.trim() : "";
    if (normalizedComment.length > 3000) {
      return NextResponse.json({ success: false, error: "Review comment must be 3,000 characters or fewer." }, { status: 400 });
    }
    const normalizedStatus = typeof status === "string" ? status : "published";
    if (!VALID_REVIEW_STATUSES.includes(normalizedStatus as (typeof VALID_REVIEW_STATUSES)[number])) {
      return NextResponse.json(
        { success: false, error: `Invalid status. Must be one of: ${VALID_REVIEW_STATUSES.join(", ")}` },
        { status: 400 }
      );
    }

    const supabaseAdmin = getAdminSupabaseClient();
    let resolvedProductName = typeof product_name === "string" ? product_name.trim() : "";
    if (!resolvedProductName) {
      const { data: prodRow } = await supabaseAdmin
        .from("products")
        .select("name")
        .eq("id", product_id.trim())
        .maybeSingle();
      if (prodRow?.name) {
        resolvedProductName = prodRow.name;
      }
    }

    const nowIso = new Date().toISOString();
    const insertRow = {
      product_id: product_id.trim().slice(0, 100),
      product_name: (resolvedProductName || "Avsaraa Product").slice(0, 200),
      customer_name: customer_name.trim().slice(0, 100),
      customer_city: typeof customer_city === "string" && customer_city.trim() ? customer_city.trim().slice(0, 100) : null,
      customer_email: typeof customer_email === "string" && customer_email.trim() ? customer_email.trim().slice(0, 200) : null,
      rating: Math.round(numRating),
      title: typeof title === "string" && title.trim() ? title.trim().slice(0, 150) : null,
      comment: normalizedComment.slice(0, 3000),
      photos: sanitizeReviewPhotos(photos),
      verified_purchase: Boolean(verified_purchase),
      helpful_count: 0,
      status: normalizedStatus,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const { data, error } = await supabaseAdmin
      .from("product_reviews")
      .insert([insertRow])
      .select()
      .single();

    if (error) {
      console.error("Admin review create error:", error);
      return NextResponse.json({ success: false, error: "Failed to create review." }, { status: 500 });
    }

    invalidateProductsCache();
    await recordAdminAuditLog(supabaseAdmin, {
      actorEmail: getAdminActorEmail(auth),
      action: "review.create",
      entityType: "product",
      entityId: data?.id,
      summary: `Added ${insertRow.rating}★ review for "${insertRow.product_name}" by ${insertRow.customer_name}`,
    });

    return NextResponse.json({
      success: true,
      message: "Review added successfully.",
      review: data,
    }, { status: 201 });
  } catch (err: unknown) {
    console.error("Review POST exception:", err);
    return NextResponse.json({ success: false, error: "An unexpected error occurred while creating review." }, { status: 500 });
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
      return NextResponse.json(
        { success: false, error: auth.error || "Admin authentication required" },
        { status: auth.status }
      );
    }

    const body = await request.json();
    const {
      id,
      product_id,
      product_name,
      customer_name,
      customer_city,
      customer_email,
      rating,
      title,
      comment,
      photos,
      status,
      verified_purchase,
      helpful_count,
    } = body as Record<string, unknown>;

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { success: false, error: "Review ID is required." },
        { status: 400 }
      );
    }

    if (
      status !== undefined &&
      (typeof status !== "string" ||
        !VALID_REVIEW_STATUSES.includes(status as (typeof VALID_REVIEW_STATUSES)[number]))
    ) {
      return NextResponse.json(
        { success: false, error: `Invalid status. Must be one of: ${VALID_REVIEW_STATUSES.join(", ")}` },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    const supabaseAdmin = getAdminSupabaseClient();

    if (typeof product_id === "string" && product_id.trim()) {
      updates.product_id = product_id.trim().slice(0, 100);
      if (typeof product_name === "string" && product_name.trim()) {
        updates.product_name = product_name.trim().slice(0, 200);
      } else {
        const { data: prodRow } = await supabaseAdmin
          .from("products")
          .select("name")
          .eq("id", product_id.trim())
          .maybeSingle();
        if (prodRow?.name) updates.product_name = prodRow.name;
      }
    } else if (typeof product_name === "string" && product_name.trim()) {
      updates.product_name = product_name.trim().slice(0, 200);
    }

    if (customer_name !== undefined) {
      if (typeof customer_name !== "string" || customer_name.trim().length < 2) {
        return NextResponse.json({ success: false, error: "Customer name must be at least 2 characters." }, { status: 400 });
      }
      updates.customer_name = customer_name.trim().slice(0, 100);
    }
    if (customer_city !== undefined) {
      updates.customer_city = typeof customer_city === "string" && customer_city.trim() ? customer_city.trim().slice(0, 100) : null;
    }
    if (customer_email !== undefined) {
      updates.customer_email = typeof customer_email === "string" && customer_email.trim() ? customer_email.trim().slice(0, 200) : null;
    }
    if (rating !== undefined) {
      const numRating = Number(rating);
      if (!Number.isFinite(numRating) || numRating < 1 || numRating > 5) {
        return NextResponse.json({ success: false, error: "Rating must be between 1 and 5." }, { status: 400 });
      }
      updates.rating = Math.round(numRating);
    }
    if (title !== undefined) {
      updates.title = typeof title === "string" && title.trim() ? title.trim().slice(0, 150) : null;
    }
    if (comment !== undefined) {
      if (comment !== null && typeof comment !== "string") {
        return NextResponse.json({ success: false, error: "Review comment must be text." }, { status: 400 });
      }
      if (typeof comment === "string" && comment.length > 3500) {
        return NextResponse.json({ success: false, error: "Review comment must be 3,000 characters or fewer." }, { status: 400 });
      }
      const normalizedComment = typeof comment === "string" ? comment.trim() : "";
      if (normalizedComment.length > 3000) {
        return NextResponse.json({ success: false, error: "Review comment must be 3,000 characters or fewer." }, { status: 400 });
      }
      updates.comment = normalizedComment.slice(0, 3000);
    }
    if (photos !== undefined) {
      updates.photos = sanitizeReviewPhotos(photos);
    }
    if (status !== undefined) updates.status = status;
    if (verified_purchase !== undefined) updates.verified_purchase = Boolean(verified_purchase);
    if (helpful_count !== undefined && Number.isFinite(Number(helpful_count))) {
      updates.helpful_count = Math.max(0, Math.round(Number(helpful_count)));
    }

    const { data, error } = await supabaseAdmin
      .from("product_reviews")
      .update(updates)
      .eq("id", id)
      .select()
      .maybeSingle();

    if (error) {
      console.error("Review update database error:", error);
      return NextResponse.json(
        { success: false, error: "Failed to update review." },
        { status: 500 }
      );
    }

    invalidateProductsCache();
    await recordAdminAuditLog(supabaseAdmin, {
      actorEmail: getAdminActorEmail(auth),
      action: "review.update",
      entityType: "product",
      entityId: id,
      summary: `Updated review ${id}`,
    });

    return NextResponse.json({
      success: true,
      message: "Review updated successfully.",
      review: data,
    });
  } catch (err: unknown) {
    console.error("Review PATCH exception:", err);
    return NextResponse.json({ success: false, error: "An unexpected error occurred while updating review." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  return PATCH(request);
}
