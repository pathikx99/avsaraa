-- Preflight existing duplicates before applying. Never discard ledger entries.
CREATE UNIQUE INDEX IF NOT EXISTS payments_razorpay_capture_unique
  ON public.payments (transaction_id) WHERE left(transaction_id, 4) = 'pay_';

CREATE OR REPLACE FUNCTION public.capture_razorpay_payment(
  p_order uuid, p_gateway_order text, p_payment text, p_total numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  target public.orders%ROWTYPE;
  ledger_id uuid;
  details jsonb;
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
  UPDATE public.orders SET payment_status = 'Paid', order_status = 'Confirmed', updated_at = now()
    WHERE id = p_order RETURNING * INTO target;
  RETURN to_jsonb(target) || jsonb_build_object('order_items', coalesce(
    (SELECT jsonb_agg(i) FROM public.order_items i WHERE i.order_id = p_order), '[]'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.capture_razorpay_payment(uuid,text,text,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.capture_razorpay_payment(uuid,text,text,numeric) TO service_role;
