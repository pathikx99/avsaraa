import { NextResponse } from "next/server";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { optimizeProductImage } from "@/lib/imageOptimizer";
import { uploadMedia, getActiveStorageProvider } from "@/lib/storageClient";
import { buildOrganizedStoragePath } from "@/lib/imageOrganizer";
import { validateCsrfOrigin } from "@/lib/csrf";
import { reportCriticalError } from "@/lib/monitoring";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { recordAdminAuditLog } from "@/lib/auditLogger";
import sharp from "sharp";

export async function POST(request: Request) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    // 1. Authenticate Admin Request
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const contentType = request.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { success: false, error: "Content-Type must be multipart/form-data." },
        { status: 400 }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const folder = (formData.get("folder") as string) || "products";
    const productName = (formData.get("product_name") as string) || "";
    const category = (formData.get("category") as string) || "";
    const role = (formData.get("role") as string) || "hero";

    if (!file) {
      return NextResponse.json(
        { success: false, error: "No image file provided for upload." },
        { status: 400 }
      );
    }

    // Validate MIME type (allow missing/generic browser MIME types since Sharp validates magic bytes below)
    const fileMime = (file.type || "").toLowerCase().trim();
    const isPlausibleImageMime =
      !fileMime ||
      fileMime === "application/octet-stream" ||
      (fileMime.startsWith("image/") && fileMime !== "image/svg+xml");
    if (!isPlausibleImageMime) {
      return NextResponse.json(
        { success: false, error: "Supported image formats: JPEG, PNG, WebP, AVIF." },
        { status: 400 }
      );
    }

    // Limit raw upload to 15MB (and reject empty files)
    const MAX_SIZE = 15 * 1024 * 1024;
    if (file.size <= 0) {
      return NextResponse.json(
        { success: false, error: "Uploaded image file is empty." },
        { status: 400 }
      );
    }
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { success: false, error: "Image file exceeds 15MB limit." },
        { status: 400 }
      );
    }

    const rawBuffer = Buffer.from(await file.arrayBuffer());

    // Verify decoded image magic bytes & pixel bounds rather than trusting Content-Type header alone
    const ALLOWED_ADMIN_FORMATS = new Set(["jpeg", "png", "webp", "heif", "avif"]);
    try {
      const meta = await sharp(rawBuffer, { limitInputPixels: 40_000_000 }).metadata();
      if (!meta.format || !ALLOWED_ADMIN_FORMATS.has(meta.format)) {
        return NextResponse.json(
          { success: false, error: "Unsupported or invalid image payload." },
          { status: 400 }
        );
      }
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid or corrupted image file." },
        { status: 400 }
      );
    }

    // 2. High-performance compression: Convert to WebP, max 1200x1600, strip metadata
    let optimized;
    try {
      optimized = await optimizeProductImage(rawBuffer, 1200, 1600, 82);
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: "Could not decode this image encoding (e.g. HEIC). Please upload a JPEG, PNG, or WebP photo.",
        },
        { status: 400 }
      );
    }

    // 3. Auto-organize and rename image into structured Cloudflare storage path
    const { storagePath, fileName } = buildOrganizedStoragePath({
      folder,
      category,
      productName,
      originalFileName: file.name,
      role,
    });

    const uploadResult = await uploadMedia(optimized.buffer, storagePath, "image/webp");

    await recordAdminAuditLog(getAdminSupabaseClient(), {
      actorEmail: getAdminActorEmail(auth),
      action: "media.upload",
      entityType: "product",
      summary: `Uploaded ${fileName} to ${uploadResult.provider} (${uploadResult.sizeBytes} bytes)`,
      metadata: { provider: uploadResult.provider, path: uploadResult.path, category: category || null, role },
    });

    return NextResponse.json({
      success: true,
      url: uploadResult.url,
      provider: uploadResult.provider,
      path: uploadResult.path,
      fileName,
      sizeBytes: uploadResult.sizeBytes,
      width: optimized.width,
      height: optimized.height,
      compressionRatio: `${Math.round((1 - optimized.sizeBytes / file.size) * 100)}% smaller`,
    });
  } catch (err: unknown) {
    await reportCriticalError({
      scope: "admin.upload",
      severity: "error",
      message: "Media optimization or R2/Storage upload failed",
      error: err,
    });
    return NextResponse.json({ success: false, error: "Failed to process image upload." }, { status: 500 });
  }
}

export async function GET() {
  const auth = await authenticateAdminRequest();
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  const provider = getActiveStorageProvider();
  return NextResponse.json({
    activeProvider: provider,
    description:
      provider === "cloudflare_r2"
        ? "Active: Cloudflare R2 ($0 egress fees, 10GB free tier)"
        : "Active: Supabase Storage (1GB free tier). Add R2 credentials to .env to activate Cloudflare.",
  });
}
