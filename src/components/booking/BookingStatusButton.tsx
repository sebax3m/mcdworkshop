import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { BOOK_IN_STATUS, isBookInCompleted, resolveBookInStatus, statusStyle, type BookInLike } from "@/lib/book-in-status";
import { bookingStatusUpdate, EDITABLE_BOOKING_STATUSES, type EditableBookingStatus } from "@/lib/booking-status-update";

type Booking = BookInLike & { id: string; loan_bike_id?: string | null };

export function BookingStatusButton({ booking, onSaved }: { booking: Booking; onSaved: (id: string, patch: Record<string, unknown>) => void }) {
  const qc = useQueryClient();
  const current = resolveBookInStatus(booking);
  const mutation = useMutation({
    mutationFn: async (status: EditableBookingStatus) => {
      const updates = bookingStatusUpdate(booking, status, new Date().toISOString());
      if (booking.job_id) {
        const { error } = await supabase.from("jobs").update(updates.job).eq("id", booking.job_id).select("id").single();
        if (error) throw error;
      }
      const { error } = await supabase.from("bookings").update(updates.booking).eq("id", booking.id).select("id").single();
      if (error) throw error;
      return updates;
    },
    onSuccess: (updates) => {
      onSaved(booking.id, {
        ...updates.booking,
        ...(booking.job_id ? { job_status: updates.job.status, job_completed: updates.job.status === "completed", jobs: { ...booking.jobs, status: updates.job.status } } : {}),
      });
      toast.success("Booking status updated");
    },
    onError: () => toast.error("Could not update booking status. Please try again."),
    onSettled: () => {
      for (const key of [["booking", booking.id], ["calendar-bookings"], ["day-bookings"], ["today-bookings"], ["my-bookings"], ["my-jobs"], ["jobs"], ["job"], ["book-ins"], ["loan-bikes"], ["loan-bikes-active-assignments"]]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
  const Icon = current.icon;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" style={statusStyle.badge(current.color)} disabled={mutation.isPending} aria-label={`Change booking status: ${current.label}`}>
          <Icon className="h-4 w-4" />
          {mutation.isPending ? "Saving status…" : `Status: ${current.label}`}
          <ChevronDown className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Change booking status</DropdownMenuLabel>
        {EDITABLE_BOOKING_STATUSES.map((status) => (
          <DropdownMenuItem key={status} disabled={status === current.key} onSelect={() => {
            if (status === "completed" && !window.confirm("Mark this book-in and its linked job as completed?")) return;
            if (isBookInCompleted(booking) && status !== "completed" && !window.confirm("Reopen this completed book-in and its linked job?")) return;
            mutation.mutate(status);
          }}>
            {status === "waiting_approval" ? "Waiting approval" : status === "ready_for_pickup" ? "Ready for pickup" : BOOK_IN_STATUS[status].label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}