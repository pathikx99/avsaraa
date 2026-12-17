"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { supabase } from "@/lib/supabaseClient";
import { Product } from "@/types/product";
import { Order } from "@/types/order";
import OrdersAccountTab from "@/components/account/OrdersAccountTab";
import { normalizePhoneNumber } from "@/lib/phoneUtils";
import { isSuperAdminUser } from "@/lib/adminConstants";
import { BodyProfile, BODY_PROFILE_PRESETS, type BodyGender, type FitPreference } from "@/types/bodyProfile";
import { recommendSizeForProduct } from "@/lib/sizeRecommendation";
import { isValidIndianPincode } from "@/lib/financials";
import { lookupPincodeLocally } from "@/lib/pincodeLookup";

const DEFAULT_PRODUCT_FALLBACK = "/images/account_hero.jpg";

interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  phone_number: string | null;
  phone_verified?: boolean | null;
  membership_tier: string;
  reward_points?: number;
  created_at?: string;
}

interface AddressItem {
  id: string;
  user_id: string;
  address_type: string;
  recipient_name: string;
  phone_number: string;
  address_line1: string;
  address_line2?: string | null;
  landmark?: string | null;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  is_default: boolean;
  created_at?: string;
}

export default function AccountPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"profile" | "orders" | "wallet" | "addresses" | "products" | "support">("profile");
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [walletData, setWalletData] = useState<{
    rewardPoints: number;
    membershipTier: string;
    giftCards: Array<{
      id: string;
      code: string;
      initial_balance: number;
      balance: number;
      is_active: boolean;
      expires_at: string | null;
      notes: string | null;
      created_at: string;
    }>;
    ledger: Array<{
      order_id: string;
      order_number: string;
      total_amount: number;
      payment_status: string;
      points_earned: number;
      points_redeemed: number;
      created_at: string;
    }>;
  } | null>(null);
  const [loadingWallet, setLoadingWallet] = useState(false);

  // Authenticated User State
  const [authUser, setAuthUser] = useState<{ id: string; email?: string } | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [addresses, setAddresses] = useState<AddressItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  // Products Catalog (Viewable by Super Admin)
  const [products, setProducts] = useState<Product[]>([]);

  // Profile Edit Mode
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editFullName, setEditFullName] = useState("");
  const [editPhoneNumber, setEditPhoneNumber] = useState("");
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Inline Contact Verification (WhatsApp Phone Verify & Real Email Linking)
  const [verifyTarget, setVerifyTarget] = useState<"phone" | "email" | null>(null);
  const [verifyEmailInput, setVerifyEmailInput] = useState("");
  const [verifyOtpInput, setVerifyOtpInput] = useState("");
  const [verifyOtpSent, setVerifyOtpSent] = useState(false);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Address Modal State
  const [showAddressModal, setShowAddressModal] = useState(false);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [accountPinLookupLoading, setAccountPinLookupLoading] = useState(false);
  const [newAddress, setNewAddress] = useState({
    recipient_name: "",
    phone_number: "",
    address_line1: "",
    address_line2: "",
    landmark: "",
    city: "",
    state: "Gujarat",
    postal_code: "",
    address_type: "Home",
    is_default: true,
  });

  // Body Profiles State (Changes 10 & 11)
  const [bodyProfiles, setBodyProfiles] = useState<BodyProfile[]>([]);
  const [activeBodyProfileId, setActiveBodyProfileId] = useState<string>("");
  const [isAddingNewBodyProfile, setIsAddingNewBodyProfile] = useState(false);
  const [isSavingBodyProfile, setIsSavingBodyProfile] = useState(false);
  const [bodyForm, setBodyForm] = useState<{
    id: string;
    profile_name: string;
    gender: BodyGender;
    height_cm: string;
    weight_kg: string;
    bust_chest_in: string;
    waist_in: string;
    hip_in: string;
    fit_preference: FitPreference;
    preferred_size: string;
    is_default: boolean;
  }>({
    id: "",
    profile_name: "My Profile",
    gender: "female",
    height_cm: "",
    weight_kg: "",
    bust_chest_in: "",
    waist_in: "",
    hip_in: "",
    fit_preference: "regular",
    preferred_size: "M",
    is_default: true,
  });

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3600);
  };

  // Fetch real profile, addresses, and verify admin authority
  const loadUserData = useCallback(async (userId: string, userEmail?: string) => {
    setIsLoading(true);

    try {
      // 0. Verify Super Admin Authority
      let adminCheck = false;
      try {
        const { data: authUserData } = await supabase.auth.getUser();
        if (authUserData?.user && isSuperAdminUser(authUserData.user)) {
          adminCheck = true;
        } else {
          const { data: adminRecord } = await supabase
            .from("admin_users")
            .select("id")
            .eq("user_id", userId)
            .eq("status", "Active")
            .eq("role", "Super Admin")
            .maybeSingle();

          if (adminRecord) {
            adminCheck = true;
          }
        }
      } catch {
        adminCheck = false;
      }
      setIsSuperAdmin(adminCheck);

      // 1. Fetch Profile
      const { data: profileData, error: profileErr } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .maybeSingle();

      if (profileErr && profileErr.code !== "PGRST116") {
        console.warn("Profiles fetch note:", profileErr.message);
      }

      if (profileData) {
        setProfile(profileData);
        setEditFullName(profileData.full_name || "");
        setEditPhoneNumber(profileData.phone_number || "");
      } else {
        const defaultProfile: UserProfile = {
          id: userId,
          full_name: userEmail ? userEmail.split("@")[0].replace(/[._]/g, " ") : "Avsaraa Member",
          email: userEmail || "",
          phone_number: null,
          membership_tier: "Member",
          created_at: new Date().toISOString(),
        };
        setProfile(defaultProfile);
        setEditFullName(defaultProfile.full_name);
      }

      // 2. Fetch Addresses
      const { data: addressData, error: addrErr } = await supabase
        .from("addresses")
        .select("*")
        .eq("user_id", userId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: false });

      if (addrErr) {
        console.warn("Addresses fetch note:", addrErr.message);
        const cached = localStorage.getItem(`avsaraa_addresses_${userId}`);
        if (cached) {
          try {
            setAddresses(JSON.parse(cached));
          } catch {
            setAddresses([]);
          }
        } else {
          setAddresses([]);
        }
      } else if (addressData) {
        setAddresses(addressData);
        localStorage.setItem(`avsaraa_addresses_${userId}`, JSON.stringify(addressData));
      }

      // 3. Fetch Products strictly from Supabase database only for Super Admin
      if (adminCheck) {
        const { data: prodData, error: prodErr } = await supabase
          .from("products")
          .select("*")
          .order("created_at", { ascending: false });

        if (prodErr) {
          console.warn("Database products query note:", prodErr.message);
          setProducts([]);
        } else if (prodData) {
          setProducts(prodData);
        } else {
          setProducts([]);
        }
      } else {
        setProducts([]);
      }

      // 4. Auto-claim any matching guest orders first, then fetch Patron Orders, Wallet & Body Profiles
      try {
        setLoadingOrders(true);
        setLoadingWallet(true);
        try {
          const claimRes = await fetch("/api/customer/claim-order", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ autoClaim: true }),
          });
          if (claimRes.ok) {
            const claimJson = await claimRes.json().catch(() => null);
            if (claimJson?.claimedCount > 0) {
              showToast(`Linked ${claimJson.claimedCount} previous guest order(s) to your account!`);
            }
          }
        } catch {
          // Non-blocking auto-claim
        }

        const [ordRes, profApiRes, walletRes] = await Promise.all([
          fetch("/api/orders"),
          fetch("/api/customer/profile"),
          fetch("/api/customer/wallet"),
        ]);
        const ordData = await ordRes.json();
        if (ordData.success && Array.isArray(ordData.orders)) {
          setOrders(ordData.orders);
        }
        if (walletRes.ok) {
          const wJson = await walletRes.json();
          if (wJson.success) {
            setWalletData({
              rewardPoints: Number(wJson.rewardPoints || 0),
              membershipTier: wJson.membershipTier || "Standard",
              giftCards: Array.isArray(wJson.giftCards) ? wJson.giftCards : [],
              ledger: Array.isArray(wJson.ledger) ? wJson.ledger : [],
            });
          }
        }
        if (profApiRes.ok) {
          const profApiData = await profApiRes.json();
          if (Array.isArray(profApiData.body_profiles)) {
            setBodyProfiles(profApiData.body_profiles);
            const first = profApiData.body_profiles.find((p: BodyProfile) => p.is_default) || profApiData.body_profiles[0];
            if (first) {
              setActiveBodyProfileId(first.id);
              setBodyForm({
                id: first.id,
                profile_name: first.profile_name || "My Profile",
                gender: first.gender || "female",
                height_cm: first.height_cm != null ? String(first.height_cm) : "",
                weight_kg: first.weight_kg != null ? String(first.weight_kg) : "",
                bust_chest_in: first.bust_chest_in != null ? String(first.bust_chest_in) : "",
                waist_in: first.waist_in != null ? String(first.waist_in) : "",
                hip_in: first.hip_in != null ? String(first.hip_in) : "",
                fit_preference: first.fit_preference || "regular",
                preferred_size: first.preferred_size || "M",
                is_default: Boolean(first.is_default),
              });
            }
          }
        }
      } catch (ordErr) {
        console.warn("Orders fetch warning:", ordErr);
      } finally {
        setLoadingOrders(false);
        setLoadingWallet(false);
      }
    } catch (err) {
      console.error("Error loading account data:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function checkAuth() {
      try {
        try {
          const tabParam = new URLSearchParams(window.location.search).get("tab");
          if (tabParam && ["profile", "orders", "wallet", "addresses", "products", "support"].includes(tabParam)) {
            if (isMounted) setActiveTab(tabParam as typeof activeTab);
          }
        } catch {
          // ignore
        }
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!isMounted) return;

        if (session?.user) {
          setAuthUser(session.user);
          await loadUserData(session.user.id, session.user.email);
        } else {
          setAuthUser(null);
          setProfile(null);
          setAddresses([]);
          setIsLoading(false);
          router.replace("/login");
        }
      } catch (err) {
        console.error("Auth check error:", err);
        if (isMounted) {
          setIsLoading(false);
          router.replace("/login");
        }
      }
    }

    checkAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (session?.user) {
        setAuthUser(session.user);
        await loadUserData(session.user.id, session.user.email);
      } else {
        setAuthUser(null);
        setProfile(null);
        setAddresses([]);
        setIsLoading(false);
        router.replace("/login");
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [loadUserData, router]);

  const selectBodyProfileForEdit = (bp: BodyProfile) => {
    setIsAddingNewBodyProfile(false);
    setActiveBodyProfileId(bp.id);
    setBodyForm({
      id: bp.id,
      profile_name: bp.profile_name || "My Profile",
      gender: bp.gender || "female",
      height_cm: bp.height_cm != null ? String(bp.height_cm) : "",
      weight_kg: bp.weight_kg != null ? String(bp.weight_kg) : "",
      bust_chest_in: bp.bust_chest_in != null ? String(bp.bust_chest_in) : "",
      waist_in: bp.waist_in != null ? String(bp.waist_in) : "",
      hip_in: bp.hip_in != null ? String(bp.hip_in) : "",
      fit_preference: bp.fit_preference || "regular",
      preferred_size: bp.preferred_size || "M",
      is_default: Boolean(bp.is_default),
    });
  };

  const startNewBodyProfile = (presetName = "") => {
    setIsAddingNewBodyProfile(true);
    setActiveBodyProfileId("");
    setBodyForm({
      id: `bp-${Date.now()}`,
      profile_name: presetName || (bodyProfiles.length === 0 ? "My Profile" : "Mother"),
      gender: "female",
      height_cm: "",
      weight_kg: "",
      bust_chest_in: "",
      waist_in: "",
      hip_in: "",
      fit_preference: "regular",
      preferred_size: "M",
      is_default: bodyProfiles.length === 0,
    });
  };

  const handleSaveBodyProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) return;
    if (!bodyForm.profile_name.trim()) {
      showToast("Please enter a profile name (e.g. My Profile, Mother, Sister, Wife)");
      return;
    }

    setIsSavingBodyProfile(true);
    try {
      const targetId = bodyForm.id || `bp-${Date.now()}`;
      const newEntry: BodyProfile = {
        id: targetId,
        profile_name: bodyForm.profile_name.trim(),
        gender: bodyForm.gender,
        height_cm: bodyForm.height_cm ? Number(bodyForm.height_cm) : null,
        weight_kg: bodyForm.weight_kg ? Number(bodyForm.weight_kg) : null,
        bust_chest_in: bodyForm.bust_chest_in ? Number(bodyForm.bust_chest_in) : null,
        waist_in: bodyForm.waist_in ? Number(bodyForm.waist_in) : null,
        hip_in: bodyForm.hip_in ? Number(bodyForm.hip_in) : null,
        fit_preference: bodyForm.fit_preference,
        preferred_size: bodyForm.preferred_size || undefined,
        is_default: bodyProfiles.length === 0 ? true : bodyForm.is_default,
      };

      const existsIdx = bodyProfiles.findIndex((p) => p.id === targetId);
      let nextList =
        existsIdx >= 0
          ? bodyProfiles.map((p, idx) => (idx === existsIdx ? newEntry : p))
          : [...bodyProfiles, newEntry];

      if (newEntry.is_default) {
        nextList = nextList.map((p) => ({ ...p, is_default: p.id === newEntry.id }));
      }

      const res = await fetch("/api/customer/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body_profiles: nextList }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.error || "Failed to save body profile");
        return;
      }

      const savedList = Array.isArray(data.body_profiles) ? (data.body_profiles as BodyProfile[]) : nextList;
      setBodyProfiles(savedList);
      setIsAddingNewBodyProfile(false);
      const savedItem = savedList.find((p) => p.id === targetId) || savedList[savedList.length - 1];
      if (savedItem) selectBodyProfileForEdit(savedItem);
      showToast(`Saved body profile for "${newEntry.profile_name}"`);
    } catch {
      showToast("Network error while saving body profile");
    } finally {
      setIsSavingBodyProfile(false);
    }
  };

  const handleDeleteBodyProfile = async (idToRemove: string) => {
    setIsSavingBodyProfile(true);
    try {
      const nextList = bodyProfiles.filter((p) => p.id !== idToRemove);
      const res = await fetch("/api/customer/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body_profiles: nextList }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const savedList = Array.isArray(data.body_profiles) ? (data.body_profiles as BodyProfile[]) : nextList;
        setBodyProfiles(savedList);
        if (savedList.length > 0) {
          selectBodyProfileForEdit(savedList[0]);
        } else {
          startNewBodyProfile("My Profile");
        }
        showToast("Body profile removed");
      }
    } catch {
      showToast("Failed to remove body profile");
    } finally {
      setIsSavingBodyProfile(false);
    }
  };

  const handleAccountPinChange = async (rawPin: string) => {
    const cleanPin = rawPin.replace(/\D/g, "").slice(0, 6);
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
      setAccountPinLookupLoading(true);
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
        // Fallback already applied
      } finally {
        setAccountPinLookupLoading(false);
      }
    }
  };

  // Handle Save Profile to Database
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) {
      showToast("Please sign in to update your profile");
      return;
    }

    const trimmedPhone = editPhoneNumber.trim();

    // Validate phone number format & uniqueness if provided
    if (trimmedPhone) {
      const phoneValidation = normalizePhoneNumber(trimmedPhone);
      if (!phoneValidation.isValid) {
        showToast(phoneValidation.error || "Please enter a valid mobile number.");
        return;
      }

      setIsSavingProfile(true);
      try {
        const valRes = await fetch("/api/auth/validate-phone", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phoneNumber: trimmedPhone,
            currentUserId: authUser.id,
          }),
        });

        const valData = await valRes.json();
        if (!valRes.ok || !valData.available) {
          showToast(
            valData.error ||
              "This phone number is already linked to another account. Please use a different phone number."
          );
          setIsSavingProfile(false);
          return;
        }
      } catch (err) {
        console.error("Phone validation check error:", err);
      }
    }

    setIsSavingProfile(true);
    try {
      const normalizedNextPhone = trimmedPhone ? normalizePhoneNumber(trimmedPhone).normalized : null;
      const res = await fetch("/api/customer/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: editFullName.trim(),
          phone_number: normalizedNextPhone,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        showToast(data.error || "Could not update profile. Please try again.");
        setIsSavingProfile(false);
        return;
      }

      setProfile((prev) =>
        prev
          ? {
              ...prev,
              full_name: data.profile?.full_name ?? editFullName.trim(),
              phone_number: data.profile?.phone_number ?? normalizedNextPhone,
              phone_verified:
                data.profile?.phone_verified !== undefined
                  ? data.profile.phone_verified
                  : normalizedNextPhone === prev.phone_number
                  ? prev.phone_verified
                  : false,
            }
          : null
      );

      setIsEditingProfile(false);
      showToast("Profile details saved successfully");
    } catch (err) {
      console.error("Failed to save profile:", err);
      showToast("Could not update profile. Please try again.");
    } finally {
      setIsSavingProfile(false);
    }
  };

  // Start / Send / Confirm WhatsApp Phone Verification or Real Email Linking
  const handleSendProfileVerifyOtp = async (mode: "phone" | "email") => {
    setVerifyError(null);
    const contact =
      mode === "phone"
        ? profile?.phone_number || editPhoneNumber.trim()
        : verifyEmailInput.trim().toLowerCase();

    if (mode === "phone") {
      const check = normalizePhoneNumber(contact || "");
      if (!check.isValid) {
        setVerifyError(check.error || "Please enter a valid 10-digit mobile number first.");
        return;
      }
    } else if (!contact || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) || contact.endsWith("@phone.avsaraa.in")) {
      setVerifyError("Please enter a valid personal email address.");
      return;
    }

    setVerifyLoading(true);
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contact: mode === "phone" ? normalizePhoneNumber(contact || "").normalized : contact,
          channel: mode === "phone" ? "whatsapp" : "email",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setVerifyError(data.error || "Failed to send verification code.");
        return;
      }
      setVerifyTarget(mode);
      setVerifyOtpSent(true);
      setVerifyOtpInput(data.debugOtp || "");
      showToast(
        mode === "phone"
          ? "WhatsApp verification code sent!"
          : `Email verification code sent to ${contact}`
      );
    } catch {
      setVerifyError("Unable to reach verification service. Please retry.");
    } finally {
      setVerifyLoading(false);
    }
  };

  const handleConfirmProfileVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTarget) return;
    if (verifyOtpInput.trim().length !== 6) {
      setVerifyError("Please enter the 6-digit verification code.");
      return;
    }

    const rawContact =
      verifyTarget === "phone"
        ? profile?.phone_number || editPhoneNumber.trim()
        : verifyEmailInput.trim().toLowerCase();
    const contact =
      verifyTarget === "phone" ? normalizePhoneNumber(rawContact || "").normalized : rawContact;

    setVerifyLoading(true);
    setVerifyError(null);
    try {
      const verifyRes = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contact,
          otp: verifyOtpInput.trim(),
          purpose: verifyTarget,
        }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData.success) {
        setVerifyError(verifyData.error || "Invalid or expired verification code.");
        return;
      }

      const token = verifyData.verificationToken || verifyData.token;
      const updatePayload =
        verifyTarget === "phone"
          ? { phone_number: contact, phone_token: token }
          : { email: contact, email_token: token };

      const saveRes = await fetch("/api/customer/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updatePayload),
      });
      const saveData = await saveRes.json();
      if (!saveRes.ok || !saveData.success) {
        setVerifyError(saveData.error || "Could not link verified contact.");
        return;
      }

      if (saveData.profile) {
        setProfile(saveData.profile as UserProfile);
      }
      setVerifyTarget(null);
      setVerifyOtpSent(false);
      setVerifyOtpInput("");
      setVerifyEmailInput("");
      window.dispatchEvent(new Event("avsaraa-auth-changed"));
      showToast(
        verifyTarget === "phone"
          ? "Mobile number verified via WhatsApp!"
          : "Email address verified & linked to your profile!"
      );

      // Re-run guest order auto-claim & wallet refresh after verifying new contact
      try {
        const claimRes = await fetch("/api/customer/claim-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ autoClaim: true }),
        });
        const claimJson = await claimRes.json().catch(() => null);
        if (claimJson?.claimedCount > 0) {
          const [ordRes, walRes] = await Promise.all([fetch("/api/orders"), fetch("/api/customer/wallet")]);
          const ordJson = await ordRes.json().catch(() => null);
          const walJson = await walRes.json().catch(() => null);
          if (ordJson?.success && Array.isArray(ordJson.orders)) setOrders(ordJson.orders);
          if (walJson?.success) {
            setWalletData({
              rewardPoints: Number(walJson.rewardPoints || 0),
              membershipTier: walJson.membershipTier || "Standard",
              giftCards: Array.isArray(walJson.giftCards) ? walJson.giftCards : [],
              ledger: Array.isArray(walJson.ledger) ? walJson.ledger : [],
            });
          }
          showToast(`Linked ${claimJson.claimedCount} previous guest order(s) to your account!`);
        }
      } catch {
        // non-blocking
      }
    } catch {
      setVerifyError("Verification failed. Please retry.");
    } finally {
      setVerifyLoading(false);
    }
  };

  // Handle Add Address to Database
  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) {
      showToast("Please sign in to save delivery addresses");
      return;
    }

    if (
      !newAddress.recipient_name.trim() ||
      !newAddress.phone_number.trim() ||
      !newAddress.address_line1.trim() ||
      !newAddress.city.trim() ||
      !newAddress.state.trim() ||
      !newAddress.postal_code.trim()
    ) {
      showToast("Please fill in all required address fields");
      return;
    }

    const phoneValidation = normalizePhoneNumber(newAddress.phone_number);
    if (!phoneValidation.isValid) {
      showToast(phoneValidation.error || "Please enter a valid 10-digit mobile number.");
      return;
    }

    if (!isValidIndianPincode(newAddress.postal_code)) {
      showToast("Invalid PIN code. Please enter a valid 6-digit Indian PIN code.");
      return;
    }

    setIsSavingAddress(true);

    const addressPayload = {
      address_type: newAddress.address_type,
      recipient_name: newAddress.recipient_name.trim(),
      phone_number: phoneValidation.normalized,
      address_line1: newAddress.address_line1.trim(),
      address_line2: newAddress.address_line2.trim() || null,
      landmark: newAddress.landmark.trim() || null,
      city: newAddress.city.trim(),
      state: newAddress.state.trim(),
      postal_code: newAddress.postal_code.trim(),
      country: "India",
      is_default: addresses.length === 0 ? true : newAddress.is_default,
    };

    try {
      const res = await fetch("/api/customer/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(addressPayload),
      });
      const json = await res.json().catch(() => null);

      if (!res.ok || !json?.success || !json?.address) {
        showToast(json?.error || "Could not save delivery address. Please retry.");
        return;
      }

      const saved = json.address as AddressItem;
      const updated = addressPayload.is_default
        ? [saved, ...addresses.map((a) => ({ ...a, is_default: false }))]
        : [...addresses, saved];
      setAddresses(updated);
      localStorage.setItem(`avsaraa_addresses_${authUser.id}`, JSON.stringify(updated));

      showToast("Delivery address saved");
      setShowAddressModal(false);
      setNewAddress({
        recipient_name: "",
        phone_number: "",
        address_line1: "",
        address_line2: "",
        landmark: "",
        city: "",
        state: "Gujarat",
        postal_code: "",
        address_type: "Home",
        is_default: false,
      });
    } catch (err) {
      console.error("Address save error:", err);
      showToast("Failed to save address");
    } finally {
      setIsSavingAddress(false);
    }
  };

  // Handle Delete Address
  const handleDeleteAddress = async (addressId: string) => {
    if (!authUser) return;

    try {
      const res = await fetch(`/api/customer/addresses?id=${encodeURIComponent(addressId)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        showToast("Could not remove address");
        return;
      }
      const filtered = addresses.filter((a) => a.id !== addressId);
      setAddresses(filtered);
      localStorage.setItem(`avsaraa_addresses_${authUser.id}`, JSON.stringify(filtered));
      showToast("Address deleted");
    } catch (err) {
      console.error("Failed to delete address:", err);
      showToast("Could not remove address");
    }
  };

  // Handle Set Default Address
  const handleSetDefaultAddress = async (addressId: string) => {
    if (!authUser) return;

    try {
      const res = await fetch("/api/customer/addresses", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: addressId, is_default: true }),
      });
      if (!res.ok) {
        showToast("Could not update default address");
        return;
      }

      const updated = addresses.map((a) => ({
        ...a,
        is_default: a.id === addressId,
      }));
      setAddresses(updated);
      localStorage.setItem(`avsaraa_addresses_${authUser.id}`, JSON.stringify(updated));
      showToast("Default address updated");
    } catch (err) {
      console.error("Failed to set default address:", err);
    }
  };



  // Handle Sign Out
  const handleSignOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      await supabase.auth.signOut();
      setAuthUser(null);
      setProfile(null);
      setAddresses([]);
      showToast("Signed out safely");
      router.replace("/login");
      router.refresh();
    } catch {
      router.replace("/login");
    }
  };

  const getInitials = (name?: string | null) => {
    if (!name) return "✦";
    const parts = name.trim().split(" ");
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  if (isLoading) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#F7F2EE",
        }}
      >
        <Header />
        <main style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "80px 24px" }}>
          <p style={{ color: "#8E7D70", fontSize: "14px" }}>Loading your account...</p>
        </main>
        <Footer />
      </div>
    );
  }

  if (!authUser) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#F7F2EE",
        }}
      >
        <Header />
        <main style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "80px 24px" }}>
          <div style={{ textAlign: "center" }}>
            <p style={{ color: "#261B13", fontSize: "16px", marginBottom: "8px" }}>Redirecting to Sign In...</p>
            <p style={{ color: "#8E7D70", fontSize: "13px" }}>Please sign in to view your account.</p>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        backgroundColor: "#F7F2EE",
      }}
    >
      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: "fixed",
            top: "24px",
            left: "50%",
            transform: "translateX(-50%)",
            background: "#261B13",
            color: "#FAF6F0",
            padding: "11px 24px",
            borderRadius: "12px",
            fontSize: "13px",
            zIndex: 1000,
            textAlign: "center",
            boxShadow: "0 10px 30px rgba(38, 27, 19, 0.4)",
            animation: "fadeIn 0.25s ease",
            maxWidth: "90vw",
            letterSpacing: "0.02em",
          }}
        >
          {toastMessage}
        </div>
      )}

      {/* Official Header */}
      <Header />

      <main style={{ flex: 1, paddingBottom: "70px" }}>
        {/* Profile Header Hero */}
        <div
          style={{
            backgroundColor: "#FAF7F2",
            borderBottom: "1px solid #E6DACF",
            position: "relative",
            overflow: "hidden",
            padding: "40px 24px 32px 24px",
          }}
        >
          {/* Subtle Corner Botanical Flower */}
          <div
            style={{
              position: "absolute",
              right: "-25px",
              top: "-25px",
              width: "160px",
              height: "160px",
              pointerEvents: "none",
              opacity: 0.65,
            }}
          >
            <Image
              src="/images/botanical_flowers.jpg"
              alt=""
              fill
              sizes="160px"
              style={{ objectFit: "contain", mixBlendMode: "multiply" }}
            />
          </div>

          <div
            style={{
              maxWidth: "1100px",
              margin: "0 auto",
              position: "relative",
              zIndex: 1,
            }}
          >
            {/* Breadcrumb */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "11.5px",
                color: "#866951",
                marginBottom: "24px",
                textTransform: "uppercase",
                letterSpacing: "0.12em",
                fontWeight: 600,
              }}
            >
              <Link href="/" style={{ opacity: 0.7 }}>
                Home
              </Link>
              <span>›</span>
              <span style={{ color: "#866951" }}>My Account</span>
            </div>

            {/* Profile Info Card */}
            <div
              style={{
                display: "flex",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "24px",
                flexWrap: "wrap",
              }}
            >
              {/* User Details */}
              <div style={{ display: "flex", alignItems: "center", gap: "22px", flexWrap: "wrap" }}>
                <div
                  style={{
                    width: "80px",
                    height: "80px",
                    borderRadius: "50%",
                    background: "radial-gradient(circle at 35% 35%, #D4BEAA 0%, #866951 100%)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#FFFFFF",
                    fontFamily: "var(--font-serif), Georgia, serif",
                    fontSize: "26px",
                    fontWeight: 600,
                    boxShadow: "0 8px 24px rgba(134, 105, 81, 0.28)",
                    border: "2px solid #FFFFFF",
                    flexShrink: 0,
                  }}
                >
                  {getInitials(profile?.full_name)}
                </div>

                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "4px" }}>
                    <h1
                      style={{
                        fontFamily: "var(--font-serif), Georgia, serif",
                        fontSize: "clamp(24px, 3.5vw, 32px)",
                        fontWeight: 500,
                        color: "#261B13",
                        textTransform: "capitalize",
                        lineHeight: 1.15,
                      }}
                    >
                      {profile?.full_name || "Member"}
                    </h1>
                    <span className="luxury-badge">
                      {isSuperAdmin ? "👑 SUPER ADMIN" : `✦ ${profile?.membership_tier || "MEMBER"}`}
                    </span>
                  </div>

                  <p style={{ fontSize: "13.5px", color: "#6E5B4E", marginBottom: "3px" }}>
                    {[
                      profile?.phone_number,
                      (() => {
                        const rawEmail = profile?.email || authUser.email || "";
                        return rawEmail && !rawEmail.endsWith("@phone.avsaraa.in") ? rawEmail : null;
                      })(),
                    ]
                      .filter(Boolean)
                      .join(" • ") || "Avsaraa Member"}
                  </p>
                  <p style={{ fontSize: "12px", color: isSuperAdmin ? "#866951" : "#A88B70", fontWeight: isSuperAdmin ? 600 : 400 }}>
                    {isSuperAdmin ? "👑 Master Authority Administrator" : "✦ Verified Customer Member"}
                  </p>
                </div>
              </div>

              {/* Header Actions */}
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                {isSuperAdmin && (
                  <Link
                    href="/admin"
                    className="avsaraa-btn-primary"
                    style={{
                      height: "40px",
                      padding: "0 18px",
                      fontSize: "12px",
                      fontWeight: 600,
                      letterSpacing: "0.06em",
                      textTransform: "uppercase",
                      width: "auto",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      textDecoration: "none",
                    }}
                  >
                    <span>👑 Admin Portal</span>
                    <span>→</span>
                  </Link>
                )}
                <button
                  onClick={handleSignOut}
                  className="avsaraa-btn-outline"
                  style={{
                    height: "40px",
                    padding: "0 20px",
                    fontSize: "12px",
                    fontWeight: 600,
                    letterSpacing: "0.06em",
                    textTransform: "uppercase",
                    backgroundColor: "#FFFFFF",
                    width: "auto",
                  }}
                >
                  <span>Logout</span>
                  <span>→</span>
                </button>
              </div>
            </div>

            {/* Quick Metrics Bar */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                gap: "14px",
                marginTop: "28px",
              }}
            >
              {[
                { label: "Status", value: isSuperAdmin ? "👑 Super Admin" : "Active Member" },
                { label: "Saved Addresses", value: `${addresses.length} Saved` },
                { label: "Account Role", value: isSuperAdmin ? "Master Control" : `✦ ${profile?.membership_tier || "Member"}` },
                { label: "Atelier", value: "India (Online Store)" },
              ].map((stat, i) => (
                <div
                  key={i}
                  style={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #E8DED3",
                    borderRadius: "14px",
                    padding: "14px 18px",
                    boxShadow: "0 4px 15px rgba(38,27,19,0.02)",
                  }}
                >
                  <span style={{ display: "block", fontSize: "10.5px", color: "#8E7D70", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: "2px" }}>
                    {stat.label}
                  </span>
                  <span
                    style={{
                      fontFamily: "var(--font-serif), Georgia, serif",
                      fontSize: "18px",
                      fontWeight: 600,
                      color: "#261B13",
                    }}
                  >
                    {stat.value}
                  </span>
                </div>
              ))}
            </div>

            {/* Super Admin Executive Notice Banner */}
            {isSuperAdmin && (
              <div
                style={{
                  marginTop: "20px",
                  backgroundColor: "#261B13",
                  color: "#FAF7F2",
                  borderRadius: "16px",
                  padding: "18px 24px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "14px",
                  boxShadow: "0 10px 30px rgba(38,27,19,0.18)",
                }}
              >
                <div>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: "#D4BEAA", letterSpacing: "0.1em", textTransform: "uppercase", display: "block", marginBottom: "4px" }}>
                    👑 Master Authority Access
                  </span>
                  <p style={{ fontSize: "13px", color: "#E6DACF", margin: 0, lineHeight: 1.5 }}>
                    You have exclusive administrative rights to add products, modify pricing, inspect inquiries, and oversee customer accounts.
                  </p>
                </div>
                <Link
                  href="/admin"
                  style={{
                    backgroundColor: "#FAF7F2",
                    color: "#261B13",
                    padding: "10px 20px",
                    borderRadius: "10px",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    textDecoration: "none",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    flexShrink: 0,
                  }}
                >
                  <span>Open Admin Portal</span>
                  <span>→</span>
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Horizontal Tabs (< 900px) */}
        <div
          className="mobile-only"
          style={{
            backgroundColor: "#FFFFFF",
            borderBottom: "1px solid #E8DED3",
            position: "sticky",
            top: "57px",
            zIndex: 40,
            width: "100%",
          }}
        >
          <div
            className="no-scrollbar"
            style={{
              padding: "0 16px",
              display: "flex",
              gap: "24px",
              overflowX: "auto",
              whiteSpace: "nowrap",
            }}
          >
            {[
              { id: "profile", label: "My Profile" },
              { id: "orders", label: `My Orders (${orders.length})` },
              { id: "wallet", label: `Rewards & Wallet (${walletData?.rewardPoints ?? profile?.reward_points ?? 0} pts)` },
              { id: "addresses", label: `Addresses (${addresses.length})` },
              ...(isSuperAdmin ? [{ id: "products", label: `Catalog (${products.length})` }] : []),
              { id: "support", label: "Help & Support" },
            ].map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as typeof activeTab)}
                  style={{
                    padding: "16px 4px",
                    fontSize: "13.5px",
                    fontWeight: isActive ? 600 : 500,
                    color: isActive ? "#261B13" : "#8E7D70",
                    borderBottom: isActive ? "2px solid #866951" : "2px solid transparent",
                    cursor: "pointer",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Content Layout (Desktop 2-Column or Mobile Stack) */}
        <div
          style={{
            maxWidth: "1100px",
            margin: "32px auto 0 auto",
            padding: "0 24px",
            display: "flex",
            gap: "32px",
            alignItems: "flex-start",
          }}
        >
          {/* Desktop Left Sidebar Navigation (min-width: 900px) */}
          <aside
            className="desktop-only"
            style={{
              width: "280px",
              flexShrink: 0,
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <div
              style={{
                backgroundColor: "#FFFFFF",
                border: "1px solid #E8DED3",
                borderRadius: "18px",
                padding: "14px",
                boxShadow: "0 6px 20px -6px rgba(38,27,19,0.04)",
              }}
            >
              <span
                style={{
                  display: "block",
                  fontSize: "11px",
                  fontWeight: 600,
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  color: "#866951",
                  padding: "8px 12px",
                  marginBottom: "4px",
                }}
              >
                MENU
              </span>

              {[
                { id: "profile", label: "My Profile", icon: "✦" },
                { id: "orders", label: `My Orders (${orders.length})`, icon: "🛍️" },
                { id: "wallet", label: "Rewards & Store Credit", icon: "🎁" },
                { id: "addresses", label: `Addresses (${addresses.length})`, icon: "📍" },
                ...(isSuperAdmin ? [{ id: "products", label: `Catalog (${products.length})`, icon: "👗" }] : []),
                { id: "support", label: "Help & Support", icon: "💬" },
              ].map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as typeof activeTab)}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "12px 14px",
                      borderRadius: "10px",
                      fontSize: "13.5px",
                      fontWeight: isActive ? 600 : 500,
                      backgroundColor: isActive ? "#F2EBE3" : "transparent",
                      color: isActive ? "#261B13" : "#6E5B4E",
                      border: "none",
                      cursor: "pointer",
                      transition: "all 0.2s ease",
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <span style={{ fontSize: "14px" }}>{tab.icon}</span>
                      <span>{tab.label}</span>
                    </span>
                    {isActive && <span style={{ color: "#866951", fontSize: "14px" }}>•</span>}
                  </button>
                );
              })}
            </div>

            {/* Member Benefits Card */}
            <div
              style={{
                backgroundColor: "#FAF7F2",
                border: "1px solid #E6DACF",
                borderRadius: "16px",
                padding: "18px 20px",
              }}
            >
              <span style={{ fontSize: "11px", fontWeight: 600, color: "#866951", letterSpacing: "0.1em", textTransform: "uppercase" }}>
                MEMBER BENEFITS
              </span>
              <p style={{ fontSize: "13px", color: "#6E5B4E", lineHeight: 1.5, marginTop: "6px" }}>
                Save body measurements for smart size suggestions and apply promo code FREESHIP in your shopping bag for free delivery.
              </p>
            </div>
          </aside>

          {/* Right Main Stage Content Panel */}
          <div style={{ flex: 1, width: "100%", maxWidth: "800px" }}>
            {/* 1. PROFILE DETAILS TAB */}
            {activeTab === "profile" && (
              <div className="fade-in-up">
                <div
                  style={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #E8DED3",
                    borderRadius: "20px",
                    padding: "32px 28px",
                    boxShadow: "0 8px 30px -8px rgba(38,27,19,0.04)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
                    <div>
                      <span style={{ fontSize: "11px", color: "#866951", fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", display: "block" }}>
                        YOUR DETAILS
                      </span>
                      <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "24px", color: "#261B13" }}>
                        Personal Details
                      </h3>
                    </div>

                    {authUser && (
                      <button
                        type="button"
                        onClick={() => setIsEditingProfile(!isEditingProfile)}
                        style={{
                          fontSize: "12.5px",
                          fontWeight: 600,
                          color: "#866951",
                          textDecoration: "underline",
                          cursor: "pointer",
                          padding: "6px 12px",
                          borderRadius: "8px",
                          backgroundColor: "#FAF7F2",
                          border: "1px solid #E6DACF",
                        }}
                      >
                        {isEditingProfile ? "Cancel" : "Edit Details"}
                      </button>
                    )}
                  </div>

                  {isEditingProfile ? (
                    <form onSubmit={handleSaveProfile} style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
                      <div>
                        <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
                          Full Name *
                        </label>
                        <input
                          type="text"
                          value={editFullName}
                          onChange={(e) => setEditFullName(e.target.value)}
                          required
                          style={{
                            width: "100%",
                            height: "46px",
                            padding: "0 16px",
                            border: "1px solid #CFBEAD",
                            borderRadius: "10px",
                            fontSize: "14px",
                            backgroundColor: "#FCFAF7",
                          }}
                        />
                      </div>

                      <div>
                        <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
                          Mobile Number
                        </label>
                        <input
                          type="tel"
                          value={editPhoneNumber}
                          onChange={(e) => setEditPhoneNumber(e.target.value)}
                          placeholder="+91 98765 43210"
                          style={{
                            width: "100%",
                            height: "46px",
                            padding: "0 16px",
                            border: "1px solid #CFBEAD",
                            borderRadius: "10px",
                            fontSize: "14px",
                            backgroundColor: "#FCFAF7",
                          }}
                        />
                      </div>

                      <div>
                        <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "6px" }}>
                          Email Address
                        </label>
                        {(() => {
                          const rawEmail = profile?.email || authUser?.email || "";
                          const hasRealEmail = Boolean(rawEmail && !rawEmail.endsWith("@phone.avsaraa.in"));
                          return (
                            <input
                              type="email"
                              value={hasRealEmail ? rawEmail : "Not added yet — add below via OTP"}
                              disabled
                              style={{
                                width: "100%",
                                height: "46px",
                                padding: "0 16px",
                                border: "1px solid #E8DED3",
                                backgroundColor: "#F7F2EE",
                                borderRadius: "10px",
                                fontSize: "14px",
                                color: "#8E7D70",
                              }}
                            />
                          );
                        })()}
                      </div>

                      <button
                        type="submit"
                        disabled={isSavingProfile}
                        className="avsaraa-btn-primary"
                        style={{ height: "48px", fontSize: "13.5px", marginTop: "10px" }}
                      >
                        {isSavingProfile ? "Saving..." : "Save Details"}
                      </button>
                    </form>
                  ) : (
                    <>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "20px", marginBottom: "24px" }}>
                      <div style={{ backgroundColor: "#FAF7F2", padding: "16px", borderRadius: "12px", border: "1px solid #EFE6DC" }}>
                        <span style={{ fontSize: "11px", color: "#8E7D70", display: "block", textTransform: "uppercase", letterSpacing: "0.06em" }}>Full Name</span>
                        <span style={{ fontSize: "15px", fontWeight: 600, color: "#261B13", textTransform: "capitalize", marginTop: "2px", display: "block" }}>
                          {profile?.full_name || (authUser ? "Member" : "Guest User")}
                        </span>
                      </div>

                      <div style={{ backgroundColor: "#FAF7F2", padding: "16px", borderRadius: "12px", border: "1px solid #EFE6DC" }}>
                        <span style={{ fontSize: "11px", color: "#8E7D70", display: "block", textTransform: "uppercase", letterSpacing: "0.06em" }}>Mobile Number</span>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", marginTop: "2px" }}>
                          <span style={{ fontSize: "15px", fontWeight: 600, color: "#261B13" }}>
                            {profile?.phone_number || "Not provided"}
                          </span>
                          {profile?.phone_number && (
                            profile.phone_verified ? (
                              <span style={{ fontSize: "10.5px", fontWeight: 700, color: "#1E5E3A", backgroundColor: "rgba(30, 94, 58, 0.12)", padding: "2px 8px", borderRadius: "999px" }}>
                                ✓ Verified
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setVerifyTarget("phone");
                                  setVerifyOtpSent(false);
                                  setVerifyError(null);
                                  void handleSendProfileVerifyOtp("phone");
                                }}
                                disabled={verifyLoading}
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  color: "#1E5E3A",
                                  backgroundColor: "#FFFFFF",
                                  border: "1px solid #1E5E3A",
                                  padding: "3px 9px",
                                  borderRadius: "999px",
                                  cursor: "pointer",
                                }}
                              >
                                Verify via WhatsApp
                              </button>
                            )
                          )}
                        </div>
                      </div>

                      <div style={{ backgroundColor: "#FAF7F2", padding: "16px", borderRadius: "12px", border: "1px solid #EFE6DC" }}>
                        <span style={{ fontSize: "11px", color: "#8E7D70", display: "block", textTransform: "uppercase", letterSpacing: "0.06em" }}>Email Address</span>
                        {(() => {
                          const rawEmail = profile?.email || authUser?.email || "";
                          const hasRealEmail = Boolean(rawEmail && !rawEmail.endsWith("@phone.avsaraa.in"));
                          return hasRealEmail ? (
                            <span style={{ fontSize: "15px", fontWeight: 600, color: "#261B13", marginTop: "2px", display: "block", wordBreak: "break-word" }}>
                              {rawEmail}
                            </span>
                          ) : (
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", marginTop: "2px" }}>
                              <span style={{ fontSize: "13px", fontWeight: 500, color: "#8E7D70" }}>Not added yet</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setVerifyTarget("email");
                                  setVerifyOtpSent(false);
                                  setVerifyError(null);
                                }}
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  color: "#866951",
                                  backgroundColor: "#FFFFFF",
                                  border: "1px solid #866951",
                                  padding: "3px 9px",
                                  borderRadius: "999px",
                                  cursor: "pointer",
                                }}
                              >
                                + Add &amp; Verify Email
                              </button>
                            </div>
                          );
                        })()}
                      </div>

                      <div style={{ backgroundColor: "#FAF7F2", padding: "16px", borderRadius: "12px", border: "1px solid #EFE6DC" }}>
                        <span style={{ fontSize: "11px", color: "#8E7D70", display: "block", textTransform: "uppercase", letterSpacing: "0.06em" }}>Account Type</span>
                        <span style={{ fontSize: "15px", fontWeight: 600, color: "#866951", marginTop: "2px", display: "block" }}>
                          ✦ {profile?.membership_tier || "Member"}
                        </span>
                      </div>
                    </div>

                    {/* Inline Contact Verification Panel (Phone Verify or Email Linking) */}
                    {verifyTarget && (
                      <div
                        style={{
                          backgroundColor: "#FAF7F2",
                          border: "1px solid #C5A059",
                          borderRadius: "14px",
                          padding: "16px 18px",
                          marginBottom: "20px",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                          <strong style={{ fontSize: "13.5px", color: "#261B13" }}>
                            {verifyTarget === "phone"
                              ? `Verify Mobile (${profile?.phone_number || editPhoneNumber})`
                              : "Link & Verify Your Email Address"}
                          </strong>
                          <button
                            type="button"
                            onClick={() => {
                              setVerifyTarget(null);
                              setVerifyOtpSent(false);
                              setVerifyError(null);
                            }}
                            style={{ background: "none", border: "none", color: "#866951", cursor: "pointer", fontSize: "12px", textDecoration: "underline" }}
                          >
                            Close
                          </button>
                        </div>

                        {verifyTarget === "email" && !verifyOtpSent && (
                          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                            <input
                              type="email"
                              placeholder="you@example.com"
                              value={verifyEmailInput}
                              onChange={(e) => setVerifyEmailInput(e.target.value)}
                              style={{ flex: 1, minWidth: "200px", height: "40px", padding: "0 12px", borderRadius: "8px", border: "1px solid #CFBEAD", backgroundColor: "#FFFFFF", fontSize: "13px" }}
                            />
                            <button
                              type="button"
                              disabled={verifyLoading}
                              onClick={() => void handleSendProfileVerifyOtp("email")}
                              className="avsaraa-btn-primary"
                              style={{ height: "40px", padding: "0 16px", fontSize: "12px", width: "auto" }}
                            >
                              {verifyLoading ? "Sending..." : "Send Email Code"}
                            </button>
                          </div>
                        )}

                        {verifyOtpSent && (
                          <form onSubmit={handleConfirmProfileVerifyOtp} style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              placeholder="Enter 6-digit OTP"
                              value={verifyOtpInput}
                              onChange={(e) => setVerifyOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6))}
                              style={{ width: "170px", height: "40px", padding: "0 12px", borderRadius: "8px", border: "1px solid #1E5E3A", backgroundColor: "#FFFFFF", fontSize: "14px", fontWeight: 700, letterSpacing: "4px", textAlign: "center" }}
                            />
                            <button
                              type="submit"
                              disabled={verifyLoading || verifyOtpInput.trim().length !== 6}
                              className="avsaraa-btn-primary"
                              style={{ height: "40px", padding: "0 18px", fontSize: "12px", width: "auto" }}
                            >
                              {verifyLoading ? "Verifying..." : "Verify & Link"}
                            </button>
                          </form>
                        )}

                        {verifyError && (
                          <p style={{ margin: "8px 0 0", fontSize: "12px", color: "#9A2226" }}>{verifyError}</p>
                        )}
                      </div>
                    )}
                    </>
                  )}

                  <div style={{ borderTop: "1px solid #EFE6DC", paddingTop: "20px", display: "flex", gap: "14px", flexWrap: "wrap" }}>
                    <Link
                      href="/about"
                      className="avsaraa-btn-outline"
                      style={{ flex: 1, height: "44px", fontSize: "13px", minWidth: "160px" }}
                    >
                      About Us
                    </Link>
                    <Link
                      href="/contact"
                      className="avsaraa-btn-primary"
                      style={{ flex: 1, height: "44px", fontSize: "13px", minWidth: "160px" }}
                    >
                      Contact Us
                    </Link>
                  </div>
                </div>

                {/* Changes 10 & 11: Body Details & Multiple Family Profiles */}
                <div
                  style={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #E8DED3",
                    borderRadius: "20px",
                    padding: "28px",
                    marginTop: "24px",
                    boxShadow: "0 8px 30px -8px rgba(38,27,19,0.04)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px", marginBottom: "18px" }}>
                    <div>
                      <span style={{ fontSize: "11px", color: "#866951", fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", display: "block" }}>
                        PERSONAL &amp; FAMILY FIT PROFILES
                      </span>
                      <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "22px", color: "#261B13", margin: "2px 0 4px" }}>
                        Body Details &amp; Size Preferences
                      </h3>
                      <p style={{ fontSize: "12.5px", color: "#6E5B4E", margin: 0 }}>
                        Save multiple body profiles (e.g., My Profile, Mother, Sister, Wife) for automatic &ldquo;Suggest Size for You&rdquo; recommendations on products.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => startNewBodyProfile("")}
                      className="avsaraa-btn-outline"
                      style={{ height: "38px", padding: "0 16px", fontSize: "12px", width: "auto", backgroundColor: "#FAF7F2" }}
                    >
                      + Add Body Profile
                    </button>
                  </div>

                  {/* Existing Saved Profile Pills + Presets */}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "18px" }}>
                    {bodyProfiles.map((bp) => {
                      const active = !isAddingNewBodyProfile && activeBodyProfileId === bp.id;
                      return (
                        <button
                          key={bp.id}
                          type="button"
                          onClick={() => selectBodyProfileForEdit(bp)}
                          style={{
                            padding: "7px 14px",
                            borderRadius: "999px",
                            border: active ? "1.5px solid #261B13" : "1px solid #DFD2C4",
                            backgroundColor: active ? "#261B13" : "#FAF7F2",
                            color: active ? "#FAF7F2" : "#261B13",
                            fontSize: "12px",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          {bp.profile_name}{bp.is_default ? " ★" : ""}
                        </button>
                      );
                    })}

                    {BODY_PROFILE_PRESETS.filter(
                      (preset) => !bodyProfiles.some((bp) => bp.profile_name.toLowerCase() === preset.toLowerCase())
                    ).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => startNewBodyProfile(preset)}
                        style={{
                          padding: "7px 12px",
                          borderRadius: "999px",
                          border: "1px dashed #C5A059",
                          backgroundColor: "#FFFFFF",
                          color: "#866951",
                          fontSize: "11.5px",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>

                  <form onSubmit={handleSaveBodyProfile} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
                      <div>
                        <label htmlFor="bp_profile_name" style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                          Profile Name *
                        </label>
                        <input
                          id="bp_profile_name"
                          type="text"
                          required
                          placeholder="My Profile, Mother, Sister, Wife..."
                          value={bodyForm.profile_name}
                          onChange={(e) => setBodyForm({ ...bodyForm, profile_name: e.target.value })}
                          style={{ width: "100%", height: "42px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "13.5px", backgroundColor: "#FCFAF7" }}
                        />
                      </div>

                      <div>
                        <label htmlFor="bp_gender" style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                          Gender
                        </label>
                        <select
                          id="bp_gender"
                          value={bodyForm.gender}
                          onChange={(e) => setBodyForm({ ...bodyForm, gender: e.target.value as BodyGender })}
                          style={{ width: "100%", height: "42px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "13.5px", backgroundColor: "#FCFAF7" }}
                        >
                          <option value="female">Female</option>
                          <option value="male">Male</option>
                          <option value="other">Other</option>
                        </select>
                      </div>

                      <div>
                        <label htmlFor="bp_fit_preference" style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                          Fit Preference
                        </label>
                        <select
                          id="bp_fit_preference"
                          value={bodyForm.fit_preference}
                          onChange={(e) => setBodyForm({ ...bodyForm, fit_preference: e.target.value as FitPreference })}
                          style={{ width: "100%", height: "42px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "13.5px", backgroundColor: "#FCFAF7" }}
                        >
                          <option value="snug">Tailored / Snug Fit</option>
                          <option value="regular">Regular / Standard Fit</option>
                          <option value="relaxed">Relaxed / Comfort Fit</option>
                        </select>
                      </div>

                      <div>
                        <label htmlFor="bp_preferred_size" style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                          Usual Size
                        </label>
                        <select
                          id="bp_preferred_size"
                          value={bodyForm.preferred_size}
                          onChange={(e) => setBodyForm({ ...bodyForm, preferred_size: e.target.value })}
                          style={{ width: "100%", height: "42px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "13.5px", backgroundColor: "#FCFAF7" }}
                        >
                          {["XS", "S", "M", "L", "XL", "XXL", "XXXL"].map((sz) => (
                            <option key={sz} value={sz}>{sz}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "12px" }}>
                      <div>
                        <label htmlFor="bp_height" style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                          Height (cm)
                        </label>
                        <input
                          id="bp_height"
                          type="number"
                          min={90}
                          max={240}
                          step="0.5"
                          placeholder="e.g. 162"
                          value={bodyForm.height_cm}
                          onChange={(e) => setBodyForm({ ...bodyForm, height_cm: e.target.value })}
                          style={{ width: "100%", height: "42px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "13.5px", backgroundColor: "#FCFAF7" }}
                        />
                      </div>

                      <div>
                        <label htmlFor="bp_weight" style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                          Weight (kg)
                        </label>
                        <input
                          id="bp_weight"
                          type="number"
                          min={25}
                          max={220}
                          step="0.5"
                          placeholder="e.g. 58"
                          value={bodyForm.weight_kg}
                          onChange={(e) => setBodyForm({ ...bodyForm, weight_kg: e.target.value })}
                          style={{ width: "100%", height: "42px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "13.5px", backgroundColor: "#FCFAF7" }}
                        />
                      </div>

                      <div>
                        <label htmlFor="bp_bust" style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                          Bust / Chest (in)
                        </label>
                        <input
                          id="bp_bust"
                          type="number"
                          min={24}
                          max={65}
                          step="0.5"
                          placeholder="e.g. 36"
                          value={bodyForm.bust_chest_in}
                          onChange={(e) => setBodyForm({ ...bodyForm, bust_chest_in: e.target.value })}
                          style={{ width: "100%", height: "42px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "13.5px", backgroundColor: "#FCFAF7" }}
                        />
                      </div>

                      <div>
                        <label htmlFor="bp_waist" style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                          Waist (in)
                        </label>
                        <input
                          id="bp_waist"
                          type="number"
                          min={20}
                          max={60}
                          step="0.5"
                          placeholder="e.g. 30"
                          value={bodyForm.waist_in}
                          onChange={(e) => setBodyForm({ ...bodyForm, waist_in: e.target.value })}
                          style={{ width: "100%", height: "42px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "13.5px", backgroundColor: "#FCFAF7" }}
                        />
                      </div>

                      <div>
                        <label htmlFor="bp_hip" style={{ display: "block", fontSize: "11.5px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                          Hip (in)
                        </label>
                        <input
                          id="bp_hip"
                          type="number"
                          min={24}
                          max={70}
                          step="0.5"
                          placeholder="e.g. 40"
                          value={bodyForm.hip_in}
                          onChange={(e) => setBodyForm({ ...bodyForm, hip_in: e.target.value })}
                          style={{ width: "100%", height: "42px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "13.5px", backgroundColor: "#FCFAF7" }}
                        />
                      </div>
                    </div>

                    {/* Live Calculated Fit Preview */}
                    <div
                      style={{
                        padding: "12px 14px",
                        borderRadius: "12px",
                        backgroundColor: "#FAF7F2",
                        border: "1px solid #E6DACF",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "8px",
                        fontSize: "12.5px",
                        color: "#261B13",
                      }}
                    >
                      <span>
                        ✦{" "}
                        {
                          recommendSizeForProduct(
                            {
                              profile_name: bodyForm.profile_name,
                              gender: bodyForm.gender,
                              height_cm: bodyForm.height_cm ? Number(bodyForm.height_cm) : null,
                              weight_kg: bodyForm.weight_kg ? Number(bodyForm.weight_kg) : null,
                              bust_chest_in: bodyForm.bust_chest_in ? Number(bodyForm.bust_chest_in) : null,
                              waist_in: bodyForm.waist_in ? Number(bodyForm.waist_in) : null,
                              hip_in: bodyForm.hip_in ? Number(bodyForm.hip_in) : null,
                              fit_preference: bodyForm.fit_preference,
                              preferred_size: bodyForm.preferred_size,
                            },
                            ["XS", "S", "M", "L", "XL", "XXL", "XXXL"]
                          ).summary
                        }
                      </span>

                      <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer", fontSize: "12px", color: "#5A4535" }}>
                        <input
                          type="checkbox"
                          checked={bodyForm.is_default}
                          onChange={(e) => setBodyForm({ ...bodyForm, is_default: e.target.checked })}
                        />
                        <span>Default profile</span>
                      </label>
                    </div>

                    <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
                      <button
                        type="submit"
                        disabled={isSavingBodyProfile}
                        className="avsaraa-btn-primary"
                        style={{ height: "44px", padding: "0 24px", fontSize: "13px", width: "auto" }}
                      >
                        {isSavingBodyProfile ? "Saving..." : "Save Body Profile"}
                      </button>

                      {!isAddingNewBodyProfile && bodyProfiles.some((p) => p.id === bodyForm.id) && (
                        <button
                          type="button"
                          disabled={isSavingBodyProfile}
                          onClick={() => handleDeleteBodyProfile(bodyForm.id)}
                          className="avsaraa-btn-outline"
                          style={{ height: "44px", padding: "0 18px", fontSize: "12.5px", width: "auto", color: "#8A181A", borderColor: "#E8C9C9" }}
                        >
                          Remove Profile
                        </button>
                      )}
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* 2. MY ORDERS TAB & 7-DAY EXCHANGE */}
            {activeTab === "orders" && (
              <OrdersAccountTab
                orders={orders}
                loadingOrders={loadingOrders}
                onOrdersUpdate={(updated) => setOrders(updated)}
                onRefreshOrders={async () => {
                  const res = await fetch("/api/orders").catch(() => null);
                  const json = await res?.json().catch(() => null);
                  if (json?.success && Array.isArray(json.orders)) {
                    setOrders(json.orders);
                  }
                }}
                showToast={showToast}
              />
            )}

            {/* 2B. REWARDS & STORE CREDIT WALLET TAB */}
            {activeTab === "wallet" && (
              <div className="fade-in-up" style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
                <div>
                  <span style={{ fontSize: "11px", color: "#866951", fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", display: "block" }}>
                    LOYALTY &amp; STORE CREDIT
                  </span>
                  <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "24px", color: "#261B13", margin: "2px 0 0" }}>
                    Rewards &amp; Gift Card Wallet
                  </h3>
                </div>

                {loadingWallet ? (
                  <div style={{ padding: "28px", backgroundColor: "#FFFFFF", borderRadius: "14px", border: "1px solid #E8DED3", color: "#866951", fontSize: "13.5px" }}>
                    Loading your rewards balance and gift cards...
                  </div>
                ) : (
                  <>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px" }}>
                      <div style={{ backgroundColor: "#261B13", color: "#FAF7F2", borderRadius: "16px", padding: "20px" }}>
                        <div style={{ fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.08em", color: "#C5A059", fontWeight: 700 }}>
                          Available Reward Points
                        </div>
                        <div style={{ fontSize: "30px", fontWeight: 700, marginTop: "6px" }}>
                          {(walletData?.rewardPoints ?? profile?.reward_points ?? 0).toLocaleString("en-IN")} pts
                        </div>
                        <div style={{ fontSize: "12px", color: "#DFD2C4", marginTop: "4px" }}>
                          Worth ₹{(walletData?.rewardPoints ?? profile?.reward_points ?? 0).toLocaleString("en-IN")} (redeem up to 50% at checkout)
                        </div>
                      </div>

                      <div style={{ backgroundColor: "#FFFFFF", borderRadius: "16px", padding: "20px", border: "1px solid #E8DED3" }}>
                        <div style={{ fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.08em", color: "#866951", fontWeight: 700 }}>
                          Membership Tier
                        </div>
                        <div style={{ fontSize: "24px", fontWeight: 700, color: "#261B13", marginTop: "6px" }}>
                          {walletData?.membershipTier || profile?.membership_tier || "Standard"}
                        </div>
                        <div style={{ fontSize: "12px", color: "#6E5B4E", marginTop: "4px" }}>
                          Earn 1 Reward Point per ₹100 on every paid order
                        </div>
                      </div>
                    </div>

                    {/* Digital Gift Cards / Store Credit */}
                    <div style={{ backgroundColor: "#FFFFFF", borderRadius: "16px", padding: "20px", border: "1px solid #E8DED3" }}>
                      <h4 style={{ fontSize: "14px", fontWeight: 700, color: "#261B13", margin: "0 0 12px" }}>
                        Digital Gift Cards &amp; Store Credit ({walletData?.giftCards.length || 0})
                      </h4>
                      {!walletData?.giftCards.length ? (
                        <div style={{ fontSize: "13px", color: "#6E5B4E" }}>
                          No gift cards or store credit vouchers assigned to your email yet.
                        </div>
                      ) : (
                        <div style={{ display: "grid", gap: "10px" }}>
                          {walletData.giftCards.map((gc) => (
                            <div
                              key={gc.id}
                              style={{
                                padding: "12px 14px",
                                borderRadius: "10px",
                                backgroundColor: "#FAF7F2",
                                border: "1px solid #E8DED3",
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                flexWrap: "wrap",
                                gap: "10px",
                              }}
                            >
                              <div>
                                <div style={{ fontFamily: "monospace", fontWeight: 700, fontSize: "14px", color: "#261B13" }}>
                                  {gc.code}
                                </div>
                                <div style={{ fontSize: "12px", color: "#6E5B4E", marginTop: "2px" }}>
                                  Balance: <strong>₹{Number(gc.balance || 0).toLocaleString("en-IN")}</strong> / ₹{Number(gc.initial_balance || 0).toLocaleString("en-IN")} ·{" "}
                                  <span style={{ color: gc.is_active && gc.balance > 0 ? "#0F7A50" : "#866951", fontWeight: 600 }}>
                                    {gc.is_active && gc.balance > 0 ? "Active" : "Used / Paused"}
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(gc.code);
                                  showToast(`Copied gift card code ${gc.code}!`);
                                }}
                                style={{
                                  padding: "6px 12px",
                                  borderRadius: "7px",
                                  border: "1px solid #261B13",
                                  backgroundColor: "#FFFFFF",
                                  color: "#261B13",
                                  fontSize: "11.5px",
                                  fontWeight: 700,
                                  cursor: "pointer",
                                }}
                              >
                                Copy Code
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Points Activity Ledger */}
                    <div style={{ backgroundColor: "#FFFFFF", borderRadius: "16px", padding: "20px", border: "1px solid #E8DED3" }}>
                      <h4 style={{ fontSize: "14px", fontWeight: 700, color: "#261B13", margin: "0 0 12px" }}>
                        Points History by Order
                      </h4>
                      {!walletData?.ledger.length ? (
                        <div style={{ fontSize: "13px", color: "#6E5B4E" }}>
                          Place your first order to start earning Avsaraa Reward Points.
                        </div>
                      ) : (
                        <div style={{ overflowX: "auto" }}>
                          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px", textAlign: "left" }}>
                            <thead>
                              <tr style={{ borderBottom: "1px solid #E8DED3", color: "#866951" }}>
                                <th style={{ padding: "8px 10px" }}>Order #</th>
                                <th style={{ padding: "8px 10px" }}>Date</th>
                                <th style={{ padding: "8px 10px" }}>Order Total</th>
                                <th style={{ padding: "8px 10px" }}>Earned</th>
                                <th style={{ padding: "8px 10px" }}>Redeemed</th>
                              </tr>
                            </thead>
                            <tbody>
                              {walletData.ledger.map((row) => (
                                <tr key={row.order_id} style={{ borderBottom: "1px solid #F3ECE1" }}>
                                  <td style={{ padding: "8px 10px", fontWeight: 700, color: "#261B13" }}>{row.order_number}</td>
                                  <td style={{ padding: "8px 10px", color: "#6E5B4E" }}>{new Date(row.created_at).toLocaleDateString("en-IN")}</td>
                                  <td style={{ padding: "8px 10px", color: "#261B13" }}>₹{row.total_amount.toLocaleString("en-IN")}</td>
                                  <td style={{ padding: "8px 10px", color: "#0F7A50", fontWeight: 700 }}>
                                    {row.points_earned > 0 ? `+${row.points_earned} pts` : "—"}
                                  </td>
                                  <td style={{ padding: "8px 10px", color: "#866951", fontWeight: 600 }}>
                                    {row.points_redeemed > 0 ? `-${row.points_redeemed} pts` : "—"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
            {/* 3. SAVED ADDRESSES TAB */}
            {activeTab === "addresses" && (
              <div className="fade-in-up">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
                  <div>
                    <span style={{ fontSize: "11px", color: "#866951", fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", display: "block" }}>
                      DELIVERY ADDRESSES
                    </span>
                    <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "24px", color: "#261B13" }}>
                      Saved Addresses ({addresses.length})
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!authUser) {
                        showToast("Please sign in to add delivery addresses");
                      } else {
                        setShowAddressModal(true);
                      }
                    }}
                    className="avsaraa-btn-primary"
                    style={{ height: "40px", padding: "0 20px", fontSize: "12.5px", width: "auto" }}
                  >
                    + Add Address
                  </button>
                </div>

                {addresses.length === 0 ? (
                  <div
                    style={{
                      backgroundColor: "#FFFFFF",
                      border: "1px dashed #CFBEAD",
                      borderRadius: "20px",
                      padding: "44px 24px",
                      textAlign: "center",
                      marginBottom: "16px",
                    }}
                  >
                    <span style={{ fontSize: "36px", display: "block", marginBottom: "12px" }}>📍</span>
                    <h4 style={{ fontFamily: "var(--font-serif)", fontSize: "22px", color: "#261B13", marginBottom: "6px" }}>
                      No Saved Addresses Yet
                    </h4>
                    <p style={{ fontSize: "13.5px", color: "#8E7D70", maxWidth: "380px", margin: "0 auto 20px auto", lineHeight: 1.6 }}>
                      {authUser
                        ? "Save your home or work address for quick and easy delivery."
                        : "Sign in to save and manage your delivery addresses."}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (!authUser) {
                          showToast("Please sign in to add addresses");
                        } else {
                          setShowAddressModal(true);
                        }
                      }}
                      className="avsaraa-btn-outline"
                      style={{ width: "auto", display: "inline-flex", padding: "0 24px", height: "42px", fontSize: "13px" }}
                    >
                      + Add Address
                    </button>
                  </div>
                ) : (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                      gap: "18px",
                    }}
                  >
                    {addresses.map((addr) => (
                      <div
                        key={addr.id}
                        className="luxury-hover-card"
                        style={{
                          backgroundColor: "#FFFFFF",
                          border: addr.is_default ? "1.5px solid #866951" : "1px solid #E8DED3",
                          borderRadius: "18px",
                          padding: "22px",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                          boxShadow: "0 4px 18px rgba(38,27,19,0.03)",
                        }}
                      >
                        <div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                              <span style={{ fontWeight: 600, fontSize: "14.5px", color: "#261B13" }}>
                                {addr.recipient_name}
                              </span>
                              <span style={{ fontSize: "11px", color: "#8E7D70", backgroundColor: "#FAF7F2", padding: "2px 8px", borderRadius: "10px", border: "1px solid #EFE6DC" }}>
                                {addr.address_type}
                              </span>
                            </div>

                            {addr.is_default && (
                              <span className="luxury-badge" style={{ fontSize: "10px", padding: "2px 8px" }}>
                                DEFAULT
                              </span>
                            )}
                          </div>

                          <p style={{ fontSize: "13.5px", color: "#4A3525", lineHeight: 1.65, marginBottom: "8px" }}>
                            {addr.address_line1}
                            {addr.address_line2 ? `, ${addr.address_line2}` : ""}
                            {addr.landmark ? ` (Near ${addr.landmark})` : ""}
                            <br />
                            {addr.city}, {addr.state} - {addr.postal_code}
                            <br />
                            <span style={{ color: "#786556", fontSize: "12.5px" }}>Phone: {addr.phone_number}</span>
                          </p>
                        </div>

                        <div style={{ borderTop: "1px solid #F0E8DF", paddingTop: "12px", marginTop: "12px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          {!addr.is_default ? (
                            <button
                              type="button"
                              onClick={() => handleSetDefaultAddress(addr.id)}
                              style={{ fontSize: "12px", color: "#866951", textDecoration: "underline", cursor: "pointer", fontWeight: 500 }}
                            >
                              Set as Default
                            </button>
                          ) : (
                            <span style={{ fontSize: "11.5px", color: "#866951", fontWeight: 600 }}>✦ Default Address</span>
                          )}

                          <button
                            type="button"
                            onClick={() => handleDeleteAddress(addr.id)}
                            style={{ fontSize: "12px", color: "#A83E2D", textDecoration: "underline", cursor: "pointer" }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 3. STORE CATALOG TAB (Super Admin Only) */}
            {isSuperAdmin && activeTab === "products" && (
              <div className="fade-in-up">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px", flexWrap: "wrap", gap: "12px" }}>
                  <div>
                    <span style={{ fontSize: "11px", color: "#866951", fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", display: "block" }}>
                      MASTER AUTHORITY CATALOG
                    </span>
                    <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "24px", color: "#261B13" }}>
                      Store Products ({products.length})
                    </h3>
                  </div>

                  <Link
                    href="/admin"
                    className="avsaraa-btn-primary"
                    style={{ height: "40px", padding: "0 20px", fontSize: "12.5px", width: "auto", display: "inline-flex", alignItems: "center", gap: "6px", textDecoration: "none" }}
                  >
                    <span>+ Add Products in Admin Portal</span>
                    <span>→</span>
                  </Link>
                </div>

                <div
                  style={{
                    backgroundColor: "#FAF7F2",
                    border: "1px solid #E6DACF",
                    borderRadius: "14px",
                    padding: "14px 18px",
                    marginBottom: "20px",
                    fontSize: "13px",
                    color: "#6E5B4E",
                    lineHeight: 1.6,
                  }}
                >
                  ✦ <strong>Super Admin Authority:</strong> Only you, as the sole Super Administrator, have permissions to add, edit, or remove catalog items. All product modifications are executed securely through the Super Admin Dashboard.
                </div>

                {products.length === 0 ? (
                  <div
                    style={{
                      backgroundColor: "#FFFFFF",
                      border: "1px dashed #D4C3B3",
                      borderRadius: "20px",
                      padding: "48px 24px",
                      textAlign: "center",
                      margin: "12px 0 24px 0",
                    }}
                  >
                    <div
                      style={{
                        width: "52px",
                        height: "52px",
                        borderRadius: "50%",
                        backgroundColor: "#FAF7F2",
                        border: "1px solid #E6DACF",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        margin: "0 auto 16px auto",
                        fontSize: "20px",
                        color: "#866951",
                      }}
                    >
                      ✦
                    </div>
                    <h4
                      style={{
                        fontFamily: "var(--font-serif), Georgia, serif",
                        fontSize: "20px",
                        color: "#261B13",
                        marginBottom: "6px",
                        fontWeight: 500,
                      }}
                    >
                      No Products in Catalog Yet
                    </h4>
                    <p
                      style={{
                        fontSize: "13px",
                        color: "#6E5B4E",
                        maxWidth: "400px",
                        margin: "0 auto 20px auto",
                        lineHeight: 1.6,
                      }}
                    >
                      Use the Super Admin Portal to publish handcrafted luxury pieces to Supabase.
                    </p>
                    <Link
                      href="/admin"
                      className="avsaraa-btn-primary"
                      style={{ height: "40px", padding: "0 22px", fontSize: "12px", width: "auto", display: "inline-flex", alignItems: "center", gap: "6px", textDecoration: "none" }}
                    >
                      <span>Open Admin Portal</span>
                      <span>→</span>
                    </Link>
                  </div>
                ) : (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                      gap: "18px",
                    }}
                  >
                    {products.map((prod) => (
                      <div
                        key={prod.id}
                        className="luxury-hover-card"
                        style={{
                          backgroundColor: "#FFFFFF",
                          border: "1px solid #E8DED3",
                          borderRadius: "16px",
                          overflow: "hidden",
                          display: "flex",
                          flexDirection: "column",
                          boxShadow: "0 4px 16px rgba(38,27,19,0.04)",
                        }}
                      >
                        <div style={{ position: "relative", width: "100%", height: "200px", backgroundColor: "#F2EBE3" }}>
                          <Image
                            src={prod.image_url || DEFAULT_PRODUCT_FALLBACK}
                            alt={prod.name}
                            fill
                            sizes="240px"
                            style={{ objectFit: "cover" }}
                          />
                          <span
                            style={{
                              position: "absolute",
                              top: "8px",
                              left: "8px",
                              backgroundColor: "rgba(38, 27, 19, 0.85)",
                              color: "#FAF7F2",
                              padding: "3px 8px",
                              borderRadius: "10px",
                              fontSize: "10px",
                              fontWeight: 600,
                              letterSpacing: "0.06em",
                              textTransform: "uppercase",
                            }}
                          >
                            {prod.category}
                          </span>
                        </div>

                        <div style={{ padding: "14px", display: "flex", flexDirection: "column", flex: 1 }}>
                          <h4
                            style={{
                              fontFamily: "var(--font-serif), Georgia, serif",
                              fontSize: "15px",
                              fontWeight: 600,
                              color: "#261B13",
                              marginBottom: "4px",
                              lineHeight: 1.3,
                            }}
                          >
                            {prod.name}
                          </h4>

                          {prod.description && (
                            <p style={{ fontSize: "12px", color: "#6E5B4E", lineHeight: 1.45, marginBottom: "10px", flex: 1 }}>
                              {prod.description}
                            </p>
                          )}

                          <div
                            style={{
                              marginTop: "auto",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              paddingTop: "8px",
                              borderTop: "1px solid #F2EBE3",
                            }}
                          >
                            <span style={{ fontSize: "14.5px", fontWeight: 700, color: "#261B13" }}>
                              ₹{prod.price.toLocaleString("en-IN")}
                            </span>

                            <Link
                              href="/admin"
                              style={{ fontSize: "11.5px", color: "#866951", textDecoration: "underline", fontWeight: 600 }}
                            >
                              Manage in Admin →
                            </Link>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 4. HELP & SUPPORT TAB */}
            {activeTab === "support" && (
              <div className="fade-in-up">
                <div
                  style={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #E8DED3",
                    borderRadius: "20px",
                    padding: "36px 28px",
                    textAlign: "center",
                    boxShadow: "0 8px 30px -8px rgba(38,27,19,0.04)",
                  }}
                >
                  <span style={{ fontSize: "36px", display: "block", marginBottom: "14px" }}>💬</span>
                  <span className="luxury-badge" style={{ marginBottom: "8px" }}>
                    ✦ CUSTOMER SUPPORT ✦
                  </span>
                  <h3
                    style={{
                      fontFamily: "var(--font-serif), Georgia, serif",
                      fontSize: "26px",
                      color: "#261B13",
                      marginTop: "6px",
                      marginBottom: "10px",
                    }}
                  >
                    Help & Support
                  </h3>
                  <p style={{ fontSize: "14px", color: "#6E5B4E", lineHeight: 1.7, marginBottom: "28px", maxWidth: "520px", margin: "0 auto 28px auto" }}>
                    Have questions about your order, sizing, or our sarees? Contact our customer care team directly.
                  </p>

                  <div style={{ display: "flex", flexDirection: "column", gap: "12px", maxWidth: "420px", margin: "0 auto" }}>
                    <Link
                      href="/contact"
                      className="avsaraa-btn-primary"
                      style={{ height: "50px", fontSize: "13.5px", backgroundColor: "#261B13", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}
                    >
                      <span>Contact Customer Care</span>
                    </Link>
                    <a
                      href="mailto:contact.avsaraa@gmail.com"
                      className="avsaraa-btn-outline"
                      style={{ height: "48px", fontSize: "13px", display: "inline-flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}
                    >
                      Email Us (contact.avsaraa@gmail.com)
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Add Address Modal Dialog (Universal & Responsive) */}
      {showAddressModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(38, 27, 19, 0.65)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "20px",
          }}
        >
          <div
            style={{
              backgroundColor: "#FAF7F2",
              border: "1px solid #E6DACF",
              borderRadius: "24px",
              padding: "32px 28px",
              maxWidth: "540px",
              width: "100%",
              maxHeight: "90vh",
              overflowY: "auto",
              boxShadow: "0 25px 60px rgba(0,0,0,0.25)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
              <div>
                <span style={{ fontSize: "11px", color: "#866951", fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", display: "block" }}>
                  NEW ADDRESS
                </span>
                <h3 style={{ fontFamily: "var(--font-serif)", fontSize: "24px", color: "#261B13" }}>
                  Add Address
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddressModal(false)}
                style={{ fontSize: "22px", color: "#8E7D70", cursor: "pointer", background: "none", border: "none" }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddAddress} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                    Full Name *
                  </label>
                  <input
                    type="text"
                    value={newAddress.recipient_name}
                    onChange={(e) => setNewAddress({ ...newAddress, recipient_name: e.target.value })}
                    required
                    placeholder="e.g. Radhika Kapoor"
                    style={{ width: "100%", height: "44px", padding: "0 14px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "14px", backgroundColor: "#FCFAF7" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                    Phone Number *
                  </label>
                  <input
                    type="tel"
                    value={newAddress.phone_number}
                    onChange={(e) => setNewAddress({ ...newAddress, phone_number: e.target.value })}
                    required
                    placeholder="+91 98765 43210"
                    style={{ width: "100%", height: "44px", padding: "0 14px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "14px", backgroundColor: "#FCFAF7" }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                  Flat, House No, Building *
                </label>
                <input
                  type="text"
                  value={newAddress.address_line1}
                  onChange={(e) => setNewAddress({ ...newAddress, address_line1: e.target.value })}
                  required
                  placeholder="e.g. Flat 301, Rosewood Residences"
                  style={{ width: "100%", height: "44px", padding: "0 14px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "14px", backgroundColor: "#FCFAF7" }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                    Street, Area *
                  </label>
                  <input
                    type="text"
                    value={newAddress.address_line2}
                    onChange={(e) => setNewAddress({ ...newAddress, address_line2: e.target.value })}
                    placeholder="e.g. Ring Road, Textile Hub"
                    style={{ width: "100%", height: "44px", padding: "0 14px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "14px", backgroundColor: "#FCFAF7" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                    Landmark (Optional)
                  </label>
                  <input
                    type="text"
                    value={newAddress.landmark}
                    onChange={(e) => setNewAddress({ ...newAddress, landmark: e.target.value })}
                    placeholder="e.g. Near Textile Market"
                    style={{ width: "100%", height: "44px", padding: "0 14px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "14px", backgroundColor: "#FCFAF7" }}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "12px" }}>
                <div>
                  <label htmlFor="account_postal_code" style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                    PIN Code * {accountPinLookupLoading ? "(Auto-filling...)" : ""}
                  </label>
                  <input
                    id="account_postal_code"
                    type="text"
                    value={newAddress.postal_code}
                    onChange={(e) => handleAccountPinChange(e.target.value)}
                    required
                    placeholder="380001"
                    maxLength={6}
                    style={{ width: "100%", height: "44px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "14px", backgroundColor: "#FCFAF7" }}
                  />
                </div>
                <div>
                  <label htmlFor="account_city" style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                    City *
                  </label>
                  <input
                    id="account_city"
                    type="text"
                    value={newAddress.city}
                    onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                    required
                    placeholder="Ahmedabad"
                    style={{ width: "100%", height: "44px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "14px", backgroundColor: "#FCFAF7" }}
                  />
                </div>
                <div>
                  <label htmlFor="account_state" style={{ display: "block", fontSize: "12px", fontWeight: 600, color: "#261B13", marginBottom: "4px" }}>
                    State *
                  </label>
                  <input
                    id="account_state"
                    type="text"
                    value={newAddress.state}
                    onChange={(e) => setNewAddress({ ...newAddress, state: e.target.value })}
                    required
                    placeholder="Gujarat"
                    style={{ width: "100%", height: "44px", padding: "0 12px", borderRadius: "10px", border: "1px solid #CFBEAD", fontSize: "14px", backgroundColor: "#FCFAF7" }}
                  />
                </div>
              </div>

              <div style={{ display: "flex", gap: "18px", alignItems: "center", marginTop: "4px" }}>
                <span style={{ fontSize: "12px", fontWeight: 600, color: "#261B13" }}>Address Type:</span>
                {["Home", "Work", "Other"].map((type) => (
                  <label key={type} style={{ fontSize: "13px", color: "#4A3525", display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer" }}>
                    <input
                      type="radio"
                      name="address_type"
                      value={type}
                      checked={newAddress.address_type === type}
                      onChange={(e) => setNewAddress({ ...newAddress, address_type: e.target.value })}
                    />
                    {type}
                  </label>
                ))}
              </div>

              <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", color: "#261B13", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={newAddress.is_default}
                  onChange={(e) => setNewAddress({ ...newAddress, is_default: e.target.checked })}
                />
                Set as default delivery address
              </label>

              <div style={{ display: "flex", gap: "12px", marginTop: "12px" }}>
                <button
                  type="button"
                  onClick={() => setShowAddressModal(false)}
                  className="avsaraa-btn-outline"
                  style={{ flex: 1, height: "46px", fontSize: "13px" }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingAddress}
                  className="avsaraa-btn-primary"
                  style={{ flex: 1, height: "46px", fontSize: "13px" }}
                >
                  {isSavingAddress ? "Saving..." : "Save Address"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}



      {/* Official Footer */}
      <Footer />
    </div>
  );
}
