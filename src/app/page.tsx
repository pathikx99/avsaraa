import React from "react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import TopDepartmentBoxes from "@/components/home/TopDepartmentBoxes";
import HeroBanner from "@/components/home/HeroBanner";
import ShopByOccasion from "@/components/home/ShopByOccasion";
import PriceEdit from "@/components/home/PriceEdit";
import NewArrivals from "@/components/home/NewArrivals";
import Bestsellers from "@/components/home/Bestsellers";
import CuratedSections from "@/components/home/CuratedSections";
import ShoppingBenefits from "@/components/home/ShoppingBenefits";
import { RecentlyViewedShelf } from "@/components/RecentlyViewedBar";
import { getHomeShowcaseSlices } from "@/lib/serverCatalog";

export const revalidate = 300;

export default async function HomePage() {
  const { newArrivals, bestsellers } = await getHomeShowcaseSlices();

  return (
    <div
      className="page-enter"
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: "#FAF7F2",
      }}
    >
      {/* 1. Header with Announcement Bar & Sticky Nav */}
      <Header />

      <main style={{ flex: 1 }}>
        {/* 1B. Top Section Quick Boxes (Women's, Men's, Perfumes, Jewelry) */}
        <TopDepartmentBoxes />

        {/* 2. Hero: Arch Frame on Mobile, Cinematic Editorial on Desktop */}
        <HeroBanner />

        {/* 3. Shop by Occasion (6-card curated grid: 2 cols on mobile, 3 cols on desktop) */}
        <ShopByOccasion />

        {/* 4. New Arrivals (SSR hydrated carousel) */}
        <NewArrivals initialProducts={newArrivals} />

        {/* 5. The ₹1,299 Edit (Curated value edit: UP TO ₹1,299) */}
        <PriceEdit />

        {/* 6. Our Bestsellers (SSR hydrated carousel) */}
        <Bestsellers initialProducts={bestsellers} />

        {/* 7. Beyond the Drape: 3-card Secondary Sections (Men's, Perfumes, Jewelry) */}
        <CuratedSections />

        {/* 8. Inline Recently Viewed Shelf (when customer has browsing history) */}
        <RecentlyViewedShelf />

        {/* 8. Shopping Benefits (Trust Strip: Free shipping ₹799+, COD, 7-day return & exchange) */}
        <ShoppingBenefits />
      </main>

      {/* 9. Footer with all brand, service, and policy links */}
      <Footer />
    </div>
  );
}
