import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_SECTION_VISIBILITY,
  parseSectionVisibility,
  isSectionRouteEnabled,
} from "../../src/lib/storeSettings.ts";

const root = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("Storefront section visibility toggles (Men's & Perfumes)", () => {
  it("defaults both Men's and Perfumes sections to OFF and parses strictly", () => {
    assert.deepEqual(DEFAULT_SECTION_VISIBILITY, { mens: false, perfumes: false });
    assert.deepEqual(parseSectionVisibility(null), { mens: false, perfumes: false });
    assert.deepEqual(parseSectionVisibility({ mens: "true", perfumes: 1 }), {
      mens: false,
      perfumes: false,
    });
    assert.deepEqual(parseSectionVisibility({ mens: true, perfumes: false }), {
      mens: true,
      perfumes: false,
    });
    assert.deepEqual(parseSectionVisibility({ mens: true, perfumes: true }), {
      mens: true,
      perfumes: true,
    });
  });

  it("gates /mens and /perfumes routes cleanly without hiding Women's or Jewelry", () => {
    const off = { mens: false, perfumes: false };
    assert.equal(isSectionRouteEnabled("/mens", off), false);
    assert.equal(isSectionRouteEnabled("/mens?category=Kurtas", off), false);
    assert.equal(isSectionRouteEnabled("/perfumes", off), false);
    assert.equal(isSectionRouteEnabled("/products", off), true);
    assert.equal(isSectionRouteEnabled("/jewelry", off), true);

    const on = { mens: true, perfumes: true };
    assert.equal(isSectionRouteEnabled("/mens", on), true);
    assert.equal(isSectionRouteEnabled("/perfumes", on), true);
  });

  it("wires toggles across admin API, layout SSR provider, nav, homepage, footer, sitemap, and route pages", () => {
    const api = readSrc("src/app/api/admin/settings/sections/route.ts");
    assert.ok(api.includes("authenticateAdminRequest()"));
    assert.ok(api.includes("validateCsrfOrigin(request)"));
    assert.ok(api.includes("recordAdminAuditLog("));
    assert.ok(api.includes("revalidateTag(STORE_SETTINGS_CACHE_TAG"));

    const layout = readSrc("src/app/layout.tsx");
    assert.ok(layout.includes("StoreSettingsProvider"));
    assert.ok(layout.includes("getSectionVisibility()"));

    for (const file of [
      "src/components/Header.tsx",
      "src/components/NavigationDrawer.tsx",
      "src/components/home/TopDepartmentBoxes.tsx",
      "src/components/home/CuratedSections.tsx",
      "src/components/Footer.tsx",
    ]) {
      assert.ok(readSrc(file).includes("useStoreSettings"), `${file} must read useStoreSettings`);
    }

    assert.ok(readSrc("src/app/mens/page.tsx").includes("notFound()"));
    assert.ok(readSrc("src/app/perfumes/page.tsx").includes("notFound()"));
    assert.ok(readSrc("src/app/sitemap.ts").includes("sections.mens"));
    assert.ok(readSrc("src/app/sitemap.ts").includes("sections.perfumes"));
    assert.ok(readSrc("src/app/admin/page.tsx").includes("<SectionVisibilityCard"));
  });
});
