-- Migration: Fix deduct_variant_stock_atomic when color_variants[].sizes is an empty JSON array []
-- Previously jsonb_typeof(v_var->'sizes') = 'array' matched empty arrays [] and zeroed v_var->'stock'.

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

REVOKE ALL ON FUNCTION public.deduct_variant_stock_atomic(UUID, INTEGER, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deduct_variant_stock_atomic(UUID, INTEGER, TEXT, TEXT) TO service_role;
