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

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    image: product.image_url,
    description: product.description || "Handcrafted Indian sarees and festive wear from our artisan atelier.",
    brand: {
      "@type": "Brand",
      name: "AVSARAA",
    },
    offers: {
      "@type": "Offer",
      url: `${process.env.NEXT_PUBLIC_SITE_URL || "https://avsaraa.in"}/products/${product.id}`,
      priceCurrency: "INR",
      price: product.price,
      availability:
        (product.stock_count ?? 10) > 0
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
      seller: {
        "@type": "Organization",
        name: "AVSARAA",
      },
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <ProductDetailClient initialProduct={product} />
    </>
  );
}
