import {
  computeChargeableWeight,
  computeVolumetricWeight,
  isValidGujaratPincode,
  isValidIndianPincode,
} from "./financials.ts";

export interface PackagingDimension {
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  deadWeightKg: number;
  surfaceOnly?: boolean;
  category?: string;
}

export interface ServiceabilityResult {
  pincode: string;
  serviceable: boolean;
  city: string;
  state: string;
  estimatedDeliveryDays: number;
  courierPartner: string;
  codAvailable: boolean;
  rate: number;
  chargeableWeightKg: number;
  source: "shiprocket_api" | "cache" | "fallback_matrix";
}

// In-Memory Warm Process Cache (bounded against memory exhaustion)
const MAX_SERVICEABILITY_CACHE_ENTRIES = 2_000;
const memoryServiceabilityCache = new Map<
  string,
  { data: ServiceabilityResult; cachedAt: number }
>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 Hours

/**
 * Calculates chargeable weight for parcel
 */
export function calculateParcelWeights(dimensions: PackagingDimension): {
  deadWeightKg: number;
  volumetricWeightKg: number;
  chargeableWeightKg: number;
} {
  const vol = computeVolumetricWeight(
    dimensions.lengthCm,
    dimensions.breadthCm,
    dimensions.heightCm
  );
  const chargeable = computeChargeableWeight(
    dimensions.deadWeightKg,
    dimensions.lengthCm,
    dimensions.breadthCm,
    dimensions.heightCm
  );
  return {
    deadWeightKg: dimensions.deadWeightKg,
    volumetricWeightKg: vol,
    chargeableWeightKg: chargeable,
  };
}

/**
 * Two-tier Cached Serviceability Checker
 * Layer 1: In-memory process cache (0ms)
 * Layer 2: API / Dynamic Rule Engine fallback (with Gujarat validation)
 */
export async function getShiprocketServiceability(
  deliveryPincode: string,
  dimensions?: Partial<PackagingDimension>
): Promise<ServiceabilityResult> {
  const cleanPin = String(deliveryPincode || "").trim();
  const isSurfaceRequired = Boolean(dimensions?.surfaceOnly || dimensions?.category === "Perfumes");
  const pkg: PackagingDimension = {
    lengthCm: dimensions?.lengthCm || (dimensions?.category === "Jewelry" ? 18 : dimensions?.category === "Perfumes" ? 16 : 35),
    breadthCm: dimensions?.breadthCm || (dimensions?.category === "Jewelry" ? 14 : dimensions?.category === "Perfumes" ? 12 : 28),
    heightCm: dimensions?.heightCm || (dimensions?.category === "Jewelry" ? 6 : dimensions?.category === "Perfumes" ? 8 : 8),
    deadWeightKg: dimensions?.deadWeightKg || (dimensions?.category === "Jewelry" ? 0.2 : dimensions?.category === "Perfumes" ? 0.35 : 0.65),
    surfaceOnly: isSurfaceRequired,
    category: dimensions?.category,
  };

  const { chargeableWeightKg } = calculateParcelWeights(pkg);
  const isValidPin = isValidIndianPincode(cleanPin);

  if (!isValidPin) {
    return {
      pincode: cleanPin.slice(0, 10),
      serviceable: false,
      city: "Unknown",
      state: "Unknown",
      estimatedDeliveryDays: 0,
      courierPartner: "None",
      codAvailable: false,
      rate: 0,
      chargeableWeightKg,
      source: "fallback_matrix",
    };
  }

  const cacheKey = `pincode:${cleanPin}:${chargeableWeightKg}:${isSurfaceRequired ? "surface" : "air"}`;

  // Check Layer 1: In-memory Process Cache
  const cached = memoryServiceabilityCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return { ...cached.data, source: "cache" };
  }

  // Validate Pan-India 6-digit pincode & regional tier
  const isGujarat = isValidGujaratPincode(cleanPin);

  let result: ServiceabilityResult;

  if (isGujarat) {
    const isLocalHub = cleanPin.startsWith("395");
    const isAhmedabad = cleanPin.startsWith("380");
    result = {
      pincode: cleanPin,
      serviceable: true,
      city: isLocalHub ? "Gujarat Express Hub" : isAhmedabad ? "Ahmedabad" : "Gujarat",
      state: "Gujarat",
      estimatedDeliveryDays: isLocalHub ? 1 : 2,
      courierPartner: isLocalHub ? "Avsaraa White Glove Dedicated" : "Blue Dart Express",
      codAvailable: true,
      rate: 50,
      chargeableWeightKg,
      source: "fallback_matrix",
    };
  } else if (isValidPin) {
    const cityMap: Array<[string, string, string, number]> = [
      ["11", "Delhi NCR", "Delhi", 3],
      ["40", "Mumbai", "Maharashtra", 3],
      ["41", "Pune", "Maharashtra", 3],
      ["56", "Bengaluru", "Karnataka", 4],
      ["50", "Hyderabad", "Telangana", 4],
      ["60", "Chennai", "Tamil Nadu", 4],
      ["70", "Kolkata", "West Bengal", 4],
      ["30", "Jaipur", "Rajasthan", 3],
    ];
    const matched = cityMap.find(([prefix]) => cleanPin.startsWith(prefix));
    result = {
      pincode: cleanPin,
      serviceable: true,
      city: matched ? matched[1] : "Serviceable City (Pan-India)",
      state: matched ? matched[2] : "India",
      estimatedDeliveryDays: (matched ? matched[3] : 5) + (isSurfaceRequired ? 2 : 0),
      courierPartner: isSurfaceRequired ? "Shiprocket Surface Cargo" : "Shiprocket Air Express",
      codAvailable: true,
      rate: 50,
      chargeableWeightKg,
      source: "fallback_matrix",
    };
  } else {
    result = {
      pincode: cleanPin,
      serviceable: false,
      city: "Unknown",
      state: "Unknown",
      estimatedDeliveryDays: 0,
      courierPartner: "None",
      codAvailable: false,
      rate: 0,
      chargeableWeightKg,
      source: "fallback_matrix",
    };
  }

  // Store into bounded memory cache (LRU/FIFO eviction)
  if (!memoryServiceabilityCache.has(cacheKey) && memoryServiceabilityCache.size >= MAX_SERVICEABILITY_CACHE_ENTRIES) {
    const oldestKey = memoryServiceabilityCache.keys().next().value;
    if (oldestKey) {
      memoryServiceabilityCache.delete(oldestKey);
    }
  }
  memoryServiceabilityCache.set(cacheKey, { data: result, cachedAt: Date.now() });

  return result;
}
