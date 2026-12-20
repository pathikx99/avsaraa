import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { createSupabaseServerClient } from "@/lib/supabaseServer";
import { ProductReview } from "@/types/review";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { validateCsrfOrigin } from "@/lib/csrf";
import { getClientIp } from "@/lib/requestIp";
import { invalidateProductsCache } from "@/app/api/products/route";

const PUBLIC_REVIEW_COLUMNS =
  "id, product_id, product_name, customer_name, customer_city, rating, title, comment, photos, verified_purchase, helpful_count, status, created_at, updated_at";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const productId = searchParams.get("productId");

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return NextResponse.json({
        success: true,
        reviews: [],
      });
    }

    let query = supabase
      .from("product_reviews")
      .select(PUBLIC_REVIEW_COLUMNS)
      .eq("status", "published")
      .order("created_at", { ascending: false });

    if (productId && productId !== "ALL") {
      query = query.eq("product_id", productId);
    }

    const { data, error } = await query;

    if (error) {
      console.warn("Reviews load notice (graceful empty return):", error.message);
      return NextResponse.json({
        success: true,
        reviews: [],
      });
    }

    return NextResponse.json({
      success: true,
      reviews: (data as ProductReview[]) || [],
    });
  } catch (err: unknown) {
    console.error("Reviews GET exception:", err);
    return NextResponse.json({
      success: true,
      reviews: [],
    });
  }
}

export async function POST(request: Request) {
  try {
    // CSRF protection for review submissions
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON request body." }, { status: 400 });
    }
    const {
      product_id,
      product_name = "Luxury Handloom Saree",
      customer_name,
      customer_city = null,
      rating,
      title = null,
      comment,
      photos = [],
    } = body;

    // 1. Detect Authenticated User Session (never trust a client-supplied user_id)
    let authUserId: string | null = null;
    let authUserEmail: string | null = null;
    let isVerifiedUserEmail = false;
    try {
      const serverClient = await createSupabaseServerClient();
      let user = (await serverClient.auth.getUser()).data.user;

      if (!user) {
        const authHeader = request.headers.get("authorization");
        if (authHeader?.startsWith("Bearer ")) {
          const token = authHeader.substring(7);
          const { data: jwtData } = await serverClient.auth.getUser(token);
          if (jwtData?.user) {
            user = jwtData.user;
          }
        }
      }

      if (user) {
        authUserId = user.id;
        authUserEmail = user.email || authUserEmail;
        const isGoogleOAuth = user.app_metadata?.provider === "google";
        isVerifiedUserEmail = Boolean(user.email_confirmed_at || isGoogleOAuth);
      }
    } catch {
      // Unauthenticated session fallback
    }

    // 2. Rate Limiting Protection (5 reviews per minute per IP / User)
    const ip = getClientIp(request.headers);
    const rateLimitId = authUserId ? String(authUserId) : ip;
    const rateCheck = await checkDbRateLimit(`reviews:${rateLimitId}`, 5, 60);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: "Too many review submissions. Please wait a few moments before posting another review.",
        },
        { status: 429 }
      );
    }

    if (!product_id) {
      return NextResponse.json(
        { success: false, error: "Product identifier is required." },
        { status: 400 }
      );
    }

    if (!customer_name || typeof customer_name !== "string" || customer_name.trim().length < 2) {
      return NextResponse.json(
        { success: false, error: "Please enter your name." },
        { status: 400 }
      );
    }

    const numRating = Number(rating);
    if (isNaN(numRating) || numRating < 1 || numRating > 5) {
      return NextResponse.json(
        { success: false, error: "Rating must be between 1 and 5 stars." },
        { status: 400 }
      );
    }

    if (comment !== undefined && comment !== null && typeof comment !== "string") {
      return NextResponse.json(
        { success: false, error: "Review comment must be text." },
        { status: 400 }
      );
    }
    if (typeof comment === "string" && comment.length > 3500) {
      return NextResponse.json(
        { success: false, error: "Review comment must be 3,000 characters or fewer." },
        { status: 400 }
      );
    }
    const normalizedComment = typeof comment === "string" ? comment.trim() : "";
    if (normalizedComment.length > 3000) {
      return NextResponse.json(
        { success: false, error: "Review comment must be 3,000 characters or fewer." },
        { status: 400 }
      );
    }

    // 3. Security: Strict photo whitelist - only allow HTTPS images or local /images/ paths
    const SAFE_PHOTO_REGEX = /^(\/images\/|https:\/\/)/i;
    const cleanPhotos: string[] = Array.isArray(photos)
      ? photos
          .filter(
            (p) =>
              typeof p === "string" &&
              p.trim().length > 0 &&
              SAFE_PHOTO_REGEX.test(p.trim()) &&
              !p.toLowerCase().includes(".svg") &&
              !p.toLowerCase().includes("javascript:") &&
              !p.toLowerCase().includes("data:")
          )
          .slice(0, 5)
      : [];

    const adminClient = getAdminSupabaseClient();

    // 4. Verified Purchase Verification
    // Check if the user has an existing order containing this product_id
    let verifiedPurchase = false;
    try {
      const targetProductId = String(product_id).trim();
      const matchedOrderIds: string[] = [];

      if (authUserId) {
        const { data: userOrders } = await adminClient
          .from("orders")
          .select("id")
          .eq("user_id", authUserId)
          .neq("order_status", "Pending")
          .neq("order_status", "Cancelled");

        if (userOrders) {
          for (const ord of userOrders) {
            matchedOrderIds.push(ord.id);
          }
        }
      }

      if (authUserEmail && isVerifiedUserEmail && !authUserEmail.endsWith("@phone.avsaraa.in")) {
        const cleanEmail = authUserEmail.toLowerCase().trim();
        const { data: emailMatchedOrders } = await adminClient
          .from("orders")
          .select("id")
          .neq("order_status", "Pending")
          .neq("order_status", "Cancelled")
          .eq("shipping_address_snapshot->>email", cleanEmail)
          .limit(50);

        if (emailMatchedOrders) {
          for (const ord of emailMatchedOrders) {
            if (!matchedOrderIds.includes(ord.id)) {
              matchedOrderIds.push(ord.id);
            }
          }
        }
      }

      if (matchedOrderIds.length > 0) {
        const { data: items } = await adminClient
          .from("order_items")
          .select("id")
          .in("order_id", matchedOrderIds)
          .eq("product_id", targetProductId)
          .limit(1);

        if (items && items.length > 0) {
          verifiedPurchase = true;
        }
      }
    } catch (checkErr) {
      console.warn("Verified purchase check notice:", checkErr);
    }

    const newReview: Partial<ProductReview> = {
      product_id: String(product_id).slice(0, 100),
      product_name: String(product_name).slice(0, 200),
      customer_name: customer_name.trim().slice(0, 100),
      customer_email: authUserEmail ? String(authUserEmail).trim().slice(0, 200) : null,
      customer_city: customer_city ? String(customer_city).trim().slice(0, 100) : null,
      rating: Math.round(numRating),
      title: title ? String(title).trim().slice(0, 150) : null,
      comment: normalizedComment.slice(0, 3000),
      photos: cleanPhotos,
      verified_purchase: verifiedPurchase,
      helpful_count: 0,
      status: verifiedPurchase ? "published" : "pending",
      user_id: authUserId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await adminClient
      .from("product_reviews")
      .insert([newReview])
      .select()
      .single();

    if (error) {
      console.error("Reviews submission database error:", error);
      return NextResponse.json(
        { success: false, error: "Unable to submit your review at this time. Please try again." },
        { status: 500 }
      );
    }

    if (verifiedPurchase) {
      invalidateProductsCache();
    }

    const safeReview = data
      ? (() => {
          const cloned = { ...(data as Record<string, unknown>) };
          delete cloned.customer_email;
          delete cloned.user_id;
          return cloned;
        })()
      : null;

    return NextResponse.json({
      success: true,
      message: verifiedPurchase
        ? "Thank you! Your verified review and photos have been published."
        : "Thank you for sharing your review! Our atelier concierge will review and publish your feedback shortly.",
      review: safeReview,
    });
  } catch (err: unknown) {
    console.error("Reviews POST exception:", err);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred while posting your review." },
      { status: 500 }
    );
  }
}
