import type { Metadata } from "next";
import SecondarySectionPage from "@/components/SecondarySectionPage";

export const metadata: Metadata = {
  title: "Perfumes & Artisanal Attars | AVSARAA",
  description:
    "Discover AVSARAA fine fragrances, small-batch Eau de Parfum, and botanical Indian attars crafted for lasting celebrations.",
};

export default function PerfumesSectionPage() {
  return (
    <SecondarySectionPage
      category="Perfumes"
      sectionScope="perfumes"
      badgeText="✦ CURATED SECTION · FINE FRAGRANCES ✦"
      title="Perfumes & Attars"
      subtitle="Small-batch Eau de Parfum and pure botanical attars layered with saffron, sandalwood, oud, and heirloom florals."
      breadcrumbLabel="Perfumes"
      noteLine="✦ Surface-routed across India · Sealed-bottle hygiene policy applies"
    />
  );
}
