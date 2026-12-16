<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

<!-- LOVABLE:END -->

- Keep the Parts Orders pending count in the shared parts-orders query hook and invalidate it with parts mutations, so the main-menu badge stays consistent across pages.
- Parts orders for bookings AND insurance claims live in one table (booking_parts, with nullable booking_id + claim_id); insurance approval creates "needs_ordering" rows via DB trigger deduped by (claim_id, quote_item_id) — one record shown in every area.
- Remove staff accounts with irreversible Auth soft deletion, revoke their roles and hide deleted accounts from the user list; retain their Auth IDs and profiles so historical clock and job records are not cascade-deleted.
- Store valve diagram layout alongside per-job valve metadata and apply it to both worksheet renderers, so screen and print keep cylinder identities and measurements aligned.
- Time entries carry work_type ('service' | 'dyno'); Dyno analytics sum dyno entries and tuning invoice lines detected like the invoice's isDynoLine — keeps bench hours separate from service hours on mixed jobs.
- Quotes share the invoice editor and use status to select document labels; PDF export captures the print-preview sheet in the browser, keeping customer documents aligned without a second template.
- Use the shared Textarea autoSize option for booking and job instructions so loaded text and edits remain visible without manual resizing.
- Keep Harley/Indian defaults in service-kinds; platform selection is tracking-only except a first-time Power Vision licence split preserving the existing package total. Never reprice existing licence lines, clear billing on deselection, or charge retunes again.
- Calendar duplicate/another-motorcycle actions prefill the existing quick booking form, preserving customer IDs; copies create fresh bookings without copying job links, ordered parts, statuses, invitations or loan-bike allocations.
- Calendar notes use their existing note_time for position among book-ins; note dragging updates only note date/time and never reschedules bookings.
- Calendar, day view, dashboard and technician lists share calendar-booking-order helpers; only active bookings can be dragged or restamped, and stage-only boards never show positional insertion hints.
- Diagnostic bookings are auto-promoted to the service named in their notes/instructions by a bookings DB trigger (detect_service_from_text), which also renames the linked job — one rule for calendar, book-in and job card.
- Client polling uses useForeground to disable hidden/unfocused queries and resumes on focus; automatic clock-out recovers missed cutoffs on return so idle tabs do not query continuously.
- Workshop photo uploads store immutable paired .full and .thumb paths through photos.ts; grids use display URLs, zoom/PDF retain originals, deletion removes both, and legacy paths fall back without destructive migration.
- Routine report rewriting uses AI_MODELS.formatting through aiChat, separate from technical reasoning, so changing formatting models cannot downgrade specifications or diagnostics.

- Keep canonical invoice, job-part and inventory prices GST-inclusive; use gst-pricing adapters for insurance display/edit boundaries without rounding converted units, so historical totals, analytics, payments and shared inventory remain compatible.
- Create insurance calendar references through the claim job-link trigger using the job creation date in Pacific/Auckland and existing booking RLS; locking the job prevents duplicate references and makes claim linking atomic.
- Use job-card-policy for collision/insurance tracking layouts, and route their invoice creation to the linked insurance estimate so logged time does not replace approved quote prices.
- Calendar parts alerts use shared reminder rules and booking parts, with one requirements query for visible bookings; saved decisions override inference and indicators never create orders.
- Calendar alert clicks open a booking-scoped parts dialog; explicit order actions reuse booking_parts, statusPatch and shared parts invalidation rather than separate tracking records.
- Catalog learning checks administrator authority even through triggers; staff order changes skip learning so they cannot rewrite shared prices.
- Google event IDs, owners and saved recipients are server-managed; authorize resolved recipients and event ownership before calling Google or persisting links so staff cannot redirect invitations or event deletion.
- Client-provided technical conversation history is encoded only as untrusted user context, never assistant-role messages, to prevent fabricated authority while preserving follow-up context.
- Xero exports neutralize formula prefixes in every text cell while retaining validated numeric quantities and amounts so spreadsheets cannot execute invoice text.
- Booking customer fields share CustomerSuggestionInput and customer-search normalization; selecting a suggestion reuses the saved customer ID to avoid duplicate customers and keeps phone/name matching consistent.
- Book-in creation and editing share MotorcycleDetailsEditor for existing motorcycles; CarJam results stay in an editable draft until saved, and the edited booking's vehicle snapshot is kept in sync without rewriting historical invoices.
- Credit notes retain the existing refund status and refund_of_invoice_id linkage for reporting compatibility, use CN numbering and frozen original/customer/motorcycle/job snapshots, and link actual positive invoice_refunds payouts through refund_invoice_id; creation is atomic and never changes original sales or payments.
- PaymentsCard uses invoicePaymentTotals to keep the stored invoice total separate from net payments; unpaid invoices must not appear to have a zero sale total.
- Sidebar groups tabs into Workshop/Business via menuGroup() in app-shell.tsx; keeps the main menu scannable as tabs grow.
- Jobs list opens JobDetailsPanel docked right (no overlay) instead of navigating; Open Job Card goes to the full page, so the list stays usable.
- Insurance access uses a shared account-ID UI predicate and a parent route authorization check, backed by restrictive claim/event RLS; shared workshop tables keep their existing permissions.
- Public holidays come from nz-holidays (computed NZ + Auckland dates, no table); every path that sets a booking date calls allowHolidayBooking so staff are blocked and admins confirm consistently.
- Invoice payment controls live in a sticky right-hand panel on desktop and above the sheet on mobile; keep them outside the print sheet so document exports are unchanged.
- Use dedicated invoice-total color tokens for the payment panel headline so its contrast does not depend on the user's accent setting.

- Invoice email uses authenticated invoice-scoped server functions and the company Gmail gateway; only admins may override saved recipients, preventing shared mailbox misuse.
- Email PDF attachments reuse the print-preview renderer and document-pdf generator; require a bounded PDF payload and derive filenames from the authorized invoice server-side to keep documents consistent.
- Invoice email history is server-written after invoice/recipient authorization; reserve before Gmail, mark sent only on a confirmed message ID, and invalidate invoice-scoped history after sending to prevent false records.
- Transport addresses are plain manually typed text; the only maps feature is OpenInMapsLink (maps-link.ts external search URL with the address alone, on click). No Maps gateway calls, embeds, SDKs or ETA lookups, to keep Google Maps usage at zero.
