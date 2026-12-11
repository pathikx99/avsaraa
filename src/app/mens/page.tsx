import type { Metadata } from "next";
import SecondarySectionPage from "@/components/SecondarySectionPage";

export const metadata: Metadata = {
  title: "Men's Section · Handloom Kurtas & Ceremonial Wear | AVSARAA",
  description:
    "Explore AVSARAA's curated Men's Section featuring raw silk kurtas, Nehru jackets, and tailored ceremonial ensembles.",
};

export default function MensSectionPage() {
  return (
    <SecondarySectionPage
      category="Men's Wear"
      sectionScope="mens"
      badgeText="✦ CURATED SECTION · MEN'S ATELIER ✦"
      title="Men's Section"
      subtitle="Handloom raw silk kurtas, sculpted Mandarin collars, and ceremonial ensembles crafted for Indian celebrations."
      breadcrumbLabel="Men's Section"
    />
  );
}
