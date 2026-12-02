import { buildSuggestions } from "./parts-reminder";
import { isBookInCompleted } from "./book-in-status";

export type WatchBooking = {
  id: string;
  scheduled_date: string | null;
  service_type?: string | null;
  service_type_other?: string | null;
  instructions?: string | null;
  complaints?: string | null;
  notes?: string | null;
  parts_required?: boolean | null;
  status?: string | null;
  job_completed?: boolean;
  job_status?: string | null;
  customers?: { first_name?: string | null; last_name?: string | null } | null;
  motorcycles?: { make?: string | null; model?: string | null; rego?: string | null; year?: number | null } | null;
};
export type WatchPart = { id: string; description: string; status: string; supplier?: string | null; eta?: string | null };
export type WatchRequirement = { id: string; booking_id: string; description: string; status: string; booking_part_id: string | null };
export type WatchItem = { booking: WatchBooking; description: string; status: string; part?: WatchPart; requirement?: WatchRequirement };

export function newCalendarPartOrder(bookingId: string, description: string, ordered: boolean, today = new Date().toISOString().slice(0, 10)) {
  return { booking_id: bookingId, description, qty_required: 1, status: ordered ? "ordered" : "needs_ordering", ...(ordered ? { ordered_at: today } : {}) };
}

const normalized = (text: string) => text.toLowerCase().replace(/tires?/g, "tyre").replace(/tyres/g, "tyre").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const matches = (a: string, b: string) => {
  const left = normalized(a);
  const right = normalized(b);
  return left === right || (` ${left} `).includes(` ${right} `) || (` ${right} `).includes(` ${left} `);
};

/** Read-only suggestions never create orders; saved decisions supersede inferred needs. */
export function calendarPartsWatch(bookings: WatchBooking[], index: Map<string, WatchPart[]>, requirements: WatchRequirement[]): WatchItem[] {
  const items: WatchItem[] = [];
  for (const booking of bookings) {
    if (isBookInCompleted(booking) || ["cancelled", "invoiced"].includes(booking.status ?? "")) continue;
    const parts = index.get(booking.id) ?? [];
    const saved = requirements.filter((r) => r.booking_id === booking.id);
    for (const part of parts) {
      if (!["arrived", "cancelled"].includes(part.status)) items.push({ booking, description: part.description, status: part.status, part });
    }
    for (const requirement of saved) {
      if (normalized(requirement.description) === "engine oil" && requirement.status === "suggested") continue;
      if (requirement.booking_part_id || requirement.status === "in_stock" || parts.some((p) => matches(p.description, requirement.description))) continue;
      items.push({ booking, description: requirement.description, status: "suggested", requirement });
    }
    // Negated statements must not become purchasing suggestions.
    const text = [booking.instructions, booking.complaints, booking.notes].filter(Boolean).join("\n")
      .split(/[\n.!?;]/).filter((line) => !/\b(no|not|don't|do not|doesn't|without|already|not required)\b/i.test(line)).join("\n");
    const suggestions = buildSuggestions(booking.service_type ?? "", booking.service_type_other ?? "", text)
      .filter((s) => s.description !== "Engine Oil")
      .filter((s) => s.source !== "service_template" || !/\bservice\b/i.test(`${booking.service_type ?? ""} ${booking.service_type_other ?? ""}`))
      .filter((s) => s.description !== "Clutch Cable" || /clutch\s+cable/i.test(text));
    for (const suggestion of suggestions) {
      if (parts.some((p) => matches(p.description, suggestion.description)) || saved.some((r) => matches(r.description, suggestion.description))) continue;
      items.push({ booking, description: suggestion.description, status: "suggested" });
    }
    if (booking.parts_required && !parts.length && !saved.length && !suggestions.length) items.push({ booking, description: "Parts to identify", status: "identify" });
  }
  return items.sort((a, b) => (a.booking.scheduled_date ?? "").localeCompare(b.booking.scheduled_date ?? "") || a.description.localeCompare(b.description));
}

export function calendarPartsAlerts(bookings: WatchBooking[], index: Map<string, WatchPart[]>, requirements: WatchRequirement[]) {
  const alerts = new Map<string, string[]>();
  for (const item of calendarPartsWatch(bookings, index, requirements)) {
    if (!["suggested", "identify", "needs_ordering", "quote_requested", "backordered"].includes(item.status)) continue;
    const descriptions = alerts.get(item.booking.id) ?? [];
    if (!descriptions.includes(item.description)) descriptions.push(item.description);
    alerts.set(item.booking.id, descriptions);
  }
  return alerts;
}