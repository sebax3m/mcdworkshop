CREATE OR REPLACE FUNCTION public.parts_catalog_learn(p_bp_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  bp record; v_key text; v_cat uuid;
  v_bike record; v_job uuid; v_lead int;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' AND NOT coalesce(private.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'Only administrators can learn shared part prices' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO bp FROM booking_parts WHERE id = p_bp_id;
  IF bp.id IS NULL THEN RETURN NULL; END IF;
  IF bp.status NOT IN ('ordered','partially_shipped','shipped','ready_for_collection','partially_received','arrived') THEN
    RETURN bp.catalog_id;
  END IF;
  v_key := coalesce(nullif(public.garage_norm(bp.part_number), ''), public.garage_norm(bp.description));
  IF v_key IS NULL OR v_key = '' THEN RETURN NULL; END IF;
  SELECT mc.make, mc.model, mc.year, mc.rego INTO v_bike FROM bookings b JOIN motorcycles mc ON mc.id = b.motorcycle_id WHERE b.id = bp.booking_id;
  IF v_bike IS NULL THEN
    SELECT mc.make, mc.model, mc.year, mc.rego INTO v_bike FROM insurance_claims c JOIN motorcycles mc ON mc.id = c.motorcycle_id WHERE c.id = bp.claim_id;
  END IF;
  SELECT job_id INTO v_job FROM bookings WHERE id = bp.booking_id;
  INSERT INTO parts_catalog (key_norm, part_number, description, item, brand, last_supplier, supplier_sku, supplier_url, last_cost, last_sell, avg_cost, times_purchased, last_purchased_at)
  VALUES (v_key, nullif(bp.part_number,''), bp.description, public.part_item_of(bp.part_number, bp.description, bp.supplier), bp.brand, nullif(bp.supplier,''), nullif(bp.supplier_sku,''), nullif(bp.supplier_url,''), bp.cost, bp.sell_price, bp.cost, 1, coalesce(bp.received_at, bp.ordered_at, current_date))
  ON CONFLICT (key_norm) DO UPDATE SET
    part_number = coalesce(EXCLUDED.part_number, parts_catalog.part_number),
    description = coalesce(nullif(EXCLUDED.description,''), parts_catalog.description),
    brand = coalesce(EXCLUDED.brand, parts_catalog.brand),
    last_supplier = coalesce(EXCLUDED.last_supplier, parts_catalog.last_supplier),
    supplier_sku = coalesce(EXCLUDED.supplier_sku, parts_catalog.supplier_sku),
    supplier_url = coalesce(EXCLUDED.supplier_url, parts_catalog.supplier_url),
    last_cost = coalesce(EXCLUDED.last_cost, parts_catalog.last_cost),
    last_sell = coalesce(EXCLUDED.last_sell, parts_catalog.last_sell),
    last_purchased_at = greatest(coalesce(EXCLUDED.last_purchased_at, now()), coalesce(parts_catalog.last_purchased_at, '-infinity'::timestamptz)),
    updated_at = now()
  RETURNING id INTO v_cat;
  IF v_bike.make IS NOT NULL THEN
    UPDATE parts_catalog SET bikes = (SELECT jsonb_agg(DISTINCT x) FROM jsonb_array_elements(bikes || jsonb_build_array(trim(concat_ws(' ', v_bike.make, v_bike.model)))) t(x)) WHERE id = v_cat;
  END IF;
  IF nullif(bp.supplier,'') IS NOT NULL THEN
    UPDATE parts_catalog SET suppliers = (SELECT jsonb_agg(DISTINCT x) FROM jsonb_array_elements(suppliers || jsonb_build_array(bp.supplier)) t(x)) WHERE id = v_cat;
  END IF;
  v_lead := CASE WHEN bp.ordered_at IS NOT NULL AND bp.received_at IS NOT NULL THEN (bp.received_at - bp.ordered_at) ELSE NULL END;
  INSERT INTO parts_purchase_history (catalog_id, booking_part_id, booking_id, claim_id, job_id, part_number, description, brand, supplier, supplier_sku, supplier_url, qty, cost, sell_price, freight, ordered_at, received_at, lead_days, bike_make, bike_model, bike_year, rego)
  VALUES (v_cat, bp.id, bp.booking_id, bp.claim_id, v_job, nullif(bp.part_number,''), bp.description, bp.brand, nullif(bp.supplier,''), nullif(bp.supplier_sku,''), nullif(bp.supplier_url,''), coalesce(nullif(bp.qty_received,0), bp.qty_required), bp.cost, bp.sell_price, bp.freight, bp.ordered_at, bp.received_at, v_lead, v_bike.make, v_bike.model, v_bike.year, v_bike.rego)
  ON CONFLICT (booking_part_id) WHERE booking_part_id IS NOT NULL DO UPDATE SET
    catalog_id = EXCLUDED.catalog_id, part_number = EXCLUDED.part_number, description = EXCLUDED.description, brand = EXCLUDED.brand, supplier = EXCLUDED.supplier, supplier_sku = EXCLUDED.supplier_sku, supplier_url = EXCLUDED.supplier_url, qty = EXCLUDED.qty, cost = EXCLUDED.cost, sell_price = EXCLUDED.sell_price, freight = EXCLUDED.freight, ordered_at = EXCLUDED.ordered_at, received_at = EXCLUDED.received_at, lead_days = EXCLUDED.lead_days, job_id = EXCLUDED.job_id;
  UPDATE parts_catalog c SET times_purchased = (SELECT count(*) FROM parts_purchase_history h WHERE h.catalog_id = c.id), avg_cost = (SELECT round(avg(h.cost)::numeric, 2) FROM parts_purchase_history h WHERE h.catalog_id = c.id AND h.cost IS NOT NULL) WHERE c.id = v_cat;
  UPDATE booking_parts SET catalog_id = v_cat WHERE id = bp.id AND catalog_id IS DISTINCT FROM v_cat;
  RETURN v_cat;
END $$;
REVOKE EXECUTE ON FUNCTION public.parts_catalog_learn(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.parts_catalog_learn(uuid) TO authenticated, service_role;
CREATE OR REPLACE FUNCTION public.trg_booking_parts_learn()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' AND NOT coalesce(private.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RETURN NEW;
  END IF;
  PERFORM public.parts_catalog_learn(NEW.id);
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.guard_booking_calendar_links()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public' AS $$
BEGIN
  IF current_user IN ('service_role', 'postgres', 'supabase_admin') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.google_event_id IS NOT NULL OR NEW.google_event_owner IS NOT NULL OR NEW.google_invite_email IS NOT NULL OR NEW.google_uid IS NOT NULL THEN
      RAISE EXCEPTION 'Calendar invitation links are managed by the server' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.google_event_id IS DISTINCT FROM OLD.google_event_id
     OR NEW.google_event_owner IS DISTINCT FROM OLD.google_event_owner
     OR NEW.google_invite_email IS DISTINCT FROM OLD.google_invite_email
     OR NEW.google_uid IS DISTINCT FROM OLD.google_uid THEN
    RAISE EXCEPTION 'Calendar invitation links are managed by the server' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_booking_calendar_links() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_booking_calendar_links() TO authenticated, service_role;
CREATE TRIGGER bookings_guard_calendar_links BEFORE INSERT OR UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.guard_booking_calendar_links();