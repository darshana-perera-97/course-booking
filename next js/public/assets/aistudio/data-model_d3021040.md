# Data Model

All prices are integer pence with an ISO 4217 currency code (initially GBP). Dates are stored as date-only values where appropriate; course/exam times are local `Europe/London` times, with timezone explicitly retained on each offering.

| Table | Purpose | Important relationships / notes |
|---|---|---|
| `centres` | Sunderland, Salford, Derby, Luton | Venue address nullable until confirmed. |
| `products` | Exam/course/combined package catalogue | Types: `exam`, `course`, `course_exam`. |
| `exam_levels` | A1, B1, B2, GESE grade, etc. | Product-to-level many-to-many. |
| `application_types` | Visa/residency, UK home/foundation entry, etc. | Product-to-application-type many-to-many. |
| `intakes` | Yearly numbered intake per centre | Unique centre/year/intake number; four per centre/year. |
| `session_offerings` | A product/cohort schedule at a centre/intake | Overall dates, fees, venue snapshot, capacity and seat counters. |
| `session_meetings` | Individual training/class/exam meetings within an offering | One row per meeting date; supports multi-week ESOL courses and the four B2 training days plus Friday exam. |
| `eligibility_rules` | Versioned eligibility text | Product + optional application type; acceptance is separately recorded. |
| `bookings` | Booking/application aggregate | Unique public booking reference and state. |
| `booking_candidates` | Candidate contact and emergency details | One candidate record per booking; no ID/passport number. |
| `booking_academic_details` | University/foundation entry and examination details | Keeps the submitted offer requirement and exact qualification fields. |
| `booking_support_details` | Learning support/adjustment request | Adjustment narrative must be encrypted and access-restricted. |
| `booking_declarations` | Versioned learner declarations | Stores accepted declaration versions, typed-name signature and timestamp. |
| `booking_eligibility_acceptances` | Rule-by-rule acknowledgements | Records exact rule version shown at submission. |
| `booking_office_checks` | Internal staff checks | Not visible/editable by learner. |
| `booking_items` | Price/name snapshots | Preserve quoted price even if catalogue changes later. |
| `addons` / `booking_addons` | Optional products | Study packs, Exam Protect only when commercially confirmed. |
| `vouchers` / `voucher_redemptions` | Voucher restrictions and use | Unique redemption rules enforced transactionally. |
| `seat_holds` | Temporary inventory reservation | One active hold per booking; expiry timestamp. |
| `payments` | Gateway/manual payment record | Provider references and status, never card data. |
| `webhook_events` | Webhook idempotency ledger | Unique provider/event ID. Store only redacted/minimal event data. |
| `audit_logs` | Staff/system activity | Do not put sensitive candidate data or support narratives into log payloads. |

## Key invariants

1. `seats_held >= 0`, `seats_confirmed >= 0`, and `seats_held + seats_confirmed <= seat_capacity` for open bookable sessions.
2. An offering cannot be opened when seat capacity, venue, fees or operational schedule is unknown.
3. Every booking reference is unique and non-sequential/unguessable (for example, a random `AH-` prefix plus secure random characters).
4. Each active seat hold has an expiry time; only one active hold is allowed per booking.
5. Confirmed booking inventory changes only after verified payment or a separately authorised staff/manual-payment workflow.
6. Webhook provider/event ID is unique, making retries idempotent.
7. Payment, booking and inventory state transitions occur transactionally.
8. `booking_items` keep immutable name/price/tax snapshots.
9. Learning-support notes are encrypted and access-audited.
10. Application and declaration versions are retained with acceptance timestamps.
