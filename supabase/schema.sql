-- ==============================================================================
-- AVSARAA · WEAR THE MOMENT
-- UNIFIED DATABASE SCHEMA, STORAGE, RLS & ATOMIC RPC SETUP
-- ==============================================================================
-- Paste and run this script in your Supabase Dashboard -> SQL Editor
-- (run supabase/delete.sql first if rebuilding from scratch).
-- It creates:
--   - Storage buckets ('items', 'avatars') with public CDN access
--   - 15 active durable tables: admin_users, profiles, addresses, products,
--     contact_inquiries, subscriptions, wishlists, product_reviews,
--     coupons, gift_cards, orders, order_items, payments,
--     processed_webhooks, abandoned_cart_reminders
--   - Row Level Security (RLS) policies & Super Admin authority model
--   - Sequential order numbers & SKUs, inventory/coupon/reward/gift-card atomic RPCs
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. EXTENSIONS
-- ------------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- ------------------------------------------------------------------------------
-- 2. SUPABASE STORAGE BUCKETS (FOLDERS FOR USER UPLOADS & ATELIER ASSETS)
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    (
        'items',
        'items',
        true,
        52428800, -- 50 MB limit
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    ),
    (
        'avatars',
        'avatars',
        true,
        10485760, -- 10 MB limit
        ARRAY['image/jpeg', 'image/png', 'image/webp']
    )
ON CONFLICT (id) DO UPDATE SET
    public = true,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage Access Policies
DROP POLICY IF EXISTS "Public Storage Read Access" ON storage.objects;
CREATE POLICY "Public Storage Read Access"
    ON storage.objects FOR SELECT
    TO public
    USING (bucket_id IN ('items', 'avatars'));

DROP POLICY IF EXISTS "Service and User Avatar Upload" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated and Service Upload" ON storage.objects;
CREATE POLICY "Service and User Avatar Upload"
    ON storage.objects FOR INSERT
    TO authenticated, service_role
    WITH CHECK (
        (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
        OR (auth.role() = 'service_role')
    );

DROP POLICY IF EXISTS "Service and User Avatar Update" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated and Service Update" ON storage.objects;
CREATE POLICY "Service and User Avatar Update"
    ON storage.objects FOR UPDATE
    TO authenticated, service_role
    USING (
        (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
        OR (auth.role() = 'service_role')
    );

DROP POLICY IF EXISTS "Service and User Avatar Delete" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated and Service Delete" ON storage.objects;
CREATE POLICY "Service and User Avatar Delete"
    ON storage.objects FOR DELETE
    TO authenticated, service_role
    USING (
        (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text)
        OR (auth.role() = 'service_role')
    );

-- ------------------------------------------------------------------------------
-- 3. SUPER ADMIN USERS (Single Master Authority Model)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    role TEXT NOT NULL DEFAULT 'Super Admin' CHECK (role = 'Super Admin'),
    department TEXT DEFAULT 'Executive Leadership',
    phone_number TEXT,
    avatar_url TEXT,
    status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive', 'Suspended')),
    permissions TEXT[] DEFAULT ARRAY['all:super_admin', 'products:manage', 'customers:manage', 'inquiries:manage', 'system:admin'],
    notes TEXT,
    last_active TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

-- Helper function to check if current requester is the active Super Admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
BEGIN
    RETURN (
        auth.jwt() IS NOT NULL AND (
            EXISTS (
                SELECT 1 FROM public.admin_users
                WHERE (user_id = auth.uid() OR LOWER(email) = LOWER(auth.jwt()->>'email'))
                  AND status = 'Active'
                  AND role = 'Super Admin'
            )
            OR (auth.jwt()->'app_metadata'->>'role') = 'super_admin'
            OR (auth.jwt()->'app_metadata'->>'role') = 'admin'
        )
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

DROP POLICY IF EXISTS "Super admin can view admin users" ON public.admin_users;
CREATE POLICY "Super admin can view admin users"
    ON public.admin_users FOR SELECT
    USING (public.is_admin());

DROP POLICY IF EXISTS "Super admin can insert admin users" ON public.admin_users;
CREATE POLICY "Super admin can insert admin users"
    ON public.admin_users FOR INSERT
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Super admin can update admin users" ON public.admin_users;
CREATE POLICY "Super admin can update admin users"
    ON public.admin_users FOR UPDATE
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 4. USER PROFILES (Patrons, CRM Accounts & Concierge Notes)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    phone_number TEXT,
    phone_verified BOOLEAN DEFAULT false,
    phone_verified_at TIMESTAMPTZ,
    email TEXT UNIQUE,
    avatar_url TEXT,
    status TEXT DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive', 'Suspended')),
    membership_tier TEXT DEFAULT 'Standard' CHECK (membership_tier IN ('Standard', 'Privilege', 'Atelier Circle', 'VIP')),
    reward_points INTEGER DEFAULT 0 CHECK (reward_points >= 0),
    preferred_currency TEXT DEFAULT 'INR',
    concierge_notes TEXT,
    cart_items JSONB DEFAULT '[]'::jsonb NOT NULL,
    cart_updated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_phone_number_unique
    ON public.profiles (phone_number)
    WHERE phone_number IS NOT NULL AND phone_number <> '';

CREATE INDEX IF NOT EXISTS idx_profiles_phone_verification
    ON public.profiles (phone_number, phone_verified);

DROP POLICY IF EXISTS "Users can view their own profile or admin can view all" ON public.profiles;
CREATE POLICY "Users can view their own profile or admin can view all"
    ON public.profiles FOR SELECT
    USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile"
    ON public.profiles FOR UPDATE
    USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
CREATE POLICY "Users can insert their own profile"
    ON public.profiles FOR INSERT
    WITH CHECK (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "Super admin can delete profiles" ON public.profiles;
CREATE POLICY "Super admin can delete profiles"
    ON public.profiles FOR DELETE
    USING (public.is_admin());

-- Automatic Profile Creation Trigger on Auth Sign-Up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
    extracted_name TEXT;
    extracted_phone TEXT;
    extracted_avatar TEXT;
BEGIN
    extracted_name := COALESCE(
        new.raw_user_meta_data->>'full_name',
        new.raw_user_meta_data->>'name',
        NULLIF(CONCAT_WS(' ', new.raw_user_meta_data->>'first_name', new.raw_user_meta_data->>'last_name'), ''),
        SPLIT_PART(new.email, '@', 1),
        'Avsaraa Member'
    );

    extracted_phone := NULLIF(TRIM(COALESCE(
        new.phone,
        new.raw_user_meta_data->>'phone_number',
        new.raw_user_meta_data->>'phone'
    )), '');

    extracted_avatar := COALESCE(
        new.raw_user_meta_data->>'avatar_url',
        new.raw_user_meta_data->>'picture'
    );

    INSERT INTO public.profiles (
        id,
        full_name,
        email,
        phone_number,
        avatar_url,
        status,
        membership_tier,
        reward_points,
        created_at,
        updated_at
    )
    VALUES (
        new.id,
        extracted_name,
        new.email,
        extracted_phone,
        extracted_avatar,
        'Active',
        'Standard',
        100,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        full_name = CASE
            WHEN public.profiles.full_name = 'Avsaraa Member' OR public.profiles.full_name IS NULL
            THEN EXCLUDED.full_name
            ELSE public.profiles.full_name
        END,
        email = COALESCE(EXCLUDED.email, public.profiles.email),
        avatar_url = COALESCE(public.profiles.avatar_url, EXCLUDED.avatar_url),
        phone_number = COALESCE(public.profiles.phone_number, EXCLUDED.phone_number),
        updated_at = NOW();

    RETURN new;
EXCEPTION WHEN OTHERS THEN
    RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.protect_profile_fields()
RETURNS TRIGGER AS $$
DECLARE
    caller_role TEXT := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), auth.role(), '');
BEGIN
    IF caller_role IN ('anon', 'authenticated') AND NOT public.is_admin() THEN
        IF TG_OP = 'INSERT' THEN
            NEW.membership_tier := 'Standard';
            NEW.reward_points := 100;
            NEW.status := 'Active';
            NEW.phone_verified := false;
            NEW.phone_verified_at := NULL;
            NEW.concierge_notes := NULL;
        ELSIF TG_OP = 'UPDATE' THEN
            NEW.membership_tier := OLD.membership_tier;
            NEW.reward_points := OLD.reward_points;
            NEW.status := OLD.status;
            NEW.phone_verified := OLD.phone_verified;
            NEW.phone_verified_at := OLD.phone_verified_at;
            NEW.concierge_notes := OLD.concierge_notes;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER protect_profile_fields_trigger
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.protect_profile_fields();

CREATE OR REPLACE FUNCTION public.check_phone_exists(phone_to_check TEXT, current_user_id UUID DEFAULT NULL)
RETURNS BOOLEAN AS $$
BEGIN
    IF phone_to_check IS NULL OR TRIM(phone_to_check) = '' THEN
        RETURN FALSE;
    END IF;
    RETURN EXISTS (
        SELECT 1 FROM public.profiles
        WHERE phone_number = TRIM(phone_to_check)
          AND (current_user_id IS NULL OR id != current_user_id)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.check_email_exists(email_to_check TEXT, current_user_id UUID DEFAULT NULL)
RETURNS BOOLEAN AS $$
BEGIN
    IF email_to_check IS NULL OR TRIM(email_to_check) = '' THEN
        RETURN FALSE;
    END IF;
    RETURN EXISTS (
        SELECT 1 FROM public.profiles
        WHERE LOWER(email) = LOWER(TRIM(email_to_check))
          AND (current_user_id IS NULL OR id != current_user_id)
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

-- ------------------------------------------------------------------------------
-- 5. USER ADDRESSES (Delivery Locations)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.addresses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    address_type TEXT DEFAULT 'Home' CHECK (address_type IN ('Home', 'Work', 'Studio', 'Other')),
    recipient_name TEXT NOT NULL,
    phone_number TEXT NOT NULL,
    address_line1 TEXT NOT NULL,
    address_line2 TEXT,
    landmark TEXT,
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    postal_code TEXT NOT NULL,
    country TEXT DEFAULT 'India' NOT NULL,
    is_default BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE public.addresses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own addresses" ON public.addresses;
CREATE POLICY "Users can view their own addresses"
    ON public.addresses FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users can insert their own addresses" ON public.addresses;
CREATE POLICY "Users can insert their own addresses"
    ON public.addresses FOR INSERT
    WITH CHECK (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users can update their own addresses" ON public.addresses;
CREATE POLICY "Users can update their own addresses"
    ON public.addresses FOR UPDATE
    USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users can delete their own addresses" ON public.addresses;
CREATE POLICY "Users can delete their own addresses"
    ON public.addresses FOR DELETE
    USING (auth.uid() = user_id OR public.is_admin());

-- ------------------------------------------------------------------------------
-- 6. PRODUCTS (Luxury Catalog · Cloudflare Images / R2 CDN Compatible)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sku TEXT UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('Sarees', 'Dresses', 'Co-ord Set', 'Anarkali', 'Gown', 'Lehenga', 'Chaniya Choli', 'Short Kurti', 'Indo Western', '2-Piece', '3-Piece', 'Top Wear', 'Bottom Wear', 'Men''s Wear', 'Perfumes', 'Jewelry', 'New Arrivals', 'Occasion Wear')),
    price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
    mrp NUMERIC(10, 2),
    discount_percent INTEGER DEFAULT 0,
    image_url TEXT NOT NULL, -- Public Cloudflare R2 URL or Cloudflare Images URL
    gallery_images JSONB DEFAULT '[]'::jsonb,
    description TEXT,
    fabric TEXT,
    weave TEXT,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    occasion_tags TEXT[] DEFAULT '{}',
    color_variants JSONB DEFAULT '[]'::jsonb,
    available_sizes TEXT[] DEFAULT ARRAY['XS', 'S', 'M', 'L', 'XL', 'Free Size'],
    stock_count INTEGER DEFAULT 10 CHECK (stock_count >= 0),
    sales_count INTEGER DEFAULT 0,
    product_type TEXT DEFAULT 'standalone' CHECK (product_type IN ('standalone', 'top', 'bottom', 'set')),
    specifications JSONB DEFAULT '{}'::jsonb,
    video_url TEXT,
    highlights TEXT[] DEFAULT '{}',
    back_in_stock_notify BOOLEAN DEFAULT false,
    pre_order BOOLEAN DEFAULT false,
    pre_order_available_at TIMESTAMPTZ,
    pre_order_deposit_percent INTEGER DEFAULT 100 CHECK (pre_order_deposit_percent >= 0 AND pre_order_deposit_percent <= 100),
    size_guide_url TEXT,
    fit_notes TEXT,
    publish_status TEXT DEFAULT 'published' CHECK (publish_status IN ('draft', 'scheduled', 'published', 'archived')),
    scheduled_publish_at TIMESTAMPTZ,
    low_stock_threshold INTEGER DEFAULT 5 CHECK (low_stock_threshold >= 0),
    shipping_weight_grams INTEGER,
    international_shippable BOOLEAN DEFAULT false,
    country_of_origin TEXT DEFAULT 'India',
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view products" ON public.products;
CREATE POLICY "Anyone can view products"
    ON public.products FOR SELECT
    USING (publish_status IS NULL OR publish_status = 'published' OR public.is_admin());

DROP POLICY IF EXISTS "Only super admin can add products" ON public.products;
CREATE POLICY "Only super admin can add products"
    ON public.products FOR INSERT
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Only super admin can update products" ON public.products;
CREATE POLICY "Only super admin can update products"
    ON public.products FOR UPDATE
    USING (public.is_admin());

DROP POLICY IF EXISTS "Only super admin can delete products" ON public.products;
CREATE POLICY "Only super admin can delete products"
    ON public.products FOR DELETE
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 7. CONTACT & CONCIERGE INQUIRIES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contact_inquiries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone_number TEXT,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT DEFAULT 'Unread' CHECK (status IN ('Unread', 'In Progress', 'Resolved', 'Archived')),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE public.contact_inquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can submit a contact inquiry" ON public.contact_inquiries;
DROP POLICY IF EXISTS "Service role or admin can insert contact inquiries" ON public.contact_inquiries;
CREATE POLICY "Service role or admin can insert contact inquiries"
    ON public.contact_inquiries FOR INSERT
    WITH CHECK (auth.role() = 'service_role' OR public.is_admin());

DROP POLICY IF EXISTS "Users can view their own contact inquiries" ON public.contact_inquiries;
CREATE POLICY "Users can view their own contact inquiries"
    ON public.contact_inquiries FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Super admin can update contact inquiries" ON public.contact_inquiries;
CREATE POLICY "Super admin can update contact inquiries"
    ON public.contact_inquiries FOR UPDATE
    USING (public.is_admin());

DROP POLICY IF EXISTS "Super admin can delete contact inquiries" ON public.contact_inquiries;
CREATE POLICY "Super admin can delete contact inquiries"
    ON public.contact_inquiries FOR DELETE
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 8. SUBSCRIPTIONS (Newsletter & Back-in-Stock Restock Alerts)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subscription_type TEXT NOT NULL CHECK (subscription_type IN ('newsletter', 'back_in_stock')),
    email TEXT NOT NULL,
    phone_number TEXT,
    product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    variant_name TEXT,
    size TEXT,
    status TEXT DEFAULT 'Subscribed' CHECK (status IN ('Subscribed', 'Unsubscribed', 'Notified')),
    source TEXT DEFAULT 'Website Footer',
    notified BOOLEAN DEFAULT false,
    notified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_newsletter_email_unique
    ON public.subscriptions (LOWER(email))
    WHERE subscription_type = 'newsletter';

CREATE INDEX IF NOT EXISTS idx_subscriptions_type_product
    ON public.subscriptions (subscription_type, product_id);

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can subscribe" ON public.subscriptions;
CREATE POLICY "Anyone can subscribe"
    ON public.subscriptions FOR INSERT
    WITH CHECK (
        auth.role() = 'service_role'
        OR public.is_admin()
        OR (
            subscription_type = 'newsletter'
            AND status = 'Subscribed'
            AND COALESCE(notified, false) = false
        )
    );

DROP POLICY IF EXISTS "Users can view own subscriptions or admin views all" ON public.subscriptions;
CREATE POLICY "Users can view own subscriptions or admin views all"
    ON public.subscriptions FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Super admin manages subscriptions" ON public.subscriptions;
CREATE POLICY "Super admin manages subscriptions"
    ON public.subscriptions FOR ALL
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 9. WISHLISTS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wishlists (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    product_id TEXT NOT NULL,
    product_data JSONB,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    UNIQUE (user_id, product_id)
);

ALTER TABLE public.wishlists ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own wishlist" ON public.wishlists;
CREATE POLICY "Users can view their own wishlist"
    ON public.wishlists FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users can insert their own wishlist" ON public.wishlists;
CREATE POLICY "Users can insert their own wishlist"
    ON public.wishlists FOR INSERT
    WITH CHECK (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users can delete their own wishlist" ON public.wishlists;
CREATE POLICY "Users can delete their own wishlist"
    ON public.wishlists FOR DELETE
    USING (auth.uid() = user_id OR public.is_admin());

-- ------------------------------------------------------------------------------
-- 10. PRODUCT REVIEWS & TESTIMONIALS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id TEXT NOT NULL,
    product_name TEXT,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    customer_name TEXT NOT NULL,
    customer_email TEXT,
    customer_city TEXT,
    rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    title TEXT,
    comment TEXT NOT NULL,
    photos TEXT[] DEFAULT '{}',
    verified_purchase BOOLEAN DEFAULT false,
    helpful_count INTEGER DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('published', 'pending', 'hidden', 'flagged')),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view published reviews" ON public.product_reviews;
CREATE POLICY "Anyone can view published reviews"
    ON public.product_reviews FOR SELECT
    USING (status = 'published' OR public.is_admin());

DROP POLICY IF EXISTS "Anyone can submit a review" ON public.product_reviews;
DROP POLICY IF EXISTS "Service role or admin can insert reviews" ON public.product_reviews;
CREATE POLICY "Service role or admin can insert reviews"
    ON public.product_reviews FOR INSERT
    WITH CHECK (auth.role() = 'service_role' OR public.is_admin());

DROP POLICY IF EXISTS "Super admin can update reviews" ON public.product_reviews;
CREATE POLICY "Super admin can update reviews"
    ON public.product_reviews FOR UPDATE
    USING (public.is_admin());

DROP POLICY IF EXISTS "Super admin can delete reviews" ON public.product_reviews;
CREATE POLICY "Super admin can delete reviews"
    ON public.product_reviews FOR DELETE
    USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.protect_review_fields()
RETURNS TRIGGER AS $$
BEGIN
    IF auth.role() <> 'service_role' AND NOT public.is_admin() THEN
        NEW.verified_purchase := false;
        NEW.helpful_count := 0;
        NEW.status := 'pending';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE TRIGGER protect_review_fields_trigger
    BEFORE INSERT ON public.product_reviews
    FOR EACH ROW EXECUTE FUNCTION public.protect_review_fields();

-- ------------------------------------------------------------------------------
-- 11. COUPONS & PROMOTIONAL OFFERS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.coupons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT UNIQUE NOT NULL,
    discount_type TEXT NOT NULL CHECK (discount_type IN ('percentage', 'fixed', 'free_shipping')),
    discount_value NUMERIC(10, 2) NOT NULL CHECK (discount_value >= 0),
    min_order_amount NUMERIC(10, 2) DEFAULT 0 CHECK (min_order_amount >= 0),
    max_discount_amount NUMERIC(10, 2),
    is_active BOOLEAN DEFAULT true NOT NULL,
    usage_limit INTEGER,
    used_count INTEGER DEFAULT 0 NOT NULL,
    valid_from TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    valid_until TIMESTAMPTZ,
    per_user_limit INTEGER DEFAULT 1 CHECK (per_user_limit > 0),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS per_user_limit INTEGER DEFAULT 1;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Active coupons are viewable by admins only" ON public.coupons;
CREATE POLICY "Active coupons are viewable by admins only"
    ON public.coupons FOR SELECT
    USING (public.is_admin());

DROP POLICY IF EXISTS "Super admin can insert coupons" ON public.coupons;
CREATE POLICY "Super admin can insert coupons"
    ON public.coupons FOR INSERT
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Super admin can update coupons" ON public.coupons;
CREATE POLICY "Super admin can update coupons"
    ON public.coupons FOR UPDATE
    USING (public.is_admin());

DROP POLICY IF EXISTS "Super admin can delete coupons" ON public.coupons;
CREATE POLICY "Super admin can delete coupons"
    ON public.coupons FOR DELETE
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 12. ORDERS, ORDER ITEMS & PAYMENTS (Includes 7-Day Exchange & Reward/Gift Card Columns)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    shipping_address_id UUID REFERENCES public.addresses(id) ON DELETE SET NULL,
    shipping_address_snapshot JSONB NOT NULL,
    order_number TEXT UNIQUE NOT NULL,
    subtotal NUMERIC(10, 2) NOT NULL CHECK (subtotal >= 0),
    discount_amount NUMERIC(10, 2) DEFAULT 0 CHECK (discount_amount >= 0),
    shipping_fee NUMERIC(10, 2) DEFAULT 0 CHECK (shipping_fee >= 0),
    total_amount NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
    coupon_code TEXT,
    order_status TEXT NOT NULL DEFAULT 'Confirmed' CHECK (
        order_status IN (
            'Pending',
            'Confirmed',
            'Processing',
            'Dispatched',
            'Out for Delivery',
            'Delivered',
            'Cancelled',
            'Exchange Requested',
            'Exchanged'
        )
    ),
    payment_status TEXT NOT NULL DEFAULT 'Pending' CHECK (
        payment_status IN ('Pending', 'Paid', 'Failed', 'Refunded')
    ),
    payment_method TEXT NOT NULL CHECK (
        payment_method IN ('Online Card / UPI', 'Razorpay', 'Cashfree', 'COD')
    ),
    notes TEXT,
    tracking_number TEXT,
    courier_partner TEXT,
    estimated_delivery TIMESTAMPTZ,
    delivered_at TIMESTAMPTZ,
    exchange_request JSONB,
    reward_points_used INTEGER DEFAULT 0 CHECK (reward_points_used >= 0),
    reward_discount_amount NUMERIC(10, 2) DEFAULT 0 CHECK (reward_discount_amount >= 0),
    gift_card_code TEXT,
    gift_card_amount NUMERIC(10, 2) DEFAULT 0 CHECK (gift_card_amount >= 0),
    gift_wrap BOOLEAN DEFAULT false,
    gift_wrap_fee_cents INTEGER DEFAULT 0 CHECK (gift_wrap_fee_cents >= 0),
    gift_message TEXT,
    shipping_zone TEXT DEFAULT 'gujarat' CHECK (shipping_zone IN ('gujarat', 'india', 'international')),
    currency TEXT DEFAULT 'INR',
    exchange_source_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
    exchange_replacement_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
    edit_history JSONB DEFAULT '[]'::jsonb NOT NULL,
    reservation_state TEXT NOT NULL DEFAULT 'none' CHECK (reservation_state IN ('none', 'reserved', 'released', 'committed', 'conflict')),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

-- Ensure columns also exist if running against a pre-existing orders table
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS gift_wrap BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS gift_wrap_fee_cents INTEGER DEFAULT 0 CHECK (gift_wrap_fee_cents >= 0),
  ADD COLUMN IF NOT EXISTS gift_message TEXT,
  ADD COLUMN IF NOT EXISTS shipping_zone TEXT DEFAULT 'gujarat',
  ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS exchange_source_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS exchange_replacement_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS exchange_request JSONB,
  ADD COLUMN IF NOT EXISTS reward_points_used INTEGER DEFAULT 0 CHECK (reward_points_used >= 0),
  ADD COLUMN IF NOT EXISTS reward_discount_amount NUMERIC(10, 2) DEFAULT 0 CHECK (reward_discount_amount >= 0),
  ADD COLUMN IF NOT EXISTS gift_card_code TEXT,
  ADD COLUMN IF NOT EXISTS gift_card_amount NUMERIC(10, 2) DEFAULT 0 CHECK (gift_card_amount >= 0),
  ADD COLUMN IF NOT EXISTS reservation_state TEXT NOT NULL DEFAULT 'none' CHECK (reservation_state IN ('none', 'reserved', 'released', 'committed', 'conflict'));

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own orders or admin can view all" ON public.orders;
CREATE POLICY "Users can view their own orders or admin can view all"
    ON public.orders FOR SELECT
    USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Super admin can insert orders" ON public.orders;
CREATE POLICY "Super admin can insert orders"
    ON public.orders FOR INSERT
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Super admin can update any order" ON public.orders;
CREATE POLICY "Super admin can update any order"
    ON public.orders FOR UPDATE
    USING (public.is_admin());

DROP POLICY IF EXISTS "Super admin can delete orders" ON public.orders;
CREATE POLICY "Super admin can delete orders"
    ON public.orders FOR DELETE
    USING (public.is_admin());

CREATE TABLE IF NOT EXISTS public.order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    product_name TEXT NOT NULL,
    image_url TEXT NOT NULL,
    size TEXT,
    color TEXT,
    tailored_blouse BOOLEAN DEFAULT false,
    unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    total_price NUMERIC(10, 2) NOT NULL CHECK (total_price >= 0),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own order items or admin can view all" ON public.order_items;
CREATE POLICY "Users can view their own order items or admin can view all"
    ON public.order_items FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.orders
            WHERE orders.id = order_items.order_id
              AND (orders.user_id = auth.uid() OR public.is_admin())
        )
    );

DROP POLICY IF EXISTS "Super admin can manage order items" ON public.order_items;
CREATE POLICY "Super admin can manage order items"
    ON public.order_items FOR ALL
    USING (public.is_admin());

CREATE TABLE IF NOT EXISTS public.payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    gateway TEXT NOT NULL,
    transaction_id TEXT NOT NULL,
    amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
    currency TEXT DEFAULT 'INR' NOT NULL,
    status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Paid', 'Failed', 'Refunded')),
    raw_payload JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their order payments or admin can view all" ON public.payments;
CREATE POLICY "Users can view their order payments or admin can view all"
    ON public.payments FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.orders
            WHERE orders.id = payments.order_id
              AND (orders.user_id = auth.uid() OR public.is_admin())
        )
    );

DROP POLICY IF EXISTS "Super admin can manage payments" ON public.payments;
CREATE POLICY "Super admin can manage payments"
    ON public.payments FOR ALL
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 13. DIGITAL GIFT CARDS & STORE CREDIT
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gift_cards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    initial_balance NUMERIC(10, 2) NOT NULL CHECK (initial_balance > 0),
    balance NUMERIC(10, 2) NOT NULL CHECK (balance >= 0),
    recipient_email TEXT,
    recipient_name TEXT,
    issued_for_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    expires_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.gift_cards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage gift cards" ON public.gift_cards;
CREATE POLICY "Admins manage gift cards"
    ON public.gift_cards FOR ALL
    USING (public.is_admin() OR auth.role() = 'service_role')
    WITH CHECK (public.is_admin() OR auth.role() = 'service_role');

-- ------------------------------------------------------------------------------
-- 14. ABANDONED CART REMINDERS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.abandoned_cart_reminders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT,
    phone_number TEXT,
    cart_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
    cart_total NUMERIC(10, 2) DEFAULT 0,
    channel TEXT NOT NULL DEFAULT 'email',
    status TEXT NOT NULL DEFAULT 'sent',
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.abandoned_cart_reminders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage abandoned cart reminders" ON public.abandoned_cart_reminders;
CREATE POLICY "Admins manage abandoned cart reminders"
    ON public.abandoned_cart_reminders FOR ALL
    USING (public.is_admin() OR auth.role() = 'service_role')
    WITH CHECK (public.is_admin() OR auth.role() = 'service_role');

-- ------------------------------------------------------------------------------
-- 15. WEBHOOK DEDUPLICATION
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.processed_webhooks (
    webhook_id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    payload JSONB DEFAULT '{}'::jsonb,
    processed_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE public.processed_webhooks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role and admin can manage webhooks" ON public.processed_webhooks;
CREATE POLICY "Service role and admin can manage webhooks"
    ON public.processed_webhooks FOR ALL
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 15B. ADMIN ACTIVITY & SECURITY AUDIT LOGS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_email TEXT NOT NULL DEFAULT 'super-admin',
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    summary TEXT NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view audit logs" ON public.admin_audit_logs;
CREATE POLICY "Admins can view audit logs"
    ON public.admin_audit_logs FOR ALL
    USING (public.is_admin() OR auth.role() = 'service_role')
    WITH CHECK (public.is_admin() OR auth.role() = 'service_role');

-- ------------------------------------------------------------------------------
-- 16. PERFORMANCE INDEXES
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_admin_users_email ON public.admin_users(email);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON public.addresses(user_id);
CREATE INDEX IF NOT EXISTS idx_inquiries_email ON public.contact_inquiries(email);
CREATE INDEX IF NOT EXISTS idx_products_sku ON public.products(sku);
CREATE INDEX IF NOT EXISTS idx_products_category ON public.products(category);
CREATE INDEX IF NOT EXISTS idx_products_category_created ON public.products(category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_price ON public.products(price);
CREATE INDEX IF NOT EXISTS idx_products_stock_count ON public.products(stock_count);
CREATE INDEX IF NOT EXISTS idx_products_occasion_tags ON public.products USING GIN (occasion_tags);
CREATE INDEX IF NOT EXISTS idx_products_available_sizes ON public.products USING GIN (available_sizes);
CREATE INDEX IF NOT EXISTS idx_products_name_trgm ON public.products USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_wishlists_user ON public.wishlists(user_id);
CREATE INDEX IF NOT EXISTS idx_reviews_product ON public.product_reviews(product_id);
CREATE INDEX IF NOT EXISTS idx_reviews_status ON public.product_reviews(status);
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_order_number ON public.orders(order_number);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(order_status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_order_id ON public.payments(order_id);
CREATE INDEX IF NOT EXISTS idx_coupons_code ON public.coupons(code);
CREATE INDEX IF NOT EXISTS idx_gift_cards_code ON public.gift_cards(code);
CREATE INDEX IF NOT EXISTS idx_abandoned_cart_user_sent ON public.abandoned_cart_reminders(user_id, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON public.admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_processed_webhooks_processed_at ON public.processed_webhooks(processed_at DESC);

-- ------------------------------------------------------------------------------
-- 17. INVENTORY, ORDER NUMBER, SKU, COUPON, REWARD & GIFT CARD ATOMIC RPCs
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.increment_stock(
    p_id UUID,
    p_qty INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    UPDATE public.products
    SET stock_count = stock_count + p_qty
    WHERE id = p_id;
END;
$$;

-- Atomic stock deduction RPC (prevents overselling under concurrency)
CREATE OR REPLACE FUNCTION public.deduct_stock_atomic(
    p_product_id UUID,
    p_quantity INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_current_stock INTEGER;
BEGIN
    SELECT stock_count INTO v_current_stock
    FROM public.products
    WHERE id = p_product_id
    FOR UPDATE;

    IF v_current_stock IS NULL THEN
        RETURN FALSE;
    END IF;

    IF v_current_stock < p_quantity THEN
        RETURN FALSE;
    END IF;

    UPDATE public.products
    SET stock_count = stock_count - p_quantity
    WHERE id = p_product_id;

    RETURN TRUE;
END;
$$;

-- Sequential Order Numbers & Product SKUs
CREATE SEQUENCE IF NOT EXISTS public.order_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.product_sku_seq START 1;

CREATE OR REPLACE FUNCTION public.next_order_number()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_seq BIGINT;
    v_date TEXT;
BEGIN
    v_seq := nextval('public.order_number_seq');
    v_date := TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYYYMMDD');
    RETURN 'AVS-' || v_date || '-' || LPAD(v_seq::TEXT, 5, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.next_product_sku(p_category TEXT DEFAULT 'Products')
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_seq BIGINT;
    v_yymm TEXT;
    v_cat TEXT;
BEGIN
    v_seq := nextval('public.product_sku_seq');
    v_yymm := TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'YYMM');
    v_cat := CASE p_category
        WHEN 'Sarees' THEN 'SAR'
        WHEN 'Dresses' THEN 'DRS'
        WHEN 'Co-ord Set' THEN 'CRD'
        WHEN 'Co-ords' THEN 'CRD'
        WHEN 'Anarkali' THEN 'ANR'
        WHEN 'Gown' THEN 'GWN'
        WHEN 'Lehenga' THEN 'LHG'
        WHEN 'Lehnga' THEN 'LHG'
        WHEN 'Chaniya Choli' THEN 'CHC'
        WHEN 'Short Kurti' THEN 'KRT'
        WHEN 'Indo Western' THEN 'IND'
        WHEN '2-Piece' THEN '2PC'
        WHEN '3-Piece' THEN '3PC'
        WHEN 'Top Wear' THEN 'TOP'
        WHEN 'Bottom Wear' THEN 'BTM'
        WHEN 'Men''s Wear' THEN 'MEN'
        WHEN 'Perfumes' THEN 'PRF'
        WHEN 'Jewelry' THEN 'JWL'
        WHEN 'New Arrivals' THEN 'NEW'
        WHEN 'Occasion Wear' THEN 'OCC'
        ELSE 'PRD'
    END;
    RETURN 'AVS-' || v_cat || '-' || v_yymm || '-' || LPAD(v_seq::TEXT, 4, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_order_number()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.order_number IS NULL OR BTRIM(NEW.order_number) = '' THEN
        NEW.order_number := public.next_order_number();
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER assign_order_number_trigger
    BEFORE INSERT ON public.orders
    FOR EACH ROW EXECUTE FUNCTION public.assign_order_number();

CREATE OR REPLACE FUNCTION public.assign_product_sku()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.sku IS NULL OR BTRIM(NEW.sku) = '' THEN
        NEW.sku := COALESCE(
            NULLIF(BTRIM(NEW.specifications->>'sku'), ''),
            public.next_product_sku(NEW.category)
        );
    END IF;
    NEW.specifications := COALESCE(NEW.specifications, '{}'::jsonb) || jsonb_build_object('sku', NEW.sku);
    RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER assign_product_sku_trigger
    BEFORE INSERT ON public.products
    FOR EACH ROW EXECUTE FUNCTION public.assign_product_sku();

-- Atomic Coupon Redemption RPC
CREATE OR REPLACE FUNCTION public.increment_coupon_usage_atomic(p_code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_updated_id UUID;
BEGIN
    UPDATE public.coupons
    SET used_count = COALESCE(used_count, 0) + 1
    WHERE LOWER(code) = LOWER(TRIM(p_code))
      AND is_active = true
      AND (valid_until IS NULL OR valid_until >= NOW())
      AND (usage_limit IS NULL OR COALESCE(used_count, 0) < usage_limit)
    RETURNING id INTO v_updated_id;

    RETURN v_updated_id IS NOT NULL;
END;
$$;

-- Atomic Reward Points Deduction & Credit RPCs
CREATE OR REPLACE FUNCTION public.deduct_reward_points_atomic(p_user_id UUID, p_points INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_id UUID;
BEGIN
    IF p_points IS NULL OR p_points <= 0 THEN
        RETURN false;
    END IF;

    UPDATE public.profiles
    SET reward_points = reward_points - p_points,
        updated_at = NOW()
    WHERE id = p_user_id
      AND COALESCE(reward_points, 0) >= p_points
    RETURNING id INTO v_id;

    RETURN v_id IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.credit_reward_points_atomic(p_user_id UUID, p_points INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_id UUID;
BEGIN
    IF p_points IS NULL OR p_points <= 0 THEN
        RETURN false;
    END IF;

    UPDATE public.profiles
    SET reward_points = COALESCE(reward_points, 0) + p_points,
        updated_at = NOW()
    WHERE id = p_user_id
    RETURNING id INTO v_id;

    RETURN v_id IS NOT NULL;
END;
$$;

-- Atomic Gift Card Redemption RPC
CREATE OR REPLACE FUNCTION public.redeem_gift_card_atomic(p_code TEXT, p_amount NUMERIC)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_new_balance NUMERIC;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RETURN -1;
    END IF;

    UPDATE public.gift_cards
    SET balance = balance - p_amount,
        updated_at = NOW()
    WHERE UPPER(TRIM(code)) = UPPER(TRIM(p_code))
      AND is_active = true
      AND (expires_at IS NULL OR expires_at >= NOW())
      AND balance >= p_amount
    RETURNING balance INTO v_new_balance;

    IF v_new_balance IS NULL THEN
        RETURN -1;
    END IF;

    RETURN v_new_balance;
END;
$$;

-- ------------------------------------------------------------------------------
-- 18. GUEST CHECKOUT PATRON SEED (satisfies FK constraints for guest orders)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    BEGIN
        INSERT INTO auth.users (
            id,
            instance_id,
            aud,
            role,
            email,
            encrypted_password,
            email_confirmed_at,
            raw_app_meta_data,
            raw_user_meta_data,
            created_at,
            updated_at
        ) VALUES (
            '7a3b2e24-820f-4706-8cc3-4218b42b0da3',
            '00000000-0000-0000-0000-000000000000',
            'authenticated',
            'authenticated',
            'guest@avsaraa.in',
            '',
            TIMEZONE('utc', NOW()),
            '{"provider":"system","providers":["system"]}'::jsonb,
            '{"full_name":"Guest Checkout Patron"}'::jsonb,
            TIMEZONE('utc', NOW()),
            TIMEZONE('utc', NOW())
        ) ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    IF EXISTS (SELECT 1 FROM auth.users WHERE id = '7a3b2e24-820f-4706-8cc3-4218b42b0da3') THEN
        INSERT INTO public.profiles (
            id,
            full_name,
            email,
            status,
            membership_tier,
            reward_points
        ) VALUES (
            '7a3b2e24-820f-4706-8cc3-4218b42b0da3',
            'Guest Checkout Patron',
            'guest@avsaraa.in',
            'Active',
            'Standard',
            0
        ) ON CONFLICT (id) DO NOTHING;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 19. POSTGRES TABLE, SEQUENCE & FUNCTION PRIVILEGES (POSTGREST & RLS)
-- ------------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO postgres, service_role;

-- Restrict sensitive SECURITY DEFINER RPCs strictly to server service_role
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.check_phone_exists(TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.check_email_exists(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_phone_exists(TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.check_email_exists(TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.increment_stock(UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.deduct_stock_atomic(UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.next_order_number() TO service_role;
GRANT EXECUTE ON FUNCTION public.next_product_sku(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.increment_coupon_usage_atomic(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.deduct_reward_points_atomic(UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.credit_reward_points_atomic(UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.redeem_gift_card_atomic(TEXT, NUMERIC) TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO postgres, service_role;

-- ------------------------------------------------------------------------------
-- 21. STORE SETTINGS KEY-VALUE STORE (Showcase Order & Global Metadata)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.store_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc', NOW()) NOT NULL
);

ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view store settings" ON public.store_settings;
CREATE POLICY "Public can view store settings"
    ON public.store_settings FOR SELECT
    USING (true);

DROP POLICY IF EXISTS "Super admin manages store settings" ON public.store_settings;
CREATE POLICY "Super admin manages store settings"
    ON public.store_settings FOR ALL
    USING (public.is_admin() OR auth.role() = 'service_role')
    WITH CHECK (public.is_admin() OR auth.role() = 'service_role');

-- ------------------------------------------------------------------------------
-- 22. ATOMIC VARIANT INVENTORY & PER-USER COUPON LIMIT RPCs
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.deduct_variant_stock_atomic(
    p_product_id UUID,
    p_quantity INTEGER,
    p_size TEXT DEFAULT NULL,
    p_color TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_stock INTEGER;
    v_specs JSONB;
    v_variants JSONB;
    v_clean_size TEXT := NULLIF(BTRIM(COALESCE(p_size, '')), '');
    v_clean_color TEXT := NULLIF(BTRIM(COALESCE(p_color, '')), '');
    v_size_stock INTEGER;
    v_new_variants JSONB := '[]'::jsonb;
    v_var JSONB;
    v_var_found BOOLEAN := false;
    v_sizes JSONB;
    v_new_sizes JSONB;
    v_sz JSONB;
    v_sz_found BOOLEAN := false;
    v_sz_stock INTEGER;
BEGIN
    IF p_quantity IS NULL OR p_quantity <= 0 THEN
        RETURN false;
    END IF;

    SELECT stock_count, specifications, color_variants
    INTO v_stock, v_specs, v_variants
    FROM public.products
    WHERE id = p_product_id
    FOR UPDATE;

    IF v_stock IS NULL OR v_stock < p_quantity THEN
        RETURN false;
    END IF;

    -- 1. Check and update specifications.size_inventory if key exists
    IF v_clean_size IS NOT NULL AND v_specs IS NOT NULL AND jsonb_typeof(v_specs->'size_inventory') = 'object' AND (v_specs->'size_inventory') ? v_clean_size THEN
        v_size_stock := COALESCE((v_specs->'size_inventory'->>v_clean_size)::integer, 0);
        IF v_size_stock < p_quantity THEN
            RETURN false;
        END IF;
        v_specs := jsonb_set(v_specs, ARRAY['size_inventory', v_clean_size], to_jsonb(v_size_stock - p_quantity), true);
    END IF;

    -- 2. Check and update color_variants JSONB if matching color exists
    IF v_clean_color IS NOT NULL AND v_variants IS NOT NULL AND jsonb_typeof(v_variants) = 'array' AND jsonb_array_length(v_variants) > 0 THEN
        FOR v_var IN SELECT value FROM jsonb_array_elements(v_variants) LOOP
            IF LOWER(BTRIM(COALESCE(v_var->>'name', ''))) = LOWER(v_clean_color) THEN
                v_var_found := true;
                IF v_clean_size IS NOT NULL AND jsonb_typeof(v_var->'sizes') = 'array' AND jsonb_array_length(v_var->'sizes') > 0 THEN
                    v_new_sizes := '[]'::jsonb;
                    v_sz_found := false;
                    FOR v_sz IN SELECT value FROM jsonb_array_elements(v_var->'sizes') LOOP
                        IF LOWER(BTRIM(COALESCE(v_sz->>'size', ''))) = LOWER(v_clean_size) THEN
                            v_sz_found := true;
                            v_sz_stock := COALESCE((v_sz->>'stock')::integer, 0);
                            IF v_sz_stock < p_quantity THEN
                                RETURN false;
                            END IF;
                            v_sz := jsonb_set(v_sz, '{stock}', to_jsonb(v_sz_stock - p_quantity), true);
                        END IF;
                        v_new_sizes := v_new_sizes || jsonb_build_array(v_sz);
                    END LOOP;
                    IF NOT v_sz_found THEN
                        RETURN false;
                    END IF;
                    v_var := jsonb_set(v_var, '{sizes}', v_new_sizes, true);
                    v_var := jsonb_set(
                        v_var,
                        '{stock}',
                        to_jsonb(COALESCE((SELECT SUM(GREATEST(0, COALESCE((el->>'stock')::integer, 0))) FROM jsonb_array_elements(v_new_sizes) el), 0)),
                        true
                    );
                ELSIF (v_var ? 'stock') THEN
                    v_sz_stock := COALESCE((v_var->>'stock')::integer, 0);
                    IF v_sz_stock < p_quantity THEN
                        RETURN false;
                    END IF;
                    v_var := jsonb_set(v_var, '{stock}', to_jsonb(v_sz_stock - p_quantity), true);
                END IF;
            END IF;
            v_new_variants := v_new_variants || jsonb_build_array(v_var);
        END LOOP;
        IF v_var_found THEN
            v_variants := v_new_variants;
        END IF;
    END IF;

    UPDATE public.products
    SET stock_count = v_stock - p_quantity,
        specifications = v_specs,
        color_variants = v_variants,
        updated_at = NOW()
    WHERE id = p_product_id;

    RETURN true;
END;
$$;

DROP FUNCTION IF EXISTS public.increment_coupon_usage_for_user_atomic(TEXT, UUID, INTEGER, TEXT);
CREATE OR REPLACE FUNCTION public.increment_coupon_usage_for_user_atomic(
    p_code TEXT,
    p_user_id UUID DEFAULT NULL,
    p_per_user_limit INTEGER DEFAULT 1,
    p_contact TEXT DEFAULT NULL,
    p_exclude_order_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_coupon RECORD;
    v_user_count INTEGER := 0;
    v_clean_contact TEXT := LOWER(BTRIM(COALESCE(p_contact, '')));
    v_digits TEXT := RIGHT(REGEXP_REPLACE(COALESCE(p_contact, ''), '[^0-9]', '', 'g'), 10);
    v_guest_uid UUID := '7a3b2e24-820f-4706-8cc3-4218b42b0da3';
BEGIN
    SELECT id, code, is_active, valid_until, usage_limit, used_count, COALESCE(per_user_limit, p_per_user_limit, 1) AS user_cap
    INTO v_coupon
    FROM public.coupons
    WHERE LOWER(code) = LOWER(BTRIM(p_code))
    FOR UPDATE;

    IF v_coupon.id IS NULL OR v_coupon.is_active IS NOT TRUE THEN
        RETURN false;
    END IF;
    IF v_coupon.valid_until IS NOT NULL AND v_coupon.valid_until < NOW() THEN
        RETURN false;
    END IF;
    IF v_coupon.usage_limit IS NOT NULL AND COALESCE(v_coupon.used_count, 0) >= v_coupon.usage_limit THEN
        RETURN false;
    END IF;

    IF p_user_id IS NOT NULL AND p_user_id <> v_guest_uid THEN
        SELECT COUNT(*) INTO v_user_count
        FROM public.orders
        WHERE user_id = p_user_id
          AND LOWER(coupon_code) = LOWER(v_coupon.code)
          AND order_status <> 'Cancelled'
          AND COALESCE(reservation_state, 'none') <> 'released'
          AND (p_exclude_order_id IS NULL OR id <> p_exclude_order_id);
        IF v_user_count >= v_coupon.user_cap THEN
            RETURN false;
        END IF;
    ELSIF v_clean_contact <> '' THEN
        IF POSITION('@' IN v_clean_contact) > 0 THEN
            SELECT COUNT(*) INTO v_user_count
            FROM public.orders
            WHERE LOWER(coupon_code) = LOWER(v_coupon.code)
              AND order_status <> 'Cancelled'
              AND COALESCE(reservation_state, 'none') <> 'released'
              AND (p_exclude_order_id IS NULL OR id <> p_exclude_order_id)
              AND LOWER(BTRIM(COALESCE(shipping_address_snapshot->>'email', ''))) = v_clean_contact;
        ELSIF LENGTH(v_digits) = 10 THEN
            SELECT COUNT(*) INTO v_user_count
            FROM public.orders
            WHERE LOWER(coupon_code) = LOWER(v_coupon.code)
              AND order_status <> 'Cancelled'
              AND COALESCE(reservation_state, 'none') <> 'released'
              AND (p_exclude_order_id IS NULL OR id <> p_exclude_order_id)
              AND RIGHT(REGEXP_REPLACE(COALESCE(shipping_address_snapshot->>'phone_number', ''), '[^0-9]', '', 'g'), 10) = v_digits;
        END IF;
        IF v_user_count >= v_coupon.user_cap THEN
            RETURN false;
        END IF;
    END IF;

    UPDATE public.coupons
    SET used_count = COALESCE(used_count, 0) + 1
    WHERE id = v_coupon.id;

    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.deduct_variant_stock_atomic(UUID, INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deduct_variant_stock_atomic(UUID, INTEGER, TEXT, TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.increment_coupon_usage_for_user_atomic(TEXT, UUID, INTEGER, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_coupon_usage_for_user_atomic(TEXT, UUID, INTEGER, TEXT, UUID) TO service_role;

-- ------------------------------------------------------------------------------
-- 20. PERFORMANCE & FOREIGN-KEY INDEXES
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_profiles_cart_updated_at ON public.profiles (cart_updated_at);
CREATE INDEX IF NOT EXISTS idx_products_publish_created ON public.products (publish_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_spec_sku ON public.products ((specifications->>'sku'));
CREATE INDEX IF NOT EXISTS idx_product_reviews_prod_status_created ON public.product_reviews (product_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscriptions_type_product_notified ON public.subscriptions (subscription_type, product_id, notified);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON public.subscriptions (user_id);
CREATE INDEX IF NOT EXISTS idx_contact_inquiries_user_id ON public.contact_inquiries (user_id);
CREATE INDEX IF NOT EXISTS idx_contact_inquiries_status_created ON public.contact_inquiries (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_user_created ON public.orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status_updated ON public.orders (order_status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_coupon_code ON public.orders (coupon_code);
CREATE INDEX IF NOT EXISTS idx_orders_shipping_address_id ON public.orders (shipping_address_id);
CREATE INDEX IF NOT EXISTS idx_orders_exchange_source ON public.orders (exchange_source_order_id);
CREATE INDEX IF NOT EXISTS idx_orders_exchange_replacement ON public.orders (exchange_replacement_order_id);
CREATE INDEX IF NOT EXISTS idx_orders_snapshot_email ON public.orders ((shipping_address_snapshot->>'email'));
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON public.order_items (product_id);
CREATE INDEX IF NOT EXISTS idx_payments_transaction_id ON public.payments (transaction_id);
CREATE INDEX IF NOT EXISTS idx_gift_cards_recipient_email_lower ON public.gift_cards (LOWER(recipient_email));
CREATE INDEX IF NOT EXISTS idx_gift_cards_issued_for_order ON public.gift_cards (issued_for_order_id);
CREATE INDEX IF NOT EXISTS idx_processed_webhooks_processed_at ON public.processed_webhooks (processed_at DESC);
-- Preflight existing duplicates before applying. Never discard ledger entries.
CREATE UNIQUE INDEX IF NOT EXISTS payments_razorpay_capture_unique
  ON public.payments (transaction_id) WHERE left(transaction_id, 4) = 'pay_';

-- Exact locked inverse of deduct_variant_stock_atomic
CREATE OR REPLACE FUNCTION public.restore_variant_stock_atomic(
  p_product_id UUID,
  p_quantity INTEGER,
  p_size TEXT DEFAULT NULL,
  p_color TEXT DEFAULT NULL
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_stock INTEGER;
  v_specs JSONB;
  v_variants JSONB;
  v_clean_size TEXT := NULLIF(BTRIM(COALESCE(p_size, '')), '');
  v_clean_color TEXT := NULLIF(BTRIM(COALESCE(p_color, '')), '');
  v_size_stock INTEGER;
  v_new_variants JSONB := '[]'::jsonb;
  v_var JSONB;
  v_var_found BOOLEAN := false;
  v_new_sizes JSONB;
  v_sz JSONB;
  v_sz_stock INTEGER;
BEGIN
  IF p_product_id IS NULL OR p_quantity IS NULL OR p_quantity <= 0 THEN
    RETURN false;
  END IF;

  SELECT stock_count, specifications, color_variants
  INTO v_stock, v_specs, v_variants
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_clean_size IS NOT NULL AND v_specs IS NOT NULL AND jsonb_typeof(v_specs->'size_inventory') = 'object' AND (v_specs->'size_inventory') ? v_clean_size THEN
    v_size_stock := GREATEST(0, COALESCE((v_specs->'size_inventory'->>v_clean_size)::integer, 0));
    v_specs := jsonb_set(v_specs, ARRAY['size_inventory', v_clean_size], to_jsonb(v_size_stock + p_quantity), true);
  END IF;

  IF v_clean_color IS NOT NULL AND v_variants IS NOT NULL AND jsonb_typeof(v_variants) = 'array' AND jsonb_array_length(v_variants) > 0 THEN
    FOR v_var IN SELECT value FROM jsonb_array_elements(v_variants) LOOP
      IF LOWER(BTRIM(COALESCE(v_var->>'name', ''))) = LOWER(v_clean_color) THEN
        v_var_found := true;
        IF v_clean_size IS NOT NULL AND jsonb_typeof(v_var->'sizes') = 'array' AND jsonb_array_length(v_var->'sizes') > 0 THEN
          v_new_sizes := '[]'::jsonb;
          FOR v_sz IN SELECT value FROM jsonb_array_elements(v_var->'sizes') LOOP
            IF LOWER(BTRIM(COALESCE(v_sz->>'size', ''))) = LOWER(v_clean_size) THEN
              v_sz_stock := GREATEST(0, COALESCE((v_sz->>'stock')::integer, 0));
              v_sz := jsonb_set(v_sz, '{stock}', to_jsonb(v_sz_stock + p_quantity), true);
            END IF;
            v_new_sizes := v_new_sizes || jsonb_build_array(v_sz);
          END LOOP;
          v_var := jsonb_set(v_var, '{sizes}', v_new_sizes, true);
          v_var := jsonb_set(
            v_var,
            '{stock}',
            to_jsonb(COALESCE((SELECT SUM(GREATEST(0, COALESCE((el->>'stock')::integer, 0))) FROM jsonb_array_elements(v_new_sizes) el), 0)),
            true
          );
        ELSIF (v_var ? 'stock') THEN
          v_sz_stock := GREATEST(0, COALESCE((v_var->>'stock')::integer, 0));
          v_var := jsonb_set(v_var, '{stock}', to_jsonb(v_sz_stock + p_quantity), true);
        END IF;
      END IF;
      v_new_variants := v_new_variants || jsonb_build_array(v_var);
    END LOOP;
    IF v_var_found THEN
      v_variants := v_new_variants;
    END IF;
  END IF;

  UPDATE public.products
  SET stock_count = GREATEST(0, COALESCE(v_stock, 0)) + p_quantity,
      specifications = v_specs,
      color_variants = v_variants,
      updated_at = NOW()
  WHERE id = p_product_id;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_order_reservations_atomic(
  p_order_id UUID,
  p_target_order_status TEXT DEFAULT 'Cancelled',
  p_target_payment_status TEXT DEFAULT 'Failed',
  p_reason TEXT DEFAULT 'Checkout payment dismissed or expired'
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  target public.orders%ROWTYPE;
  v_snap JSONB;
  v_next_snap JSONB;
  v_is_preorder_only BOOLEAN;
  v_already_released BOOLEAN;
  v_pre_keys JSONB;
  v_item RECORD;
  v_item_key TEXT;
  v_pts INTEGER;
  v_gc_code TEXT;
  v_gc_amount NUMERIC;
  v_guest_uid UUID := '7a3b2e24-820f-4706-8cc3-4218b42b0da3'::uuid;
  v_notes TEXT;
  v_note_line TEXT;
BEGIN
  IF p_target_order_status NOT IN ('Pending', 'Cancelled') OR p_target_payment_status NOT IN ('Failed') THEN
    RAISE EXCEPTION 'Invalid target release status';
  END IF;

  SELECT * INTO target FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('released', false, 'reason', 'not_found');
  END IF;

  IF target.order_status <> 'Pending' OR target.payment_status NOT IN ('Pending', 'Failed') THEN
    RETURN jsonb_build_object('released', false, 'reason', 'not_pending');
  END IF;

  v_snap := COALESCE(target.shipping_address_snapshot, '{}'::jsonb);
  v_is_preorder_only := COALESCE((v_snap->>'pre_order_only')::boolean, false);
  v_pre_keys := COALESCE(v_snap->'pre_order_item_keys', '[]'::jsonb);

  v_already_released := (target.reservation_state = 'released')
    OR (COALESCE((v_snap->>'rewards_restored_on_failure')::boolean, false) = true
        AND COALESCE((v_snap->>'stock_reserved')::boolean, false) = false);

  IF NOT v_already_released THEN
    IF COALESCE((v_snap->>'stock_reserved')::boolean, false) = true AND NOT v_is_preorder_only THEN
      FOR v_item IN
        SELECT id, product_id, quantity, color, size
        FROM public.order_items
        WHERE order_id = target.id
        ORDER BY COALESCE(product_id::text, ''), COALESCE(color, ''), COALESCE(size, ''), id
      LOOP
        IF v_item.product_id IS NOT NULL THEN
          v_item_key := v_item.product_id::text || '::' || LOWER(BTRIM(COALESCE(v_item.color, ''))) || '::' || LOWER(BTRIM(COALESCE(v_item.size, '')));
          IF NOT (v_pre_keys ? v_item_key) THEN
            PERFORM public.restore_variant_stock_atomic(v_item.product_id, v_item.quantity, v_item.size, v_item.color);
          END IF;
        END IF;
      END LOOP;
    END IF;

    IF NOT COALESCE((v_snap->>'rewards_restored_on_failure')::boolean, false) THEN
      IF target.coupon_code IS NOT NULL AND BTRIM(target.coupon_code) <> '' THEN
        UPDATE public.coupons
        SET used_count = GREATEST(0, COALESCE(used_count, 0) - 1)
        WHERE LOWER(code) = LOWER(BTRIM(target.coupon_code));
      END IF;

      v_pts := GREATEST(0, COALESCE(target.reward_points_used, NULLIF(v_snap->>'reward_points_used', '')::integer, 0));
      IF v_pts > 0 AND target.user_id IS NOT NULL AND target.user_id <> v_guest_uid THEN
        PERFORM public.credit_reward_points_atomic(target.user_id, v_pts);
      END IF;

      v_gc_code := BTRIM(COALESCE(target.gift_card_code, v_snap->>'gift_card_code', ''));
      v_gc_amount := GREATEST(0, COALESCE(target.gift_card_amount, NULLIF(v_snap->>'gift_card_amount', '')::numeric, 0));
      IF v_gc_code <> '' AND v_gc_amount > 0 THEN
        UPDATE public.gift_cards
        SET balance = balance + v_gc_amount, updated_at = NOW()
        WHERE UPPER(BTRIM(code)) = UPPER(v_gc_code);
      END IF;
    END IF;
  END IF;

  v_next_snap := v_snap || jsonb_build_object(
    'stock_reserved', false,
    'rewards_restored_on_failure', true
  );

  v_notes := target.notes;
  IF p_target_order_status = 'Cancelled' AND COALESCE(BTRIM(p_reason), '') <> '' THEN
    v_note_line := '[Auto-Released] ' || p_reason || ' on ' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY');
    IF v_notes IS NULL OR POSITION(v_note_line IN v_notes) = 0 THEN
      v_notes := CASE WHEN v_notes IS NOT NULL AND BTRIM(v_notes) <> '' THEN v_notes || E'\n' || v_note_line ELSE v_note_line END;
    END IF;
  END IF;

  UPDATE public.orders
  SET order_status = p_target_order_status,
      payment_status = p_target_payment_status,
      reservation_state = 'released',
      shipping_address_snapshot = v_next_snap,
      notes = v_notes,
      updated_at = NOW()
  WHERE id = target.id;

  UPDATE public.payments
  SET status = 'Failed'
  WHERE order_id = target.id AND status = 'Pending';

  RETURN jsonb_build_object(
    'released', true,
    'resources_restored', NOT v_already_released,
    'order_id', target.id,
    'order_number', target.order_number,
    'verification_tokens', v_snap->'verification_tokens'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_order_and_restore_atomic(
  p_order_id UUID,
  p_allowed_statuses TEXT[],
  p_reason TEXT DEFAULT 'Order cancelled',
  p_note_line TEXT DEFAULT NULL,
  p_edit_entry JSONB DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  target public.orders%ROWTYPE;
  v_snap JSONB;
  v_next_snap JSONB;
  v_is_preorder_only BOOLEAN;
  v_should_restore_stock BOOLEAN;
  v_already_restored BOOLEAN;
  v_pre_keys JSONB;
  v_item RECORD;
  v_item_key TEXT;
  v_pts INTEGER;
  v_gc_code TEXT;
  v_gc_amount NUMERIC;
  v_guest_uid UUID := '7a3b2e24-820f-4706-8cc3-4218b42b0da3'::uuid;
  v_notes TEXT;
  v_history JSONB;
BEGIN
  SELECT * INTO target FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('cancelled', false, 'reason', 'not_found');
  END IF;

  IF target.order_status = 'Cancelled' OR NOT (target.order_status = ANY(p_allowed_statuses)) THEN
    RETURN jsonb_build_object('cancelled', false, 'reason', 'invalid_status', 'current_status', target.order_status);
  END IF;

  v_snap := COALESCE(target.shipping_address_snapshot, '{}'::jsonb);
  v_is_preorder_only := COALESCE((v_snap->>'pre_order_only')::boolean, false);
  v_pre_keys := COALESCE(v_snap->'pre_order_item_keys', '[]'::jsonb);

  v_should_restore_stock := NOT v_is_preorder_only AND (
    target.reservation_state IN ('reserved', 'committed')
    OR COALESCE((v_snap->>'stock_reserved')::boolean, false) = true
    OR (
      (v_snap->>'stock_reserved') IS DISTINCT FROM 'false'
      AND (
        UPPER(BTRIM(COALESCE(target.payment_method, ''))) = 'COD'
        OR LOWER(BTRIM(COALESCE(target.payment_status, ''))) = 'paid'
        OR target.order_status <> 'Pending'
      )
    )
  );

  IF v_should_restore_stock THEN
    FOR v_item IN
      SELECT id, product_id, quantity, color, size
      FROM public.order_items
      WHERE order_id = target.id
      ORDER BY COALESCE(product_id::text, ''), COALESCE(color, ''), COALESCE(size, ''), id
    LOOP
      IF v_item.product_id IS NOT NULL THEN
        v_item_key := v_item.product_id::text || '::' || LOWER(BTRIM(COALESCE(v_item.color, ''))) || '::' || LOWER(BTRIM(COALESCE(v_item.size, '')));
        IF NOT (v_pre_keys ? v_item_key) THEN
          PERFORM public.restore_variant_stock_atomic(v_item.product_id, v_item.quantity, v_item.size, v_item.color);
        END IF;
      END IF;
    END LOOP;
  END IF;

  v_already_restored := COALESCE((v_snap->>'rewards_restored_on_failure')::boolean, false)
    OR target.reservation_state = 'released';

  IF NOT v_already_restored THEN
    IF target.coupon_code IS NOT NULL AND BTRIM(target.coupon_code) <> '' THEN
      UPDATE public.coupons
      SET used_count = GREATEST(0, COALESCE(used_count, 0) - 1)
      WHERE LOWER(code) = LOWER(BTRIM(target.coupon_code));
    END IF;

    v_pts := GREATEST(0, COALESCE(target.reward_points_used, NULLIF(v_snap->>'reward_points_used', '')::integer, 0));
    IF v_pts > 0 AND target.user_id IS NOT NULL AND target.user_id <> v_guest_uid THEN
      PERFORM public.credit_reward_points_atomic(target.user_id, v_pts);
    END IF;

    v_gc_code := BTRIM(COALESCE(target.gift_card_code, v_snap->>'gift_card_code', ''));
    v_gc_amount := GREATEST(0, COALESCE(target.gift_card_amount, NULLIF(v_snap->>'gift_card_amount', '')::numeric, 0));
    IF v_gc_code <> '' AND v_gc_amount > 0 THEN
      UPDATE public.gift_cards
      SET balance = balance + v_gc_amount, updated_at = NOW()
      WHERE UPPER(BTRIM(code)) = UPPER(v_gc_code);
    END IF;
  END IF;

  v_next_snap := v_snap || jsonb_build_object(
    'stock_reserved', false,
    'rewards_restored_on_failure', true
  );

  v_notes := target.notes;
  IF COALESCE(BTRIM(p_note_line), '') <> '' THEN
    v_notes := CASE WHEN v_notes IS NOT NULL AND BTRIM(v_notes) <> '' THEN v_notes || E'\n' || p_note_line ELSE BTRIM(p_note_line) END;
  END IF;

  v_history := COALESCE(target.edit_history, '[]'::jsonb);
  IF p_edit_entry IS NOT NULL THEN
    v_history := v_history || jsonb_build_array(p_edit_entry);
  END IF;

  UPDATE public.orders
  SET order_status = 'Cancelled',
      reservation_state = 'released',
      shipping_address_snapshot = v_next_snap,
      notes = v_notes,
      edit_history = v_history,
      updated_at = NOW()
  WHERE id = target.id
  RETURNING * INTO target;

  RETURN jsonb_build_object(
    'cancelled', true,
    'stock_restored', v_should_restore_stock,
    'order', to_jsonb(target)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.capture_razorpay_payment(
  p_order uuid, p_gateway_order text, p_payment text, p_total numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  target public.orders%ROWTYPE;
  ledger_id uuid;
  details jsonb;
  v_snap jsonb;
  v_is_preorder_only boolean;
  v_needs_reclaim boolean;
  v_pre_keys jsonb;
  v_item RECORD;
  v_item_key TEXT;
  v_deducted_items jsonb := '[]'::jsonb;
  v_rollback_el jsonb;
  v_stock_failed boolean := false;
  v_ok boolean;
  v_gc_bal numeric;
  v_pts integer;
  v_gc_code text;
  v_gc_amount numeric;
  v_contact text;
  v_guest_uid uuid := '7a3b2e24-820f-4706-8cc3-4218b42b0da3'::uuid;
  v_conflicts text[] := ARRAY[]::text[];
  v_res_state text := 'committed';
  v_notes text;
  v_conflict_text text;
BEGIN
  SELECT * INTO STRICT target FROM public.orders WHERE id = p_order FOR UPDATE;
  IF target.payment_method <> 'Razorpay' OR target.total_amount IS DISTINCT FROM p_total
     OR p_total <= 0 OR coalesce(p_payment, '') !~ '^pay_[a-zA-Z0-9_]+$'
     OR coalesce(p_gateway_order, '') = ''
     OR target.shipping_address_snapshot->>'razorpay_order_id' IS DISTINCT FROM p_gateway_order THEN
    RAISE EXCEPTION 'Invalid capture binding';
  END IF;
  IF target.order_status <> 'Pending' OR target.payment_status NOT IN ('Pending','Failed') THEN
    RETURN NULL;
  END IF;

  v_snap := COALESCE(target.shipping_address_snapshot, '{}'::jsonb);
  v_is_preorder_only := COALESCE((v_snap->>'pre_order_only')::boolean, false);
  v_pre_keys := COALESCE(v_snap->'pre_order_item_keys', '[]'::jsonb);
  v_needs_reclaim := (target.reservation_state = 'released')
    OR (COALESCE((v_snap->>'stock_reserved')::boolean, true) = false AND NOT v_is_preorder_only)
    OR COALESCE((v_snap->>'rewards_restored_on_failure')::boolean, false) = true;

  v_notes := target.notes;

  IF v_needs_reclaim THEN
    IF NOT v_is_preorder_only AND (target.reservation_state = 'released' OR COALESCE((v_snap->>'stock_reserved')::boolean, false) = false) THEN
      FOR v_item IN
        SELECT id, product_id, quantity, color, size
        FROM public.order_items
        WHERE order_id = target.id
        ORDER BY COALESCE(product_id::text, ''), COALESCE(color, ''), COALESCE(size, ''), id
      LOOP
        IF v_item.product_id IS NOT NULL THEN
          v_item_key := v_item.product_id::text || '::' || LOWER(BTRIM(COALESCE(v_item.color, ''))) || '::' || LOWER(BTRIM(COALESCE(v_item.size, '')));
          IF NOT (v_pre_keys ? v_item_key) THEN
            v_ok := public.deduct_variant_stock_atomic(v_item.product_id, v_item.quantity, v_item.size, v_item.color);
            IF NOT COALESCE(v_ok, false) THEN
              v_stock_failed := true;
              v_conflicts := array_append(v_conflicts, '[STOCK CONFLICT] Out-of-stock at capture for product ' || v_item.product_id::text);
              EXIT;
            ELSE
              v_deducted_items := v_deducted_items || jsonb_build_array(jsonb_build_object(
                'product_id', v_item.product_id,
                'quantity', v_item.quantity,
                'size', v_item.size,
                'color', v_item.color
              ));
            END IF;
          END IF;
        END IF;
      END LOOP;

      IF v_stock_failed THEN
        FOR v_rollback_el IN SELECT value FROM jsonb_array_elements(v_deducted_items) LOOP
          PERFORM public.restore_variant_stock_atomic(
            (v_rollback_el->>'product_id')::uuid,
            (v_rollback_el->>'quantity')::integer,
            v_rollback_el->>'size',
            v_rollback_el->>'color'
          );
        END LOOP;
        v_snap := v_snap || jsonb_build_object('stock_reserved', false);
      ELSE
        v_snap := v_snap || jsonb_build_object('stock_reserved', true);
      END IF;
    END IF;

    IF COALESCE((v_snap->>'rewards_restored_on_failure')::boolean, false) = true OR target.reservation_state = 'released' THEN
      IF target.coupon_code IS NOT NULL AND BTRIM(target.coupon_code) <> '' THEN
        v_contact := COALESCE(NULLIF(BTRIM(COALESCE(v_snap->>'email', '')), ''), NULLIF(BTRIM(COALESCE(v_snap->>'phone_number', '')), ''));
        v_ok := public.increment_coupon_usage_for_user_atomic(
          target.coupon_code,
          CASE WHEN target.user_id = v_guest_uid THEN NULL ELSE target.user_id END,
          1,
          v_contact,
          target.id
        );
        IF NOT COALESCE(v_ok, false) THEN
          v_conflicts := array_append(v_conflicts, '[COUPON CONFLICT] Promo code ' || target.coupon_code || ' limit reached before capture');
        END IF;
      END IF;

      v_pts := GREATEST(0, COALESCE(target.reward_points_used, NULLIF(v_snap->>'reward_points_used', '')::integer, 0));
      IF v_pts > 0 AND target.user_id IS NOT NULL AND target.user_id <> v_guest_uid THEN
        v_ok := public.deduct_reward_points_atomic(target.user_id, v_pts);
        IF NOT COALESCE(v_ok, false) THEN
          v_conflicts := array_append(v_conflicts, '[REWARD POINTS CONFLICT] Failed to re-deduct ' || v_pts::text || ' points on capture');
        END IF;
      END IF;

      v_gc_code := BTRIM(COALESCE(target.gift_card_code, v_snap->>'gift_card_code', ''));
      v_gc_amount := GREATEST(0, COALESCE(target.gift_card_amount, NULLIF(v_snap->>'gift_card_amount', '')::numeric, 0));
      IF v_gc_code <> '' AND v_gc_amount > 0 THEN
        v_gc_bal := public.redeem_gift_card_atomic(v_gc_code, v_gc_amount);
        IF COALESCE(v_gc_bal, -1) < 0 THEN
          v_conflicts := array_append(v_conflicts, '[GIFT CARD CONFLICT] Failed to re-deduct ₹' || v_gc_amount::text || ' from gift card on capture');
        END IF;
      END IF;

      v_snap := v_snap || jsonb_build_object('rewards_restored_on_failure', false);
    END IF;

    IF COALESCE(array_length(v_conflicts, 1), 0) > 0 THEN
      v_res_state := 'conflict';
      v_snap := v_snap || jsonb_build_object('reservation_conflict', true);
      v_conflict_text := array_to_string(v_conflicts, E'\n');
      v_notes := CASE WHEN v_notes IS NOT NULL AND BTRIM(v_notes) <> '' THEN v_notes || E'\n' || v_conflict_text ELSE v_conflict_text END;
    END IF;
  END IF;

  details := jsonb_build_object('razorpay_order_id', p_gateway_order,
    'razorpay_payment_id', p_payment, 'verified_at', now());
  UPDATE public.payments SET transaction_id = p_payment, status = 'Paid',
    amount = p_total, currency = 'INR', raw_payload = details
    WHERE order_id = p_order AND transaction_id = p_gateway_order
      AND status IN ('Pending','Failed') RETURNING id INTO ledger_id;
  IF ledger_id IS NULL THEN
    INSERT INTO public.payments(order_id, gateway, transaction_id, amount, currency, status, raw_payload)
      VALUES (p_order, 'Razorpay', p_payment, p_total, 'INR', 'Paid', details);
  END IF;
  UPDATE public.orders
  SET payment_status = 'Paid',
      order_status = 'Confirmed',
      reservation_state = v_res_state,
      shipping_address_snapshot = v_snap,
      notes = v_notes,
      updated_at = now()
  WHERE id = p_order
  RETURNING * INTO target;
  RETURN to_jsonb(target) || jsonb_build_object('order_items', coalesce(
    (SELECT jsonb_agg(i) FROM public.order_items i WHERE i.order_id = p_order), '[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.restore_variant_stock_atomic(UUID, INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_variant_stock_atomic(UUID, INTEGER, TEXT, TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.release_order_reservations_atomic(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_order_reservations_atomic(UUID, TEXT, TEXT, TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.cancel_order_and_restore_atomic(UUID, TEXT[], TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_order_and_restore_atomic(UUID, TEXT[], TEXT, TEXT, JSONB) TO service_role;
REVOKE ALL ON FUNCTION public.capture_razorpay_payment(uuid,text,text,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.capture_razorpay_payment(uuid,text,text,numeric) TO service_role;

-- ------------------------------------------------------------------------------
-- 23. ORDER REFUNDS LEDGER, BACKGROUND JOBS & CATALOG STATS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  payment_id UUID REFERENCES public.payments(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('razorpay', 'store_credit')),
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL CHECK (status IN ('pending', 'settled', 'failed', 'ambiguous')),
  provider_refund_id TEXT UNIQUE,
  gift_card_id UUID REFERENCES public.gift_cards(id) ON DELETE SET NULL,
  gift_card_code TEXT,
  reason TEXT,
  actor_email TEXT,
  error_message TEXT,
  raw_response JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_order_refunds_order_status ON public.order_refunds (order_id, status);
ALTER TABLE public.order_refunds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage order refunds" ON public.order_refunds;
CREATE POLICY "Admins manage order refunds"
  ON public.order_refunds FOR ALL
  USING (public.is_admin() OR auth.role() = 'service_role')
  WITH CHECK (public.is_admin() OR auth.role() = 'service_role');

CREATE OR REPLACE FUNCTION public.create_refund_intent_atomic(
  p_order_id UUID,
  p_idempotency_key TEXT,
  p_mode TEXT,
  p_amount NUMERIC,
  p_reason TEXT DEFAULT 'Admin cancellation adjustment',
  p_actor_email TEXT DEFAULT 'super-admin',
  p_payment_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_existing public.order_refunds%ROWTYPE;
  v_committed_sum NUMERIC;
  v_created public.order_refunds%ROWTYPE;
BEGIN
  IF COALESCE(BTRIM(p_idempotency_key), '') = '' THEN
    RAISE EXCEPTION 'Refund idempotency key is required';
  END IF;
  IF p_mode NOT IN ('razorpay', 'store_credit') THEN
    RAISE EXCEPTION 'Invalid refund mode';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Refund amount must be positive';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('action', 'not_found');
  END IF;

  SELECT * INTO v_existing
  FROM public.order_refunds
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object('action', 'existing', 'intent', to_jsonb(v_existing), 'order', to_jsonb(v_order));
  END IF;

  IF v_order.order_status <> 'Cancelled' THEN
    RETURN jsonb_build_object('action', 'invalid_order_status', 'order_status', v_order.order_status);
  END IF;
  IF v_order.payment_status <> 'Paid' THEN
    RETURN jsonb_build_object('action', 'invalid_payment_status', 'payment_status', v_order.payment_status);
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_committed_sum
  FROM public.order_refunds
  WHERE order_id = p_order_id AND status IN ('pending', 'settled', 'ambiguous');

  IF v_committed_sum + p_amount > v_order.total_amount + 0.01 THEN
    RETURN jsonb_build_object(
      'action', 'exceeds_total',
      'remaining', GREATEST(0, v_order.total_amount - v_committed_sum),
      'committed', v_committed_sum
    );
  END IF;

  INSERT INTO public.order_refunds (
    order_id, payment_id, idempotency_key, mode, amount, currency, status, reason, actor_email
  ) VALUES (
    p_order_id, p_payment_id, p_idempotency_key, p_mode, p_amount, COALESCE(NULLIF(BTRIM(v_order.currency), ''), 'INR'), 'pending', p_reason, p_actor_email
  )
  RETURNING * INTO v_created;

  RETURN jsonb_build_object('action', 'created', 'intent', to_jsonb(v_created), 'order', to_jsonb(v_order));
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_refund_intent_atomic(
  p_intent_id UUID,
  p_status TEXT,
  p_provider_refund_id TEXT DEFAULT NULL,
  p_gift_card_id UUID DEFAULT NULL,
  p_gift_card_code TEXT DEFAULT NULL,
  p_error_message TEXT DEFAULT NULL,
  p_raw_response JSONB DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_intent public.order_refunds%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_total_settled NUMERIC;
  v_is_fully_refunded BOOLEAN;
  v_note_line TEXT;
  v_notes TEXT;
BEGIN
  IF p_status NOT IN ('settled', 'failed', 'ambiguous') THEN
    RAISE EXCEPTION 'Invalid refund settlement status';
  END IF;

  SELECT * INTO v_intent FROM public.order_refunds WHERE id = p_intent_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('updated', false, 'reason', 'not_found');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_intent.order_id FOR UPDATE;

  IF v_intent.status = 'settled' THEN
    RETURN jsonb_build_object(
      'updated', false,
      'already_settled', true,
      'intent', to_jsonb(v_intent),
      'order', to_jsonb(v_order)
    );
  END IF;

  UPDATE public.order_refunds
  SET status = p_status,
      provider_refund_id = COALESCE(NULLIF(BTRIM(p_provider_refund_id), ''), provider_refund_id),
      gift_card_id = COALESCE(p_gift_card_id, gift_card_id),
      gift_card_code = COALESCE(NULLIF(BTRIM(p_gift_card_code), ''), gift_card_code),
      error_message = p_error_message,
      raw_response = COALESCE(p_raw_response, raw_response),
      settled_at = CASE WHEN p_status = 'settled' THEN NOW() ELSE settled_at END,
      updated_at = NOW()
  WHERE id = p_intent_id
  RETURNING * INTO v_intent;

  IF p_status = 'settled' THEN
    SELECT COALESCE(SUM(amount), 0) INTO v_total_settled
    FROM public.order_refunds
    WHERE order_id = v_order.id AND status = 'settled';

    v_is_fully_refunded := (v_total_settled + 0.01 >= v_order.total_amount);

    v_note_line := CASE
      WHEN v_intent.mode = 'store_credit' THEN
        '[Store Credit Issued] Code: ' || COALESCE(v_intent.gift_card_code, 'AVS-CR') || ' (₹' || v_intent.amount::text || ') · ' || COALESCE(v_intent.reason, '')
      ELSE
        '[Razorpay Refund] ₹' || v_intent.amount::text || ' (' || COALESCE(v_intent.provider_refund_id, 'settled') || ') · ' || COALESCE(v_intent.reason, '')
    END;

    v_notes := CASE
      WHEN v_order.notes IS NOT NULL AND BTRIM(v_order.notes) <> '' THEN v_order.notes || E'\n' || v_note_line
      ELSE v_note_line
    END;

    UPDATE public.orders
    SET payment_status = CASE WHEN v_is_fully_refunded THEN 'Refunded' ELSE payment_status END,
        notes = v_notes,
        updated_at = NOW()
    WHERE id = v_order.id
    RETURNING * INTO v_order;

    IF v_is_fully_refunded AND v_intent.payment_id IS NOT NULL THEN
      UPDATE public.payments
      SET status = 'Refunded'
      WHERE id = v_intent.payment_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'updated', true,
    'fully_refunded', COALESCE(v_is_fully_refunded, false),
    'total_settled', COALESCE(v_total_settled, 0),
    'intent', to_jsonb(v_intent),
    'order', to_jsonb(v_order)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_refund_intent_atomic(UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_refund_intent_atomic(UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT, UUID) TO service_role;
REVOKE ALL ON FUNCTION public.settle_refund_intent_atomic(UUID, TEXT, TEXT, UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_refund_intent_atomic(UUID, TEXT, TEXT, UUID, TEXT, TEXT, JSONB) TO service_role;

CREATE TABLE IF NOT EXISTS public.background_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type TEXT NOT NULL CHECK (job_type IN ('shiprocket_sync', 'order_email', 'order_whatsapp', 'award_rewards')),
  dedup_key TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  run_after TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  last_error TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_background_jobs_pending ON public.background_jobs (status, run_after);
CREATE INDEX IF NOT EXISTS idx_background_jobs_locked ON public.background_jobs (locked_at) WHERE status = 'processing';
ALTER TABLE public.background_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage background jobs" ON public.background_jobs;
CREATE POLICY "Admins manage background jobs"
  ON public.background_jobs FOR ALL
  USING (public.is_admin() OR auth.role() = 'service_role')
  WITH CHECK (public.is_admin() OR auth.role() = 'service_role');

CREATE OR REPLACE FUNCTION public.claim_background_jobs(
  p_limit INTEGER DEFAULT 10,
  p_stale_seconds INTEGER DEFAULT 120
) RETURNS SETOF public.background_jobs
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  WITH candidate AS (
    SELECT id
    FROM public.background_jobs
    WHERE (status = 'pending' AND run_after <= NOW())
       OR (status = 'processing' AND locked_at < NOW() - make_interval(secs => GREATEST(10, p_stale_seconds)))
    ORDER BY run_after ASC, created_at ASC
    LIMIT GREATEST(1, LEAST(p_limit, 100))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.background_jobs j
  SET status = 'processing',
      locked_at = NOW(),
      attempts = j.attempts + 1,
      updated_at = NOW()
  FROM candidate
  WHERE j.id = candidate.id
  RETURNING j.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_background_jobs(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_background_jobs(INTEGER, INTEGER) TO service_role;

CREATE INDEX IF NOT EXISTS idx_products_published_cursor
  ON public.products (created_at DESC, id DESC)
  WHERE publish_status IS NULL OR publish_status = 'published';

CREATE INDEX IF NOT EXISTS idx_order_items_order_product_qty
  ON public.order_items (order_id, product_id, quantity);

CREATE OR REPLACE FUNCTION public.get_product_social_proof_stats(
  p_product_ids UUID[] DEFAULT NULL
) RETURNS TABLE (
  product_id UUID,
  rating_avg NUMERIC,
  rating_count BIGINT,
  total_bought BIGINT
)
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH review_stats AS (
    SELECT
      r.product_id::uuid AS product_id,
      ROUND(AVG(COALESCE(r.rating, 5))::numeric, 1) AS rating_avg,
      COUNT(*)::bigint AS rating_count
    FROM public.product_reviews r
    WHERE r.status = 'published'
      AND r.product_id IS NOT NULL
      AND r.product_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND (
        p_product_ids IS NULL
        OR LOWER(r.product_id) = ANY(SELECT LOWER(id::text) FROM unnest(p_product_ids) AS id)
      )
    GROUP BY r.product_id::uuid
  ),
  bought_stats AS (
    SELECT
      oi.product_id,
      SUM(GREATEST(1, COALESCE(oi.quantity, 1)))::bigint AS total_bought
    FROM public.order_items oi
    JOIN public.orders o ON o.id = oi.order_id
    WHERE oi.product_id IS NOT NULL
      AND o.order_status NOT IN ('Pending', 'Cancelled')
      AND (p_product_ids IS NULL OR oi.product_id = ANY(p_product_ids))
    GROUP BY oi.product_id
  ),
  all_ids AS (
    SELECT product_id FROM review_stats
    UNION
    SELECT product_id FROM bought_stats
  )
  SELECT
    a.product_id,
    COALESCE(r.rating_avg, 0::numeric) AS rating_avg,
    COALESCE(r.rating_count, 0::bigint) AS rating_count,
    COALESCE(b.total_bought, 0::bigint) AS total_bought
  FROM all_ids a
  LEFT JOIN review_stats r ON r.product_id = a.product_id
  LEFT JOIN bought_stats b ON b.product_id = a.product_id;
$$;

REVOKE ALL ON FUNCTION public.get_product_social_proof_stats(UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_product_social_proof_stats(UUID[]) TO service_role;
