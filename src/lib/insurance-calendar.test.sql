-- Run with the database data-change tool. The inner exception rolls back all fixtures.
DO $$
DECLARE customer uuid; bike uuid; job uuid; claim uuid; booking_count integer;
BEGIN
  SELECT customer_id, motorcycle_id INTO customer, bike FROM public.jobs WHERE job_number = 378;
  IF customer IS NULL THEN RAISE EXCEPTION 'Reference job 378 is required'; END IF;
  BEGIN
    INSERT INTO public.jobs(customer_id, motorcycle_id, title, created_at)
    VALUES(customer, bike, 'Collision Repair QA', '2026-11-30T12:30:00Z') RETURNING id INTO job;
    INSERT INTO public.insurance_claims(customer_id, motorcycle_id, job_id)
    VALUES(customer, bike, job) RETURNING id INTO claim;
    IF NOT EXISTS(SELECT 1 FROM public.bookings WHERE job_id=job AND scheduled_date='2026-12-01'
      AND customer_id=customer AND motorcycle_id=bike AND service_type='Collision Repair') THEN
      RAISE EXCEPTION 'Insurance calendar must preserve motorcycle/customer and use the NZ job creation day';
    END IF;
    UPDATE public.insurance_claims SET job_id=job WHERE id=claim;
    SELECT count(*) INTO booking_count FROM public.bookings WHERE job_id=job;
    IF booking_count <> 1 THEN RAISE EXCEPTION 'Repeated linking must produce exactly one calendar booking'; END IF;
    RAISE EXCEPTION USING ERRCODE='Z0001', MESSAGE='rollback successful test fixtures';
  EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL;
  END;
END $$;