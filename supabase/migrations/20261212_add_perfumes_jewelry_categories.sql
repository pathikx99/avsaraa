-- Migration: Add 'Perfumes' and 'Jewelry' to public.products category CHECK constraint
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
    CHECK (category IN ('Sarees', 'Dresses', 'Co-ords', 'Men''s Wear', 'Perfumes', 'Jewelry', 'New Arrivals', 'Occasion Wear'));
END $$;
