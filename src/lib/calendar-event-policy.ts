export function calendarInviteRecipient(email: string | null | undefined, customerEmail: string | null | undefined, isAdmin: boolean): string {
  const recipient = email?.trim() || customerEmail?.trim();
  if (!recipient) throw new Error("This customer has no email address on file.");
  if (!isAdmin && recipient.toLowerCase() !== customerEmail?.trim().toLowerCase()) {
    throw new Error("Only the customer's email on file can receive the invite.");
  }
  return recipient;
}

export function assertCalendarEventOwner(eventId: string | null, ownerId: string | null, userId: string): void {
  if (eventId && ownerId !== userId) {
    throw new Error("Only the staff member who sent this invitation can update or cancel it.");
  }
}