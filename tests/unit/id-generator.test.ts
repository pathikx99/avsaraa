import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatOrderNumber,
  formatProductSku,
  formatInvoiceNumber,
  extractTrailingSequence,
  generateSequentialOrderNumber,
  generateSequentialProductSkus,
  formatColorSkuCode,
  formatSizeSkuCode,
  formatVariantSku,
  populateVariantSkus,
} from "../../src/lib/idGenerator.ts";

describe("Systematic, Sequential & Chronological ID Generator Tests", () => {
  const fixedDate = new Date("2026-11-27T10:30:00+05:30");

  it("Formats order numbers sequentially with IST YYYYMMDD date and 5-digit 00001 padding", () => {
    assert.equal(formatOrderNumber(1, fixedDate), "AVS-20261127-00001");
    assert.equal(formatOrderNumber(42, fixedDate), "AVS-20261127-00042");
    assert.equal(formatOrderNumber(12345, fixedDate), "AVS-20261127-12345");
    assert.equal(formatOrderNumber(100005, fixedDate), "AVS-20261127-100005");
  });

  it("Formats product SKUs systematically with category code, YYMM, and sequential index", () => {
    assert.equal(formatProductSku("Sarees", 1, fixedDate), "AVS-SAR-2611-0001");
    assert.equal(formatProductSku("Dresses", 2, fixedDate), "AVS-DRS-2611-0002");
    assert.equal(formatProductSku("Co-ords", 3, fixedDate), "AVS-CRD-2611-0003");
    assert.equal(formatProductSku("Men's Wear", 4, fixedDate), "AVS-MEN-2611-0004");
    assert.equal(formatProductSku("Perfumes", 5, fixedDate), "AVS-PRF-2611-0005");
    assert.equal(formatProductSku("Jewelry", 6, fixedDate), "AVS-JWL-2611-0006");
    assert.equal(formatProductSku("New Arrivals", 7, fixedDate), "AVS-NEW-2611-0007");
    assert.equal(formatProductSku("Occasion Wear", 8, fixedDate), "AVS-OCC-2611-0008");
  });

  it("Derives sequential tax invoice numbers cleanly from sequential order numbers", () => {
    assert.equal(formatInvoiceNumber("AVS-20261127-00001", "2026-11-27T05:00:00Z"), "INV-2026-00001");
    assert.equal(formatInvoiceNumber("AVS-20261127-00128", "2026-11-27T05:00:00Z"), "INV-2026-00128");
  });

  it("Extracts trailing numeric sequences cleanly", () => {
    assert.equal(extractTrailingSequence("AVS-20261127-00001"), 1);
    assert.equal(extractTrailingSequence("AVS-SAR-2611-0042"), 42);
    assert.equal(extractTrailingSequence("INVALID"), 0);
  });

  it("Generates sequential order number starting at 00001 when DB table is empty", async () => {
    const mockClient = {
      from: () => ({
        select: () => ({
          order: () => ({
            limit: async () => ({ data: [], count: 0, error: null }),
          }),
        }),
      }),
    };
    const next = await generateSequentialOrderNumber(mockClient, fixedDate);
    assert.equal(next, "AVS-20261127-00001");
  });

  it("Advances sequential order number past highest existing order sequence", async () => {
    const mockClient = {
      from: () => ({
        select: () => ({
          order: () => ({
            limit: async () => ({
              data: [{ order_number: "AVS-20261126-00007" }, { order_number: "AVS-20261125-00002" }],
              count: 4,
              error: null,
            }),
          }),
        }),
      }),
    };
    const next = await generateSequentialOrderNumber(mockClient, fixedDate);
    assert.equal(next, "AVS-20261127-00008");
  });

  it("Generates consecutive sequential SKUs across bulk product imports while respecting explicit overrides", async () => {
    const mockClient = {
      from: () => ({
        select: () => ({
          order: () => ({
            limit: async () => ({
              data: [{ specifications: { sku: "AVS-SAR-2611-0002" } }],
              count: 2,
              error: null,
            }),
          }),
        }),
      }),
    };

    const skus = await generateSequentialProductSkus(
      mockClient,
      [
        { category: "Sarees" },
        { category: "Dresses", explicitSku: "CUSTOM-DRS-99" },
        { category: "Men's Wear" },
      ],
      fixedDate
    );

    assert.deepEqual(skus, [
      "AVS-SAR-2611-0003",
      "CUSTOM-DRS-99",
      "AVS-MEN-2611-0004",
    ]);
  });

  it("Formats variant SKUs as AVS-<CAT3>-<COL3>-<SIZE>-0001 and populates per-colour-size SKUs", () => {
    assert.equal(formatColorSkuCode("Pure White"), "WHT");
    assert.equal(formatColorSkuCode("Crimson Red"), "CRM");
    assert.equal(formatColorSkuCode("Peacock Teal", "PKT"), "PKT");
    assert.equal(formatSizeSkuCode("Free Size"), "FS");
    assert.equal(formatSizeSkuCode("38 (S)"), "38");
    assert.equal(formatSizeSkuCode("50 ml"), "50ML");
    assert.equal(formatSizeSkuCode("2.4"), "24");
    assert.equal(formatVariantSku("Dresses", "Pure White", "M", 1), "AVS-DRS-WHT-M-0001");
    assert.equal(formatVariantSku("Sarees", "Crimson Red", "Free Size", 12), "AVS-SAR-CRM-FS-0012");
    assert.equal(formatVariantSku("Perfumes", "Antique Gold", "50 ml", 3), "AVS-PRF-GLD-50ML-0003");
    assert.equal(formatVariantSku("Jewelry", "Antique Gold", "2.4", 4), "AVS-JWL-GLD-24-0004");

    const { colorVariants, primarySku } = populateVariantSkus(
      "Dresses",
      [
        {
          name: "Pure White",
          hex: "#FAF9F6",
          sizes: [
            { size: "S", stock: 5 },
            { size: "M", stock: 10 },
          ],
        },
        {
          name: "Midnight Black",
          hex: "#1C1917",
          sizes: [{ size: "M", stock: 7 }],
        },
      ],
      4
    );

    assert.equal(primarySku, "AVS-DRS-WHT-S-0004");
    assert.equal(colorVariants[0].code, "WHT");
    assert.equal(colorVariants[0].sizes?.[0].sku, "AVS-DRS-WHT-S-0004");
    assert.equal(colorVariants[0].sizes?.[1].sku, "AVS-DRS-WHT-M-0004");
    assert.equal(colorVariants[1].code, "BLK");
    assert.equal(colorVariants[1].sizes?.[0].sku, "AVS-DRS-BLK-M-0004");
  });

  it("Supports distinct sizes, stock counts, and explicit/colour-level SKUs per colour variant", () => {
    const { colorVariants, primarySku } = populateVariantSkus(
      "Dresses",
      [
        {
          name: "Crimson Red",
          hex: "#8B0000",
          sizes: [
            { size: "S", stock: 4, sku: "CUSTOM-RED-S" },
            { size: "M", stock: 9 },
          ],
        },
        {
          name: "Emerald Green",
          hex: "#0F5E3F",
          sizes: [{ size: "XL", stock: 12 }],
        },
        {
          name: "Ivory",
          hex: "#F5F1E6",
          stock: 6,
          sku: "CUSTOM-IVR-FS",
          sizes: [],
        },
      ],
      9
    );

    assert.equal(primarySku, "CUSTOM-RED-S");
    assert.equal(colorVariants[0].sizes?.length, 2);
    assert.equal(colorVariants[0].sizes?.[0].sku, "CUSTOM-RED-S");
    assert.equal(colorVariants[0].sizes?.[1].sku, "AVS-DRS-CRM-M-0009");
    assert.equal(colorVariants[1].sizes?.length, 1);
    assert.equal(colorVariants[1].sizes?.[0].size, "XL");
    assert.equal(colorVariants[1].sizes?.[0].sku, "AVS-DRS-EMR-XL-0009");
    assert.equal(colorVariants[2].sizes?.length, 0);
    assert.equal(colorVariants[2].stock, 6);
    assert.equal(colorVariants[2].sku, "CUSTOM-IVR-FS");
  });
});
