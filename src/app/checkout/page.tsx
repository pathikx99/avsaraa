"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCart } from "@/context/CartContext";
import { supabase } from "@/lib/supabaseClient";
import { formatINR, resolveProductImage } from "@/lib/productUtils";
import { parseCartItemDisplay } from "@/lib/cartUtils";
import {
  ShoppingBagIcon,
  ShieldCheckIcon,
  SpinnerIcon,
  BackArrowIcon,
  ChevronDownIcon,
} from "@/components/Icons";
import { AddressSnapshot, PaymentMethod, Order, RazorpayFailureResponse } from "@/types/order";
import type { User } from "@supabase/supabase-js";
import { isValidIndianPincode, calculateOrderTotals, resolveProductGstRate } from "@/lib/financials";
import { lookupPincodeLocally } from "@/lib/pincodeLookup";
import { normalizePhoneNumber } from "@/lib/phoneUtils";
import CheckoutAddressSection from "@/components/checkout/CheckoutAddressSection";
import CheckoutPaymentSection from "@/components/checkout/CheckoutPaymentSection";
import CheckoutOrderSummary from "@/components/checkout/CheckoutOrderSummary";
import CheckoutVerificationModal from "@/components/checkout/CheckoutVerificationModal";
import RazorpayTestModal from "@/components/checkout/RazorpayTestModal";
import type { CheckoutAddressItem, RazorpaySandboxData } from "@/components/checkout/types";

type AddressItem = CheckoutAddressItem;

export default function CheckoutPage() {
  const router = useRouter();
  const { cartItems, totalItems, subtotal, clearCart, appliedCoupon, applyPromoCode, couponError, openCart } = useCart();

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  // Addresses
  const [addresses, setAddresses] = useState<AddressItem[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [loadingAddresses, setLoadingAddresses] = useState(true);
  const [isAddingNewAddress, setIsAddingNewAddress] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);

  // New Address Form State
  const [newAddress, setNewAddress] = useState({
    recipient_name: "",
    phone_number: "",
    email: "",
    address_line1: "",
    address_line2: "",
    landmark: "",
    city: "",
    state: "Gujarat",
    postal_code: "",
    address_type: "Home",
    is_default: false,
  });
  const [pinLookupLoading, setPinLookupLoading] = useState(false);

  // Payment & Order Options
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Razorpay");
  const [orderNotes, setOrderNotes] = useState("");
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mobileSummaryExpanded, setMobileSummaryExpanded] = useState(false);

  // Reward Points & Gift Card / Store Credit State
  const [availableRewardPoints, setAvailableRewardPoints] = useState<number>(0);
  const [redeemPointsEnabled, setRedeemPointsEnabled] = useState<boolean>(false);
  const [giftCardInput, setGiftCardInput] = useState<string>("");
  const [appliedGiftCard, setAppliedGiftCard] = useState<{
    code: string;
    availableBalance: number;
  } | null>(null);
  const [validatingGiftCard, setValidatingGiftCard] = useState<boolean>(false);
  const [giftCardError, setGiftCardError] = useState<string | null>(null);

  // Dual-Contact Verification State (WhatsApp OTP / Email verification)
  const [phoneProofToken, setPhoneProofToken] = useState<string | null>(null);
  const [emailProofToken, setEmailProofToken] = useState<string | null>(null);
  const [verifiedProfilePhone, setVerifiedProfilePhone] = useState<string | null>(null);
  const [verifiedAuthEmail, setVerifiedAuthEmail] = useState<string | null>(null);
  const [verifiedTokenPhone, setVerifiedTokenPhone] = useState<string | null>(null);
  const [verifiedTokenEmail, setVerifiedTokenEmail] = useState<string | null>(null);
  const [checkoutEmail, setCheckoutEmail] = useState<string>("");

  // Modal Stepper State: "whatsapp" -> "email"
  const [verificationStep, setVerificationStep] = useState<"whatsapp" | "email">("whatsapp");
  const [isOtpModalOpen, setIsOtpModalOpen] = useState(false);
  const [otpInput, setOtpInput] = useState("");
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpSuccessMessage, setOtpSuccessMessage] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  // Razorpay Sandbox Test State (Activated for demo test keys)
  const [razorpaySandboxData, setRazorpaySandboxData] = useState<RazorpaySandboxData | null>(null);

  // 1. Authenticate user & load addresses
  const loadAddresses = useCallback(async (userId: string) => {
    try {
      setLoadingAddresses(true);
      const { data, error } = await supabase
        .from("addresses")
        .select("*")
        .eq("user_id", userId)
        .order("is_default", { ascending: false });

      if (!error && data) {
        setAddresses(data as AddressItem[]);
        if (data.length > 0) {
          const defaultAddr = data.find((a) => a.is_default) || data[0];
          setSelectedAddressId(defaultAddr.id);
        } else {
          setIsAddingNewAddress(true);
        }
      } else {
        setIsAddingNewAddress(true);
      }
    } catch (err) {
      console.warn("Addresses load notice:", err);
      setIsAddingNewAddress(true);
    } finally {
      setLoadingAddresses(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const hydrateAuthUser = async (currentUser: User | null) => {
      if (!mounted) return;
      if (!currentUser) {
        setUser(null);
        setVerifiedAuthEmail(null);
        setVerifiedProfilePhone(null);
        setAvailableRewardPoints(0);
        setRedeemPointsEnabled(false);
        setAddresses([]);
        setSelectedAddressId(null);
        setAuthLoading(false);
        setLoadingAddresses(false);
        setIsAddingNewAddress(true);
        return;
      }

      setUser(currentUser);
      if (currentUser.email && !currentUser.email.endsWith("@phone.avsaraa.in")) {
        setNewAddress((prev) => ({ ...prev, email: prev.email || currentUser.email || "" }));
        setCheckoutEmail((prev) => prev || currentUser.email || "");
        const isGoogle = currentUser.app_metadata?.provider === "google";
        if (currentUser.email_confirmed_at || isGoogle) {
          setVerifiedAuthEmail(currentUser.email);
        }
      } else {
        setVerifiedAuthEmail(null);
      }

      // Check profile for verified phone and reward points
      try {
        const { data: profData } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", currentUser.id)
          .maybeSingle();

        if (!mounted) return;
        if (profData) {
          const profileRecord = profData as {
            phone_number?: string | null;
            phone_verified?: boolean | null;
            email?: string | null;
            reward_points?: number | null;
          };
          if (typeof profileRecord.reward_points === "number" && profileRecord.reward_points > 0) {
            setAvailableRewardPoints(Math.floor(profileRecord.reward_points));
          }
          if (profileRecord.email && !profileRecord.email.endsWith("@phone.avsaraa.in")) {
            setNewAddress((prev) => ({ ...prev, email: prev.email || profileRecord.email || "" }));
            setCheckoutEmail((prev) => prev || profileRecord.email || "");
          }
          if (profileRecord.phone_number) {
            const hasVerifiedFlag = Boolean(profileRecord.phone_verified);
            const isUserPhoneConfirmed = Boolean(currentUser.phone_confirmed_at);
            if (hasVerifiedFlag || isUserPhoneConfirmed) {
              setVerifiedProfilePhone(profileRecord.phone_number);
            }
          }
        }
      } catch {
        // Non-blocking
      }

      setAuthLoading(false);
      loadAddresses(currentUser.id);
    };

    const syncAuth = () => {
      supabase.auth.getUser().then(({ data }) => {
        if (!mounted) return;
        void hydrateAuthUser(data.user ?? null);
      });
    };

    syncAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      void hydrateAuthUser(session?.user ?? null);
    });

    window.addEventListener("avsaraa-auth-changed", syncAuth);

    return () => {
      mounted = false;
      subscription.unsubscribe();
      window.removeEventListener("avsaraa-auth-changed", syncAuth);
    };
  }, [loadAddresses]);

  const handleCheckoutPinChange = useCallback(async (rawVal: string) => {
    const cleanPin = rawVal.replace(/\D/g, "").slice(0, 6);
    const localHit = isValidIndianPincode(cleanPin) ? lookupPincodeLocally(cleanPin) : null;

    setNewAddress((prev) => ({
      ...prev,
      postal_code: cleanPin,
      ...(localHit
        ? {
            city: localHit.city || prev.city,
            state: localHit.state || prev.state,
          }
        : {}),
    }));

    if (isValidIndianPincode(cleanPin)) {
      setPinLookupLoading(true);
      try {
        const res = await fetch(`/api/pincode?code=${encodeURIComponent(cleanPin)}`);
        if (res.ok) {
          const data = await res.json();
          if (data?.valid) {
            setNewAddress((prev) => {
              if (prev.postal_code !== cleanPin) return prev;
              return {
                ...prev,
                city: data.city || prev.city,
                state: data.state || prev.state,
              };
            });
          }
        }
      } catch {
        // Sync prefix lookup already applied cleanly
      } finally {
        setPinLookupLoading(false);
      }
    }
  }, []);

  // Handle Save New Address
  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();

    if (
      !newAddress.recipient_name.trim() ||
      !newAddress.phone_number.trim() ||
      (!user && !newAddress.email.trim()) ||
      !newAddress.address_line1.trim() ||
      !newAddress.city.trim() ||
      !newAddress.postal_code.trim()
    ) {
      setErrorMessage("Please complete all required address fields.");
      return;
    }

    // Pan-India 6-Digit Pincode Verification (100000–999999)
    if (!isValidIndianPincode(newAddress.postal_code)) {
      setErrorMessage(
        `Invalid PIN code "${newAddress.postal_code}". Please enter a valid 6-digit Indian PIN code (e.g., 395007, 400001, 110001).`
      );
      return;
    }

    if (!user) {
      const guestAddressItem: AddressItem = {
        id: "guest-address-id",
        user_id: "guest-user",
        recipient_name: newAddress.recipient_name.trim(),
        phone_number: newAddress.phone_number.trim(),
        email: newAddress.email.trim() || null,
        address_line1: newAddress.address_line1.trim(),
        address_line2: newAddress.address_line2.trim() || null,
        landmark: newAddress.landmark.trim() || null,
        city: newAddress.city.trim(),
        state: newAddress.state,
        postal_code: newAddress.postal_code.trim(),
        country: "India",
        address_type: newAddress.address_type || "Home",
        is_default: true,
      };
      if (newAddress.email.trim()) {
        setCheckoutEmail(newAddress.email.trim());
      }
      setAddresses([guestAddressItem]);
      setSelectedAddressId(guestAddressItem.id);
      setIsAddingNewAddress(false);
      setErrorMessage(null);
      return;
    }

    setSavingAddress(true);
    setErrorMessage(null);

    try {
      const saveRes = await fetch("/api/customer/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient_name: newAddress.recipient_name.trim(),
          phone_number: newAddress.phone_number.trim(),
          address_line1: newAddress.address_line1.trim(),
          address_line2: newAddress.address_line2.trim() || null,
          landmark: newAddress.landmark.trim() || null,
          city: newAddress.city.trim(),
          state: newAddress.state,
          postal_code: newAddress.postal_code.trim(),
          country: "India",
          address_type: newAddress.address_type,
          is_default: addresses.length === 0 ? true : newAddress.is_default,
        }),
      });
      const saveJson = await saveRes.json().catch(() => null);
      const data = saveJson?.address;

      if (!saveRes.ok || !data) {
        console.warn("Could not persist address to database profile:", saveJson?.error || saveRes.status);
        // Resilient fallback: set address in local state so checkout is never blocked
        const localAddr: AddressItem = {
          id: `local-addr-${Date.now()}`,
          user_id: user.id,
          recipient_name: newAddress.recipient_name.trim(),
          phone_number: newAddress.phone_number.trim(),
          address_line1: newAddress.address_line1.trim(),
          address_line2: newAddress.address_line2.trim() || null,
          landmark: newAddress.landmark.trim() || null,
          city: newAddress.city.trim(),
          state: newAddress.state,
          postal_code: newAddress.postal_code.trim(),
          country: "India",
          address_type: newAddress.address_type || "Home",
          is_default: true,
        };
        setAddresses((prev) => [localAddr, ...prev]);
        setSelectedAddressId(localAddr.id);
        setIsAddingNewAddress(false);
        setErrorMessage(null);
        return;
      }

      if (data) {
        const created = data as AddressItem;
        setAddresses((prev) => [created, ...prev]);
        setSelectedAddressId(created.id);
        setIsAddingNewAddress(false);
        const preservedEmail =
          user?.email && !user.email.endsWith("@phone.avsaraa.in")
            ? user.email
            : newAddress.email;
        if (preservedEmail && !preservedEmail.endsWith("@phone.avsaraa.in")) {
          setCheckoutEmail((prev) => prev || preservedEmail);
        }
        // Reset form
        setNewAddress({
          recipient_name: "",
          phone_number: "",
          email: preservedEmail || "",
          address_line1: "",
          address_line2: "",
          landmark: "",
          city: "",
          state: "Gujarat",
          postal_code: "",
          address_type: "Home",
          is_default: false,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save address.";
      setErrorMessage(msg);
    } finally {
      setSavingAddress(false);
    }
  };

  // Calculate Final Totals & Financials
  const isFreeDeliveryCoupon = appliedCoupon?.discount_type === "free_shipping";

  const discountAmount = useMemo(() => {
    if (!appliedCoupon) return 0;
    if (appliedCoupon.discount_type === "free_shipping") {
      return 0;
    }
    if (appliedCoupon.discount_type === "percentage") {
      const calculated = Math.round((subtotal * appliedCoupon.discount_value) / 100);
      return appliedCoupon.max_discount_amount
        ? Math.min(calculated, appliedCoupon.max_discount_amount)
        : calculated;
    }
    return appliedCoupon.discount_amount;
  }, [appliedCoupon, subtotal]);

  const payableAfterCoupon = Math.max(0, subtotal - discountAmount);
  const maxRedeemablePoints = useMemo(() => {
    if (!user || availableRewardPoints <= 0) return 0;
    const fiftyPercentCap = Math.floor(payableAfterCoupon * 0.5);
    return Math.min(availableRewardPoints, fiftyPercentCap);
  }, [user, availableRewardPoints, payableAfterCoupon]);

  const appliedRewardDiscount = redeemPointsEnabled ? maxRedeemablePoints : 0;

  // Comprehensive financials: Dynamic courier fee, ₹20 COD surcharge, category-aware inclusive GST
  const preCreditFinancials = useMemo(() => {
    return calculateOrderTotals({
      subtotal,
      discountAmount: discountAmount + appliedRewardDiscount,
      paymentMethod,
      customShippingFee: isFreeDeliveryCoupon ? 0 : undefined,
      gstItems: cartItems.map((item) => ({
        lineTotal: item.product.price * item.quantity,
        gstRate: resolveProductGstRate(item.product),
      })),
    });
  }, [subtotal, discountAmount, appliedRewardDiscount, paymentMethod, isFreeDeliveryCoupon, cartItems]);

  const appliedGiftCardAmount = useMemo(() => {
    if (!appliedGiftCard) return 0;
    return Math.min(appliedGiftCard.availableBalance, preCreditFinancials.totalAmount);
  }, [appliedGiftCard, preCreditFinancials.totalAmount]);

  const financials = useMemo(() => {
    return {
      ...preCreditFinancials,
      discountAmount: preCreditFinancials.discountAmount + appliedGiftCardAmount,
      totalAmount: Math.max(0, preCreditFinancials.totalAmount - appliedGiftCardAmount),
    };
  }, [preCreditFinancials, appliedGiftCardAmount]);

  const grandTotal = financials.totalAmount;

  const handleApplyGiftCard = async () => {
    const code = giftCardInput.trim().toUpperCase();
    if (!code) {
      setGiftCardError("Enter a gift card or store credit code.");
      return;
    }
    setValidatingGiftCard(true);
    setGiftCardError(null);
    try {
      const res = await fetch("/api/gift-cards/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          payableTotal: preCreditFinancials.totalAmount,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.valid) {
        setGiftCardError(json.message || "Invalid or expired gift card code.");
        return;
      }
      setAppliedGiftCard({
        code: json.code || code,
        availableBalance: Number(json.availableBalance || 0),
      });
      setGiftCardInput("");
    } catch {
      setGiftCardError("Unable to verify gift card code right now.");
    } finally {
      setValidatingGiftCard(false);
    }
  };

  // Selected Address Snapshot
  const selectedAddress = addresses.find((a) => a.id === selectedAddressId);

  // Address completeness check for both registered users & guests (Pan-India delivery)
  const isNewAddressPinValid = isValidIndianPincode(newAddress.postal_code.trim());
  const isNewAddressStateValid = Boolean(newAddress.state.trim());
  const isGuestAddressFilled = Boolean(
    newAddress.recipient_name.trim() &&
    newAddress.phone_number.trim() &&
    (!user ? newAddress.email.trim() : true) &&
    newAddress.address_line1.trim() &&
    newAddress.city.trim() &&
    newAddress.postal_code.trim()
  );

  const resolvedCheckoutEmail = (() => {
    const selectedEmail =
      selectedAddress?.email && !selectedAddress.email.endsWith("@phone.avsaraa.in")
        ? selectedAddress.email.trim()
        : "";
    const typedCheckoutEmail =
      checkoutEmail.trim() && !checkoutEmail.trim().endsWith("@phone.avsaraa.in")
        ? checkoutEmail.trim()
        : "";
    const formEmail =
      newAddress.email.trim() && !newAddress.email.trim().endsWith("@phone.avsaraa.in")
        ? newAddress.email.trim()
        : "";
    const authRealEmail =
      user?.email && !user.email.endsWith("@phone.avsaraa.in") ? user.email.trim() : "";

    if (isAddingNewAddress) {
      return formEmail || typedCheckoutEmail || authRealEmail;
    }
    return selectedEmail || typedCheckoutEmail || authRealEmail || formEmail;
  })();

  const selectedAddressObj = addresses.find((a) => a.id === selectedAddressId) || null;
  const lastCouponContactKeyRef = useRef<string>("");

  // Re-validate bag promo code once customer checkout contact (email/phone) is known
  useEffect(() => {
    if (!appliedCoupon?.code) {
      lastCouponContactKeyRef.current = "";
      return;
    }
    const rawContact =
      resolvedCheckoutEmail ||
      selectedAddress?.phone_number ||
      newAddress.phone_number ||
      "";
    const trimmedContact = rawContact.trim();
    const isCompleteContact =
      trimmedContact.includes("@") || trimmedContact.replace(/\D/g, "").length >= 10;
    if (!isCompleteContact) return;

    const checkKey = `${appliedCoupon.code}|${trimmedContact}|${subtotal}`;
    if (lastCouponContactKeyRef.current === checkKey) return;

    const timer = setTimeout(() => {
      lastCouponContactKeyRef.current = checkKey;
      void applyPromoCode(appliedCoupon.code, subtotal, trimmedContact);
    }, 350);
    return () => clearTimeout(timer);
  }, [
    appliedCoupon?.code,
    resolvedCheckoutEmail,
    selectedAddress?.phone_number,
    newAddress.phone_number,
    subtotal,
    applyPromoCode,
  ]);
  const isSelectedAddressValid = Boolean(
    selectedAddressObj &&
    isValidIndianPincode(selectedAddressObj.postal_code) &&
    selectedAddressObj.state.trim() &&
    resolvedCheckoutEmail.includes("@")
  );

  const hasValidAddress = isAddingNewAddress
    ? isGuestAddressFilled && isNewAddressPinValid && isNewAddressStateValid
    : isSelectedAddressValid;

  // Send WhatsApp Phone OTP
  const handleSendPhoneOtp = async (contactNumber?: string) => {
    const targetContact = contactNumber || selectedAddress?.phone_number || newAddress.phone_number;
    if (!targetContact) {
      setOtpError("Mobile number is required for WhatsApp verification.");
      return;
    }

    setSendingOtp(true);
    setOtpError(null);
    setOtpSuccessMessage(null);

    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact: targetContact, channel: "whatsapp" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setOtpError(data.error || "Failed to dispatch WhatsApp verification code.");
      } else {
        setOtpSuccessMessage(`Verification code sent via WhatsApp to ${targetContact}.`);
        setResendCooldown(45);
        if (data.debugOtp) {
          setOtpInput(data.debugOtp);
        }
      }
    } catch {
      setOtpError("Could not reach WhatsApp verification service. Please retry.");
    } finally {
      setSendingOtp(false);
    }
  };

  // Send Email OTP
  const handleSendEmailOtp = async (emailAddress?: string) => {
    const rawTargetEmail =
      emailAddress ||
      resolvedCheckoutEmail;
    const targetEmail = rawTargetEmail && !rawTargetEmail.endsWith("@phone.avsaraa.in") ? rawTargetEmail.trim() : "";
    if (!targetEmail || !targetEmail.includes("@")) {
      setOtpError("A valid email address is required for order confirmation and invoice.");
      return;
    }

    setSendingOtp(true);
    setOtpError(null);
    setOtpSuccessMessage(null);

    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact: targetEmail, channel: "email" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setOtpError(data.error || "Failed to dispatch email verification code.");
      } else {
        setOtpSuccessMessage(`Verification code sent via Email to ${targetEmail} from support@avsaraa.in.`);
        setResendCooldown(45);
        if (data.debugOtp) {
          setOtpInput(data.debugOtp);
        }
      }
    } catch {
      setOtpError("Could not reach email verification service. Please retry.");
    } finally {
      setSendingOtp(false);
    }
  };

  // Verify Current OTP Step
  const handleVerifyCurrentStep = async () => {
    const currentPhone = selectedAddress?.phone_number || newAddress.phone_number;
    const currentEmail = resolvedCheckoutEmail.trim();

    if (!otpInput.trim() || otpInput.trim().length !== 6) {
      setOtpError("Please enter the 6-digit verification code.");
      return;
    }

    setVerifyingOtp(true);
    setOtpError(null);

    try {
      if (verificationStep === "whatsapp") {
        const res = await fetch("/api/auth/otp/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contact: currentPhone,
            otp: otpInput.trim(),
            purpose: "order_phone",
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          setOtpError(data.error || "Invalid WhatsApp verification code.");
          setVerifyingOtp(false);
          return;
        }

        const token = data.verificationToken || data.token;
        setPhoneProofToken(token);
        setVerifiedTokenPhone(currentPhone || null);
        setOtpInput("");
        setOtpSuccessMessage("Mobile number verified via WhatsApp!");

        // Determine if email also needs verification for currentEmail
        const targetEmailClean = (currentEmail || "").trim().toLowerCase();
        const profileEmailClean = (verifiedAuthEmail || "").trim().toLowerCase();
        const tokenEmailClean = (verifiedTokenEmail || "").trim().toLowerCase();

        const isEmailGood =
          Boolean(targetEmailClean) &&
          ((Boolean(profileEmailClean) && profileEmailClean === targetEmailClean) ||
            (Boolean(emailProofToken) &&
              Boolean(tokenEmailClean) &&
              tokenEmailClean === targetEmailClean));

        if (!isEmailGood) {
          setVerificationStep("email");
          setOtpSuccessMessage(null);
          handleSendEmailOtp(currentEmail);
        } else {
          setIsOtpModalOpen(false);
          executePlaceOrder(token, emailProofToken || undefined);
        }
      } else {
        // Email step
        const res = await fetch("/api/auth/otp/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contact: currentEmail,
            otp: otpInput.trim(),
            purpose: "order_email",
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          setOtpError(data.error || "Invalid email verification code.");
          setVerifyingOtp(false);
          return;
        }

        const token = data.verificationToken || data.token;
        setEmailProofToken(token);
        setVerifiedTokenEmail(currentEmail || null);
        setOtpInput("");
        setOtpSuccessMessage("Email verified successfully!");

        // Determine if phone was unverified for currentPhone
        const targetPhoneNorm = currentPhone ? normalizePhoneNumber(currentPhone).normalized : "";
        const profilePhoneNorm = verifiedProfilePhone
          ? normalizePhoneNumber(verifiedProfilePhone).normalized
          : "";
        const tokenPhoneNorm =
          phoneProofToken && verifiedTokenPhone
            ? normalizePhoneNumber(verifiedTokenPhone).normalized
            : "";

        const isPhoneGood =
          Boolean(targetPhoneNorm) &&
          ((Boolean(profilePhoneNorm) && profilePhoneNorm === targetPhoneNorm) ||
            (Boolean(phoneProofToken) &&
              Boolean(tokenPhoneNorm) &&
              tokenPhoneNorm === targetPhoneNorm));

        if (!isPhoneGood) {
          setVerificationStep("whatsapp");
          setOtpSuccessMessage(null);
          handleSendPhoneOtp(currentPhone);
        } else {
          setIsOtpModalOpen(false);
          executePlaceOrder(phoneProofToken || undefined, token);
        }
      }
    } catch {
      setOtpError("Verification failed. Please try again.");
    } finally {
      setVerifyingOtp(false);
    }
  };

  // Helper to dynamically load Razorpay checkout modal script
  const loadRazorpayScript = (): Promise<boolean> => {
    return new Promise((resolve) => {
      if (typeof window === "undefined") return resolve(false);
      if (window.Razorpay) return resolve(true);

      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
      );
      if (existingScript) {
        if (existingScript.dataset.status === "loading") {
          existingScript.addEventListener("load", () => resolve(Boolean(window.Razorpay)), { once: true });
          existingScript.addEventListener("error", () => resolve(false), { once: true });
          return;
        }
        existingScript.remove();
      }

      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      script.dataset.status = "loading";
      script.onload = () => {
        script.dataset.status = "loaded";
        resolve(true);
      };
      script.onerror = () => {
        script.dataset.status = "error";
        script.remove();
        resolve(false);
      };
      document.body.appendChild(script);
    });
  };

  const handleSandboxPaymentSuccess = async () => {
    if (!razorpaySandboxData) return;
    try {
      setSubmittingOrder(true);
      const verifyRes = await fetch("/api/razorpay/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          razorpay_order_id: razorpaySandboxData.razorpayOrderId,
          razorpay_payment_id: razorpaySandboxData.paymentId,
          razorpay_signature: razorpaySandboxData.signature,
          order_id: razorpaySandboxData.orderId,
          amount: razorpaySandboxData.amount / 100,
        }),
      });

      const verifyData = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok || !verifyData.success) {
        throw new Error(verifyData.error || "Payment verification could not be completed.");
      }

      clearCart();
      const finalOrder = verifyData.order || razorpaySandboxData.order;
      try {
        sessionStorage.setItem("avsaraa_latest_order", JSON.stringify(finalOrder));
      } catch {
        // ignore
      }
      setRazorpaySandboxData(null);
      router.push(`/order-success/${finalOrder?.id || razorpaySandboxData.orderId}`);
    } catch (vErr: unknown) {
      const vMsg = vErr instanceof Error ? vErr.message : "Payment verification failed.";
      setErrorMessage(vMsg);
      setSubmittingOrder(false);
    }
  };

  const releaseAbandonedOrder = async (
    orderId: string,
    razorpayOrderId: string,
    reason: string
  ) => {
    try {
      await fetch("/api/razorpay/abandon", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_id: orderId,
          razorpay_order_id: razorpayOrderId,
          reason,
        }),
      });
    } catch {
      // Best-effort release
    }
  };

  const handleSandboxPaymentDismiss = async () => {
    const snap = razorpaySandboxData;
    setRazorpaySandboxData(null);
    setSubmittingOrder(false);
    if (snap) {
      await releaseAbandonedOrder(
        snap.orderId,
        snap.razorpayOrderId,
        "Sandbox payment window dismissed by customer"
      );
    }
    setErrorMessage(
      "Payment window was closed. Your shopping bag, promo code, and wallet balance are preserved so you can retry whenever ready."
    );
  };

  const handleOrderVerificationError = (
    resData: { code?: string; message?: string; phoneVerified?: boolean; emailVerified?: boolean },
    phoneNumber: string,
    emailAddress: string | null
  ): boolean => {
    if (resData.code !== "TOKEN_ALREADY_USED" && resData.code !== "CONTACT_VERIFICATION_REQUIRED") {
      return false;
    }
    const needsPhone = resData.code === "TOKEN_ALREADY_USED" || resData.phoneVerified === false;
    const needsEmail = resData.code === "TOKEN_ALREADY_USED" || resData.emailVerified === false;
    if (needsPhone) {
      setPhoneProofToken(null);
      setVerifiedTokenPhone(null);
    }
    if (needsEmail) {
      setEmailProofToken(null);
      setVerifiedTokenEmail(null);
    }
    setOtpInput("");
    setIsOtpModalOpen(true);
    setOtpError(
      resData.message ||
        "Your verification expired or was already used. Please verify again to complete your order."
    );
    if (needsPhone) {
      setVerificationStep("whatsapp");
      handleSendPhoneOtp(phoneNumber);
    } else if (needsEmail && emailAddress) {
      setVerificationStep("email");
      handleSendEmailOtp(emailAddress);
    }
    setSubmittingOrder(false);
    return true;
  };

  // Core Order Placement Execution
  const executePlaceOrder = async (
    overridePhoneToken?: string,
    overrideEmailToken?: string
  ) => {
    if (cartItems.length === 0) {
      setErrorMessage("Your shopping bag is empty.");
      return;
    }

    let addressSnapshot: AddressSnapshot | null = null;
    const userRealEmail = user?.email && !user.email.endsWith("@phone.avsaraa.in") ? user.email.trim() : null;

    if (selectedAddress) {
      const selectedEmail = selectedAddress.email && !selectedAddress.email.endsWith("@phone.avsaraa.in") ? selectedAddress.email.trim() : null;
      const typedEmail = checkoutEmail.trim() && !checkoutEmail.trim().endsWith("@phone.avsaraa.in") ? checkoutEmail.trim() : null;
      const snapshotEmail = selectedEmail || typedEmail || userRealEmail || (newAddress.email.trim() && !newAddress.email.endsWith("@phone.avsaraa.in") ? newAddress.email.trim() : null);

      addressSnapshot = {
        recipient_name: selectedAddress.recipient_name,
        phone_number: selectedAddress.phone_number,
        email: snapshotEmail,
        is_guest: !user,
        address_line1: selectedAddress.address_line1,
        address_line2: selectedAddress.address_line2,
        landmark: selectedAddress.landmark,
        city: selectedAddress.city,
        state: selectedAddress.state,
        postal_code: selectedAddress.postal_code,
        country: selectedAddress.country || "India",
        address_type: selectedAddress.address_type,
      };
    } else if (
      isAddingNewAddress &&
      newAddress.recipient_name &&
      newAddress.phone_number &&
      newAddress.address_line1 &&
      newAddress.city &&
      newAddress.postal_code
    ) {
      const resolvedEmail = (newAddress.email.trim() && !newAddress.email.endsWith("@phone.avsaraa.in")) ? newAddress.email.trim() : (checkoutEmail.trim() && !checkoutEmail.trim().endsWith("@phone.avsaraa.in") ? checkoutEmail.trim() : userRealEmail);
      if (!resolvedEmail || !resolvedEmail.includes("@")) {
        setErrorMessage("Please provide a valid email address for your order invoice and delivery updates.");
        return;
      }
      addressSnapshot = {
        recipient_name: newAddress.recipient_name.trim(),
        phone_number: newAddress.phone_number.trim(),
        email: resolvedEmail,
        is_guest: !user,
        address_line1: newAddress.address_line1.trim(),
        address_line2: newAddress.address_line2.trim() || null,
        landmark: newAddress.landmark.trim() || null,
        city: newAddress.city.trim(),
        state: newAddress.state,
        postal_code: newAddress.postal_code.trim(),
        country: "India",
        address_type: newAddress.address_type,
      };
    } else {
      setErrorMessage("Please select or enter a delivery address to proceed.");
      return;
    }

    if (!addressSnapshot.email || !addressSnapshot.email.includes("@") || addressSnapshot.email.endsWith("@phone.avsaraa.in")) {
      setErrorMessage("Please provide a valid email address for your order invoice and delivery updates.");
      return;
    }

    // Validate 6-digit Indian PIN code before placing order
    if (!isValidIndianPincode(addressSnapshot.postal_code)) {
      setErrorMessage(
        `Invalid postal code "${addressSnapshot.postal_code}". Please enter a valid 6-digit Indian PIN code.`
      );
      return;
    }

    setSubmittingOrder(true);
    setErrorMessage(null);

    try {
      const orderItemsPayload = cartItems.map((item) => {
        const prodWithSelection = item.product as typeof item.product & {
          selectedSize?: string;
          selectedColor?: string;
          tailored_blouse?: boolean;
        };
        const parsed = parseCartItemDisplay(item.product);
        const parsedSize = prodWithSelection.selectedSize || parsed.size || "Standard Size";
        const parsedColor = prodWithSelection.selectedColor || parsed.color || "Default";
        return {
          product_id: item.product.id,
          product_name: item.product.name,
          image_url: resolveProductImage(item.product.image_url),
          size: parsedSize,
          color: parsedColor,
          tailored_blouse: Boolean(prodWithSelection.tailored_blouse),
          unit_price: item.product.price,
          quantity: item.quantity,
        };
      });

      const phoneNorm = normalizePhoneNumber(addressSnapshot.phone_number).normalized;
      const finalPhoneToken =
        overridePhoneToken ||
        (phoneProofToken &&
        verifiedTokenPhone &&
        normalizePhoneNumber(verifiedTokenPhone).normalized === phoneNorm
          ? phoneProofToken
          : undefined);

      const emailClean = (addressSnapshot.email || "").trim().toLowerCase();
      const finalEmailToken =
        overrideEmailToken ||
        (emailProofToken &&
        verifiedTokenEmail &&
        verifiedTokenEmail.trim().toLowerCase() === emailClean
          ? emailProofToken
          : undefined);

      const payload = {
        shipping_address_id: selectedAddress?.id && selectedAddress.id !== "guest-address-id" ? selectedAddress.id : null,
        shipping_address_snapshot: addressSnapshot,
        items: orderItemsPayload,
        coupon_code: appliedCoupon ? appliedCoupon.code : undefined,
        redeem_points: appliedRewardDiscount > 0 ? appliedRewardDiscount : undefined,
        gift_card_code: appliedGiftCard?.code || undefined,
        payment_method: paymentMethod,
        notes: orderNotes.trim() || undefined,
        verification_tokens: (finalPhoneToken || finalEmailToken) ? {
          phone_token: finalPhoneToken || undefined,
          email_token: finalEmailToken || undefined,
        } : undefined,
      };

      // Razorpay Gateway (Cards, UPI, Wallets, NetBanking) when remaining payable total > ₹0
      if (paymentMethod === "Razorpay" && financials.totalAmount > 0) {
        const scriptLoaded = await loadRazorpayScript();
        if (!scriptLoaded || !window.Razorpay) {
          throw new Error(
            "Could not load secure payment gateway. Please check your network connection, disable ad-blockers, or select Cash on Delivery."
          );
        }

        const createRes = await fetch("/api/razorpay/create-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const createData = await createRes.json();
        if (!createRes.ok || !createData.success || !createData.razorpay_order_id) {
          if (handleOrderVerificationError(createData, addressSnapshot.phone_number, addressSnapshot.email)) {
            return;
          }
          throw new Error(createData.message || "Could not initialize payment gateway. Please try again.");
        }

        // Seamless In-App Sandbox Simulation for Demo/Test mode
        const isDemo = createData.key_id?.includes("demo") || !createData.key_id;
        if (isDemo && createData.test_signature) {
          setSubmittingOrder(false);
          setRazorpaySandboxData({
            orderId: createData.order_id,
            orderNumber: createData.order_number,
            razorpayOrderId: createData.razorpay_order_id,
            amount: createData.amount,
            paymentId: createData.test_payment_id,
            signature: createData.test_signature,
            order: createData.order,
          });
          return;
        }

        let paymentHandlerStarted = false;
        let paymentAttemptFailed = false;
        const rzpOptions = {
          key: createData.key_id,
          amount: createData.amount,
          currency: createData.currency || "INR",
          name: "AVSARAA",
          description: `Order #${createData.order_number} · Avsaraa Handloom Atelier`,
          image: "/favicon.ico",
          order_id: createData.razorpay_order_id,
          prefill: {
            name: addressSnapshot.recipient_name,
            email: addressSnapshot.email || "",
            contact: addressSnapshot.phone_number,
          },
          theme: {
            color: "#261B13",
          },
          modal: {
            confirm_close: true,
            ondismiss: () => {
              if (paymentHandlerStarted) return;
              // Do not cancel the order synchronously on modal dismiss / failure:
              // async UPI/NetBanking debits may still settle and confirm via webhook.
              // Unpaid stale orders are safely released by the cleanup cron after timeout.
              setSubmittingOrder(false);
              if (!paymentAttemptFailed) {
                setErrorMessage(
                  "Payment was not completed. Your shopping bag, promo code, and wallet balance are preserved so you can retry whenever ready. If money was debited, please do not pay again — your order will confirm automatically."
                );
              }
            },
          },
          handler: async (response: {
            razorpay_payment_id: string;
            razorpay_order_id: string;
            razorpay_signature: string;
          }) => {
            paymentHandlerStarted = true;
            try {
              setSubmittingOrder(true);
              const verifyRes = await fetch("/api/razorpay/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  ...response,
                  order_id: createData.order_id,
                  amount: createData.amount / 100,
                }),
              });

              const verifyData = await verifyRes.json().catch(() => ({}));
              if (!verifyRes.ok || !verifyData.success) {
                throw new Error(
                  verifyData.error ||
                    "Payment verification could not be completed. If money was debited, please do not pay again — contact concierge support with your order reference."
                );
              }

              // 1. Clear shopping bag
              clearCart();

              // 2. Cache latest order in session storage
              const finalOrder = verifyData.order || createData.order;
              try {
                sessionStorage.setItem("avsaraa_latest_order", JSON.stringify(finalOrder));
              } catch {
                // ignore
              }

              // 3. Navigate to Order Success page
              router.push(`/order-success/${finalOrder?.id || createData.order_id}`);
            } catch (vErr: unknown) {
              const vMsg = vErr instanceof Error ? vErr.message : "Payment verification failed.";
              const safeGuidance = vMsg.toLowerCase().includes("do not pay again")
                ? vMsg
                : `${vMsg} If money was debited from your account, please do not pay again — contact concierge support with order #${createData.order_number}.`;
              setErrorMessage(safeGuidance);
              setSubmittingOrder(false);
            }
          },
        };

        const rzp = new window.Razorpay(rzpOptions);
        rzp.on("payment.failed", (failedRes: RazorpayFailureResponse) => {
          paymentAttemptFailed = true;
          const desc = failedRes.error?.description || "Payment was rejected by bank.";
          setErrorMessage(
            `${desc} Please try another card or UPI option. If money was debited, please do not pay again — your order will confirm automatically.`
          );
          setSubmittingOrder(false);
        });
        rzp.open();
        return;
      }

      // Cash on Delivery (COD) Direct Placement
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok || !data.success || !data.order) {
        if (handleOrderVerificationError(data, addressSnapshot.phone_number, addressSnapshot.email)) {
          return;
        }
        throw new Error(data.message || "Failed to place order. Please try again.");
      }

      // 1. Clear cart
      clearCart();

      // 2. Save order snapshot in sessionStorage as immediate backup for the success page
      try {
        sessionStorage.setItem("avsaraa_latest_order", JSON.stringify(data.order));
      } catch {
        // ignore
      }

      // 3. Navigate to Order Success page
      router.push(`/order-success/${data.order.id}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "An unexpected error occurred.";
      setErrorMessage(msg);
      setSubmittingOrder(false);
    }
  };

  // Trigger Place Order (With Dual-Contact Verification Gateway: WhatsApp Phone + Email)
  const handlePlaceOrder = async () => {
    const targetPin = selectedAddress?.postal_code || newAddress.postal_code;
    if (targetPin && !isValidIndianPincode(targetPin)) {
      setErrorMessage(
        `Invalid PIN code "${targetPin}". Please enter a valid 6-digit Indian PIN code (e.g., 395007, 400001, 110001).`
      );
      return;
    }

    const currentPhone = selectedAddress?.phone_number || newAddress.phone_number;
    const phoneCheck = normalizePhoneNumber(currentPhone || "");
    if (!phoneCheck.isValid) {
      setErrorMessage(phoneCheck.error || "Please enter a valid 10-digit mobile number.");
      return;
    }
    const currentEmail = resolvedCheckoutEmail.trim();

    if (!currentEmail || !currentEmail.includes("@")) {
      setErrorMessage("Please enter a valid email address for your order invoice and delivery updates.");
      return;
    }

    const targetPhoneNorm = currentPhone ? normalizePhoneNumber(currentPhone).normalized : "";
    const profilePhoneNorm = verifiedProfilePhone
      ? normalizePhoneNumber(verifiedProfilePhone).normalized
      : "";
    const tokenPhoneNorm =
      phoneProofToken && verifiedTokenPhone
        ? normalizePhoneNumber(verifiedTokenPhone).normalized
        : "";

    const isPhoneGood =
      Boolean(targetPhoneNorm) &&
      ((Boolean(profilePhoneNorm) && profilePhoneNorm === targetPhoneNorm) ||
        (Boolean(phoneProofToken) &&
          Boolean(tokenPhoneNorm) &&
          tokenPhoneNorm === targetPhoneNorm));

    const targetEmailClean = (currentEmail || "").trim().toLowerCase();
    const profileEmailClean = (verifiedAuthEmail || "").trim().toLowerCase();
    const tokenEmailClean = (verifiedTokenEmail || "").trim().toLowerCase();

    const isEmailGood =
      Boolean(targetEmailClean) &&
      ((Boolean(profileEmailClean) && profileEmailClean === targetEmailClean) ||
        (Boolean(emailProofToken) &&
          Boolean(tokenEmailClean) &&
          tokenEmailClean === targetEmailClean));

    if (!isPhoneGood || !isEmailGood) {
      setIsOtpModalOpen(true);
      setOtpInput("");
      setOtpError(null);
      setOtpSuccessMessage(null);

      if (!isPhoneGood) {
        setVerificationStep("whatsapp");
        handleSendPhoneOtp(currentPhone);
      } else {
        setVerificationStep("email");
        handleSendEmailOtp(currentEmail);
      }
      return;
    }

    executePlaceOrder();
  };

  if (authLoading) {
    return (
      <main
        style={{
          minHeight: "75vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "16px",
          backgroundColor: "#FAF7F2",
          color: "#261B13",
        }}
      >
        <SpinnerIcon size={32} color="#866951" />
        <p style={{ fontSize: "14px", letterSpacing: "0.08em", textTransform: "uppercase" }}>
          Preparing your checkout...
        </p>
      </main>
    );
  }

  // Empty cart view
  if (cartItems.length === 0 && !submittingOrder) {
    return (
      <main
        style={{
          minHeight: "80vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "48px 24px",
          backgroundColor: "#FAF7F2",
          color: "#261B13",
          textAlign: "center",
        }}
      >
        <div
          style={{
            width: "72px",
            height: "72px",
            borderRadius: "50%",
            backgroundColor: "rgba(134, 105, 81, 0.12)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: "20px",
          }}
        >
          <ShoppingBagIcon size={32} color="#866951" />
        </div>
        <h1
          style={{
            fontFamily: "var(--font-serif), serif",
            fontSize: "28px",
            fontWeight: 500,
            marginBottom: "10px",
            letterSpacing: "0.04em",
          }}
        >
          Your Shopping Bag is Empty
        </h1>
        <p
          style={{
            color: "#866951",
            maxWidth: "420px",
            fontSize: "14px",
            lineHeight: "1.6",
            marginBottom: "28px",
          }}
        >
          Discover our curated collection of handcrafted Sarees, royal Dresses, and festive
          ensembles tailored for your cherished moments.
        </p>
        <Link
          href="/"
          className="avsaraa-btn-primary btn-shine"
          style={{
            width: "auto",
            minWidth: "240px",
            padding: "14px 36px",
            borderRadius: "28px",
            textDecoration: "none",
            fontSize: "13px",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            fontWeight: 600,
            backgroundColor: "#261B13",
            color: "#FAF7F2",
          }}
        >
          Explore Collection
        </Link>
      </main>
    );
  }

  return (
    <main
      style={{
        backgroundColor: "#FAF7F2",
        color: "#261B13",
        minHeight: "100dvh",
        padding: "24px clamp(14px, 3vw, 28px) 80px",
      }}
    >
      <div style={{ maxWidth: "1240px", margin: "0 auto" }}>
        {/* Navigation Breadcrumb */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "8px 16px",
            marginBottom: "24px",
            paddingBottom: "16px",
            borderBottom: "1px solid rgba(38, 27, 19, 0.08)",
          }}
        >
          <Link
            href="/"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              color: "#866951",
              textDecoration: "none",
              fontSize: "13px",
              letterSpacing: "0.04em",
              whiteSpace: "nowrap",
            }}
          >
            <BackArrowIcon size={16} />
            <span>Continue Shopping</span>
          </Link>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "11px",
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              color: "#5A4535",
              whiteSpace: "nowrap",
            }}
          >
            <ShieldCheckIcon size={15} color="#A97C50" />
            <span>256-Bit Encrypted Checkout</span>
          </div>
        </div>

        {/* Page Title & Luxury 3-Step Progress */}
        <div style={{ textAlign: "center", marginBottom: "28px" }}>
          <h1
            style={{
              fontFamily: "var(--font-serif), serif",
              fontSize: "clamp(26px, 4vw, 34px)",
              fontWeight: 500,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
              margin: 0,
            }}
          >
            Secure Checkout
          </h1>
          <p
            style={{
              color: "#866951",
              fontSize: "12px",
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              marginTop: "6px",
              marginBottom: "18px",
            }}
          >
            AVSARAA · Wear the moment
          </p>

          <nav aria-label="Checkout progress" style={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap", justifyContent: "center", padding: "8px 16px", backgroundColor: "#FFFFFF", border: "1px solid #E6DACF", borderRadius: "24px", fontSize: "11.5px", fontWeight: 600 }}>
            <span style={{ color: hasValidAddress ? "#1E5E3A" : "#261B13" }}>
              {hasValidAddress ? "✓ " : "1. "}Delivery
            </span>
            <span style={{ color: "#C4AB94" }}>→</span>
            <span style={{ color: "#261B13" }}>2. Payment</span>
            <span style={{ color: "#C4AB94" }}>→</span>
            <span style={{ color: "#6A584B" }}>3. Verify &amp; Place Order</span>
          </nav>
        </div>

        {/* Mobile Collapsible Order Summary Bar */}
        <div className="checkout-mobile-summary-bar">
          <div
            style={{
              backgroundColor: "#FFFFFF",
              border: "1px solid #E6DACF",
              borderRadius: "14px",
              overflow: "hidden",
              boxShadow: "0 4px 14px rgba(38,27,19,0.04)",
            }}
          >
            <button
              type="button"
              onClick={() => setMobileSummaryExpanded((prev) => !prev)}
              aria-expanded={mobileSummaryExpanded}
              style={{
                width: "100%",
                padding: "14px 16px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                backgroundColor: "#FAF7F2",
              }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: 600, color: "#261B13" }}>
                <ShoppingBagIcon size={16} color="#866951" />
                <span>
                  {mobileSummaryExpanded ? "Hide" : "Show"} Order Summary ({totalItems} {totalItems === 1 ? "item" : "items"})
                </span>
                <span style={{ transform: mobileSummaryExpanded ? "rotate(180deg)" : "none", transition: "transform 0.2s ease", display: "inline-flex" }}>
                  <ChevronDownIcon size={14} color="#866951" />
                </span>
              </span>
              <span style={{ fontSize: "15px", fontWeight: 700, color: "#261B13" }}>
                {formatINR(financials.totalAmount)}
              </span>
            </button>

            {mobileSummaryExpanded && (
              <div style={{ padding: "12px 16px", borderTop: "1px solid #EAE0D5", display: "flex", flexDirection: "column", gap: "10px" }}>
                {cartItems.map((item, idx) => {
                  const parsed = parseCartItemDisplay(item.product);
                  return (
                    <div key={`mob-${item.product.id}-${idx}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", fontSize: "12.5px" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, color: "#261B13", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {parsed.title}
                        </div>
                        <div style={{ fontSize: "11px", color: "#6A584B" }}>
                          Qty {item.quantity}
                          {parsed.size ? ` · ${parsed.size}` : ""}
                          {parsed.color ? ` · ${parsed.color}` : ""}
                        </div>
                      </div>
                      <span style={{ fontWeight: 600, color: "#261B13", flexShrink: 0 }}>
                        {formatINR(item.product.price * item.quantity)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Global Error Banner */}
        {errorMessage && (
          <div
            role="alert"
            style={{
              backgroundColor: "rgba(180, 40, 40, 0.08)",
              border: "1px solid rgba(180, 40, 40, 0.25)",
              color: "#8A1818",
              padding: "14px 20px",
              borderRadius: "8px",
              marginBottom: "24px",
              fontSize: "13px",
              lineHeight: 1.5,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Dismiss error"
              style={{
                background: "none",
                border: "none",
                color: "#8A1818",
                cursor: "pointer",
                fontWeight: "bold",
                fontSize: "14px",
              }}
            >
              ✕
            </button>
          </div>
        )}

        {/* Checkout Grid: 2 Responsive Columns */}
        <div className="checkout-layout-grid">
          {/* LEFT COLUMN: Delivery Address & Payment Method */}
          <div style={{ display: "flex", flexDirection: "column", gap: "28px" }}>
            {/* Guest Checkout Notice if unauthenticated */}
            {!user && (
              <div
                style={{
                  backgroundColor: "rgba(197, 160, 89, 0.12)",
                  border: "1px solid rgba(197, 160, 89, 0.35)",
                  borderRadius: "14px",
                  padding: "14px 18px",
                  marginBottom: "20px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "10px",
                }}
              >
                <div>
                  <div style={{ fontSize: "13.5px", fontWeight: 600, color: "#261B13" }}>
                    ✦ Checkout as Guest
                  </div>
                  <div style={{ fontSize: "12px", color: "#6E5B4E", marginTop: "2px" }}>
                    No account required. Fill in your delivery details below to place your order directly.
                  </div>
                </div>
                <Link
                  href="/login?redirectTo=/checkout"
                  style={{
                    fontSize: "12px",
                    fontWeight: 600,
                    color: "#866951",
                    textDecoration: "underline",
                    textUnderlineOffset: "3px",
                  }}
                >
                  Already have an account? Sign In →
                </Link>
              </div>
            )}

            <CheckoutAddressSection
              user={user}
              addresses={addresses}
              selectedAddressId={selectedAddressId}
              setSelectedAddressId={setSelectedAddressId}
              loadingAddresses={loadingAddresses}
              isAddingNewAddress={isAddingNewAddress}
              setIsAddingNewAddress={setIsAddingNewAddress}
              savingAddress={savingAddress}
              newAddress={newAddress}
              setNewAddress={setNewAddress}
              pinLookupLoading={pinLookupLoading}
              isNewAddressPinValid={isNewAddressPinValid}
              verifiedAuthEmail={verifiedAuthEmail}
              checkoutEmail={checkoutEmail}
              setCheckoutEmail={setCheckoutEmail}
              onPinChange={handleCheckoutPinChange}
              onSaveAddress={handleSaveAddress}
            />

            <CheckoutPaymentSection
              paymentMethod={paymentMethod}
              setPaymentMethod={setPaymentMethod}
              orderNotes={orderNotes}
              setOrderNotes={setOrderNotes}
            />
          </div>

          <CheckoutOrderSummary
            cartItems={cartItems}
            totalItems={totalItems}
            financials={financials}
            appliedCoupon={appliedCoupon}
            isFreeDeliveryCoupon={isFreeDeliveryCoupon}
            discountAmount={discountAmount}
            appliedRewardDiscount={appliedRewardDiscount}
            appliedGiftCard={appliedGiftCard}
            appliedGiftCardAmount={appliedGiftCardAmount}
            setAppliedGiftCard={setAppliedGiftCard}
            user={user}
            availableRewardPoints={availableRewardPoints}
            maxRedeemablePoints={maxRedeemablePoints}
            redeemPointsEnabled={redeemPointsEnabled}
            setRedeemPointsEnabled={setRedeemPointsEnabled}
            giftCardInput={giftCardInput}
            setGiftCardInput={setGiftCardInput}
            validatingGiftCard={validatingGiftCard}
            giftCardError={giftCardError}
            onApplyGiftCard={handleApplyGiftCard}
            couponError={couponError}
            openCart={openCart}
            submittingOrder={submittingOrder}
            hasValidAddress={hasValidAddress}
            paymentMethod={paymentMethod}
            grandTotal={grandTotal}
            onPlaceOrder={handlePlaceOrder}
          />
        </div>
      </div>

      {isOtpModalOpen && (
        <CheckoutVerificationModal
          activePhone={selectedAddress?.phone_number || newAddress.phone_number || ""}
          resolvedCheckoutEmail={resolvedCheckoutEmail}
          verificationStep={verificationStep}
          verifiedProfilePhone={verifiedProfilePhone}
          phoneProofToken={phoneProofToken}
          verifiedTokenPhone={verifiedTokenPhone}
          verifiedAuthEmail={verifiedAuthEmail}
          emailProofToken={emailProofToken}
          verifiedTokenEmail={verifiedTokenEmail}
          otpInput={otpInput}
          setOtpInput={setOtpInput}
          otpSuccessMessage={otpSuccessMessage}
          otpError={otpError}
          sendingOtp={sendingOtp}
          verifyingOtp={verifyingOtp}
          resendCooldown={resendCooldown}
          onClose={() => setIsOtpModalOpen(false)}
          onVerify={handleVerifyCurrentStep}
          onSendPhoneOtp={handleSendPhoneOtp}
          onSendEmailOtp={handleSendEmailOtp}
        />
      )}

      {razorpaySandboxData && (
        <RazorpayTestModal
          data={razorpaySandboxData}
          submittingOrder={submittingOrder}
          onSuccess={handleSandboxPaymentSuccess}
          onDismiss={handleSandboxPaymentDismiss}
        />
      )}
    </main>
  );
}
