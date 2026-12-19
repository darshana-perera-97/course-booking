# Phase 1 Architecture — Al-Hayat Exam & Course Booking

## 1. Goals and scope

Build one booking platform for examination appointments, course enrolments and combined course-plus-exam packages. The first configured journey is the Al-Hayat Trinity B2 preparation programme for UK home students preparing for foundation-course entry.

The platform must support:

- Product search by application type, examination level, centre and date.
- A date-flexibility window of up to ±3 calendar days, showing actual dates rather than silently changing the requested date.
- Centre-specific yearly intake cycles.
- Multi-day course offerings with a linked examination date.
- Candidate, university-entry, eligibility, learning-support and declaration information from the two-page Al-Hayat form.
- Staff review and confirmation before payment for the proposed Trinity B2 package.
- Short-lived, transactional seat holds at the payment-ready stage.
- A later Stripe/PayPal integration in Phase 4, with webhooks as the payment source of truth.
- A cPanel VPS deployment model without requiring a permanently running Node.js server.

Out of scope for this release: exam grading/results, custom refund accounting, a learner learning-management system, automated university acceptance decisions and native mobile apps.

## 2. Deployment architecture

```text
Browser (desktop/mobile)
  React + TypeScript static build
       | HTTPS / JSON API
       v
Apache or supported reverse-proxy + PHP-FPM (cPanel VPS)
  Laravel 13 API
       |                 \
       |                  \ cPanel Cron / Laravel Scheduler
       v                   -> expire holds, send reminders, queue housekeeping
  MySQL / MariaDB (InnoDB)
       |
       +-- catalog, centres, intakes, offerings
       +-- applications, candidates, declarations
       +-- seat holds, bookings, payments, webhook ledger

External services (Phase 4): Stripe / PayPal / transactional email provider
```

The React application is compiled once and deployed as static assets. Laravel owns all authoritative validation, pricing, availability, access control, booking state and payment state. No price, seat count, eligibility decision or payment status is trusted from the browser.

## 3. Technology decisions

| Layer | Choice | Reason |
|---|---|---|
| Backend | Laravel 13 | Current supported major release; mature validation, ORM, migrations, queue and scheduling features. |
| Runtime | PHP 8.3+ | Laravel 13 minimum runtime. Confirm available extensions on VPS. |
| Frontend | React + TypeScript + Vite | Fast stateful search and multi-step forms; static production build. |
| Database | MySQL 8 or compatible MariaDB | InnoDB row-level locks and transactional inventory. |
| API | Versioned REST `/api/v1` | Easy to integrate with the static SPA and future clients. |
| Scheduler | Laravel Scheduler triggered by cPanel Cron | No always-on worker required for short periodic tasks. |
| Reservation lock | InnoDB transaction + `SELECT ... FOR UPDATE` | Avoids simultaneous last-seat oversell without a Redis dependency. |
| Currency | GBP | All amounts stored as integer pence, never floating-point. |
| Timezone | Europe/London | UK course and examination schedules; timestamps stored consistently and displayed locally. |

Laravel 13 requires PHP 8.3 or later and the required PHP extensions listed in the official deployment documentation. cPanel Composer use requires SSH access; verify SSH and Composer availability with the VPS provider before deployment.

## 4. Product catalogue

Seeded catalogue records:

- A1 examination
- B1 examination
- Life in the UK examination
- ESOL course
- ESOL Progression Courses
- Trinity (SELT) Assessments
- Trinity B2 Preparation + Examination (combined package used by the supplied January schedule)

The combined Trinity package is a separate configured product so training fees and examination fees can be quoted separately while remaining one scheduled five-day programme.

Product types are `exam`, `course` and `course_exam`. Products are configured in the admin system, not hard-coded into the React app.

## 5. Centres and intake modelling

Centres: Sunderland, Salford, Derby and Luton. Address fields intentionally remain blank until Al-Hayat confirms the actual venues.

The agreed annual rule is four intake cycles at each centre. The data model therefore creates four 2027 intake records for each centre (4 × 4 = 16). Intake 1 has the four dates supplied by Al-Hayat. Intake 2–4 are placeholders with dates unset; no dates have been invented.

| Centre | Proposed Intake 1 course dates | Examination date |
|---|---|---|
| Sunderland | 4–7 January 2027 | 8 January 2027 |
| Salford | 11–14 January 2027 | 15 January 2027 |
| Derby | 18–21 January 2027 | 22 January 2027 |
| Luton | 25–28 January 2027 | 29 January 2027 |

Each offering represents four training days, Monday–Thursday, five guided learning hours per day (20 total), followed by an examination on Friday. The child `session_meetings` table stores the four daily training meetings and the Friday exam as separate rows. This same structure supports multi-week ESOL programmes. Daily start/finish times, exam reporting time, venue address, fees and seat capacity are intentionally unset.

**Publication gate:** An offering cannot become `open` until its fee components, capacity, venue, training times, exam reporting arrangements, eligibility rule version and staff confirmation are present.

## 6. Booking state model

For the initial Trinity B2 foundation-entry flow:

`draft -> submitted -> under_review -> approved_pending_quote -> awaiting_payment -> confirmed`

Alternative terminal or exception states include `rejected`, `withdrawn`, `expired`, `payment_failed` and `cancelled`.

The initial learner form is an application, not an immediate guaranteed exam booking. The wording supplied by Al-Hayat states that fees, venues and examination arrangements are confirmed separately and that places are confirmed in writing after suitability and arrangements are agreed.

Therefore:

1. Learner selects a proposed session and submits both form pages.
2. The application enters staff review. It does not consume a seat indefinitely.
3. Staff checks university requirements, qualification, suitability, exam-provider arrangements, fees and venue.
4. Staff approves and issues a payment request only after the relevant details are confirmed.
5. A 15-minute seat hold is created when the learner proceeds to payment.
6. Verified gateway webhook confirms the booking and converts held inventory into confirmed inventory.
7. Failed/abandoned payment releases the hold; a delayed or late successful payment is reconciled safely and must not silently oversell a full session.

For future instant-book exam sessions, a hold can be created when the customer proceeds from slot selection to checkout. The backend state machine will keep the policy configurable per offering.

## 7. Inventory and concurrency design

`session_offerings` stores `seat_capacity`, `seats_held` and `seats_confirmed` counters. Individual class/exam schedule entries live in `session_meetings`. These counters are authoritative and updated only inside database transactions.

Hold procedure (implementation phase):

1. Start a transaction.
2. Select the session offering with `lockForUpdate()`.
3. Release any expired active holds for that offering and reconcile `seats_held`.
4. Check `seats_held + seats_confirmed + requested_quantity <= seat_capacity`.
5. Create the pending booking and its hold with `expires_at = now + 15 minutes`.
6. Increment `seats_held` and commit.

Confirmation procedure:

1. Verify the payment webhook signature with the gateway SDK.
2. Insert the provider event ID into `webhook_events` under a unique constraint; duplicate event IDs are no-ops.
3. Start a transaction and lock the booking, hold and offering in a consistent order.
4. If the payment is valid and hold is still eligible, decrement `seats_held`, increment `seats_confirmed`, mark hold consumed and booking confirmed.
5. Commit, then dispatch confirmation email.
6. If the hold expired or capacity was legitimately reallocated before payment success, move to a reconciliation state and refund/escalate; never confirm beyond capacity.

A one-minute scheduled expiry task is cleanup, not the correctness mechanism. Every availability query and reservation transaction must ignore/release expired holds even if Cron has not yet run.

## 8. Search rules

Search parameters:

- `product_type` or `product_code`
- `application_type_id`
- `exam_level_id`
- `centre_id`
- `date` (optional)
- `date_basis` (`exam_date` or `course_start_date`)
- `flex_days` (server-capped to 3)

When a date and `flex_days=3` are supplied, the server searches inclusively from the requested date minus three days to the requested date plus three days. Each result returns the actual start and/or exam date so the user explicitly selects the date. The server must reject a client request for flexibility greater than three days.

## 9. Form mapping (both supplied pages)

Page 1:
- Select product/session, location, intake, course start and Friday exam date.
- Show course outline, guided learning hours, venue and timing as confirmed or pending.
- Candidate full name exactly as shown on exam identification, date of birth, mobile, email, home address/postcode, emergency contact name/relationship/telephone.

Page 2:
- University/college, intended foundation course, intended university start date, English requirement from offer, exact Trinity qualification/exam format.
- Confirmation that learner checked acceptance of exact qualification and supplied offer/English requirement where available.
- ID document type and expiry date only. Do not collect passport/ID number.
- Current English level/previous test result, initial assessment date/outcome.
- Optional accessibility/exam adjustment request, with clear instruction that requests require discussion and provider approval.
- Terms/cancellation/transfer/refund acceptance, learner declaration, typed full-name signature and date.

Office-only data must not be collected as learner-entered text: booking reference, confirmed-by/date, entry-requirement check, ID check, fee confirmation, exam booking confirmation, quoted fees, amount received, balance and payment reference are controlled by staff/payment records.

## 10. Security and privacy decisions

- Never store raw card data. Stripe/PayPal integration is deferred to Phase 4 and will use hosted/tokenised gateway components.
- Store monetary values as integer pence.
- Do not collect identity document numbers in this form.
- Encrypt adjustment/support notes at application level and restrict access to specifically authorised staff. Do not expose them in ordinary booking list APIs or email notifications.
- Limit staff roles and audit access to candidate and support information.
- Use CSRF protection where cookie auth is used, request validation, rate limits, secure cookies, HTTPS, backups and encrypted environment secrets.
- Use a documented retention and deletion schedule; do not retain application and support data indefinitely by default.
- Confirm the organisation's Article 6 lawful basis and, where support information reveals health/disability, the applicable Article 9 condition before collecting it. Obtain a privacy review for offer-letter upload if enabled.

## 11. cPanel VPS deployment

- DocumentRoot should point to Laravel's `public/` directory, not the application root.
- Keep `.env`, `storage/`, `vendor/`, logs, backups and source outside the publicly served document root.
- Build React in CI/development (`npm ci && npm run build`); deploy the compiled assets.
- Use PHP-FPM with PHP 8.3+ and all Laravel-required extensions.
- Configure MySQL/MariaDB InnoDB, least-privilege database account and indexed query paths.
- Add one cPanel Cron entry to execute `php artisan schedule:run` every minute.
- Use SMTP/transactional email provider; don't depend on PHP `mail()` for reliable delivery.
- Enable HTTPS, firewall, backups, monitoring, log rotation and restore tests.
- Set PHP OPcache and production config/cache optimisations after deployment.

Under 20 concurrent users, one properly configured VPS should be a sensible starting point, but capacity must be validated against CPU/RAM, PHP-FPM workers, database connections, disk I/O, mail volume and load tests. No design can promise zero bottlenecks without the actual VPS specification and measured traffic.

## 12. Phase 1 exit criteria

- Stack and deployment constraints documented.
- Database migrations define catalog, scheduling, intake, application, inventory, payment-event and audit structures.
- Seed data represents all centres/products and the supplied proposed January sessions.
- No unknown fees, times, capacities, venue addresses or eligibility text are fabricated.
- API contracts and booking state transitions are documented.
- Phase 2 can start with reservation service, search API, validation and admin APIs.
