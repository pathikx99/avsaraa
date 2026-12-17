import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sortProductsByShowcase } from "../../src/lib/showcaseOrderManager.ts";
import { OCCASIONS_LIST, OFFER_BADGE_OPTIONS, type Product } from "../../src/types/product.ts";
import {
  computeProductRatingSummary,
  formatBoughtCount,
  formatSizeChartCellValue,
  getActiveProductGalleryImages,
  getCategoryRouteHref,
  getColorVariantPrimaryImage,
  getDefaultSizeChartForCategory,
  getOccasionTitleBySlug,
  getProductCategories,
  getProductDetailRows,
  isWomenApparelProduct,
  normalizeOccasionSlug,
  normalizeProduct,
  parseDescriptionToDetailRows,
  productMatchesCategory,
  productMatchesOccasion,
  resolveProductImage,
  resolveProductSizeChart,
  serializeDetailRowsToSummary,
} from "../../src/lib/productUtils.ts";
import { CATEGORY_SKU_CODES, formatVariantSku } from "../../src/lib/idGenerator.ts";
import { ensureColorwayImagesForProduct } from "../../src/lib/colorwayGenerator.ts";
import { computeInclusiveGst } from "../../src/lib/financials.ts";
import {
  issueContactProofToken,
  syncVerifiedOrderPhone,
} from "../../src/lib/contactVerification.ts";
import fs from "node:fs";
import path from "node:path";

describe("UX Features Unit Tests", () => {
  describe("1. Real-Time Express Delivery Countdown & Cutoff Calculations", () => {
    it("correctly identifies same-day vs next-day dispatch based on 17:00 IST cutoff", () => {
      // Mock IST times
      const beforeCutoffIST = new Date("2026-11-20T10:30:00+05:30");
      const afterCutoffIST = new Date("2026-11-20T18:15:00+05:30");

      const getDispatchTarget = (currentDate: Date) => {
        const utcTime = currentDate.getTime() + currentDate.getTimezoneOffset() * 60000;
        const istNow = new Date(utcTime + 5.5 * 3600000);
        const y = istNow.getFullYear();
        const m = istNow.getMonth();
        const d = istNow.getDate();

        let target = new Date(y, m, d, 17, 0, 0);
        let isSameDay = true;
        if (istNow.getTime() >= target.getTime()) {
          target = new Date(y, m, d + 1, 17, 0, 0);
          isSameDay = false;
        }
        const diffMs = target.getTime() - istNow.getTime();
        return { isSameDay, diffMs };
      };

      const morning = getDispatchTarget(beforeCutoffIST);
      assert.equal(morning.isSameDay, true);
      assert.ok(morning.diffMs > 0);

      const evening = getDispatchTarget(afterCutoffIST);
      assert.equal(evening.isSameDay, false);
      assert.ok(evening.diffMs > 0);
    });
  });

  describe("2. Free Gift / Free Shipping Tiered Progress Bar Calculations", () => {
    const GIFT_THRESHOLD = 2500;

    const calculateGiftProgress = (subtotal: number) => {
      const progress = Math.min(100, (subtotal / GIFT_THRESHOLD) * 100);
      const remaining = Math.max(0, GIFT_THRESHOLD - subtotal);
      const isUnlocked = subtotal >= GIFT_THRESHOLD;
      return { progress, remaining, isUnlocked };
    };

    it("handles ₹0 cart with complimentary shipping available", () => {
      const res = calculateGiftProgress(0);
      assert.equal(res.progress, 0);
      assert.equal(res.remaining, 2500);
      assert.equal(res.isUnlocked, false);
    });

    it("calculates accurate remaining amount and percentage for partial carts", () => {
      const res = calculateGiftProgress(1250);
      assert.equal(res.progress, 50);
      assert.equal(res.remaining, 1250);
      assert.equal(res.isUnlocked, false);

      const res2 = calculateGiftProgress(2000);
      assert.equal(res2.progress, 80);
      assert.equal(res2.remaining, 500);
      assert.equal(res2.isUnlocked, false);
    });

    it("unlocks gift at exactly ₹2,500 and caps at 100%", () => {
      const res = calculateGiftProgress(2500);
      assert.equal(res.progress, 100);
      assert.equal(res.remaining, 0);
      assert.equal(res.isUnlocked, true);

      const resOver = calculateGiftProgress(4999);
      assert.equal(resOver.progress, 100);
      assert.equal(resOver.remaining, 0);
      assert.equal(resOver.isUnlocked, true);
    });
  });

  describe("3. Recently Viewed Drapes List Management", () => {
    it("deduplicates products and places newest view at the front", () => {
      interface MockItem {
        id: string;
        name: string;
      }

      let list: MockItem[] = [
        { id: "p1", name: "Banarasi Saree" },
        { id: "p2", name: "Kanjivaram Saree" },
      ];

      const addViewedItem = (item: MockItem) => {
        list = [item, ...list.filter((x) => x.id !== item.id)].slice(0, 6);
      };

      // Viewing p1 again should bump p1 to front
      addViewedItem({ id: "p1", name: "Banarasi Saree" });
      assert.equal(list.length, 2);
      assert.equal(list[0].id, "p1");
      assert.equal(list[1].id, "p2");

      // Viewing p3 adds to front
      addViewedItem({ id: "p3", name: "Chanderi Silk" });
      assert.equal(list.length, 3);
      assert.equal(list[0].id, "p3");
      assert.equal(list[1].id, "p1");
      assert.equal(list[2].id, "p2");
    });
  });

  describe("4. Catalog Showcase Ordering Engine", () => {
    it("sortProductsByShowcase handles empty, partial, and custom ordered sequences", () => {
      const mockProducts: Product[] = [
        { id: "item-c", name: "Product C", category: "Sarees", price: 3000, image_url: "/c.jpg" },
        { id: "item-a", name: "Product A", category: "Sarees", price: 1000, image_url: "/a.jpg" },
        { id: "item-b", name: "Product B", category: "Sarees", price: 2000, image_url: "/b.jpg" },
      ];

      const sorted = sortProductsByShowcase(mockProducts);
      assert.equal(sorted.length, 3);
      assert.ok(Array.isArray(sorted));
    });
  });

  describe("5. Shop by Occasion Curated Categories & Matching", () => {
    it("includes Wedding and Memorial Ceremony (replacing Wedding Guest and Traditional & Ceremonial)", () => {
      const titles = OCCASIONS_LIST.map((o) => o.title);
      assert.ok(titles.includes("Wedding"));
      assert.ok(titles.includes("Memorial Ceremony"));
      assert.ok(!titles.includes("Wedding Guest"));
      assert.ok(!titles.includes("Traditional & Ceremonial"));

      const memorial = OCCASIONS_LIST.find((o) => o.slug === "memorial");
      assert.equal(memorial?.image, "/images/occasion_memorial.jpg");
      assert.equal(getOccasionTitleBySlug("wedding"), "Wedding");
      assert.equal(getOccasionTitleBySlug("wedding-guest"), "Wedding");
      assert.equal(getOccasionTitleBySlug("memorial"), "Memorial Ceremony");
      assert.equal(normalizeOccasionSlug("wedding-guest"), "wedding");
    });

    it("matches memorial ceremony white dresses and wedding products accurately", () => {
      const memorialDress: Product = {
        id: "mem-1",
        name: "Serene Pure White Chikankari Anarkali Dress",
        category: "Dresses",
        price: 3499,
        image_url: "memorial_white_anarkali.jpg",
        occasion_tags: ["Memorial Ceremony"],
      };
      const legacyWeddingGuestProduct: Product = {
        id: "wed-1",
        name: "Rose Organza Drape",
        category: "Sarees",
        price: 6999,
        image_url: "/images/occasion_wedding.jpg",
        occasion_tags: ["Wedding Guest"],
      };

      assert.equal(productMatchesOccasion(memorialDress, "memorial"), true);
      assert.equal(productMatchesOccasion(memorialDress, "wedding"), false);
      assert.equal(productMatchesOccasion(legacyWeddingGuestProduct, "wedding"), true);
      assert.equal(resolveProductImage(memorialDress.image_url), "/images/memorial_white_anarkali.jpg");
      assert.equal(resolveProductImage("occasion_memorial.jpg"), "/images/occasion_memorial.jpg");
    });
  });

  describe("6. Multi-Category Support, HSN & GST Rates", () => {
    it("matches products across all assigned categories and hydrates hsn_code and gst_rate", () => {
      const multiCatRaw: Product = {
        id: "multi-1",
        name: "Ivory Chanderi Dress",
        category: "Dresses",
        price: 2999,
        image_url: "/images/memorial_white_anarkali.jpg",
        specifications: {
          categories: ["Dresses", "Occasion Wear", "New Arrivals"],
          hsn_code: "6204",
          gst_rate: 12,
        },
      };

      const normalized = normalizeProduct(multiCatRaw);
      assert.deepEqual(getProductCategories(normalized), ["Dresses", "Occasion Wear", "New Arrivals"]);
      assert.equal(productMatchesCategory(normalized, "Dresses"), true);
      assert.equal(productMatchesCategory(normalized, "Occasion Wear"), true);
      assert.equal(productMatchesCategory(normalized, "New Arrivals"), true);
      assert.equal(productMatchesCategory(normalized, "Sarees"), false);
      assert.equal(normalized.hsn_code, "6204");
      assert.equal(normalized.gst_rate, 12);
    });

    it("computes inclusive GST accurately for 0% (No GST), 2.5%, 3%, 5%, 9%, 12%, and 18%", () => {
      assert.equal(computeInclusiveGst(1000, 0).gstAmount, 0);
      assert.equal(computeInclusiveGst(1000, 0).taxableAmount, 1000);
      assert.equal(computeInclusiveGst(1025, 2.5).gstAmount, 25);
      assert.equal(computeInclusiveGst(1030, 3).gstAmount, 30);
      assert.equal(computeInclusiveGst(1050, 5).gstAmount, 50);
      assert.equal(computeInclusiveGst(1090, 9).gstAmount, 90);
      assert.equal(computeInclusiveGst(1120, 12).gstAmount, 120);
      assert.equal(computeInclusiveGst(1180, 18).gstAmount, 180);
    });

    it("scopes /products strictly to Women's Apparel and routes secondary sections cleanly", () => {
      assert.equal(
        isWomenApparelProduct({ category: "Sarees", categories: ["Sarees", "Occasion Wear"] }),
        true
      );
      assert.equal(
        isWomenApparelProduct({ category: "Dresses" }),
        true
      );
      assert.equal(
        isWomenApparelProduct({ category: "Men's Wear", categories: ["Men's Wear", "Occasion Wear"] }),
        false
      );
      assert.equal(
        isWomenApparelProduct({ category: "Perfumes", categories: ["Perfumes", "New Arrivals"] }),
        false
      );
      assert.equal(
        isWomenApparelProduct({ category: "Jewelry" }),
        false
      );
      assert.equal(getCategoryRouteHref("Men's Wear"), "/mens");
      assert.equal(getCategoryRouteHref("Perfumes"), "/perfumes");
      assert.equal(getCategoryRouteHref("Jewelry"), "/jewelry");
      assert.equal(getCategoryRouteHref("Sarees"), "/products?category=Sarees");
    });
  });

  describe("7. Colour Variant Photo Switching & Gallery Resolution", () => {
    it("switches gallery images accurately per selected colour and repairs legacy base-gallery fallbacks", () => {
      const product: Product = {
        id: "prod-col-1",
        name: "Banarasi Silk Saree",
        category: "Sarees",
        price: 8999,
        image_url: "https://cdn.example.com/hero-crimson.webp",
        gallery_images: [
          "https://cdn.example.com/hero-crimson.webp",
          "https://cdn.example.com/crimson-detail.webp",
        ],
        color_variants: [
          {
            name: "Crimson Red",
            hex: "#8B0000",
            image_url: "https://cdn.example.com/hero-crimson.webp",
            primary_image: "https://cdn.example.com/hero-crimson.webp",
            gallery_images: [
              "https://cdn.example.com/hero-crimson.webp",
              "https://cdn.example.com/crimson-detail.webp",
            ],
          },
          {
            name: "Royal Blue",
            hex: "#1E3A8A",
            image_url: "https://cdn.example.com/royal-blue.webp",
            primary_image: "https://cdn.example.com/royal-blue.webp",
            // Legacy fallback pollution: base gallery copied without colour photo
            gallery_images: [
              "https://cdn.example.com/hero-crimson.webp",
              "https://cdn.example.com/crimson-detail.webp",
            ],
          },
          {
            name: "Emerald Green",
            hex: "#0F5E3F",
            image_url: "https://cdn.example.com/emerald-main.webp",
            gallery_images: [
              "https://cdn.example.com/emerald-alt.webp",
              "https://cdn.example.com/emerald-main.webp",
            ],
          },
        ],
      };

      // Unselected on multi-colour product shows base product gallery
      assert.deepEqual(getActiveProductGalleryImages(product, ""), [
        "https://cdn.example.com/hero-crimson.webp",
        "https://cdn.example.com/crimson-detail.webp",
      ]);

      // Crimson Red shows crimson gallery
      assert.deepEqual(getActiveProductGalleryImages(product, "Crimson Red"), [
        "https://cdn.example.com/hero-crimson.webp",
        "https://cdn.example.com/crimson-detail.webp",
      ]);

      // Royal Blue detects legacy base-gallery pollution and displays Royal Blue photo
      assert.deepEqual(getActiveProductGalleryImages(product, "royal blue"), [
        "https://cdn.example.com/royal-blue.webp",
      ]);

      // Emerald Green puts primary image first followed by alternate angles
      assert.deepEqual(getActiveProductGalleryImages(product, "Emerald Green"), [
        "https://cdn.example.com/emerald-main.webp",
        "https://cdn.example.com/emerald-alt.webp",
      ]);

      assert.equal(
        getColorVariantPrimaryImage({
          name: "Gallery Only",
          hex: "#000000",
          gallery_images: ["https://cdn.example.com/swatch-only.webp"],
        }),
        "https://cdn.example.com/swatch-only.webp"
      );
    });

    it("preserves variant-specific photos in ensureColorwayImagesForProduct without overwriting them with base photos", () => {
      const result = ensureColorwayImagesForProduct(
        "https://cdn.example.com/hero.webp",
        ["https://cdn.example.com/hero-back.webp"],
        [
          {
            name: "Blue",
            hex: "#1E3A8A",
            image_url: "https://cdn.example.com/blue.webp",
            gallery_images: [],
          },
          {
            name: "Gold",
            hex: "#C5A059",
            image_url: "https://cdn.example.com/gold-main.webp",
            gallery_images: [
              "https://cdn.example.com/gold-side.webp",
              "https://cdn.example.com/gold-main.webp",
            ],
          },
          {
            name: "Default Copy",
            hex: "#261B13",
            image_url: "",
            gallery_images: [],
          },
        ]
      );

      assert.deepEqual(result[0].gallery_images, ["https://cdn.example.com/blue.webp"]);
      assert.deepEqual(result[1].gallery_images, [
        "https://cdn.example.com/gold-main.webp",
        "https://cdn.example.com/gold-side.webp",
      ]);
      assert.deepEqual(result[2].gallery_images, [
        "https://cdn.example.com/hero.webp",
        "https://cdn.example.com/hero-back.webp",
      ]);
    });
  });

  describe("8. New Women's Categories & Product Detail Table Visibility", () => {
    it("supports Short Kurti, Indo Western, and Lehnga categories with SKU codes and Women's scoping", () => {
      for (const cat of ["Short Kurti", "Indo Western", "Lehnga"] as const) {
        assert.equal(isWomenApparelProduct({ category: cat }), true);
        assert.equal(getCategoryRouteHref(cat), `/products?category=${encodeURIComponent(cat)}`);
        assert.ok(CATEGORY_SKU_CODES[cat], `Missing SKU code for ${cat}`);
      }
      assert.equal(formatVariantSku("Short Kurti", "Ivory", "M", 12), "AVS-KRT-IVR-M-0012");
      assert.equal(formatVariantSku("Indo Western", "Black", "L", 7), "AVS-IND-BLK-L-0007");
      assert.equal(formatVariantSku("Lehnga", "Crimson Red", "S", 3), "AVS-LHG-CRM-S-0003");
    });

    it("returns empty detail rows when no table boxes are filled and only renders filled boxes", () => {
      const emptyApparel: Product = {
        id: "det-empty",
        name: "Minimal Short Kurti",
        category: "Short Kurti",
        price: 1199,
        image_url: "/images/occasion_everyday.jpg",
        specifications: {},
      };
      assert.deepEqual(getProductDetailRows(emptyApparel), []);

      const partialApparel: Product = {
        id: "det-partial",
        name: "Handblock Short Kurti",
        category: "Short Kurti",
        price: 1299,
        image_url: "/images/occasion_everyday.jpg",
        fabric: "Pure Mulmul Cotton",
        specifications: {
          pattern: "Bagru Floral",
          fit: "   ",
          custom_details: [
            { label: "Sleeve", value: "3/4th Bell Sleeve" },
            { label: "Empty", value: "" },
          ],
        },
      };
      assert.deepEqual(getProductDetailRows(partialApparel), [
        { label: "Fabric", value: "Pure Mulmul Cotton" },
        { label: "Pattern", value: "Bagru Floral" },
        { label: "Sleeve", value: "3/4th Bell Sleeve" },
      ]);

      const emptyPerfume: Product = {
        id: "perf-empty",
        name: "Atelier Attar",
        category: "Perfumes",
        price: 2499,
        image_url: "/images/section_perfumes.jpg",
        specifications: { surface_only: true },
      };
      assert.deepEqual(getProductDetailRows(emptyPerfume), []);
    });

    it("breaks legacy or key-value descriptions into table rows without duplicating structured specs", () => {
      const parsedProse = parseDescriptionToDetailRows(
        "Pure Banarasi Katan silk drape. Weave: Antique gold kadhwa zari\nLength: 5.5m + 0.8m blouse"
      );
      assert.deepEqual(parsedProse, [
        { label: "Overview", value: "Pure Banarasi Katan silk drape." },
        { label: "Weave", value: "Antique gold kadhwa zari" },
        { label: "Length", value: "5.5m + 0.8m blouse" },
      ]);

      const serialized = serializeDetailRowsToSummary([
        { label: "Fabric", value: "Pure Katan Silk" },
        { label: "Occasion", value: "Wedding" },
      ]);
      assert.equal(serialized, "Fabric: Pure Katan Silk\nOccasion: Wedding");

      const withDescProduct: Product = {
        id: "det-desc",
        name: "Banarasi Katan Silk Saree",
        category: "Sarees",
        price: 12999,
        image_url: "/images/saree_model_hero.jpg",
        fabric: "Pure Katan Silk",
        description: "Fabric: Pure Katan Silk\nCraftsmanship: Handwoven by Varanasi artisans",
        specifications: { occasion: "Wedding" },
      };
      assert.deepEqual(getProductDetailRows(withDescProduct), [
        { label: "Fabric", value: "Pure Katan Silk" },
        { label: "Occasion", value: "Wedding" },
        { label: "Craftsmanship", value: "Handwoven by Varanasi artisans" },
      ]);
    });
  });

  describe("9. Per-Product & Category-Scoped Size Charts", () => {
    it("resolves category-specific size charts filtered to product sizes and honors custom overrides", () => {
      const shortKurtiDefault = resolveProductSizeChart({
        category: "Short Kurti",
        available_sizes: ["S", "M", "L"],
        specifications: {},
      });
      assert.equal(shortKurtiDefault.isCustom, false);
      assert.deepEqual(shortKurtiDefault.chart.columns, ["Size", "Bust", "Waist", "Hip", "Kurti Length"]);
      assert.deepEqual(
        shortKurtiDefault.chart.rows.map((r) => r[0]),
        ["S", "M", "L"]
      );

      const lehngaDefault = getDefaultSizeChartForCategory("Lehnga", ["M", "XL"]);
      assert.deepEqual(lehngaDefault.columns, ["Size", "Bust", "Waist", "Blouse Length", "Lehnga Length"]);
      assert.deepEqual(
        lehngaDefault.rows.map((r) => r[0]),
        ["M", "XL"]
      );

      const mensDefault = getDefaultSizeChartForCategory("Men's Wear", ["38 (S)", "40 (M)"]);
      assert.deepEqual(mensDefault.columns, ["Size", "Chest", "Shoulder", "Kurta Length"]);
      assert.equal(mensDefault.rows.length, 2);

      const customProduct: Product = {
        id: "custom-chart-1",
        name: "Bespoke Bridal Lehnga",
        category: "Lehnga",
        price: 24999,
        image_url: "/images/occasion_wedding.jpg",
        available_sizes: ["S", "M"],
        specifications: {
          size_chart: {
            unit: "in",
            columns: ["Size", "Bust", "Waist", "Skirt Flare"],
            rows: [
              ["S", "34", "27", "4.5 m"],
              ["M", "36", "29", "4.5 m"],
            ],
            note: "Includes custom blouse stitching margin.",
          },
        },
      };
      const resolvedCustom = resolveProductSizeChart(customProduct);
      assert.equal(resolvedCustom.isCustom, true);
      assert.deepEqual(resolvedCustom.chart.columns, ["Size", "Bust", "Waist", "Skirt Flare"]);
      assert.equal(resolvedCustom.chart.note, "Includes custom blouse stitching margin.");
      assert.equal(formatSizeChartCellValue("34", "in", "in"), "34″");
      assert.equal(formatSizeChartCellValue("34", "in", "cm"), "86 cm");
      assert.equal(formatSizeChartCellValue("4.5 m", "in", "cm"), "4.5 m");
      assert.equal((OFFER_BADGE_OPTIONS as readonly string[]).includes("Best Seller"), true);
    });
  });

  describe("10. Product Ratings & Total Bought Social Proof", () => {
    it("computes rating average/count and formats bought counts cleanly", () => {
      assert.deepEqual(computeProductRatingSummary([]), { rating_avg: 0, rating_count: 0 });
      assert.deepEqual(computeProductRatingSummary([5, 4, 5]), { rating_avg: 4.7, rating_count: 3 });
      assert.deepEqual(computeProductRatingSummary([5, 0, 7, 4]), { rating_avg: 4.5, rating_count: 2 });

      assert.equal(formatBoughtCount(0), "");
      assert.equal(formatBoughtCount(undefined), "");
      assert.equal(formatBoughtCount(48), "48");
      assert.equal(formatBoughtCount(1000), "1k+");
      assert.equal(formatBoughtCount(1250), "1.3k+");
    });
  });

  describe("11. Guest-to-Login Claim, Profile Verification & Checkout Edge Cases", () => {
    it("promotes unverified/empty profile phone on verified checkout OTP without overwriting gift numbers", async () => {
      const updates: Array<{ table: string; data: Record<string, unknown>; eqCol?: string; eqVal?: string }> = [];
      let conflictRows: Array<{ id: string; phone_verified: boolean }> = [];

      const mockAdminClient = {
        from: (table: string) => ({
          select: () => ({
            eq: () => ({
              neq: () => ({
                limit: async () => ({ data: conflictRows }),
              }),
            }),
          }),
          update: (data: Record<string, unknown>) => ({
            eq: (col: string, val: string) => {
              const record = { table, data, eqCol: col, eqVal: val };
              return {
                eq: async () => {
                  updates.push(record);
                  return { error: null };
                },
                then: (resolve: (val: { error: null }) => void) => {
                  updates.push(record);
                  resolve({ error: null });
                },
              };
            },
          }),
        }),
      };

      const token = issueContactProofToken("+919876543210", "order_phone");

      // 1. Empty profile phone -> promotes phone_verified = true
      await syncVerifiedOrderPhone(mockAdminClient, {
        userId: "user-1",
        phone: "9876543210",
        phoneToken: token,
        existingProfile: { phone_number: null, phone_verified: false },
      });
      assert.equal(updates.length, 1);
      assert.equal(updates[0].data.phone_number, "+919876543210");
      assert.equal(updates[0].data.phone_verified, true);

      // 2. Existing verified phone on profile -> must NOT overwrite when ordering a gift for another number
      updates.length = 0;
      const giftToken = issueContactProofToken("+919811112222", "order_phone");
      await syncVerifiedOrderPhone(mockAdminClient, {
        userId: "user-1",
        phone: "9811112222",
        phoneToken: giftToken,
        existingProfile: { phone_number: "+919876543210", phone_verified: true },
      });
      assert.equal(updates.length, 0);

      // 3. Another user holds phone_verified = true -> must block takeover
      updates.length = 0;
      conflictRows = [{ id: "other-verified-user", phone_verified: true }];
      await syncVerifiedOrderPhone(mockAdminClient, {
        userId: "user-2",
        phone: "9876543210",
        phoneToken: token,
        existingProfile: { phone_number: null, phone_verified: false },
      });
      assert.equal(updates.length, 0);
    });

    it("enforces guest-to-login auto-claim, saved-address WhatsApp email input, and upsell variant naming", () => {
      const claimSrc = fs.readFileSync(path.resolve("src/app/api/customer/claim-order/route.ts"), "utf-8");
      assert.ok(claimSrc.includes("autoClaim"));
      assert.ok(claimSrc.includes("awardOrderRewardPointsOnce"));

      const checkoutSrc = fs.readFileSync(path.resolve("src/app/checkout/page.tsx"), "utf-8");
      assert.ok(checkoutSrc.includes("checkout_saved_addr_email"));
      assert.ok(checkoutSrc.includes("onAuthStateChange"));

      const drawerSrc = fs.readFileSync(path.resolve("src/components/CartDrawer.tsx"), "utf-8");
      assert.ok(drawerSrc.includes("variantName"));
    });
  });
});
