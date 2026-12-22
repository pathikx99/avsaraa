import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { getAdminSupabaseClient } from "@/lib/supabaseAdmin";
import { authenticateAdminRequest, getAdminActorEmail } from "@/lib/adminAuth";
import { validateCsrfOrigin } from "@/lib/csrf";
import { recordAdminAuditLog } from "@/lib/auditLogger";
import {
  SECTION_VISIBILITY_SETTING_KEY,
  parseSectionVisibility,
  type SectionVisibility,
} from "@/lib/storeSettings";
import { getSectionVisibilityFresh, STORE_SETTINGS_CACHE_TAG } from "@/lib/storeSettingsServer";

export async function GET() {
  try {
    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    const sections = await getSectionVisibilityFresh();
    return NextResponse.json({ success: true, sections }, { status: 200 });
  } catch (err) {
    console.error("Admin section settings GET error:", err);
    return NextResponse.json({ success: false, error: "Unable to load section settings." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const auth = await authenticateAdminRequest();
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid request payload." }, { status: 400 });
    }

    const payload = body as Record<string, unknown>;
    if (
      (payload.mens !== undefined && typeof payload.mens !== "boolean") ||
      (payload.perfumes !== undefined && typeof payload.perfumes !== "boolean")
    ) {
      return NextResponse.json(
        { success: false, error: "Section toggles must be boolean values." },
        { status: 400 }
      );
    }

    const current = await getSectionVisibilityFresh();
    const next: SectionVisibility = parseSectionVisibility({
      mens: payload.mens !== undefined ? payload.mens : current.mens,
      perfumes: payload.perfumes !== undefined ? payload.perfumes : current.perfumes,
    });

    const adminClient = getAdminSupabaseClient();
    const nowIso = new Date().toISOString();
    const { error } = await adminClient.from("store_settings").upsert(
      {
        key: SECTION_VISIBILITY_SETTING_KEY,
        value: { ...next, updatedAt: nowIso },
        updated_at: nowIso,
      },
      { onConflict: "key" }
    );

    if (error) {
      console.error("Admin section settings upsert error:", error);
      return NextResponse.json({ success: false, error: "Failed to save section settings." }, { status: 500 });
    }

    await recordAdminAuditLog(adminClient, {
      actorEmail: getAdminActorEmail(auth),
      action: "store_settings.section_visibility.updated",
      entityType: "system",
      entityId: SECTION_VISIBILITY_SETTING_KEY,
      summary: `Updated section visibility (Men's: ${next.mens ? "ON" : "OFF"}, Perfumes: ${next.perfumes ? "ON" : "OFF"})`,
      metadata: { previous: current, next },
    });

    try {
      revalidateTag(STORE_SETTINGS_CACHE_TAG, { expire: 0 });
      revalidatePath("/");
      revalidatePath("/products");
      revalidatePath("/mens");
      revalidatePath("/perfumes");
      revalidatePath("/jewelry");
      revalidatePath("/sitemap.xml");
    } catch {
      // Non-fatal in unit test contexts
    }

    return NextResponse.json({ success: true, sections: next }, { status: 200 });
  } catch (err) {
    console.error("Admin section settings PUT error:", err);
    return NextResponse.json({ success: false, error: "Unable to update section settings." }, { status: 500 });
  }
}
