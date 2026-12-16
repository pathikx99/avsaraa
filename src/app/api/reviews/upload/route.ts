import { NextResponse } from "next/server";
import { uploadToSupabaseStorage } from "@/lib/storageClient";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { validateCsrfOrigin } from "@/lib/csrf";
import { getClientIp } from "@/lib/requestIp";
import crypto from "crypto";
import sharp from "sharp";

const ALLOWED_IMAGE_FORMATS = new Set(["jpeg", "png", "webp"]);

export async function POST(request: Request) {
  try {
    // CSRF protection for photo uploads
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }
    const ip = getClientIp(request.headers);
    const rateCheck = await checkDbRateLimit(`review-upload:${ip}`, 5, 900);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: "Upload rate limit exceeded. Please wait a few minutes before uploading more photos.",
        },
        { status: 429 }
      );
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

    if (!file) {
      return NextResponse.json(
        { success: false, error: "No image file provided." },
        { status: 400 }
      );
    }

    // Validate MIME type (allow missing/generic browser MIME types since Sharp validates magic bytes below)
    const fileMime = (file.type || "").toLowerCase().trim();
    const validMimeTypes = [
      "",
      "application/octet-stream",
      "image/jpeg",
      "image/jpg",
      "image/pjpeg",
      "image/png",
      "image/x-png",
      "image/webp",
    ];
    if (!validMimeTypes.includes(fileMime)) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid file format. Please upload a JPEG, PNG, or WebP photo.",
        },
        { status: 400 }
      );
    }

    // Max 10MB raw file input allowed (reject empty files)
    const MAX_RAW_SIZE = 10 * 1024 * 1024;
    if (file.size <= 0) {
      return NextResponse.json(
        { success: false, error: "Uploaded photo is empty." },
        { status: 400 }
      );
    }
    if (file.size > MAX_RAW_SIZE) {
      return NextResponse.json(
        {
          success: false,
          error: "Photo size exceeds 10MB limit. Please upload a smaller image.",
        },
        { status: 400 }
      );
    }

    const rawBuffer = Buffer.from(await file.arrayBuffer());

    // Verify actual decoded image format rather than trusting Content-Type alone
    let metadata;
    try {
      metadata = await sharp(rawBuffer, { limitInputPixels: 40_000_000 }).metadata();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid or corrupted image file." },
        { status: 400 }
      );
    }
    if (!metadata.format || !ALLOWED_IMAGE_FORMATS.has(metadata.format)) {
      return NextResponse.json(
        { success: false, error: "Unsupported image format." },
        { status: 400 }
      );
    }

    // Compress, auto-orient from EXIF, & downscale to WebP (max 1200x1600, quality 80)
    // Preserves Supabase Free Tier 1GB storage and minimizes network egress
    const optimizedBuffer = await sharp(rawBuffer)
      .rotate()
      .resize({
        width: 1200,
        height: 1600,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 80, effort: 4 })
      .toBuffer();

    const filename = `reviews/${Date.now()}-${crypto.randomBytes(6).toString("hex")}.webp`;

    let uploadResult;
    try {
      uploadResult = await uploadToSupabaseStorage(optimizedBuffer, filename, "image/webp");
    } catch (uploadError) {
      console.error("Storage upload error:", uploadError);
      return NextResponse.json(
        { success: false, error: "Failed to upload photo to storage." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      url: uploadResult.url,
      filename,
      sizeBytes: optimizedBuffer.length,
    });
  } catch (err: unknown) {
    console.error("Review photo upload exception:", err);
    return NextResponse.json(
      { success: false, error: "Unexpected error during photo upload." },
      { status: 500 }
    );
  }
}
