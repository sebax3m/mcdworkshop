-- Execute with the database data-change tool. Every fixture is rolled back.
DO $$
DECLARE
  admin_id uuid; technician_id uuid; customer_id uuid; motorcycle_id uuid;
  booking_id uuid; part_id uuid; catalog_id uuid;
  marker text := 'security-qa-' || gen_random_uuid()::text;
  saved_price numeric;
BEGIN
  SELECT user_id INTO admin_id FROM public.user_roles WHERE role='admin' LIMIT 1;
  SELECT user_id INTO technician_id FROM public.user_roles WHERE role='technician' LIMIT 1;
  SELECT b.customer_id, b.motorcycle_id INTO customer_id, motorcycle_id FROM public.bookings b WHERE b.customer_id IS NOT NULL AND b.motorcycle_id IS NOT NULL LIMIT 1;
  IF admin_id IS NULL OR technician_id IS NULL OR customer_id IS NULL THEN
    RAISE EXCEPTION 'Administrator, technician and reference booking required';
  END IF;
  IF has_function_privilege('anon', 'public.parts_catalog_learn(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous callers must not execute catalog learning';
  END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    INSERT INTO public.bookings(customer_id,motorcycle_id,scheduled_date,service_type)
      VALUES(customer_id,motorcycle_id,current_date,'Diagnostic') RETURNING id INTO booking_id;
    INSERT INTO public.booking_parts(booking_id,description,part_number,cost,sell_price,status)
      VALUES(booking_id,marker,marker,10,20,'needs_ordering') RETURNING id INTO part_id;
    UPDATE public.booking_parts SET status='ordered',ordered_at=current_date WHERE id=part_id;
    RESET ROLE;
    SELECT id,last_sell INTO catalog_id,saved_price FROM public.parts_catalog WHERE part_number=marker;
    IF catalog_id IS NULL OR saved_price<>20 THEN RAISE EXCEPTION 'Administrator order must learn price 20'; END IF;

    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',technician_id,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    BEGIN
      PERFORM public.parts_catalog_learn(part_id);
      RAISE EXCEPTION 'Technician direct catalog learning must be denied';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    UPDATE public.booking_parts SET sell_price=999,status='arrived',received_at=current_date WHERE id=part_id;
    IF NOT EXISTS(SELECT 1 FROM public.booking_parts WHERE id=part_id AND status='arrived') THEN
      RAISE EXCEPTION 'Technician order status updates must remain available';
    END IF;
    BEGIN
      UPDATE public.bookings SET google_invite_email='attacker@example.test' WHERE id=booking_id;
      RAISE EXCEPTION 'Technician saved recipient injection must be denied';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      UPDATE public.bookings SET google_event_id='arbitrary-target',google_event_owner=technician_id WHERE id=booking_id;
      RAISE EXCEPTION 'Technician event target injection must be denied';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      INSERT INTO public.bookings(customer_id,motorcycle_id,scheduled_date,service_type,google_event_id)
        VALUES(customer_id,motorcycle_id,current_date,'Diagnostic','arbitrary-target');
      RAISE EXCEPTION 'Event target injection on booking creation must be denied';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;
    SELECT last_sell INTO saved_price FROM public.parts_catalog WHERE id=catalog_id;
    IF saved_price<>20 THEN RAISE EXCEPTION 'Technician order edit must preserve catalog price 20'; END IF;
    SELECT sell_price INTO saved_price FROM public.parts_purchase_history WHERE booking_part_id=part_id;
    IF saved_price<>20 THEN RAISE EXCEPTION 'Technician order edit must preserve learned purchase history'; END IF;

    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    UPDATE public.booking_parts SET sell_price=30 WHERE id=part_id;
    BEGIN
      UPDATE public.bookings SET google_event_id='arbitrary-target' WHERE id=booking_id;
      RAISE EXCEPTION 'Even administrator browser writes must not choose event targets';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;
    SELECT last_sell INTO saved_price FROM public.parts_catalog WHERE id=catalog_id;
    IF saved_price<>30 THEN RAISE EXCEPTION 'Administrator must still learn updated price 30'; END IF;

    PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
    SET LOCAL ROLE service_role;
    UPDATE public.bookings SET google_event_id='verified-server-event',google_event_owner=admin_id,google_invite_email='customer@example.test' WHERE id=booking_id;
    IF NOT EXISTS(SELECT 1 FROM public.bookings WHERE id=booking_id AND google_event_id='verified-server-event') THEN
      RAISE EXCEPTION 'Verified server calendar linkage must remain writable';
    END IF;
    RESET ROLE;
    RAISE EXCEPTION USING ERRCODE='Z0001', MESSAGE='rollback successful security fixtures';
  EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL;
  END;
  RAISE NOTICE 'Selected security database tests passed; all fixtures rolled back';
END $$;