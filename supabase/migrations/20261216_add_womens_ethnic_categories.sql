-- Migration: Add 'Short Kurti', 'Indo Western', and 'Lehnga' to public.products category CHECK constraint and SKU function
-- Safe & idempotent for live Supabase databases.

DO $$
DECLARE
  constraint_rec RECORD;
BEGIN
  FOR constraint_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.products'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%category%'
  LOOP
    EXECUTE format('ALTER TABLE public.products DROP CONSTRAINT IF EXISTS %I', constraint_rec.conname);
  END LOOP;

  ALTER TABLE public.products
    ADD CONSTRAINT products_category_check
    CHECK (category IN (
      'Sarees',
      'Dresses',
      'Co-ords',
      'Short Kurti',
      'Indo Western',
      'Lehnga',
      'Men''s Wear',
      'Perfumes',
      'Jewelry',
      'New Arrivals',
      'Occasion Wear'
    ));
END $$;

CREATE OR REPLACE FUNCTION public.next_product_sku(p_category TEXT DEFAULT 'Dresses')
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
        WHEN 'Co-ords' THEN 'CRD'
        WHEN 'Short Kurti' THEN 'KRT'
        WHEN 'Indo Western' THEN 'IND'
        WHEN 'Lehnga' THEN 'LHG'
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
