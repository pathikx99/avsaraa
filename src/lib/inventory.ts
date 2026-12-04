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
    // Atomic stock deduction with row-level locking via PostgreSQL RPC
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

    // Size-level & colour-variant inventory adjustment (best-effort after successful atomic stock deduct)
    const { data: product } = await adminClient
      .from("products")
      .select("id, specifications, color_variants")
      .eq("id", productId)
      .maybeSingle();

    if (!product) {
      continue;
    }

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
          newInv[size] = Math.max(0, Number(newInv[size] || 0) - qty);
        }
      }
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

        if (Array.isArray(variant.sizes)) {
          const nextSizes = (variant.sizes as Array<Record<string, unknown>>).map((szObj) => {
            const szName = String(szObj.size || "").trim().toLowerCase();
            const deductForSize = matchingOrders
              .filter((m) => m.size.trim().toLowerCase() === szName)
              .reduce((sum, m) => sum + m.qty, 0);
            if (deductForSize <= 0) return szObj;
            return {
              ...szObj,
              stock: Math.max(0, Number(szObj.stock || 0) - deductForSize),
            };
          });
          variant.sizes = nextSizes;
          variant.stock = nextSizes.reduce((sum, s) => sum + Math.max(0, Number(s.stock || 0)), 0);
        } else if (typeof variant.stock === "number") {
          const deductTotal = matchingOrders.reduce((sum, m) => sum + m.qty, 0);
          variant.stock = Math.max(0, variant.stock - deductTotal);
        }
        return variant;
      });
      updateFields.color_variants = updatedVariants;
    }

    if (Object.keys(updateFields).length > 0) {
      await adminClient
        .from("products")
        .update(updateFields)
        .eq("id", productId);
    }
  }

  return {
    success: failedProducts.length === 0,
    failedProducts,
  };
}

export { shouldRestoreInventoryOnCancel, type OrderInventoryState } from "@/lib/orderLifecycle";
