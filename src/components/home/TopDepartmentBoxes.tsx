"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { useStoreSettings } from "@/context/StoreSettingsContext";
import { isSectionRouteEnabled } from "@/lib/storeSettings";

interface DepartmentBox {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  image: string;
  alt: string;
}

const TOP_DEPARTMENTS: DepartmentBox[] = [
  {
    id: "women",
    title: "Women's",
    subtitle: "Sarees, Anarkali & Lehenga",
    href: "/products",
    image: "/images/saree_model_hero.jpg",
    alt: "Women's Section — Sarees, Dresses, Anarkali, Gown, Lehenga, Co-ord Set & Ethnic Wear",
  },
  {
    id: "mens",
    title: "Men's",
    subtitle: "Kurtas & Ceremonial",
    href: "/mens",
    image: "/images/section_mens.jpg",
    alt: "Men's Section — Raw silk kurtas, Nehru jackets & ceremonial sets",
  },
  {
    id: "perfumes",
    title: "Perfumes",
    subtitle: "Attars & Fine Scents",
    href: "/perfumes",
    image: "/images/section_perfumes.jpg",
    alt: "Perfumes — Artisanal botanical attars & fine Eau de Parfum",
  },
  {
    id: "jewelry",
    title: "Jewelry",
    subtitle: "Kundan & Heritage",
    href: "/jewelry",
    image: "/images/section_jewelry.jpg",
    alt: "Jewelry — Handcrafted Kundan, Polki & bridal silver accents",
  },
];

export default function TopDepartmentBoxes() {
  const { sections } = useStoreSettings();
  const visibleDepartments = TOP_DEPARTMENTS.filter((dept) => isSectionRouteEnabled(dept.href, sections));

  return (
    <section className="top-dept-strip" aria-label="Shop by Section">
      <div className={`top-dept-grid top-dept-count-${visibleDepartments.length}`}>
        {visibleDepartments.map((dept) => (
          <Link key={dept.id} href={dept.href} className="top-dept-box">
            <article className="top-dept-box-inner">
              <div className="top-dept-thumb">
                <Image
                  src={dept.image}
                  alt={dept.alt}
                  fill
                  sizes="56px"
                  style={{ objectFit: "cover", objectPosition: "center 20%" }}
                />
              </div>
              <hgroup className="top-dept-meta">
                <h2 className="top-dept-title">{dept.title}</h2>
                <p className="top-dept-subtitle">{dept.subtitle}</p>
              </hgroup>
              <span className="top-dept-arrow" aria-hidden="true">
                →
              </span>
            </article>
          </Link>
        ))}
      </div>
    </section>
  );
}
