import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { getShiprocketServiceability } from "@/lib/shipping";
import { checkDbRateLimit } from "@/lib/dbRateLimit";

export async function GET(request: Request) {
  try {
    const headerList = await headers();
    const forwardedFor = headerList.get("x-forwarded-for");
    const ip = forwardedFor ? forwardedFor.split(",")[0].trim() : "unknown-ip";
    const rateCheck = await checkDbRateLimit(`serviceability:${ip}`, 40, 60);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `Too many requests. Please retry in ${rateCheck.resetSeconds}s.` },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(request.url);
    const pincode = searchParams.get("pincode")?.trim();

    if (!pincode) {
      return NextResponse.json(
        { success: false, error: "Pincode parameter is required." },
        { status: 400 }
      );
    }

    if (pincode.length > 12) {
      return NextResponse.json(
        { success: false, error: "Invalid pincode parameter." },
        { status: 400 }
      );
    }

    const result = await getShiprocketServiceability(pincode);
    return NextResponse.json({
      success: true,
      serviceability: result,
    });
  } catch (err: unknown) {
    console.error("Shiprocket serviceability error:", err);
    return NextResponse.json({ success: false, error: "Serviceability check failed" }, { status: 500 });
  }
}
