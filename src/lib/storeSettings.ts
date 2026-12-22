export interface SectionVisibility {
  mens: boolean;
  perfumes: boolean;
}

export const SECTION_VISIBILITY_SETTING_KEY = "section_visibility";

export const DEFAULT_SECTION_VISIBILITY: SectionVisibility = {
  mens: false,
  perfumes: false,
};

export function parseSectionVisibility(raw: unknown): SectionVisibility {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SECTION_VISIBILITY };
  }
  const obj = raw as Record<string, unknown>;
  return {
    mens: obj.mens === true,
    perfumes: obj.perfumes === true,
  };
}

export function isSectionRouteEnabled(href: string, sections: SectionVisibility): boolean {
  const normalized = href.split("?")[0].trim().toLowerCase();
  if (normalized === "/mens" || normalized.startsWith("/mens/")) {
    return sections.mens;
  }
  if (normalized === "/perfumes" || normalized.startsWith("/perfumes/")) {
    return sections.perfumes;
  }
  return true;
}
