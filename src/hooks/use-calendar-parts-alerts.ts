import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useForeground } from "@/hooks/use-foreground";
import { useBookingPartsIndex } from "@/lib/parts-orders";
import { calendarPartsAlerts, type WatchBooking } from "@/lib/calendar-parts-watch";

/** One requirements query for the visible calendar, never one query per card. */
export function useCalendarPartsAlerts(bookings: WatchBooking[]) {
  const index = useBookingPartsIndex();
  const foreground = useForeground();
  const ids = bookings.map((b) => b.id).sort();
  const requirements = useQuery({
    queryKey: ["booking-part-requirements", "calendar", ids],
    enabled: foreground && ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("booking_part_requirements")
        .select("id, booking_id, description, status, booking_part_id").in("booking_id", ids);
      if (error) throw error;
      return data ?? [];
    },
  });
  return calendarPartsAlerts(bookings, index.data ?? new Map(), requirements.data ?? []);
}