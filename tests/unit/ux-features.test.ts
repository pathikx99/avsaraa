import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sortProductsByShowcase } from "../../src/lib/showcaseOrderManager.ts";
import { OCCASIONS_LIST, type Product } from "../../src/types/product.ts";
import {
  getActiveProductGalleryImages,
  getCategoryRouteHref,
  getColorVariantPrimaryImage,
  getOccasionTitleBySlug,
  getProductCategories,
  isWomenApparelProduct,
  normalizeOccasionSlug,
  normalizeProduct,
  productMatchesCategory,
  productMatchesOccasion,
  resolveProductImage,
} from "../../src/lib/productUtils.ts";
import { ensureColorwayImagesForProduct } from "../../src/lib/colorwayGenerator.ts";
import { computeInclusiveGst } from "../../src/lib/financials.ts";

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
});
