import { NextResponse } from "next/server";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { ensureColorwayImagesForProduct } from "@/lib/colorwayGenerator";
import { invalidateProductsCache } from "@/app/api/products/route";
import { sortProductsByShowcase, saveShowcaseOrderedIds, getShowcaseOrderedIdsFromDb } from "@/lib/showcaseOrderManager";
import { validateCsrfOrigin } from "@/lib/csrf";
import {
  extractTrailingSequence,
  formatVariantSku,
  populateVariantSkus,
  resolveNextStyleSequence,
} from "@/lib/idGenerator";
import { canonicalizeCategoryName, canonicalizeSubcategoryName, normalizeProducts } from "@/lib/productUtils";
import { dispatchBackInStockAlerts } from "@/lib/backInStockNotifier";
import { recordAdminAuditLog } from "@/lib/auditLogger";
import { GST_RATE_OPTIONS, PRODUCT_CATEGORIES } from "@/types/product";

const VALID_CATEGORIES: string[] = [...PRODUCT_CATEGORIES];
const VALID_GST_RATES = new Set<number>(GST_RATE_OPTIONS);
const VALID_PUBLISH_STATUSES = new Set(["published", "draft", "scheduled", "archived"]);
const SAFE_URL_REGEX = /^(\/(?!\/)|https?:\/\/)/i;

function resolveCategoriesPayload(
  primaryInput: unknown,
  multiInput: unknown
): { primary: string; all: string[] } | null {
  const candidates: string[] = [];
  if (typeof primaryInput === "string" && primaryInput.trim()) {
    candidates.push(primaryInput.trim());
  }
  if (Array.isArray(multiInput)) {
    for (const c of multiInput) {
      if (typeof c === "string" && c.trim()) {
        candidates.push(c.trim());
      }
    }
  } else if (typeof multiInput === "string" && multiInput.trim()) {
    for (const c of multiInput.split(",")) {
      if (c.trim()) candidates.push(c.trim());
    }
  }

  const validAll: string[] = [];
  for (const c of candidates) {
    const canonical = canonicalizeCategoryName(c);
    if (!canonical || !VALID_CATEGORIES.includes(canonical)) {
      return null;
    }
    if (!validAll.includes(canonical)) validAll.push(canonical);
  }
  if (validAll.length === 0) return null;
  return { primary: validAll[0], all: validAll };
}

function sanitizeSubcategoriesIntoSpecs(
  specs: Record<string, unknown>,
  primaryCategory: string,
  topLevelSubcategories?: unknown,
  topLevelSubcategory?: unknown
): void {
  if (primaryCategory !== "Men's Wear" && primaryCategory !== "Jewelry") {
    delete specs.subcategories;
    delete specs.subcategory;
    return;
  }
  const hasTopLevel = topLevelSubcategories !== undefined || topLevelSubcategory !== undefined;
  const rawList: unknown[] = hasTopLevel
    ? [
        ...(Array.isArray(topLevelSubcategories) ? topLevelSubcategories : []),
        ...(typeof topLevelSubcategory === "string" ? [topLevelSubcategory] : []),
      ]
    : [
        ...(Array.isArray(specs.subcategories) ? specs.subcategories : []),
        ...(typeof specs.subcategory === "string" ? [specs.subcategory] : []),
      ];
  const validSubs: string[] = [];
  for (const item of rawList) {
    if (typeof item === "string") {
      const canonical = canonicalizeSubcategoryName(item, primaryCategory);
      if (canonical && !validSubs.includes(canonical)) {
        validSubs.push(canonical);
      }
    }
  }
  if (validSubs.length > 0) {
    specs.subcategories = validSubs;
    specs.subcategory = validSubs[0];
  } else {
    delete specs.subcategories;
    delete specs.subcategory;
  }
}

function parseOptionalGstRate(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || !VALID_GST_RATES.has(num)) return NaN;
  return num;
}

export async function GET() {
  try {
    // 1. Authorization Guard
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const supabaseAdmin = getAdminSupabaseClient();
    const { data, error } = await supabaseAdmin
      .from("products")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1000);

    if (error || !data || data.length === 0) {
      if (error) {
        console.warn("Products admin query notice:", error.message);
      }
      return NextResponse.json({
        success: true,
        products: [],
        count: 0,
      });
    }

    const orderedIds = await getShowcaseOrderedIdsFromDb();
    const sortedData = sortProductsByShowcase(data, orderedIds);
    return NextResponse.json({
      success: true,
      products: normalizeProducts(sortedData),
      count: sortedData.length,
    });
  } catch (err: unknown) {
    console.error("Products GET exception:", err);
    return NextResponse.json({ success: false, error: "An unexpected error occurred while fetching products." }, { status: 500 });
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

    // 1. Authorization Guard
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const supabaseAdmin = getAdminSupabaseClient();
    const body = await request.json();

    // 2. Support both Single Product Creation and Bulk Array Ingestion
    const isBulk = Array.isArray(body) || Array.isArray(body?.bulk);
    const rawItems: Array<Record<string, unknown>> = isBulk ? (Array.isArray(body) ? body : body.bulk) : [body];

    if (rawItems.length === 0) {
      return NextResponse.json({ success: false, error: "No products provided for insertion." }, { status: 400 });
    }

    if (rawItems.length > 500) {
      return NextResponse.json(
        { success: false, error: "Maximum 500 products can be bulk imported in a single batch." },
        { status: 400 }
      );
    }

    let nextStyleSeq = await resolveNextStyleSequence(supabaseAdmin);

    const validatedPayloads: Record<string, unknown>[] = [];
    for (let i = 0; i < rawItems.length; i++) {
      const item = rawItems[i];
      const prefix = isBulk ? `Product #${i + 1} (${String(item.name || "Untitled")}): ` : "";

      const name = item.name;
      if (!name || typeof name !== "string" || name.trim().length < 2 || name.length > 200) {
        return NextResponse.json(
          { success: false, error: `${prefix}Product name must be between 2 and 200 characters.` },
          { status: 400 }
        );
      }

      const resolvedCats = resolveCategoriesPayload(item.category, item.categories);
      if (!resolvedCats) {
        return NextResponse.json(
          {
            success: false,
            error: `${prefix}Invalid category. Must be one or more of: ${VALID_CATEGORIES.join(", ")}`,
          },
          { status: 400 }
        );
      }
      const category = resolvedCats.primary;

      const parsedGstRate = parseOptionalGstRate(item.gst_rate);
      if (Number.isNaN(parsedGstRate)) {
        return NextResponse.json(
          {
            success: false,
            error: `${prefix}Invalid GST rate. Must be one of: ${GST_RATE_OPTIONS.join(", ")}%`,
          },
          { status: 400 }
        );
      }

      const numericPrice = Number(item.price);
      if (isNaN(numericPrice) || numericPrice < 0 || numericPrice > 10000000) {
        return NextResponse.json(
          { success: false, error: `${prefix}Price must be a valid number between ₹0 and ₹10,000,000.` },
          { status: 400 }
        );
      }

      const image_url = item.image_url;
      if (!image_url || typeof image_url !== "string" || !SAFE_URL_REGEX.test(image_url.trim())) {
        return NextResponse.json(
          { success: false, error: `${prefix}Image URL must be a valid HTTPS web URL or local asset path.` },
          { status: 400 }
        );
      }

      const sanitizedDesc = item.description ? String(item.description).trim().slice(0, 2000) : null;
      const gallery = Array.isArray(item.gallery_images)
        ? item.gallery_images.filter((g): g is string => typeof g === "string" && SAFE_URL_REGEX.test(g.trim()))
        : [];

      const insertPayload: Record<string, unknown> = {
        name: name.trim(),
        category,
        price: numericPrice,
        image_url: image_url.trim(),
        description: sanitizedDesc,
        user_id: auth.user?.id || null,
        created_at: new Date().toISOString(),
      };

      if (item.product_type) insertPayload.product_type = item.product_type;
      if (typeof item.publish_status === "string" && VALID_PUBLISH_STATUSES.has(item.publish_status)) {
        insertPayload.publish_status = item.publish_status;
      } else {
        insertPayload.publish_status = "published";
      }
      if (Array.isArray(item.occasion_tags)) insertPayload.occasion_tags = item.occasion_tags;
      if (gallery.length > 0) insertPayload.gallery_images = gallery;

      let parsedSizes: string[] = [];
      if (Array.isArray(item.available_sizes)) {
        parsedSizes = item.available_sizes.map((s) => String(s).trim()).filter(Boolean);
        insertPayload.available_sizes = parsedSizes;
      } else if (typeof item.available_sizes === "string") {
        parsedSizes = item.available_sizes
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        insertPayload.available_sizes = parsedSizes;
      }

      const explicitSku = typeof item.sku === "string" && item.sku.trim() ? item.sku.trim() : "";
      const styleSeqForItem = extractTrailingSequence(explicitSku) || nextStyleSeq++;

      let colors = item.color_variants;
      if (typeof colors === "string" && colors.trim().startsWith("[")) {
        try {
          colors = JSON.parse(colors);
        } catch {
          // ignore
        }
      }

      let primarySku = explicitSku || formatVariantSku(category, "Default", parsedSizes[0] || "FS", styleSeqForItem);
      if (Array.isArray(colors)) {
        const withImages = ensureColorwayImagesForProduct(
          image_url.trim(),
          gallery,
          colors
        );
        const skuResult = populateVariantSkus(category, withImages, styleSeqForItem, parsedSizes);
        insertPayload.color_variants = skuResult.colorVariants;
        if (!explicitSku && skuResult.primarySku) {
          primarySku = skuResult.primarySku;
        }
      }

      if (item.fabric) insertPayload.fabric = String(item.fabric).trim();
      if (item.weave) insertPayload.weave = String(item.weave).trim();
      const specs = (item.specifications && typeof item.specifications === "object") ? { ...(item.specifications as Record<string, unknown>) } : {};
      for (const [k, v] of Object.entries(specs)) {
        if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) {
          delete specs[k];
        }
      }
      if (
        specs.size_chart &&
        typeof specs.size_chart === "object" &&
        (!Array.isArray((specs.size_chart as { rows?: unknown }).rows) ||
          (specs.size_chart as { rows: unknown[] }).rows.length === 0)
      ) {
        delete specs.size_chart;
      }
      specs.categories = resolvedCats.all;
      sanitizeSubcategoriesIntoSpecs(specs, resolvedCats.primary, item.subcategories, item.subcategory);
      if (item.size_inventory && typeof item.size_inventory === "object") {
        specs.size_inventory = item.size_inventory;
      }
      specs.sku = primarySku;
      if (item.hsn_code) specs.hsn_code = String(item.hsn_code).trim();
      if (parsedGstRate !== null) specs.gst_rate = parsedGstRate;
      if (item.cluster_origin) specs.cluster_origin = String(item.cluster_origin).trim();
      if (Object.keys(specs).length > 0) {
        insertPayload.specifications = specs;
      }
      if (item.stock_count !== undefined) {
        insertPayload.stock_count = Math.max(0, parseInt(String(item.stock_count), 10) || 0);
      }
      if (item.sales_count !== undefined) {
        insertPayload.sales_count = Math.max(0, parseInt(String(item.sales_count), 10) || 0);
      }
      if (item.mrp !== undefined) insertPayload.mrp = Number(item.mrp) || numericPrice;
      if (item.discount_percent !== undefined) insertPayload.discount_percent = Number(item.discount_percent);
      if (Array.isArray(item.highlights)) insertPayload.highlights = item.highlights;

      validatedPayloads.push(insertPayload);
    }

    const { data, error } = await supabaseAdmin
      .from("products")
      .insert(validatedPayloads)
      .select();

    if (error) {
      console.error("Product create database error:", error);
      return NextResponse.json({ success: false, error: "Failed to create product in database." }, { status: 500 });
    }

    invalidateProductsCache();

    await recordAdminAuditLog(supabaseAdmin, {
      actorEmail: getAdminActorEmail(auth),
      action: isBulk ? "product.bulk_create" : "product.create",
      entityType: "product",
      entityId: isBulk ? null : data?.[0]?.id || null,
      summary: isBulk
        ? `Bulk-created ${data?.length || 0} product(s)`
        : `Created product "${data?.[0]?.name || validatedPayloads[0]?.name || "Unknown"}"`,
      metadata: { count: data?.length || 0 },
    });

    if (isBulk) {
      return NextResponse.json(
        {
          success: true,
          count: data?.length || 0,
          data,
          message: `Successfully imported ${data?.length || 0} products into catalog.`,
        },
        { status: 201 }
      );
    }

    return NextResponse.json({
      success: true,
      data: data?.[0] || null,
      message: "Product created successfully.",
    });
  } catch (err: unknown) {
    console.error("Product POST exception:", err);
    return NextResponse.json({ success: false, error: "An unexpected error occurred while creating product." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    // 1. Authorization Guard
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const supabaseAdmin = getAdminSupabaseClient();
    const body = await request.json();
    const { id, name, category, price, image_url, description } = body;

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { success: false, error: "Product ID is required for update." },
        { status: 400 }
      );
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (name !== undefined) {
      if (typeof name !== "string" || name.trim().length < 2 || name.length > 200) {
        return NextResponse.json({ success: false, error: "Invalid product name length." }, { status: 400 });
      }
      updatePayload.name = name.trim();
    }

    let resolvedUpdateCategories: { primary: string; all: string[] } | null = null;
    if (category !== undefined || body.categories !== undefined) {
      resolvedUpdateCategories = resolveCategoriesPayload(category, body.categories);
      if (!resolvedUpdateCategories) {
        return NextResponse.json(
          {
            success: false,
            error: `Invalid category. Must be one or more of: ${VALID_CATEGORIES.join(", ")}`,
          },
          { status: 400 }
        );
      }
      updatePayload.category = resolvedUpdateCategories.primary;
    }

    const parsedPutGstRate = parseOptionalGstRate(body.gst_rate);
    if (Number.isNaN(parsedPutGstRate)) {
      return NextResponse.json(
        {
          success: false,
          error: `Invalid GST rate. Must be one of: ${GST_RATE_OPTIONS.join(", ")}%`,
        },
        { status: 400 }
      );
    }

    if (price !== undefined) {
      const numPrice = Number(price);
      if (isNaN(numPrice) || numPrice < 0 || numPrice > 10000000) {
        return NextResponse.json(
          { success: false, error: "Price must be a valid number between ₹0 and ₹10,000,000." },
          { status: 400 }
        );
      }
      updatePayload.price = numPrice;
    }

    if (image_url !== undefined) {
      if (typeof image_url !== "string" || !SAFE_URL_REGEX.test(image_url.trim())) {
        return NextResponse.json(
          { success: false, error: "Image URL must be a valid HTTPS URL or local asset path." },
          { status: 400 }
        );
      }
      updatePayload.image_url = image_url.trim();
    }

    if (description !== undefined) {
      updatePayload.description = description ? String(description).trim().slice(0, 2000) : null;
    }

    if (body.product_type !== undefined) updatePayload.product_type = body.product_type;
    if (Array.isArray(body.occasion_tags)) updatePayload.occasion_tags = body.occasion_tags;
    const putGallery: string[] = Array.isArray(body.gallery_images)
      ? body.gallery_images.filter((g: unknown): g is string => typeof g === "string" && SAFE_URL_REGEX.test(g.trim()))
      : [];
    if (Array.isArray(body.gallery_images)) updatePayload.gallery_images = putGallery;

    let putColors = body.color_variants;
    if (typeof putColors === "string" && putColors.trim().startsWith("[")) {
      try {
        putColors = JSON.parse(putColors);
      } catch {
        // ignore
      }
    }
    const hasSpecUpdates =
      (body.specifications && typeof body.specifications === "object") ||
      (body.size_inventory && typeof body.size_inventory === "object") ||
      Boolean(resolvedUpdateCategories) ||
      parsedPutGstRate !== null ||
      body.fabric !== undefined ||
      body.weave !== undefined ||
      body.subcategories !== undefined ||
      body.subcategory !== undefined ||
      Boolean(body.sku) ||
      Boolean(body.hsn_code) ||
      Boolean(body.cluster_origin);

    let existingProdSpecs: Record<string, unknown> = {};
    let existingProdImageUrl = "";
    let existingProdAvailableSizes: string[] = [];
    let existingProdCategory = resolvedUpdateCategories?.primary || (typeof category === "string" ? category : "Dresses");
    if (hasSpecUpdates || Array.isArray(putColors)) {
      const { data: existingProd } = await supabaseAdmin
        .from("products")
        .select("category, specifications, image_url, available_sizes")
        .eq("id", id)
        .maybeSingle();
      if (existingProd?.category) existingProdCategory = existingProd.category;
      if (existingProd?.image_url) existingProdImageUrl = existingProd.image_url;
      if (Array.isArray(existingProd?.available_sizes)) {
        existingProdAvailableSizes = existingProd.available_sizes
          .map((s: unknown) => String(s).trim())
          .filter(Boolean);
      }
      if (existingProd?.specifications && typeof existingProd.specifications === "object") {
        existingProdSpecs = { ...(existingProd.specifications as Record<string, unknown>) };
      }
    }

    const activeCategoryForSku = resolvedUpdateCategories?.primary || existingProdCategory;
    const explicitPutSku = typeof body.sku === "string" && body.sku.trim() ? body.sku.trim() : "";
    const existingSeq =
      extractTrailingSequence(explicitPutSku) ||
      extractTrailingSequence(typeof existingProdSpecs.sku === "string" ? existingProdSpecs.sku : "") ||
      (await resolveNextStyleSequence(supabaseAdmin));

    let computedPrimarySku = explicitPutSku;
    if (Array.isArray(putColors)) {
      const heroUrl = image_url ? image_url.trim() : existingProdImageUrl;
      const withImages = ensureColorwayImagesForProduct(
        heroUrl,
        putGallery,
        putColors
      );
      const putSizes = Array.isArray(body.available_sizes)
        ? body.available_sizes.map((s: unknown) => String(s).trim()).filter(Boolean)
        : existingProdAvailableSizes.length > 0
        ? existingProdAvailableSizes
        : ["Free Size"];
      const skuResult = populateVariantSkus(activeCategoryForSku, withImages, existingSeq, putSizes);
      updatePayload.color_variants = skuResult.colorVariants;
      if (!computedPrimarySku && skuResult.primarySku) {
        computedPrimarySku = skuResult.primarySku;
      }
    }
    if (Array.isArray(body.available_sizes)) updatePayload.available_sizes = body.available_sizes;

    if (hasSpecUpdates || computedPrimarySku || body.fabric !== undefined || body.weave !== undefined) {
      const putSpecs =
        body.specifications && typeof body.specifications === "object"
          ? { ...existingProdSpecs, ...(body.specifications as Record<string, unknown>) }
          : { ...existingProdSpecs };
      for (const [k, v] of Object.entries(putSpecs)) {
        if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) {
          delete putSpecs[k];
        }
      }
      if (
        putSpecs.size_chart &&
        typeof putSpecs.size_chart === "object" &&
        (!Array.isArray((putSpecs.size_chart as { rows?: unknown }).rows) ||
          (putSpecs.size_chart as { rows: unknown[] }).rows.length === 0)
      ) {
        delete putSpecs.size_chart;
      }
      if (body.fabric !== undefined && !String(body.fabric || "").trim()) {
        delete putSpecs.fabric;
      }
      if (body.weave !== undefined && !String(body.weave || "").trim()) {
        delete putSpecs.work;
      }
      if (resolvedUpdateCategories) {
        putSpecs.categories = resolvedUpdateCategories.all;
        sanitizeSubcategoriesIntoSpecs(
          putSpecs,
          resolvedUpdateCategories.primary,
          body.subcategories,
          body.subcategory
        );
      } else {
        sanitizeSubcategoriesIntoSpecs(
          putSpecs,
          activeCategoryForSku,
          body.subcategories,
          body.subcategory
        );
      }
      if (body.size_inventory && typeof body.size_inventory === "object") {
        putSpecs.size_inventory = body.size_inventory;
      }
      if (computedPrimarySku) putSpecs.sku = computedPrimarySku;
      if (body.hsn_code !== undefined) putSpecs.hsn_code = String(body.hsn_code).trim();
      if (parsedPutGstRate !== null) putSpecs.gst_rate = parsedPutGstRate;
      if (body.cluster_origin !== undefined) putSpecs.cluster_origin = String(body.cluster_origin).trim();
      updatePayload.specifications = putSpecs;
    }

    if (body.stock_count !== undefined) {
      const parsedStock = parseInt(String(body.stock_count), 10);
      if (isNaN(parsedStock) || parsedStock < 0) {
        return NextResponse.json({ success: false, error: "Stock count must be a non-negative integer." }, { status: 400 });
      }
      updatePayload.stock_count = parsedStock;
    }
    if (body.sales_count !== undefined) {
      const parsedSales = parseInt(String(body.sales_count), 10);
      if (isNaN(parsedSales) || parsedSales < 0) {
        return NextResponse.json({ success: false, error: "Total bought count must be a non-negative integer." }, { status: 400 });
      }
      updatePayload.sales_count = parsedSales;
    }
    if (body.mrp !== undefined) {
      const parsedMrp = Number(body.mrp);
      if (isNaN(parsedMrp) || parsedMrp < 0) {
        return NextResponse.json({ success: false, error: "MRP must be a non-negative number." }, { status: 400 });
      }
      updatePayload.mrp = parsedMrp;
    }
    if (body.discount_percent !== undefined) {
      const parsedDiscount = Number(body.discount_percent);
      if (isNaN(parsedDiscount) || parsedDiscount < 0 || parsedDiscount > 100) {
        return NextResponse.json({ success: false, error: "Discount percent must be between 0 and 100." }, { status: 400 });
      }
      updatePayload.discount_percent = parsedDiscount;
    }
    if (body.fabric !== undefined) updatePayload.fabric = body.fabric ? String(body.fabric).trim() : null;
    if (body.weave !== undefined) updatePayload.weave = body.weave ? String(body.weave).trim() : null;
    if (Array.isArray(body.highlights)) updatePayload.highlights = body.highlights;
    if (typeof body.publish_status === "string" && VALID_PUBLISH_STATUSES.has(body.publish_status)) {
      updatePayload.publish_status = body.publish_status;
    }

    if (Object.keys(updatePayload).length <= 1 && !resolvedUpdateCategories) {
      return NextResponse.json({ success: false, error: "No valid product fields supplied for update." }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from("products")
      .update(updatePayload)
      .eq("id", id)
      .select()
      .single();

    if (error) {
      console.error("Product update database error:", error);
      return NextResponse.json({ success: false, error: "Failed to update product." }, { status: 500 });
    }

    invalidateProductsCache();

    await recordAdminAuditLog(supabaseAdmin, {
      actorEmail: getAdminActorEmail(auth),
      action: "product.update",
      entityType: "product",
      entityId: data?.id || id,
      summary: `Updated product "${data?.name || id}"`,
      metadata: { updatedFields: Object.keys(updatePayload).filter((k) => k !== "updated_at") },
    });

    let backInStockNotifications = { checked: 0, notifiedCount: 0, emailSentCount: 0, whatsappSentCount: 0 };
    try {
      backInStockNotifications = await dispatchBackInStockAlerts(supabaseAdmin, data);
    } catch (bisErr) {
      console.warn("Back-in-stock dispatch warning:", bisErr);
    }

    return NextResponse.json({
      success: true,
      data,
      backInStockNotifications,
      message: "Product updated successfully.",
    });
  } catch (err: unknown) {
    console.error("Product PUT exception:", err);
    return NextResponse.json({ success: false, error: "An unexpected error occurred while updating product." }, { status: 500 });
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

    // 1. Authorization Guard
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const supabaseAdmin = getAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { success: false, error: "Product ID is required for deletion." },
        { status: 400 }
      );
    }

    const { error } = await supabaseAdmin
      .from("products")
      .delete()
      .eq("id", id);

    if (error) {
      console.error("Product delete database error:", error);
      return NextResponse.json({ success: false, error: "Failed to delete product." }, { status: 500 });
    }

    invalidateProductsCache();
    await recordAdminAuditLog(supabaseAdmin, {
      actorEmail: getAdminActorEmail(auth),
      action: "product.delete",
      entityType: "product",
      entityId: id,
      summary: `Deleted product ${id}`,
    });
    return NextResponse.json({
      success: true,
      message: "Product deleted successfully.",
    });
  } catch (err: unknown) {
    console.error("Product DELETE exception:", err);
    return NextResponse.json({ success: false, error: "An unexpected error occurred while deleting product." }, { status: 500 });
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

    // 1. Authorization Guard
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const body = await request.json();

    // Support quick single-field inline edits and bulk catalog actions
    if (body?.quickUpdate && typeof body.quickUpdate === "object") {
      const q = body.quickUpdate as { id?: string; stock_count?: number; price?: number; publish_status?: string };
      if (!q.id || typeof q.id !== "string") {
        return NextResponse.json({ success: false, error: "Product ID is required." }, { status: 400 });
      }
      const patchFields: Record<string, unknown> = {};
      if (q.stock_count !== undefined) {
        const s = parseInt(String(q.stock_count), 10);
        if (isNaN(s) || s < 0) {
          return NextResponse.json({ success: false, error: "Stock must be non-negative." }, { status: 400 });
        }
        patchFields.stock_count = s;
      }
      if (q.price !== undefined) {
        const p = Number(q.price);
        if (isNaN(p) || p < 0 || p > 10000000) {
          return NextResponse.json({ success: false, error: "Invalid price." }, { status: 400 });
        }
        patchFields.price = p;
      }
      if (typeof q.publish_status === "string" && VALID_PUBLISH_STATUSES.has(q.publish_status)) {
        patchFields.publish_status = q.publish_status;
      }
      if (Object.keys(patchFields).length === 0) {
        return NextResponse.json({ success: false, error: "No quick update fields supplied." }, { status: 400 });
      }
      const supabaseAdmin = getAdminSupabaseClient();
      const { data: updated, error: upErr } = await supabaseAdmin
        .from("products")
        .update(patchFields)
        .eq("id", q.id)
        .select()
        .single();
      if (upErr) {
        return NextResponse.json({ success: false, error: "Quick update failed." }, { status: 500 });
      }
      invalidateProductsCache();
      await recordAdminAuditLog(supabaseAdmin, {
        actorEmail: getAdminActorEmail(auth),
        action: "product.quick_update",
        entityType: "product",
        entityId: updated.id,
        summary: `Quick-updated product "${updated.name}" (${Object.keys(patchFields).join(", ")})`,
        metadata: patchFields,
      });
      let backInStockNotifications = { checked: 0, notifiedCount: 0, emailSentCount: 0, whatsappSentCount: 0 };
      try {
        backInStockNotifications = await dispatchBackInStockAlerts(supabaseAdmin, updated);
      } catch {
        // ignore
      }
      return NextResponse.json({
        success: true,
        data: updated,
        backInStockNotifications,
        message: "Product updated.",
      });
    }

    if (body?.bulkAction && Array.isArray(body?.ids) && body.ids.length > 0) {
      const ids = body.ids.filter((x: unknown): x is string => typeof x === "string" && x.trim().length > 0);
      if (ids.length === 0) {
        return NextResponse.json({ success: false, error: "Valid product IDs are required." }, { status: 400 });
      }
      const supabaseAdmin = getAdminSupabaseClient();
      if (body.bulkAction === "delete") {
        const { error: delErr } = await supabaseAdmin.from("products").delete().in("id", ids);
        if (delErr) {
          return NextResponse.json({ success: false, error: "Bulk delete failed." }, { status: 500 });
        }
        invalidateProductsCache();
        await recordAdminAuditLog(supabaseAdmin, {
          actorEmail: getAdminActorEmail(auth),
          action: "product.bulk_delete",
          entityType: "product",
          summary: `Bulk-deleted ${ids.length} product(s)`,
          metadata: { ids },
        });
        return NextResponse.json({ success: true, count: ids.length, message: `Deleted ${ids.length} product(s).` });
      }
      if (body.bulkAction === "publish_status" && typeof body.value === "string" && VALID_PUBLISH_STATUSES.has(body.value)) {
        const { error: statErr } = await supabaseAdmin
          .from("products")
          .update({ publish_status: body.value })
          .in("id", ids);
        if (statErr) {
          return NextResponse.json({ success: false, error: "Bulk status update failed." }, { status: 500 });
        }
        invalidateProductsCache();
        await recordAdminAuditLog(supabaseAdmin, {
          actorEmail: getAdminActorEmail(auth),
          action: "product.bulk_visibility",
          entityType: "product",
          summary: `Bulk-updated ${ids.length} product(s) to "${body.value}"`,
          metadata: { ids, publish_status: body.value },
        });
        return NextResponse.json({
          success: true,
          count: ids.length,
          message: `Updated ${ids.length} product(s) to ${body.value}.`,
        });
      }
      return NextResponse.json({ success: false, error: "Unsupported bulk action." }, { status: 400 });
    }

    const orderedIds = body.orderedIds || body.ordered_ids;

    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "orderedIds array of product IDs is required for showcase reordering." },
        { status: 400 }
      );
    }

    const success = await saveShowcaseOrderedIds(orderedIds);
    if (!success) {
      return NextResponse.json(
        { success: false, error: "Failed to persist catalog showcase order." },
        { status: 500 }
      );
    }

    invalidateProductsCache();

    return NextResponse.json({
      success: true,
      message: "Catalog showcase ordering updated and published live.",
      count: orderedIds.length,
    });
  } catch (err: unknown) {
    console.error("Admin products PATCH exception:", err);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred while reordering products." },
      { status: 500 }
    );
  }
}
