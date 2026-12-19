# Relationship Overview

```mermaid
erDiagram
  CENTRES ||--o{ INTAKES : has
  CENTRES ||--o{ SESSION_OFFERINGS : hosts
  PRODUCTS ||--o{ SESSION_OFFERINGS : schedules
  INTAKES ||--o{ SESSION_OFFERINGS : contains
  SESSION_OFFERINGS ||--o{ SESSION_MEETINGS : schedules
  PRODUCTS }o--o{ EXAM_LEVELS : supports
  PRODUCTS }o--o{ APPLICATION_TYPES : accepts
  PRODUCTS ||--o{ ELIGIBILITY_RULES : defines
  APPLICATION_TYPES ||--o{ ELIGIBILITY_RULES : scopes
  PRODUCTS ||--o{ BOOKINGS : booked_as
  SESSION_OFFERINGS ||--o{ BOOKINGS : selected_for
  BOOKINGS ||--|| BOOKING_CANDIDATES : has
  BOOKINGS ||--|| BOOKING_ACADEMIC_DETAILS : captures
  BOOKINGS ||--|| BOOKING_SUPPORT_DETAILS : captures
  BOOKINGS ||--|| BOOKING_DECLARATIONS : records
  BOOKINGS ||--o{ BOOKING_ELIGIBILITY_ACCEPTANCES : acknowledges
  ELIGIBILITY_RULES ||--o{ BOOKING_ELIGIBILITY_ACCEPTANCES : accepted_as
  BOOKINGS ||--|| BOOKING_OFFICE_CHECKS : reviewed_by
  BOOKINGS ||--o{ BOOKING_ITEMS : priced_as
  BOOKINGS ||--o{ SEAT_HOLDS : temporarily_holds
  SESSION_OFFERINGS ||--o{ SEAT_HOLDS : inventory_for
  BOOKINGS ||--o{ PAYMENTS : paid_by
  PAYMENTS ||--o{ WEBHOOK_EVENTS : receives_events
  BOOKINGS ||--o{ VOUCHER_REDEMPTIONS : discounted_by
  VOUCHERS ||--o{ VOUCHER_REDEMPTIONS : redeemed
  BOOKINGS ||--o{ BOOKING_ADDONS : includes
  ADDONS ||--o{ BOOKING_ADDONS : selected
  AUDIT_LOGS }o--|| BOOKINGS : may_reference
```

The diagram is conceptual. Pivot tables and nullable optional relations are represented at a high level; the Laravel migration files are the authoritative schema definition.
