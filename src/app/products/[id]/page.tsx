import { Metadata } from "next";
import { notFound } from "next/navigation";
import { fetchProductById } from "@/lib/productDetailData";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import ProductDetailClient from "./ProductDetailClient";

interface PageProps {
  params: Promise<{ id: string }>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const product = await fetchProductById(id);

  if (!product) {
    notFound();
  }

  return {
    title: `${product.name} | AVSARAA · Wear The Moment`,
    description: product.description || "Handcrafted Indian luxury fashion, sarees, and occasion silhouettes from our artisan atelier.",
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

export default async function ProductPage({ params }: PageProps) {
  const { id } = await params;
  const product = await fetchProductById(id);

  if (!product) {
    notFound();
  }

  let ratingCount = 0;
  let ratingAvg = 0;
  try {
    const adminClient = getAdminSupabaseClient();
    const { data: reviewRatings } = await adminClient
      .from("product_reviews")
      .select("rating")
      .eq("product_id", product.id)
      .eq("status", "published");
    if (Array.isArray(reviewRatings) && reviewRatings.length > 0) {
      ratingCount = reviewRatings.length;
      const total = reviewRatings.reduce((acc, r) => acc + Number(r.rating || 5), 0);
      ratingAvg = Math.round((total / ratingCount) * 10) / 10;
    }
  } catch {
    // Non-blocking rich-snippet enrichment
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://avsaraa.in";
  const variantOffers = Array.isArray(product.color_variants) && product.color_variants.length > 0
    ? product.color_variants.map((cv) => ({
        "@type": "Offer",
        name: `${product.name} (${cv.name})`,
        priceCurrency: "INR",
        price: product.price,
        availability:
          (cv.stock ?? product.stock_count ?? 1) > 0
            ? "https://schema.org/InStock"
            : "https://schema.org/OutOfStock",
        url: `${siteUrl}/products/${product.id}`,
      }))
    : undefined;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    sku: product.sku || product.id,
    category: product.category,
    material: product.specifications?.fabric || product.fabric || undefined,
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
    offers: variantOffers && variantOffers.length > 1
      ? {
          "@type": "AggregateOffer",
          url: `${siteUrl}/products/${product.id}`,
          priceCurrency: "INR",
          lowPrice: product.price,
          highPrice: product.price,
          offerCount: variantOffers.length,
          availability:
            (product.stock_count ?? 10) > 0
              ? "https://schema.org/InStock"
              : "https://schema.org/OutOfStock",
          offers: variantOffers,
          hasMerchantReturnPolicy: {
            "@type": "MerchantReturnPolicy",
            applicableCountry: "IN",
            returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
            merchantReturnDays: 7,
            returnMethod: "https://schema.org/ReturnByMail",
            returnFees: "https://schema.org/FreeReturn",
            refundType: "https://schema.org/ExchangeRefund",
          },
        }
      : {
          "@type": "Offer",
          url: `${siteUrl}/products/${product.id}`,
          priceCurrency: "INR",
          price: product.price,
          priceValidUntil: "2027-12-31",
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

