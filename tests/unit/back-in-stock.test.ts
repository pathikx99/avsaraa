import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBackInStockEmailHtml,
  buildSyntheticWhatsAppEmail,
  dispatchBackInStockAlerts,
  isSubscribedVariantInStock,
  isSyntheticWhatsAppEmail,
} from "../../src/lib/backInStockNotifier.ts";
import { sendWhatsAppRestockAlert } from "../../src/lib/whatsappService.ts";

describe("Back-in-Stock Email & WhatsApp Alert Tests", () => {
  it("correctly evaluates variant, size, and product-level restock availability", () => {
    const product = {
      id: "prod-1",
      name: "White Chikankari Anarkali",
      stock_count: 10,
      publish_status: "published",
      color_variants: [
        {
          name: "Pure White",
          hex: "#FAF9F6",
          stock: 5,
          sizes: [
            { size: "S", stock: 0 },
            { size: "M", stock: 5 },
          ],
        },
        {
          name: "Ivory",
          hex: "#F5F1E6",
          stock: 0,
          sizes: [{ size: "M", stock: 0 }],
        },
      ],
    };

    assert.equal(isSubscribedVariantInStock(product, "Pure White", "M"), true);
    assert.equal(isSubscribedVariantInStock(product, "Pure White", "S"), false);
    assert.equal(isSubscribedVariantInStock(product, "Ivory", "M"), false);
    assert.equal(isSubscribedVariantInStock({ ...product, publish_status: "draft" }, "Pure White", "M"), false);
  });

  it("handles synthetic WhatsApp-only email markers and HTML-escapes restock emails", () => {
    const synthetic = buildSyntheticWhatsAppEmail("+919876543210");
    assert.equal(isSyntheticWhatsAppEmail(synthetic), true);
    assert.equal(isSyntheticWhatsAppEmail("patron@example.com"), false);

    const html = buildBackInStockEmailHtml({
      productName: 'White Dress <script>alert("xss")</script>',
      price: 3499,
      variantLabel: "Pure White · M",
      productUrl: "https://avsaraa.in/products/prod-1",
    });
    assert.ok(html.includes("&lt;script&gt;"));
    assert.ok(!html.includes("<script>"));
    assert.ok(html.includes("₹3,499"));
    assert.ok(html.includes("Pure White · M"));
  });

  it("dispatches Email and/or WhatsApp alerts only for restocked variants and marks them Notified", async () => {
    const pendingRows = [
      {
        id: "sub-email-only",
        product_id: "prod-1",
        email: "emailonly@example.com",
        phone_number: null,
        variant_name: "Pure White",
        size: "M",
        notified: false,
      },
      {
        id: "sub-wa-only",
        product_id: "prod-1",
        email: buildSyntheticWhatsAppEmail("+919876543210"),
        phone_number: "+919876543210",
        variant_name: "Pure White",
        size: "M",
        notified: false,
      },
      {
        id: "sub-both",
        product_id: "prod-1",
        email: "both@example.com",
        phone_number: "+919811122233",
        variant_name: "Pure White",
        size: "M",
        notified: false,
      },
      {
        id: "sub-still-oos",
        product_id: "prod-1",
        email: "waiting@example.com",
        phone_number: "+919800000000",
        variant_name: "Pure White",
        size: "S",
        notified: false,
      },
    ];

    const updatedIds: Array<{ id: string; payload: Record<string, unknown> }> = [];
    const selectChain: Record<string, unknown> = {
      eq: () => selectChain,
      limit: () => selectChain,
      then: (resolve: (val: unknown) => void) => resolve({ data: pendingRows, error: null }),
    };
    const mockAdminClient = {
      from: () => ({
        select: () => selectChain,
        update: (payload: Record<string, unknown>) => ({
          eq: async (_col: string, id: string) => {
            updatedIds.push({ id, payload });
            return { error: null };
          },
        }),
      }),
    };

    const emailsSent: string[] = [];
    const whatsappSent: string[] = [];

    const summary = await dispatchBackInStockAlerts(
      mockAdminClient,
      {
        id: "prod-1",
        name: "Serene Pure White Chikankari Anarkali Dress",
        price: 3499,
        stock_count: 5,
        publish_status: "published",
        color_variants: [
          {
            name: "Pure White",
            hex: "#FAF9F6",
            stock: 5,
            sizes: [
              { size: "S", stock: 0 },
              { size: "M", stock: 5 },
            ],
          },
        ],
      },
      {
        sendEmailFn: async (opts) => {
          emailsSent.push(Array.isArray(opts.to) ? opts.to[0] : opts.to);
          return { success: true, simulated: true };
        },
        sendWhatsAppFn: async (opts) => {
          whatsappSent.push(opts.to);
          return { success: true, simulated: true };
        },
      }
    );

    assert.equal(summary.checked, 4);
    assert.equal(summary.notifiedCount, 3);
    assert.equal(summary.emailSentCount, 2);
    assert.equal(summary.whatsappSentCount, 2);
    assert.deepEqual(emailsSent, ["emailonly@example.com", "both@example.com"]);
    assert.deepEqual(whatsappSent, ["+919876543210", "+919811122233"]);
    assert.deepEqual(
      updatedIds.map((u) => u.id),
      ["sub-email-only", "sub-wa-only", "sub-both"]
    );
    assert.equal(updatedIds[0].payload.notified, true);
    assert.equal(updatedIds[0].payload.status, "Notified");
  });

  it("sends WhatsApp restock alert in simulation mode and rejects business sender number", async () => {
    const ok = await sendWhatsAppRestockAlert({
      to: "9876543210",
      productName: "White Chikankari Dress",
      variantLabel: "Pure White · M",
      priceText: "₹3,499",
    });
    assert.equal(ok.success, true);

    const blocked = await sendWhatsAppRestockAlert({
      to: "9429243344",
      productName: "White Chikankari Dress",
    });
    assert.equal(blocked.success, false);
  });
});
