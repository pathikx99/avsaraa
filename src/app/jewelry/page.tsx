import type { Metadata } from "next";
import SecondarySectionPage from "@/components/SecondarySectionPage";

export const metadata: Metadata = {
  title: "Heritage Jewelry · Kundan, Polki & Bridal Sets | AVSARAA",
  description:
    "Explore handcrafted heritage Kundan, Polki, Meenakari, and bridal silver jewelry curated to pair with AVSARAA ensembles.",
};

export default function JewelrySectionPage() {
  return (
    <SecondarySectionPage
      category="Jewelry"
      sectionScope="jewelry"
      badgeText="✦ CURATED SECTION · HEIRLOOM ADORNMENTS ✦"
      title="Heritage Jewelry"
      subtitle="Artisanal Kundan chokers, sculpted jhumkas, and hand-finished festive ornaments curated to elevate every celebration."
      breadcrumbLabel="Jewelry"
      noteLine="✦ Delivered in velvet keepsake boxes · Anti-tarnish care card included"
    />
  );
}
