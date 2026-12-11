import fs from "fs";
import path from "path";
import type { Product } from "../types/product.ts";

const SHOWCASE_FILE_PATH = path.join(process.cwd(), "src", "data", "catalogShowcaseOrder.json");

interface ShowcaseMetadata {
  orderedIds: string[];
  updatedAt: string;
}

/**
 * Retrieve the current showcase ordered product IDs.
 */
export function getShowcaseOrderedIds(): string[] {
  try {
    if (fs.existsSync(SHOWCASE_FILE_PATH)) {
      const fileContent = fs.readFileSync(SHOWCASE_FILE_PATH, "utf-8");
      const parsed: ShowcaseMetadata = JSON.parse(fileContent);
      if (Array.isArray(parsed.orderedIds)) {
        return parsed.orderedIds;
      }
    }
  } catch (err) {
    console.warn("Notice: Unable to read catalogShowcaseOrder.json, using default ordering:", err);
  }
  return [];
}

export async function getShowcaseOrderedIdsFromDb(): Promise<string[]> {
  try {
    const { getAdminSupabaseClient } = await import("./supabaseAdmin.ts");
    const supabaseAdmin = getAdminSupabaseClient();
    const { data, error } = await supabaseAdmin
      .from("store_settings")
      .select("value")
      .eq("key", "catalog_showcase_order")
      .maybeSingle();
    if (!error && data?.value && Array.isArray((data.value as { orderedIds?: unknown[] }).orderedIds)) {
      return ((data.value as { orderedIds: unknown[] }).orderedIds).map(String);
    }
  } catch {
    // Fallback cleanly if store_settings table is not yet migrated
  }
  return getShowcaseOrderedIds();
}

/**
 * Sorts any list of products according to the showcase order.
 */
export function sortProductsByShowcase(products: Product[], dbOrderedIds?: string[]): Product[] {
  const orderedIds = dbOrderedIds && dbOrderedIds.length > 0 ? dbOrderedIds : getShowcaseOrderedIds();
  if (!orderedIds || orderedIds.length === 0) {
    return [...products].sort((a, b) => {
      const rankA =
        typeof a.display_order === "number"
          ? a.display_order
          : typeof (a.specifications as Record<string, unknown> | undefined)?.display_order === "number"
          ? ((a.specifications as Record<string, unknown>).display_order as number)
          : 99999;
      const rankB =
        typeof b.display_order === "number"
          ? b.display_order
          : typeof (b.specifications as Record<string, unknown> | undefined)?.display_order === "number"
          ? ((b.specifications as Record<string, unknown>).display_order as number)
          : 99999;
      if (rankA !== rankB) return rankA - rankB;
      const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return dateB - dateA;
    });
  }

  const orderMap = new Map<string, number>();
  orderedIds.forEach((id, index) => {
    orderMap.set(id, index);
  });

  return [...products].sort((a, b) => {
    const rankA = orderMap.has(a.id)
      ? orderMap.get(a.id)!
      : typeof a.display_order === "number"
      ? a.display_order
      : typeof (a.specifications as Record<string, unknown> | undefined)?.display_order === "number"
      ? ((a.specifications as Record<string, unknown>).display_order as number)
      : 99999;

    const rankB = orderMap.has(b.id)
      ? orderMap.get(b.id)!
      : typeof b.display_order === "number"
      ? b.display_order
      : typeof (b.specifications as Record<string, unknown> | undefined)?.display_order === "number"
      ? ((b.specifications as Record<string, unknown>).display_order as number)
      : 99999;

    if (rankA !== rankB) {
      return rankA - rankB;
    }

    // Secondary fallback: created_at descending
    const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
    const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
    return dateB - dateA;
  });
}

/**
 * Persists a new showcase order: writes to local JSON store and updates remote Supabase specifications.
 */
export async function saveShowcaseOrderedIds(orderedIds: string[]): Promise<boolean> {
  let localSaved = false;
  let remoteSaved = false;

  // 1. Best-effort local JSON metadata file (skipped silently on read-only serverless filesystems like Vercel)
  try {
    const meta: ShowcaseMetadata = {
      orderedIds,
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(SHOWCASE_FILE_PATH, JSON.stringify(meta, null, 2), "utf-8");
    localSaved = true;
  } catch (err) {
    console.warn("Notice: Unable to write catalogShowcaseOrder.json (read-only filesystem):", err);
  }

  // 2. Remote update to Supabase products table specifications (single batched SELECT + parallel updates)
  try {
    const { getAdminSupabaseClient } = await import("./supabaseAdmin.ts");
    const supabaseAdmin = getAdminSupabaseClient();
    const { data: existingRows } = await supabaseAdmin
      .from("products")
      .select("id, specifications")
      .in("id", orderedIds);

    const specMap = new Map(
      (existingRows || []).map((r) => [
        r.id as string,
        r.specifications && typeof r.specifications === "object"
          ? { ...(r.specifications as Record<string, unknown>) }
          : {},
      ])
    );

    const updatePromises = orderedIds.map(async (id, index) => {
      const currentSpecs = specMap.get(id) || {};
      currentSpecs.display_order = index;

      const { error } = await supabaseAdmin
        .from("products")
        .update({ specifications: currentSpecs })
        .eq("id", id);

      if (error) throw error;
    });

    const results = await Promise.allSettled(updatePromises);
    remoteSaved = results.some((r) => r.status === "fulfilled");

    // Persist global orderedIds cleanly in store_settings so serverless instances stay synchronized
    try {
      await supabaseAdmin.from("store_settings").upsert(
        {
          key: "catalog_showcase_order",
          value: { orderedIds, updatedAt: new Date().toISOString() },
          updated_at: new Date().toISOString(),
        },
        { onConflict: "key" }
      );
      remoteSaved = true;
    } catch {
      // Non-blocking if store_settings is not yet applied
    }
  } catch (err) {
    console.warn("Notice: Unable to sync showcase ordering to Supabase:", err);
  }

  return localSaved || remoteSaved;
}
