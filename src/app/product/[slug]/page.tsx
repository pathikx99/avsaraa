import { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { fetchProductById } from "@/lib/productDetailData";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import ProductDetailClient from "@/app/products/[id]/ProductDetailClient";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  // Match by id or slugified name
  const product = await fetchProductById(slug);

  if (!product) {
    notFound();
  }

  return {
    alternates: { canonical: `/products/${encodeURIComponent(product.id)}` },
    title: `${product.name} | AVSARAA · Wear The Moment`,
    description: product.description || "Handcrafted Indian luxury couture and sarees.",
    openGraph: {
      title: `${product.name} | AVSARAA`,
      description: product.description,
      images: [
        {
          url: product.image_url,
          width: 800,
          height: 1000,
          alt: product.name,
        },
      ],
    },
  };
}

export default async function ProductSlugPage({ params }: PageProps) {
  const { slug } = await params;
  const product = await fetchProductById(slug);

  if (!product) {
    notFound();
  }

  // Canonical redirect if accessed via non-canonical slug
  if (product.id === slug) {
    redirect(`/products/${product.id}`);
  }

  let ratingCount = 0;
  let ratingAvg = 0;
  let totalBought = Number(product.sales_count) || 0;
  try {
    const adminClient = getAdminSupabaseClient();
    const [reviewsRes, ordersRes] = await Promise.all([
      adminClient
        .from("product_reviews")
        .select("rating")
        .eq("product_id", product.id)
        .eq("status", "published"),
      adminClient
        .from("order_items")
        .select("quantity, orders!inner(order_status)")
        .eq("product_id", product.id)
        .neq("orders.order_status", "Pending")
        .neq("orders.order_status", "Cancelled"),
    ]);
    if (Array.isArray(reviewsRes.data) && reviewsRes.data.length > 0) {
      ratingCount = reviewsRes.data.length;
      const total = reviewsRes.data.reduce((acc, r) => acc + Number(r.rating || 5), 0);
      ratingAvg = Math.round((total / ratingCount) * 10) / 10;
    }
    if (Array.isArray(ordersRes.data) && ordersRes.data.length > 0) {
      const orderQty = ordersRes.data.reduce(
        (acc, item) => acc + Math.max(1, Number((item as { quantity?: number }).quantity) || 1),
        0
      );
      totalBought = Math.max(totalBought, orderQty);
    }
  } catch {
    // Non-blocking enrichment
  }

  product.rating_avg = ratingAvg;
  product.rating_count = ratingCount;
  product.total_bought = totalBought;

  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://avsaraa.in").replace(/\/+$/, "");
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    sku: product.sku || product.id,
    category: product.category,
    image: product.gallery_images?.length ? product.gallery_images : [product.image_url],
    description: product.description || "Handcrafted Indian sarees and festive wear from our artisan atelier.",
    brand: {
      "@type": "Brand",
      name: "AVSARAA",
    },
    ...(ratingCount > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: ratingAvg,
            reviewCount: ratingCount,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
    offers: {
      "@type": "Offer",
      url: `${siteUrl}/products/${encodeURIComponent(product.id)}`,
      priceCurrency: "INR",
      price: product.price,
      itemCondition: "https://schema.org/NewCondition",
      availability:
        (product.stock_count ?? 10) > 0
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
      seller: {
        "@type": "Organization",
        name: "AVSARAA",
      },
      hasMerchantReturnPolicy: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: "IN",
        returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
        merchantReturnDays: 7,
        returnMethod: "https://schema.org/ReturnByMail",
        returnFees: "https://schema.org/FreeReturn",
        refundType: "https://schema.org/ExchangeRefund",
      },
    },
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
      { "@type": "ListItem", position: 2, name: product.category || "Collection", item: `${siteUrl}/products?category=${encodeURIComponent(product.category || "")}` },
      { "@type": "ListItem", position: 3, name: product.name, item: `${siteUrl}/products/${encodeURIComponent(product.id)}` },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd).replace(/</g, "\\u003c") }}
      />
      <ProductDetailClient initialProduct={product} />
    </>
  );
}
