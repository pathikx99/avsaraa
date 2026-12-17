"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Product } from "@/types/product";
import { supabase } from "@/lib/supabaseClient";
import type { User } from "@supabase/supabase-js";
import { useCart } from "@/context/CartContext";

interface WishlistContextType {
  wishlist: Product[];
  totalWishlist: number;
  user: User | null;
  isLoaded: boolean;
  isInWishlist: (productId: string) => boolean;
  toggleWishlist: (product: Product) => boolean;
  removeFromWishlist: (productId: string) => void;
  clearWishlist: () => void;
}

const WishlistContext = createContext<WishlistContextType | undefined>(undefined);
const GUEST_WISHLIST_KEY = "avsaraa_guest_wishlist";

export function WishlistProvider({ children }: { children: React.ReactNode }) {
  const { showToast } = useCart();
  const [user, setUser] = useState<User | null>(null);
  const [wishlist, setWishlist] = useState<Product[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    let isMounted = true;

    const handleUserWishlistLoad = async (currentUser: User | null) => {
      const seq = ++loadSeqRef.current;
      setUser(currentUser);
      if (currentUser) {
        let existingWishlist: Product[] = [];
        const userKey = `avsaraa_wishlist_${currentUser.id}`;
        try {
          const saved = localStorage.getItem(userKey);
          if (saved) {
            existingWishlist = JSON.parse(saved);
          } else {
            // Check legacy storage key to migrate if present
            const legacySaved = localStorage.getItem("avsaraa_wishlist_items");
            if (legacySaved) {
              existingWishlist = JSON.parse(legacySaved);
              localStorage.setItem(userKey, legacySaved);
              localStorage.removeItem("avsaraa_wishlist_items");
            }
          }
        } catch (e) {
          console.warn("Could not load wishlist from storage", e);
          existingWishlist = [];
        }

        // Merge any guest wishlist items saved before sign-in
        try {
          const guestRaw = localStorage.getItem(GUEST_WISHLIST_KEY);
          if (guestRaw) {
            const guestItems = JSON.parse(guestRaw) as Product[];
            if (Array.isArray(guestItems) && guestItems.length > 0) {
              let mergedCount = 0;
              guestItems.forEach((gp) => {
                if (gp?.id && !existingWishlist.some((item) => item.id === gp.id)) {
                  existingWishlist = [gp, ...existingWishlist];
                  mergedCount += 1;
                }
              });
              localStorage.removeItem(GUEST_WISHLIST_KEY);
              localStorage.setItem(userKey, JSON.stringify(existingWishlist));
              if (mergedCount > 0) {
                showToast(`Synced ${mergedCount} wishlist item(s) to your account.`);
              }
            } else {
              localStorage.removeItem(GUEST_WISHLIST_KEY);
            }
          }
        } catch (e) {
          console.warn("Guest wishlist merge note:", e);
        }

        // Check if there was a pending wishlist item waiting for authentication
        try {
          const pendingRaw = sessionStorage.getItem("avsaraa_pending_wishlist_product");
          if (pendingRaw) {
            const pendingProd = JSON.parse(pendingRaw) as Product;
            sessionStorage.removeItem("avsaraa_pending_wishlist_product");

            const alreadySaved = existingWishlist.some((item) => item.id === pendingProd.id);
            if (!alreadySaved) {
              existingWishlist = [pendingProd, ...existingWishlist];
              localStorage.setItem(userKey, JSON.stringify(existingWishlist));
              showToast(`Saved "${pendingProd.name}" to your wishlist!`);
            }
          }
        } catch (e) {
          console.warn("Pending wishlist parse note:", e);
        }

        // Set state immediately from cache for fast render
        setWishlist(existingWishlist);
        setIsLoaded(true);

        // Synchronize with Supabase wishlists table
        try {
          const { data: dbWishlist, error: dbErr } = await supabase
            .from("wishlists")
            .select("product_id, product_data, created_at")
            .eq("user_id", currentUser.id);

          if (!dbErr && dbWishlist && isMounted && seq === loadSeqRef.current) {
            // Merge database items
            const dbProducts: Product[] = [];
            for (const row of dbWishlist) {
              const rowData = row as unknown as {
                product_id: string;
                product_data?: Product | null;
              };

              if (rowData.product_data && rowData.product_data.id) {
                dbProducts.push(rowData.product_data);
              } else {
                const cached = existingWishlist.find((p) => p.id === row.product_id);
                if (cached) {
                  dbProducts.push(cached);
                }
              }
            }

            // Sync any local-only items up to Supabase
            const combinedMap = new Map<string, Product>();
            dbProducts.forEach((p) => combinedMap.set(p.id, p));
            existingWishlist.forEach((p) => {
              if (!combinedMap.has(p.id)) {
                combinedMap.set(p.id, p);
                // Background push to Supabase
                void supabase.from("wishlists").upsert(
                  {
                    user_id: currentUser.id,
                    product_id: p.id,
                    product_data: p,
                  },
                  { onConflict: "user_id,product_id" }
                );
              }
            });

            const mergedList = Array.from(combinedMap.values());
            setWishlist(mergedList);
            try {
              localStorage.setItem(userKey, JSON.stringify(mergedList));
            } catch {
              // ignore
            }
          }
        } catch (syncErr) {
          console.warn("Wishlist Supabase table sync notice:", syncErr);
        }
      } else {
        let guestWishlist: Product[] = [];
        try {
          const guestRaw = localStorage.getItem(GUEST_WISHLIST_KEY);
          if (guestRaw) {
            const parsed = JSON.parse(guestRaw);
            if (Array.isArray(parsed)) guestWishlist = parsed;
          }
        } catch {
          guestWishlist = [];
        }
        setWishlist(guestWishlist);
        setIsLoaded(true);
      }
    };

    const syncUserWishlist = () => {
      supabase.auth.getUser().then(({ data }) => {
        if (!isMounted) return;
        void handleUserWishlistLoad(data.user ?? null);
      });
    };

    syncUserWishlist();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isMounted) return;
      void handleUserWishlistLoad(session?.user ?? null);
    });

    window.addEventListener("avsaraa-auth-changed", syncUserWishlist);

    return () => {
      isMounted = false;
      subscription.unsubscribe();
      window.removeEventListener("avsaraa-auth-changed", syncUserWishlist);
    };
  }, [showToast]);

  const isInWishlist = useCallback(
    (productId: string) => {
      return wishlist.some((item) => item.id === productId);
    },
    [wishlist]
  );

  const toggleWishlist = useCallback(
    (product: Product): boolean => {
      const isRemoving = wishlist.some((item) => item.id === product.id);
      const nextWishlist = isRemoving
        ? wishlist.filter((item) => item.id !== product.id)
        : [product, ...wishlist];

      setWishlist(nextWishlist);

      if (user) {
        if (isRemoving) {
          showToast(`Removed "${product.name}" from your wishlist`);
          void supabase
            .from("wishlists")
            .delete()
            .eq("user_id", user.id)
            .eq("product_id", product.id);
        } else {
          showToast(`Saved "${product.name}" to your wishlist!`);
          void supabase.from("wishlists").upsert(
            {
              user_id: user.id,
              product_id: product.id,
              product_data: product,
            },
            { onConflict: "user_id,product_id" }
          );
        }

        try {
          localStorage.setItem(`avsaraa_wishlist_${user.id}`, JSON.stringify(nextWishlist));
        } catch (e) {
          console.warn("Could not save wishlist to storage", e);
        }
      } else {
        if (isRemoving) {
          showToast(`Removed "${product.name}" from your wishlist`);
        } else {
          showToast(`Saved "${product.name}" to your wishlist! Sign in anytime to sync.`);
        }
        try {
          localStorage.setItem(GUEST_WISHLIST_KEY, JSON.stringify(nextWishlist));
        } catch (e) {
          console.warn("Could not save guest wishlist to storage", e);
        }
      }

      return true;
    },
    [user, wishlist, showToast]
  );

  const removeFromWishlist = useCallback(
    (productId: string) => {
      const nextWishlist = wishlist.filter((item) => item.id !== productId);
      setWishlist(nextWishlist);

      if (user) {
        try {
          localStorage.setItem(`avsaraa_wishlist_${user.id}`, JSON.stringify(nextWishlist));
        } catch (e) {
          console.warn("Could not save wishlist to storage", e);
        }

        // Delete from Supabase wishlists table
        void supabase
          .from("wishlists")
          .delete()
          .eq("user_id", user.id)
          .eq("product_id", productId);
      } else {
        try {
          localStorage.setItem(GUEST_WISHLIST_KEY, JSON.stringify(nextWishlist));
        } catch (e) {
          console.warn("Could not save guest wishlist to storage", e);
        }
      }
    },
    [user, wishlist]
  );

  const clearWishlist = useCallback(() => {
    setWishlist([]);
    if (user) {
      try {
        localStorage.removeItem(`avsaraa_wishlist_${user.id}`);
      } catch (e) {
        console.warn("Could not clear wishlist from storage", e);
      }
      // Delete all from Supabase wishlists table
      void supabase.from("wishlists").delete().eq("user_id", user.id);
    } else {
      try {
        localStorage.removeItem(GUEST_WISHLIST_KEY);
      } catch (e) {
        console.warn("Could not clear guest wishlist from storage", e);
      }
    }
  }, [user]);

  const value = useMemo(
    () => ({
      wishlist,
      totalWishlist: wishlist.length,
      user,
      isLoaded,
      isInWishlist,
      toggleWishlist,
      removeFromWishlist,
      clearWishlist,
    }),
    [wishlist, user, isLoaded, isInWishlist, toggleWishlist, removeFromWishlist, clearWishlist]
  );

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist() {
  const context = useContext(WishlistContext);
  if (!context) {
    throw new Error("useWishlist must be used within a WishlistProvider");
  }
  return context;
}
