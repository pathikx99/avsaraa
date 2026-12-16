"use client";

const MAX_CLIENT_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_DIMENSION_PX = 1600;
const DIRECT_BROWSER_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

function replaceExtension(filename: string, ext: string): string {
  const clean = (filename || "photo").replace(/\.[^/.]+$/, "");
  return `${clean || "photo"}${ext}`;
}

async function decodeImageForCanvas(
  file: File
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall back to HTMLImageElement decoding below
    }
  }

  return await new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Browser could not decode image"));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

/**
 * Downscales and compresses oversized or non-standard photos (e.g. >2MB or HEIC on Safari)
 * in the browser so uploads never hit serverless 4.5MB body limits and always arrive in a
 * server-compatible image format. Falls back to the original file if canvas conversion fails.
 */
export async function prepareImageForUpload(file: File): Promise<File> {
  if (typeof document === "undefined") return file;

  const mime = (file.type || "").toLowerCase();
  const isStandardMime = DIRECT_BROWSER_IMAGE_MIMES.has(mime);
  if (isStandardMime && file.size <= MAX_CLIENT_UPLOAD_BYTES) {
    return file;
  }

  try {
    const decoded = await decodeImageForCanvas(file);
    try {
      const { width, height, draw } = decoded;
      if (!width || !height) return file;

      const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;

      draw(ctx, targetW, targetH);

      let blob = await canvasToBlob(canvas, "image/webp", 0.86);
      let ext = ".webp";
      if (!blob || (blob.type !== "image/webp" && blob.type !== "image/jpeg")) {
        blob = await canvasToBlob(canvas, "image/jpeg", 0.88);
        ext = ".jpg";
      } else if (blob.type === "image/jpeg") {
        ext = ".jpg";
      }

      if (!blob || blob.size === 0) return file;
      if (isStandardMime && blob.size >= file.size && file.size <= 3.8 * 1024 * 1024) {
        return file;
      }

      return new File([blob], replaceExtension(file.name, ext), {
        type: blob.type || "image/webp",
        lastModified: Date.now(),
      });
    } finally {
      decoded.cleanup();
    }
  } catch {
    return file;
  }
}

/**
 * Reads an upload HTTP response body once, safely parsing JSON when present and
 * surfacing clear messages for non-JSON proxy failures (e.g. 413 Payload Too Large, 502/504).
 */
export async function readUploadResponse(
  res: Response,
  fallbackMessage: string
): Promise<{
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
  errorMessage: string;
}> {
  let text = "";
  try {
    text = await res.text();
  } catch {
    text = "";
  }

  let data: Record<string, unknown> = {};
  if (text) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object") {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      // Non-JSON proxy/server error body
    }
  }

  const serverError = typeof data.error === "string" ? data.error.trim() : "";
  if (serverError) {
    return { ok: res.ok, status: res.status, data, errorMessage: serverError };
  }

  if (res.status === 413) {
    return {
      ok: false,
      status: res.status,
      data,
      errorMessage: "Photo is too large for upload (max 4 MB per request). Please choose a smaller image.",
    };
  }

  return {
    ok: res.ok,
    status: res.status,
    data,
    errorMessage: res.ok ? "" : `${fallbackMessage} (HTTP ${res.status})`,
  };
}
