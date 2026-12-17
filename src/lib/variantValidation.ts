export interface DbProductForCheckout {
  id: string;
  name: string;
  price: number | string;
  image_url?: string | null;
  stock_count?: number | null;
  publish_status?: string | null;
  pre_order?: boolean | null;
  pre_order_deposit_percent?: number | null;
  available_sizes?: string[] | null;
  color_variants?: Array<{
    name?: string;
    stock?: number;
    sizes?: Array<{ size?: string; stock?: number; price?: number }>;
  }> | null;
  specifications?: Record<string, unknown> | null;
}

export interface VariantValidationResult {
  valid: boolean;
  unitPrice: number;
  availableStock: number | null;
  isPreOrder?: boolean;
  error?: string;
}

function resolvePreOrderPrice(unitPrice: number, product: DbProductForCheckout): number {
  const pct = Number(product.pre_order_deposit_percent ?? 100);
  if (Number.isFinite(pct) && pct > 0 && pct < 100) {
    return Math.max(1, Math.round((unitPrice * pct) / 100));
  }
  return unitPrice;
}

/**
 * Validates publish status, variant/size availability, and canonical pricing
 * for a requested checkout item against the authoritative database product row.
 */
export function validateProductVariantForCheckout(
  product: DbProductForCheckout,
  requested: { color?: string; size?: string; quantity: number; isPreOrder?: boolean }
): VariantValidationResult {
  if (product.publish_status && product.publish_status !== "published") {
    return {
      valid: false,
      unitPrice: 0,
      availableStock: 0,
      error: `"${product.name}" is currently unavailable for purchase.`,
    };
  }

  let unitPrice = Number(product.price);
  const baseStockCount =
    product.stock_count == null ? null : Math.max(0, Number(product.stock_count));
  const allowsPreOrder = Boolean(product.pre_order);

  const reqColor = (requested.color || "").trim();
  const reqSize = (requested.size || "").trim();

  const variants = Array.isArray(product.color_variants) ? product.color_variants : [];
  if (variants.length > 0) {
    if (!reqColor) {
      return {
        valid: false,
        unitPrice: 0,
        availableStock: 0,
        error: `Please select a colour for "${product.name}".`,
      };
    }
    const matchedVariant = variants.find(
      (v) => String(v.name || "").trim().toLowerCase() === reqColor.toLowerCase()
    );
    if (!matchedVariant) {
      return {
        valid: false,
        unitPrice: 0,
        availableStock: 0,
        error:
          reqColor.toLowerCase() === "default"
            ? `Please select a colour for "${product.name}".`
            : `Colour "${reqColor}" is not available for "${product.name}".`,
      };
    }

    const variantSizes = Array.isArray(matchedVariant.sizes) ? matchedVariant.sizes : [];
    if (variantSizes.length > 0) {
      if (!reqSize) {
        return {
          valid: false,
          unitPrice: 0,
          availableStock: 0,
          error: `Please select a size for "${product.name}" (${matchedVariant.name}).`,
        };
      }
      const matchedSize = variantSizes.find(
        (s) => String(s.size || "").trim().toLowerCase() === reqSize.toLowerCase()
      );
      if (!matchedSize) {
        return {
          valid: false,
          unitPrice: 0,
          availableStock: 0,
          error: `Size "${reqSize}" is not available for "${product.name}" (${matchedVariant.name}).`,
        };
      }
      if (typeof matchedSize.price === "number" && matchedSize.price > 0) {
        unitPrice = matchedSize.price;
      }
      const sizeStock = Math.max(0, Number(matchedSize.stock ?? 0));
      if (sizeStock < requested.quantity) {
        if (allowsPreOrder) {
          return {
            valid: true,
            unitPrice: resolvePreOrderPrice(unitPrice, product),
            availableStock: sizeStock,
            isPreOrder: true,
          };
        }
        return {
          valid: false,
          unitPrice: 0,
          availableStock: sizeStock,
          error: `Insufficient stock for "${product.name}" (${matchedVariant.name} · ${matchedSize.size}). Only ${sizeStock} available.`,
        };
      }
      return { valid: true, unitPrice, availableStock: sizeStock };
    }

    if (typeof matchedVariant.stock === "number") {
      const colorStock = Math.max(0, matchedVariant.stock);
      if (colorStock < requested.quantity) {
        if (allowsPreOrder) {
          return {
            valid: true,
            unitPrice: resolvePreOrderPrice(unitPrice, product),
            availableStock: colorStock,
            isPreOrder: true,
          };
        }
        return {
          valid: false,
          unitPrice: 0,
          availableStock: colorStock,
          error: `Insufficient stock for "${product.name}" (${matchedVariant.name}). Only ${colorStock} available.`,
        };
      }
      return { valid: true, unitPrice, availableStock: colorStock };
    }
  }

  // Fallback to top-level size_inventory when no matching colour variant size list exists
  const rawSizeInv = product.specifications?.size_inventory;
  if (
    rawSizeInv &&
    typeof rawSizeInv === "object" &&
    reqSize &&
    Object.prototype.hasOwnProperty.call(rawSizeInv, reqSize)
  ) {
    const szStock = Math.max(0, Number((rawSizeInv as Record<string, unknown>)[reqSize] ?? 0));
    if (szStock < requested.quantity) {
      if (allowsPreOrder) {
        return {
          valid: true,
          unitPrice: resolvePreOrderPrice(unitPrice, product),
          availableStock: szStock,
          isPreOrder: true,
        };
      }
      return {
        valid: false,
        unitPrice: 0,
        availableStock: szStock,
        error: `Insufficient stock for "${product.name}" (Size ${reqSize}). Only ${szStock} available.`,
      };
    }
    return { valid: true, unitPrice, availableStock: szStock };
  }

  if (baseStockCount !== null && baseStockCount < requested.quantity) {
    if (allowsPreOrder) {
      return {
        valid: true,
        unitPrice: resolvePreOrderPrice(unitPrice, product),
        availableStock: baseStockCount,
        isPreOrder: true,
      };
    }
    return {
      valid: false,
      unitPrice: 0,
      availableStock: baseStockCount,
      error: `Insufficient stock for "${product.name}". Only ${baseStockCount} available.`,
    };
  }

  return { valid: true, unitPrice, availableStock: baseStockCount };
}
