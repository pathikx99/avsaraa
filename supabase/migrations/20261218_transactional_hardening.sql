-- ==============================================================================
-- Transactional Hardening Migration (Issues 15, 16, 17, 21)
-- 1. Reservation state machine & atomic variant restore / release / capture
-- 2. Durable order_refunds ledger & settlement RPCs
-- 3. Durable background_jobs retry queue
-- 4. Server-side catalog social proof aggregation & pagination indexes
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. RESERVATION STATE MACHINE ON ORDERS
-- ------------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS reservation_state TEXT NOT NULL DEFAULT 'none'
  CHECK (reservation_state IN ('none', 'reserved', 'released', 'committed', 'conflict'));

-- Exclude released pending orders (and optional self order id) from per-user coupon redemption count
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

REVOKE ALL ON FUNCTION public.increment_coupon_usage_for_user_atomic(TEXT, UUID, INTEGER, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_coupon_usage_for_user_atomic(TEXT, UUID, INTEGER, TEXT, UUID) TO service_role;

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

-- Atomically release pending order reservations under FOR UPDATE row lock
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

-- Atomically cancel a confirmed/pending/processing order & restore resources once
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

-- Upgrade capture_razorpay_payment so reservation reclaim runs INSIDE the FOR UPDATE transaction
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
-- 2. DURABLE ORDER REFUNDS LEDGER & RECONCILIATION (Issue 16)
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

-- ------------------------------------------------------------------------------
-- 3. DURABLE RETRYABLE POST-COMMIT BACKGROUND JOBS (Issue 17)
-- ------------------------------------------------------------------------------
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

-- ------------------------------------------------------------------------------
-- 4. CATALOG SOCIAL PROOF AGGREGATION & SCALING INDEXES (Issue 21)
-- ------------------------------------------------------------------------------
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
