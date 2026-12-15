import "server-only";
import { OrderItem } from "@/types/order";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";

export interface InventoryDeductionTarget {
  product_id?: string;
  quantity: number;
  size?: string;
  color?: string;
}

export interface InventoryDeductionResult {
  success: boolean;
  failedProducts: Array<{ productId: string; requested: number; reason: string }>;
}

/**
 * Atomically decrements product stock_count using PostgreSQL FOR UPDATE row locking
 * via the deduct_stock_atomic RPC in deterministic product_id order (deadlock-free).
 * Size-level inventory is adjusted after successful stock deduction.
 */
export async function deductInventory(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  items: Array<OrderItem | InventoryDeductionTarget>
): Promise<InventoryDeductionResult> {
  if (!items || items.length === 0) {
    return { success: true, failedProducts: [] };
  }

  const productQtyMap = new Map<
    string,
    { totalQty: number; sizeQty: Record<string, number>; colorSizeQty: Array<{ color?: string; size: string; qty: number }> }
  >();

  for (const item of items) {
    const productId = item.product_id;
    const qty = Number(item.quantity);
    if (!productId || !Number.isFinite(qty) || qty <= 0) {
      continue;
    }
    const cleanQty = Math.floor(qty);
    const size = item.size ?? "Standard";
    const color = typeof item.color === "string" && item.color.trim() ? item.color.trim() : undefined;
    const entry = productQtyMap.get(productId) || {
      totalQty: 0,
      sizeQty: {},
      colorSizeQty: [],
    };
    entry.totalQty += cleanQty;
    entry.sizeQty[size] = (entry.sizeQty[size] || 0) + cleanQty;
    entry.colorSizeQty.push({ color, size, qty: cleanQty });
    productQtyMap.set(productId, entry);
  }

  const failedProducts: Array<{ productId: string; requested: number; reason: string }> = [];
  // Sort product IDs deterministically to eliminate multi-row lock deadlocks
  const sortedEntries = Array.from(productQtyMap.entries()).sort(([a], [b]) => a.localeCompare(b));

  for (const [productId, { totalQty, sizeQty, colorSizeQty }] of sortedEntries) {
    // 1. Prefer full row-locked variant+stock RPC when a single variant entry is deducted
    if (colorSizeQty.length === 1) {
      const target = colorSizeQty[0];
      try {
        const { data: vDeducted, error: vErr } = await adminClient
          .rpc("deduct_variant_stock_atomic", {
            p_product_id: productId,
            p_quantity: totalQty,
            p_size: target.size || null,
            p_color: target.color || null,
          })
          .single();
        if (!vErr) {
          if (!vDeducted) {
            failedProducts.push({
              productId,
              requested: totalQty,
              reason: `Insufficient stock for ${target.color || "item"} · ${target.size || "Standard"}`,
            });
          }
          continue;
        }
      } catch {
        // Fall through cleanly if deduct_variant_stock_atomic RPC is not yet installed
      }
    }

    // 2. Fallback: Atomic aggregate stock deduction with row-level locking via PostgreSQL RPC + CAS variant update
    const { data: deducted, error: deductErr } = await adminClient
      .rpc("deduct_stock_atomic", { p_product_id: productId, p_quantity: totalQty })
      .single();

    if (deductErr || !deducted) {
      failedProducts.push({
        productId,
        requested: totalQty,
        reason: deductErr?.message || "Insufficient stock or product record absent",
      });
      continue;
    }

    // Size-level & colour-variant atomic optimistic adjustment
    let variantInsufficientReason: string | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: product } = await adminClient
        .from("products")
        .select("id, specifications, color_variants, updated_at")
        .eq("id", productId)
        .maybeSingle();

      if (!product) break;

      const updateFields: Record<string, unknown> = {};
      variantInsufficientReason = null;

      const specs =
        product.specifications && typeof product.specifications === "object"
          ? { ...(product.specifications as Record<string, unknown>) }
          : null;
      const rawSizeInv = specs?.size_inventory;
      if (specs && rawSizeInv && typeof rawSizeInv === "object") {
        const newInv = { ...(rawSizeInv as Record<string, number>) };
        for (const [size, qty] of Object.entries(sizeQty)) {
          if (
            size !== "__proto__" &&
            size !== "constructor" &&
            size !== "prototype" &&
            Object.hasOwn(newInv, size)
          ) {
            const avail = Number(newInv[size] || 0);
            if (avail < qty) {
              variantInsufficientReason = `Insufficient stock for size "${size}"`;
              break;
            }
            newInv[size] = avail - qty;
          }
        }
        if (variantInsufficientReason) break;
        specs.size_inventory = newInv;
        updateFields.specifications = specs;
      }

      if (Array.isArray(product.color_variants) && product.color_variants.length > 0) {
        const updatedVariants = product.color_variants.map((rawVariant) => {
          const variant = { ...(rawVariant as Record<string, unknown>) };
          const vName = String(variant.name || "").trim().toLowerCase();
          const matchingOrders = colorSizeQty.filter(
            (c) => c.color && c.color.toLowerCase() === vName
          );
          if (matchingOrders.length === 0) return variant;

          if (Array.isArray(variant.sizes) && variant.sizes.length > 0) {
            const nextSizes = (variant.sizes as Array<Record<string, unknown>>).map((szObj) => {
              const szName = String(szObj.size || "").trim().toLowerCase();
              const deductForSize = matchingOrders
                .filter((m) => m.size.trim().toLowerCase() === szName)
                .reduce((sum, m) => sum + m.qty, 0);
              if (deductForSize <= 0) return szObj;
              const avail = Number(szObj.stock || 0);
              if (avail < deductForSize) {
                variantInsufficientReason = `Insufficient stock for ${variant.name} · ${szObj.size}`;
              }
              return {
                ...szObj,
                stock: Math.max(0, avail - deductForSize),
              };
            });
            const hasUnmatchedSize = matchingOrders.some(
              (m) =>
                !(variant.sizes as Array<Record<string, unknown>>).some(
                  (szObj) => String(szObj.size || "").trim().toLowerCase() === m.size.trim().toLowerCase()
                )
            );
            if (hasUnmatchedSize && !variantInsufficientReason) {
              variantInsufficientReason = `Selected size unavailable for colour "${variant.name}"`;
            }
            variant.sizes = nextSizes;
            variant.stock = nextSizes.reduce((sum, s) => sum + Math.max(0, Number(s.stock || 0)), 0);
          } else if (typeof variant.stock === "number") {
            const deductTotal = matchingOrders.reduce((sum, m) => sum + m.qty, 0);
            if (variant.stock < deductTotal) {
              variantInsufficientReason = `Insufficient stock for colour "${variant.name}"`;
            }
            variant.stock = Math.max(0, variant.stock - deductTotal);
          }
          return variant;
        });
        if (variantInsufficientReason) break;
        updateFields.color_variants = updatedVariants;
      }

      if (Object.keys(updateFields).length === 0) {
        break;
      }

      updateFields.updated_at = new Date().toISOString();
      let casQuery = adminClient.from("products").update(updateFields).eq("id", productId);
      if (product.updated_at) {
        casQuery = casQuery.eq("updated_at", product.updated_at);
      } else {
        casQuery = casQuery.is("updated_at", null);
      }
      const { data: updatedRow } = await casQuery.select("id").maybeSingle();
      if (updatedRow) break;
    }

    if (variantInsufficientReason) {
      // Roll back the aggregate stock deduction since the requested variant/size was out of stock
      await adminClient.rpc("increment_stock", { p_id: productId, p_qty: totalQty });
      failedProducts.push({
        productId,
        requested: totalQty,
        reason: variantInsufficientReason,
      });
    }
  }

  return {
    success: failedProducts.length === 0,
    failedProducts,
  };
}

/**
 * Restores both aggregate product stock_count AND size/colour variant stock
 * when an order is cancelled or payment fails.
 */
export async function restoreInventory(
  adminClient: ReturnType<typeof getAdminSupabaseClient>,
  items: Array<OrderItem | InventoryDeductionTarget>
): Promise<void> {
  if (!items || items.length === 0) return;

  const productQtyMap = new Map<
    string,
    { totalQty: number; sizeQty: Record<string, number>; colorSizeQty: Array<{ color?: string; size: string; qty: number }> }
  >();

  for (const item of items) {
    const productId = item.product_id;
    const qty = Number(item.quantity);
    if (!productId || !Number.isFinite(qty) || qty <= 0) continue;
    const cleanQty = Math.floor(qty);
    const size = item.size ?? "Standard";
    const color = typeof item.color === "string" && item.color.trim() ? item.color.trim() : undefined;
    const entry = productQtyMap.get(productId) || { totalQty: 0, sizeQty: {}, colorSizeQty: [] };
    entry.totalQty += cleanQty;
    entry.sizeQty[size] = (entry.sizeQty[size] || 0) + cleanQty;
    entry.colorSizeQty.push({ color, size, qty: cleanQty });
    productQtyMap.set(productId, entry);
  }

  const sortedEntries = Array.from(productQtyMap.entries()).sort(([a], [b]) => a.localeCompare(b));
  for (const [productId, { totalQty, sizeQty, colorSizeQty }] of sortedEntries) {
    try {
      await adminClient.rpc("increment_stock", { p_id: productId, p_qty: totalQty });

      for (let attempt = 0; attempt < 4; attempt++) {
        const { data: product } = await adminClient
          .from("products")
          .select("id, specifications, color_variants, updated_at")
          .eq("id", productId)
          .maybeSingle();

        if (!product) break;
        const updateFields: Record<string, unknown> = {};

        const specs =
          product.specifications && typeof product.specifications === "object"
            ? { ...(product.specifications as Record<string, unknown>) }
            : null;
        const rawSizeInv = specs?.size_inventory;
        if (specs && rawSizeInv && typeof rawSizeInv === "object") {
          const newInv = { ...(rawSizeInv as Record<string, number>) };
          for (const [size, qty] of Object.entries(sizeQty)) {
            if (
              size !== "__proto__" &&
              size !== "constructor" &&
              size !== "prototype" &&
              Object.hasOwn(newInv, size)
            ) {
              newInv[size] = Math.max(0, Number(newInv[size] || 0) + qty);
            }
          }
          specs.size_inventory = newInv;
          updateFields.specifications = specs;
        }

        if (Array.isArray(product.color_variants) && product.color_variants.length > 0) {
          updateFields.color_variants = product.color_variants.map((rawVariant) => {
            const variant = { ...(rawVariant as Record<string, unknown>) };
            const vName = String(variant.name || "").trim().toLowerCase();
            const matching = colorSizeQty.filter((c) => c.color && c.color.toLowerCase() === vName);
            if (matching.length === 0) return variant;

            if (Array.isArray(variant.sizes) && variant.sizes.length > 0) {
              const nextSizes = (variant.sizes as Array<Record<string, unknown>>).map((szObj) => {
                const szName = String(szObj.size || "").trim().toLowerCase();
                const addForSize = matching
                  .filter((m) => m.size.trim().toLowerCase() === szName)
                  .reduce((sum, m) => sum + m.qty, 0);
                if (addForSize <= 0) return szObj;
                return { ...szObj, stock: Math.max(0, Number(szObj.stock || 0) + addForSize) };
              });
              variant.sizes = nextSizes;
              variant.stock = nextSizes.reduce((sum, s) => sum + Math.max(0, Number(s.stock || 0)), 0);
            } else if (typeof variant.stock === "number") {
              const addTotal = matching.reduce((sum, m) => sum + m.qty, 0);
              variant.stock = Math.max(0, variant.stock + addTotal);
            }
            return variant;
          });
        }

        if (Object.keys(updateFields).length === 0) break;

        updateFields.updated_at = new Date().toISOString();
        let casQuery = adminClient.from("products").update(updateFields).eq("id", productId);
        if (product.updated_at) {
          casQuery = casQuery.eq("updated_at", product.updated_at);
        } else {
          casQuery = casQuery.is("updated_at", null);
        }
        const { data: updatedRow } = await casQuery.select("id").maybeSingle();
        if (updatedRow) break;
      }
    } catch {
      // Best-effort restore per product
    }
  }
}

export { shouldRestoreInventoryOnCancel, type OrderInventoryState } from "@/lib/orderLifecycle";
