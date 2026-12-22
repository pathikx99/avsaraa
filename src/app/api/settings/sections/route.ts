import { NextResponse } from "next/server";
import { getSectionVisibility } from "@/lib/storeSettingsServer";

export async function GET() {
  const sections = await getSectionVisibility();
  return NextResponse.json(
    { success: true, sections },
    {
      status: 200,
      headers: {
        "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
      },
    }
  );
}
