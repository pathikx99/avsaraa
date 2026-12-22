"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import AvsaraaLogo from "./AvsaraaLogo";
import { supabase } from "@/lib/supabaseClient";
import type { User } from "@supabase/supabase-js";
import { useStoreSettings } from "@/context/StoreSettingsContext";
import { isSectionRouteEnabled } from "@/lib/storeSettings";
import {
  DeliveryVanIcon,
  ReturnBoxIcon,
  ShieldCheckIcon,
  DiamondCrownIcon,
  InstagramIcon,
  PinterestIcon,
  FacebookIcon,
  YoutubeIcon,
} from "./Icons";

export default function Footer() {
  const [email, setEmail] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const { sections } = useStoreSettings();
  const statusTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let isMounted = true;
    supabase.auth.getUser().then(({ data }) => {
      if (isMounted) setUser(data.user);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (isMounted) setUser(session?.user ?? null);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
      if (statusTimerRef.current !== null) {
        window.clearTimeout(statusTimerRef.current);
      }
    };
  }, []);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;

    setIsSubmitting(true);
    setStatusMessage(null);

    try {
      const cleanEmail = email.trim().toLowerCase();
      const res = await fetch("/api/newsletter/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          source: "Website Footer",
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        setSubscribed(true);
        setStatusMessage(
          data.message || (data.alreadySubscribed ? "You are already subscribed!" : "Thank you for subscribing! Welcome to Avsaraa.")
        );
        setEmail("");
      } else {
        setSubscribed(false);
        setStatusMessage(data.message || "Unable to subscribe right now. Please try again.");
      }
    } catch {
      setSubscribed(false);
      setStatusMessage("Unable to subscribe right now. Please try again.");
    } finally {
      setIsSubmitting(false);
      if (statusTimerRef.current !== null) {
        window.clearTimeout(statusTimerRef.current);
      }
      statusTimerRef.current = window.setTimeout(() => {
        setSubscribed(false);
        setStatusMessage(null);
      }, 5000);
    }
  };

  return (
    <footer style={{ backgroundColor: "#F7F2EE", borderTop: "1px solid #E6DACF", marginTop: "auto" }}>
      {/* 1. Newsletter Section */}
      <div
        className="footer-newsletter-section"
        style={{
          position: "relative",
          backgroundColor: "#F2EBE3",
          padding: "54px 24px 60px 24px",
          borderBottom: "1px solid #E6DACF",
          overflow: "hidden",
        }}
      >
        {/* Background botanical illustration */}
        <div
          className="footer-newsletter-botanical"
          aria-hidden="true"
          style={{
            position: "absolute",
            right: "-30px",
            top: "-24px",
            width: "260px",
            height: "260px",
            pointerEvents: "none",
            opacity: 0.42,
            zIndex: 0,
            WebkitMaskImage: "radial-gradient(circle at center, rgba(0,0,0,1) 42%, rgba(0,0,0,0) 76%)",
            maskImage: "radial-gradient(circle at center, rgba(0,0,0,1) 42%, rgba(0,0,0,0) 76%)",
          }}
        >
          <Image
            src="/images/botanical_flowers.jpg"
            alt=""
            aria-hidden="true"
            fill
            sizes="260px"
            style={{ objectFit: "contain", mixBlendMode: "multiply" }}
          />
        </div>

        <div className="footer-newsletter-inner" style={{ maxWidth: "760px", margin: "0 auto", position: "relative", zIndex: 1 }}>
          <span
            style={{
              fontSize: "11px",
              fontWeight: 600,
              letterSpacing: "0.14em",
              textTransform: "uppercase",
              color: "#5A4535",
              display: "block",
              marginBottom: "8px",
            }}
          >
            NEWSLETTER
          </span>
          <h2
            style={{
              fontFamily: "var(--font-serif), Georgia, serif",
              fontSize: "clamp(28px, 4vw, 36px)",
              fontWeight: 500,
              color: "#261B13",
              marginBottom: "8px",
            }}
          >
            Stay in Touch
          </h2>
          <p style={{ fontSize: "14px", color: "#6E5B4E", marginBottom: "22px", maxWidth: "460px" }}>
            Get updates on new saree collections, special offers, and styling tips from Avsaraa.
          </p>

          <form
            onSubmit={handleSubscribe}
            className="newsletter-input"
            style={{
              display: "flex",
              maxWidth: "520px",
              width: "100%",
              background: "#FFFFFF",
              border: "1px solid #CFBEAD",
              borderRadius: "12px",
              overflow: "hidden",
              boxShadow: "0 4px 15px rgba(38,27,19,0.04)",
              transition: "all 0.3s ease",
            }}
          >
            <input
              id="footer-newsletter-email"
              name="email"
              aria-label="Email address for newsletter"
              type="email"
              autoComplete="email"
              placeholder="Enter your email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{
                flex: 1,
                minWidth: 0,
                padding: "13px 16px",
                fontSize: "13.5px",
                color: "#261B13",
                border: "none",
                outline: "none",
              }}
              required
            />
            <button
              type="submit"
              disabled={isSubmitting}
              style={{
                backgroundColor: "#866951",
                color: "#FFFFFF",
                padding: "0 18px",
                minHeight: "46px",
                fontSize: "11.5px",
                fontWeight: 600,
                letterSpacing: "0.09em",
                textTransform: "uppercase",
                display: "flex",
                alignItems: "center",
                gap: "6px",
                whiteSpace: "nowrap",
                flexShrink: 0,
                cursor: isSubmitting ? "not-allowed" : "pointer",
                opacity: isSubmitting ? 0.75 : 1,
                border: "none",
              }}
            >
              {isSubmitting ? "SAVING..." : subscribed ? "SUBSCRIBED! ✓" : "SUBSCRIBE →"}
            </button>
          </form>
          {statusMessage && (
            <p
              role={subscribed ? "status" : "alert"}
              aria-live="polite"
              style={{
                marginTop: "10px",
                fontSize: "13px",
                color: subscribed ? "#6E5B4E" : "#9E2A2B",
                fontWeight: 500,
              }}
            >
              {statusMessage}
            </p>
          )}
        </div>
      </div>

      {/* 2. Main Footer Directory */}
      <div className="footer-main-container" style={{ maxWidth: "1320px", margin: "0 auto", padding: "56px 28px 36px 28px" }}>
        <div
          className="footer-links-grid"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "32px",
            marginBottom: "46px",
          }}
        >
          {/* Brand Column */}
          <div className="footer-brand-col" style={{ maxWidth: "300px" }}>
            <AvsaraaLogo size="md" width={160} />
            <p style={{ marginTop: "14px", fontSize: "13.5px", lineHeight: 1.6, color: "#6E5B4E" }}>
              Thoughtfully designed ethnic and festive wear for every special moment.
            </p>

            {/* Social Icons with SVG */}
            <div style={{ display: "flex", gap: "10px", marginTop: "18px" }}>
              {[
                { name: "Instagram", href: "https://instagram.com/avsaraa.in", icon: <InstagramIcon size={16} color="#261B13" /> },
                { name: "Pinterest", href: "https://pinterest.com/avsaraa", icon: <PinterestIcon size={16} color="#261B13" /> },
                { name: "Facebook", href: "https://facebook.com/avsaraa", icon: <FacebookIcon size={16} color="#261B13" /> },
                { name: "YouTube", href: "https://youtube.com/@avsaraa", icon: <YoutubeIcon size={16} color="#261B13" /> },
              ].map((item) => (
                <a
                  key={item.name}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Follow Avsaraa on ${item.name}`}
                  style={{
                    width: "36px",
                    height: "36px",
                    borderRadius: "50%",
                    border: "1px solid #CFBEAD",
                    backgroundColor: "#FAF7F2",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                    textDecoration: "none",
                  }}
                >
                  {item.icon}
                </a>
              ))}
            </div>
          </div>

          {/* PAGES Column */}
          <div>
            <h3 style={{ fontSize: "11.5px", letterSpacing: "0.14em", textTransform: "uppercase", color: "#5A4535", marginBottom: "16px", fontFamily: "var(--font-sans)", fontWeight: 600 }}>
              PAGES
            </h3>
            <ul style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: "10px", fontSize: "13.5px", color: "#4A3525" }}>
              <li><Link href="/" className="luxury-nav-link">Home</Link></li>
              <li><Link href="/products" className="luxury-nav-link">Women&apos;s Apparel</Link></li>
              <li><Link href="/products?maxPrice=1299" className="luxury-nav-link">The ₹1,299 Edit</Link></li>
              <li><Link href="/about" className="luxury-nav-link">About Us</Link></li>
              <li><Link href="/contact" className="luxury-nav-link">Contact Us</Link></li>
              <li><Link href="/wishlist" className="luxury-nav-link">Wishlist</Link></li>
              {user && <li><Link href="/account" className="luxury-nav-link">My Account</Link></li>}
            </ul>
          </div>

          {/* SECTIONS Column */}
          <div>
            <h3 style={{ fontSize: "11.5px", letterSpacing: "0.14em", textTransform: "uppercase", color: "#5A4535", marginBottom: "16px", fontFamily: "var(--font-sans)", fontWeight: 600 }}>
              OTHER SECTIONS
            </h3>
            <ul style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: "10px", fontSize: "13.5px", color: "#4A3525" }}>
              {isSectionRouteEnabled("/mens", sections) && (
                <li><Link href="/mens" className="luxury-nav-link">Men&apos;s Section</Link></li>
              )}
              {isSectionRouteEnabled("/perfumes", sections) && (
                <li><Link href="/perfumes" className="luxury-nav-link">Perfumes &amp; Attars</Link></li>
              )}
              <li><Link href="/jewelry" className="luxury-nav-link">Heritage Jewelry</Link></li>
            </ul>
          </div>

          {/* ABOUT Column */}
          <div>
            <h3 style={{ fontSize: "11.5px", letterSpacing: "0.14em", textTransform: "uppercase", color: "#5A4535", marginBottom: "16px", fontFamily: "var(--font-sans)", fontWeight: 600 }}>
              ABOUT
            </h3>
            <ul style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: "10px", fontSize: "13.5px", color: "#4A3525" }}>
              <li><Link href="/about">Our Story</Link></li>
              <li><Link href="/about">Handmade Silks</Link></li>
              <li><Link href="/contact">Online Store &amp; Atelier</Link></li>
            </ul>
          </div>

          {/* HELP Column */}
          <div>
            <h3 style={{ fontSize: "11.5px", letterSpacing: "0.14em", textTransform: "uppercase", color: "#5A4535", marginBottom: "16px", fontFamily: "var(--font-sans)", fontWeight: 600 }}>
              HELP & SUPPORT
            </h3>
            <ul style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: "10px", fontSize: "13.5px", color: "#4A3525" }}>
              <li><Link href="/contact" className="luxury-nav-link">Contact Us</Link></li>
              <li><Link href="/track" className="luxury-nav-link">Track Order</Link></li>
              <li>
                <a
                  href="mailto:info.avsaraa@gmail.com"
                  className="footer-email-link"
                  style={{
                    color: "#4A3525",
                    fontSize: "13px",
                    fontWeight: 500,
                    textDecoration: "underline",
                    textUnderlineOffset: "3px",
                    overflowWrap: "anywhere",
                    wordBreak: "break-word",
                    display: "inline-block",
                    maxWidth: "100%",
                    lineHeight: 1.45,
                  }}
                >
                  info.avsaraa@gmail.com
                </a>
              </li>
            </ul>
          </div>

          {/* POLICIES Column */}
          <div>
            <h3 style={{ fontSize: "11.5px", letterSpacing: "0.14em", textTransform: "uppercase", color: "#5A4535", marginBottom: "16px", fontFamily: "var(--font-sans)", fontWeight: 600 }}>
              POLICIES
            </h3>
            <ul style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: "10px", fontSize: "13.5px", color: "#4A3525" }}>
              <li><Link href="/privacy" className="luxury-nav-link">Privacy Policy</Link></li>
              <li><Link href="/terms" className="luxury-nav-link">Terms &amp; Conditions</Link></li>
              <li><Link href="/shipping" className="luxury-nav-link">Shipping &amp; Delivery</Link></li>
              <li><Link href="/returns" className="luxury-nav-link">Exchange Policy</Link></li>
            </ul>
          </div>
        </div>

        {/* 3. Four Value Pillars with Bespoke SVG Icons */}
        <div
          className="footer-trust-strip"
          style={{
            borderTop: "1px solid #E6DACF",
            borderBottom: "1px solid #E6DACF",
            padding: "32px 0",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "24px",
            textAlign: "center",
          }}
        >
          <div>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: "10px" }}>
              <div style={{ width: "42px", height: "42px", borderRadius: "50%", border: "1px solid #CFBEAD", backgroundColor: "#FAF7F2", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <DeliveryVanIcon size={20} color="#866951" />
              </div>
            </div>
            <h4 style={{ fontSize: "13.5px", fontWeight: 600, color: "#261B13", marginBottom: "3px" }}>Insured Shipping</h4>
            <p style={{ fontSize: "12px", color: "#6E5B4E" }}>Free with promo FREESHIP</p>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: "10px" }}>
              <div style={{ width: "42px", height: "42px", borderRadius: "50%", border: "1px solid #CFBEAD", backgroundColor: "#FAF7F2", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <ReturnBoxIcon size={20} color="#866951" />
              </div>
            </div>
            <h4 style={{ fontSize: "13.5px", fontWeight: 600, color: "#261B13", marginBottom: "3px" }}>7-Day Easy Exchange</h4>
            <p style={{ fontSize: "12px", color: "#6E5B4E" }}>Seamless doorstep exchanges</p>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: "10px" }}>
              <div style={{ width: "42px", height: "42px", borderRadius: "50%", border: "1px solid #CFBEAD", backgroundColor: "#FAF7F2", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <ShieldCheckIcon size={20} color="#866951" />
              </div>
            </div>
            <h4 style={{ fontSize: "13.5px", fontWeight: 600, color: "#261B13", marginBottom: "3px" }}>Secure Payments</h4>
            <p style={{ fontSize: "12px", color: "#6E5B4E" }}>100% safe & encrypted</p>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: "10px" }}>
              <div style={{ width: "42px", height: "42px", borderRadius: "50%", border: "1px solid #CFBEAD", backgroundColor: "#FAF7F2", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <DiamondCrownIcon size={20} color="#866951" />
              </div>
            </div>
            <h4 style={{ fontSize: "13.5px", fontWeight: 600, color: "#261B13", marginBottom: "3px" }}>Pure Silks</h4>
            <p style={{ fontSize: "12px", color: "#6E5B4E" }}>Handcrafted in India</p>
          </div>
        </div>

        {/* 4. Signature Calligraphy & Bottom Bar */}
        <div style={{ textAlign: "center", padding: "36px 0 16px 0" }}>
          <p
            style={{
              fontFamily: "var(--font-serif), Georgia, serif",
              fontSize: "36px",
              fontStyle: "italic",
              color: "#543E2E",
              marginBottom: "8px",
            }}
          >
            Wear the moment.
          </p>
          <div className="section-divider" style={{ margin: "0 auto 24px auto" }} />

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px 16px",
              fontSize: "12px",
              color: "#544439",
              textAlign: "center",
            }}
          >
            <span>© 2026 Avsaraa. All rights reserved.</span>
            <span>·</span>
            <Link href="/privacy" style={{ color: "#544439", textDecoration: "none" }}>Privacy Policy</Link>
            <span>·</span>
            <Link href="/terms" style={{ color: "#544439", textDecoration: "none" }}>Terms &amp; Conditions</Link>
            <span>·</span>
            <Link href="/shipping" style={{ color: "#544439", textDecoration: "none" }}>Shipping &amp; Delivery</Link>
            <span>·</span>
            <Link href="/returns" style={{ color: "#544439", textDecoration: "none" }}>Exchange Policy</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
