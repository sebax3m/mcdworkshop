import { isBookInCompleted, type BookInLike } from "./book-in-status";

export const EDITABLE_BOOKING_STATUSES = ["in_progress", "waiting_approval", "waiting_parts", "ready_for_pickup", "completed"] as const;
export type EditableBookingStatus = typeof EDITABLE_BOOKING_STATUSES[number];

/** Preserve the existing complete/reopen behavior of booking cards. */
export function bookingStatusUpdate(
  booking: BookInLike & { loan_bike_id?: string | null },
  status: EditableBookingStatus,
  now: string,
) {
  const reopening = isBookInCompleted(booking) && status !== "completed";
  return {
    booking: {
      status,
      ...(booking.loan_bike_id && status === "completed" ? { loan_bike_returned_at: now } : {}),
      ...(booking.loan_bike_id && reopening ? { loan_bike_returned_at: null } : {}),
    },
    job: { status, ...(status === "completed" ? { completed_at: now } : reopening ? { completed_at: null } : {}) },
  };
}