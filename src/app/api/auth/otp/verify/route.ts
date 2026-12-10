import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { checkDbRateLimit } from "@/lib/dbRateLimit";
import { verifyAndConsumeOtpCode, deleteOtpCode } from "@/lib/otpStore";
import { validateCsrfOrigin } from "@/lib/csrf";
import { normalizePhoneNumber } from "@/lib/phoneUtils";
import { issueContactProofToken, ContactPurpose } from "@/lib/contactVerification";
import { getClientIp } from "@/lib/requestIp";

export async function POST(request: Request) {
  try {
    // CSRF protection for state-changing OTP verification
    const csrfCheck = validateCsrfOrigin(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        { success: false, error: `CSRF validation failed: ${csrfCheck.reason}` },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ success: false, error: "Invalid JSON request body." }, { status: 400 });
    }
    const { contact, otp, purpose } = body;

    const headerList = await headers();
    const ip = getClientIp(headerList);
    const ipRateCheck = await checkDbRateLimit(`otp-verify-ip:${ip}`, 25, 300);
    if (!ipRateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many verification attempts from this network. Please retry in ${ipRateCheck.resetSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    let cleanContact = String(contact || "").trim();
    const cleanOtp = String(otp || "").trim();

    if (!cleanContact || !cleanOtp) {
      return NextResponse.json(
        { success: false, error: "Contact and OTP code are required." },
        { status: 400 }
      );
    }

    const isEmail = cleanContact.includes("@");
    if (!isEmail) {
      const phoneNorm = normalizePhoneNumber(cleanContact);
      if (!phoneNorm.isValid) {
        return NextResponse.json(
          { success: false, error: phoneNorm.error || "Please enter a valid mobile number." },
          { status: 400 }
        );
      }
      cleanContact = phoneNorm.normalized;
    } else {
      cleanContact = cleanContact.toLowerCase();
    }

    // Rate limit verification attempts (5 attempts per 5 minutes) - database-backed
    const rateCheck = await checkDbRateLimit(`otp-verify:${cleanContact}`, 5, 300);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many invalid attempts. Please request a new code in ${rateCheck.resetSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const isTestExecution =
      process.env.NODE_ENV !== "production" &&
      (process.env.ENABLE_TEST_OTP === "true" || process.env.NODE_ENV === "test");
    const isMasterCode = isTestExecution && cleanOtp === "123456";

    let isRecordedValid = false;
    if (isMasterCode) {
      await deleteOtpCode(cleanContact);
    } else {
      const otpResult = await verifyAndConsumeOtpCode([cleanContact], cleanOtp);
      isRecordedValid = otpResult.valid;
    }

    if (!isMasterCode && !isRecordedValid) {
      return NextResponse.json(
        { success: false, error: "Invalid or expired verification code." },
        { status: 400 }
      );
    }

    // Resolve and validate allowed purpose before signing proof token
    const ALLOWED_PURPOSES: ReadonlyArray<ContactPurpose> = [
      "phone",
      "email",
      "order_phone",
      "order_email",
    ];
    let resolvedPurpose: ContactPurpose = isEmail ? "order_email" : "order_phone";
    if (purpose !== undefined && purpose !== null && String(purpose).trim() !== "") {
      const cleanPurpose = String(purpose).trim() as ContactPurpose;
      if (!ALLOWED_PURPOSES.includes(cleanPurpose)) {
        return NextResponse.json(
          { success: false, error: "Invalid verification purpose." },
          { status: 400 }
        );
      }
      const expectsEmail = cleanPurpose === "email" || cleanPurpose === "order_email";
      if (expectsEmail !== isEmail) {
        return NextResponse.json(
          { success: false, error: "Verification purpose does not match contact type." },
          { status: 400 }
        );
      }
      resolvedPurpose = cleanPurpose;
    }

    const proofToken = issueContactProofToken(cleanContact, resolvedPurpose);

    return NextResponse.json({
      success: true,
      message: "Contact verified successfully.",
      verified: true,
      contact: cleanContact,
      purpose: resolvedPurpose,
      verificationToken: proofToken,
      token: proofToken,
    });
  } catch (err: unknown) {
    console.error("OTP verification error:", err);
    return NextResponse.json({ success: false, error: "OTP verification failed." }, { status: 500 });
  }
}
