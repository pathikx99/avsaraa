import { unstable_cache } from "next/cache";
import { getAdminSupabaseClient } from "./supabaseAdmin";
import {
  DEFAULT_SECTION_VISIBILITY,
  SECTION_VISIBILITY_SETTING_KEY,
  parseSectionVisibility,
  type SectionVisibility,
} from "./storeSettings";

export const STORE_SETTINGS_CACHE_TAG = "store-settings";

async function fetchSectionVisibilityFromDb(): Promise<SectionVisibility> {
  try {
    const adminClient = getAdminSupabaseClient();
    const { data, error } = await adminClient
      .from("store_settings")
      .select("value")
      .eq("key", SECTION_VISIBILITY_SETTING_KEY)
      .maybeSingle();

    if (error || !data?.value) {
      return { ...DEFAULT_SECTION_VISIBILITY };
    }
    return parseSectionVisibility(data.value);
  } catch {
    return { ...DEFAULT_SECTION_VISIBILITY };
  }
}

export const getSectionVisibility = unstable_cache(
  fetchSectionVisibilityFromDb,
  ["section-visibility"],
  { revalidate: 60, tags: [STORE_SETTINGS_CACHE_TAG] }
);

export async function getSectionVisibilityFresh(): Promise<SectionVisibility> {
  return fetchSectionVisibilityFromDb();
}
