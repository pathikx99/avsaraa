"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import RegisterForm from "@/components/RegisterForm";
import AvsaraaLogo from "@/components/AvsaraaLogo";

export default function RegisterPage() {
  return (
    <main
      style={{
        minHeight: "100dvh",
        backgroundColor: "#F7F2EE",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {/* Top Desktop & Tablet Navigation */}
      <header
        className="register-desktop-nav"
        style={{
          width: "100%",
          padding: "14px clamp(20px, 3vw, 36px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: "1px solid #E6DACF",
          backgroundColor: "#FAF7F2",
        }}
      >
        <Link href="/" style={{ display: "inline-flex" }}>
          <AvsaraaLogo size="sm" width={140} />
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <span style={{ fontSize: "13px", color: "#6E5B4E" }}>
            Already have an account?
          </span>
          <Link
            href="/login"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              fontSize: "13px",
              fontWeight: 600,
              color: "#261B13",
              textDecoration: "none",
            }}
          >
            <span style={{ textDecoration: "underline", textUnderlineOffset: "3px" }}>Sign In Instead</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      </header>

      {/* Main Content Area */}
      <div
        style={{
          flex: 1,
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
        className="register-main-container"
      >
        {/* On Mobile: Fills 100% of viewport without frames or borders */}
        {/* On Desktop: Renders inside a luxury 2-column editorial card */}
        <div
          className="register-responsive-card"
          style={{
            width: "100%",
            maxWidth: "1040px",
            backgroundColor: "#FAF7F2",
            display: "flex",
            flexDirection: "row",
            overflow: "hidden",
          }}
        >
          {/* Left Editorial Banner (Desktop Only) */}
          <div
            className="register-desktop-banner"
            style={{
              flex: 1.1,
              position: "relative",
              minHeight: "720px",
              overflow: "hidden",
              backgroundColor: "#261B13",
            }}
          >
            <Image
              src="https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=1200&q=85"
              alt="Avsaraa Sarees"
              fill
              sizes="(min-width: 900px) 50vw, 100vw"
              style={{
                objectFit: "cover",
                objectPosition: "center 25%",
                opacity: 0.88,
              }}
              priority
            />
            {/* Gradient Overlay */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                background:
                  "linear-gradient(to top, rgba(38, 27, 19, 0.92) 0%, rgba(38, 27, 19, 0.3) 50%, rgba(38, 27, 19, 0.4) 100%)",
              }}
            />

            {/* Content on Desktop Banner */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                padding: "48px 40px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                zIndex: 10,
                color: "#FFFFFF",
              }}
            >
              <div>
                <AvsaraaLogo size="md" width={160} />
              </div>

              <div>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 600,
                    letterSpacing: "0.14em",
                    textTransform: "uppercase",
                    color: "#C4AB94",
                    display: "block",
                    marginBottom: "8px",
                  }}
                >
                  JOIN AVSARAA
                </span>
                <p
                  style={{
                    fontFamily: "var(--font-serif), Georgia, serif",
                    fontSize: "36px",
                    fontStyle: "italic",
                    lineHeight: 1.25,
                    marginBottom: "16px",
                    textShadow: "0 2px 10px rgba(0,0,0,0.3)",
                  }}
                >
                  &ldquo;Thoughtfully paired. Beautifully yours.&rdquo;
                </p>

                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                    fontSize: "13.5px",
                    color: "rgba(255, 255, 255, 0.9)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ color: "#C4AB94" }}>✦</span>
                    <span>Priority customer concierge & personal styling</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ color: "#C4AB94" }}>✦</span>
                    <span>Updates on new handmade saree collections</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ color: "#C4AB94" }}>✦</span>
                    <span>Insured Pan-India express delivery</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column / Mobile Screen: Exact Mobile View from Reference */}
          <div
            className="register-form-container"
            style={{
              width: "100%",
              maxWidth: "460px",
              margin: "0 auto",
              display: "flex",
              flexDirection: "column",
              backgroundColor: "#FAF7F2",
            }}
          >
            <Suspense fallback={null}>
              <RegisterForm />
            </Suspense>
          </div>
        </div>
      </div>

      <style jsx global>{`
        /* Phone (<640px): Native full-bleed mobile flow */
        @media (max-width: 639px) {
          .register-desktop-nav {
            display: none !important;
          }
          .register-desktop-banner {
            display: none !important;
          }
          .register-main-container {
            padding: 0 !important;
            align-items: flex-start !important;
          }
          .register-responsive-card {
            max-width: 100% !important;
            min-height: 100dvh !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            border: none !important;
          }
          .register-form-container {
            max-width: 100% !important;
            min-height: 100dvh !important;
          }
          .register-form-inner {
            padding: 20px 22px 104px 22px !important;
          }
        }

        /* Tablet (640px–899px): Centered luxury card with top bar */
        @media (min-width: 640px) and (max-width: 899px) {
          .register-desktop-nav {
            display: flex !important;
          }
          .register-desktop-banner {
            display: none !important;
          }
          .register-main-container {
            padding: 32px 24px 48px 24px !important;
          }
          .register-responsive-card {
            max-width: 540px !important;
            border-radius: 26px !important;
            box-shadow: 0 18px 46px -14px rgba(38, 27, 19, 0.14) !important;
            border: 1px solid #E6DACF !important;
          }
          .register-form-container {
            max-width: 100% !important;
          }
          .register-form-inner {
            padding: 28px 36px 36px 36px !important;
          }
        }

        /* Desktop (900px+): Two-column editorial showcase card */
        @media (min-width: 900px) {
          .register-desktop-nav {
            display: flex !important;
          }
          .register-main-container {
            padding: 32px 24px !important;
          }
          .register-responsive-card {
            border-radius: 28px !important;
            box-shadow: 0 20px 50px -15px rgba(38, 27, 19, 0.12) !important;
            border: 1px solid #E6DACF !important;
          }
          .register-form-container {
            border-left: 1px solid #E6DACF !important;
          }
          .register-form-inner {
            padding: 28px 36px 32px 36px !important;
          }
        }
      `}</style>
    </main>
  );
}
