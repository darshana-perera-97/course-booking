# API Contract Draft (Phase 2 implementation target)

Base path: `/api/v1`. All request/response bodies use JSON. Amounts are returned as integer pence plus formatted GBP display values; client calculations are display-only.

## Public endpoints

### `GET /catalog/products`
Filters: `type`, `application_type_id`, `exam_level_id`, `active=true`. Returns published catalogue items only.

### `GET /centres`
Returns active centres and only confirmed/public venue details.

### `GET /sessions`
Query parameters: `product_code`, `application_type_id`, `exam_level_id`, `centre_id`, `date`, `date_basis`, `flex_days` (0–3), `intake_year`, `intake_number`.

Response item: `session_id`, `product`, `centre`, `intake`, `course_start_date`, `course_end_date`, `exam_date`, `guided_learning_hours`, `training_days`, `training_times`, `exam_reporting_time`, `meetings[]` (training/exam rows), `venue`, `capacity_remaining`, `fees`, `status`, `booking_policy`.
Do not expose private venue or inventory details for `proposed` sessions; show the state and an application action instead.

### `POST /booking-applications`
Creates a learner application for a manual-review offering. Validates both form pages, captures declaration/rule versions and creates a booking reference in `submitted` state. It does not hold a seat or accept payment for the proposed Trinity B2 intake flow.

### `GET /booking-applications/{reference}`
Returns a minimal application status view after reference plus an appropriate verification mechanism. Never expose candidate data based on a guessable booking reference alone.

### `POST /vouchers/validate`
Validates a voucher against the server-side basket, product, dates, limits and eligibility. Does not consume the voucher until the booking/payment transaction succeeds according to the chosen policy.

## Authenticated staff endpoints

- `POST /admin/products`, `PATCH /admin/products/{id}`
- `POST /admin/centres`, `PATCH /admin/centres/{id}`
- `POST /admin/intakes`, `PATCH /admin/intakes/{id}`
- `POST /admin/sessions`, `PATCH /admin/sessions/{id}`
- `POST /admin/booking-applications/{id}/review` (approve/reject/request information)
- `POST /admin/booking-applications/{id}/quote` (set confirmed fee breakdown and issue payment request)
- `POST /admin/booking-applications/{id}/payment-hold` (creates a 15-minute hold before gateway checkout)
- `POST /admin/booking-applications/{id}/office-checks`
- `GET /admin/reports/bookings` and CSV export

Every admin write must have role-based authorization and an audit record.

## Phase 4 payment endpoints (not active in Phase 1)

- `POST /bookings/{reference}/stripe-checkout` or `/stripe-payment-intent`
- `POST /bookings/{reference}/paypal-order`
- `POST /webhooks/stripe`
- `POST /webhooks/paypal`

The browser redirect is never sufficient to confirm payment. Webhook signatures must be verified; event IDs are idempotent; booking confirmation is committed only after a verified successful capture/payment event and safe inventory reconciliation.
