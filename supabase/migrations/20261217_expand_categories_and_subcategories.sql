-- Migration: Expand Women's Apparel categories (all 13 core categories), standardize spellings
-- ('Co-ords' -> 'Co-ord Set', 'Lehnga' -> 'Lehenga'), and update next_product_sku() codes.
-- Safe & idempotent for live Supabase databases.

DO $$
DECLARE
  constraint_rec RECORD;
BEGIN
  -- 1. Drop existing category CHECK constraints before migrating legacy names
  FOR constraint_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.products'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%category%'
  LOOP
    EXECUTE format('ALTER TABLE public.products DROP CONSTRAINT IF EXISTS %I', constraint_rec.conname);
  END LOOP;

  -- 2. Migrate legacy category names on existing products
  UPDATE public.products
    SET category = 'Co-ord Set'
    WHERE category = 'Co-ords';

  UPDATE public.products
    SET category = 'Lehenga'
    WHERE category = 'Lehnga';

  -- Migrate legacy names inside specifications->'categories' JSONB array if present
  UPDATE public.products
    SET specifications = jsonb_set(
      specifications,
      '{categories}',
      COALESCE(
        (
          SELECT jsonb_agg(
            CASE elem
              WHEN 'Co-ords' THEN 'Co-ord Set'
              WHEN 'Lehnga' THEN 'Lehenga'
              ELSE elem
            END
          )
          FROM jsonb_array_elements_text(specifications->'categories') AS elem
        ),
        '[]'::jsonb
      )
    )
    WHERE jsonb_typeof(specifications->'categories') = 'array'
      AND (
        specifications->'categories' ? 'Co-ords'
        OR specifications->'categories' ? 'Lehnga'
      );

  -- 3. Add updated category CHECK constraint
  ALTER TABLE public.products
    ADD CONSTRAINT products_category_check
    CHECK (category IN (
      'Sarees',
      'Dresses',
      'Co-ord Set',
      'Anarkali',
      'Gown',
      'Lehenga',
      'Chaniya Choli',
      'Short Kurti',
      'Indo Western',
      '2-Piece',
      '3-Piece',
      'Top Wear',
      'Bottom Wear',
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
