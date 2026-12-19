# Phase 1 Open Items Before Phase 2/Production Configuration

These items are intentionally unresolved because the supplied brief says they will be confirmed separately or does not provide the underlying documents. They are not assumed in seed data.

## Required for the Trinity B2 sessions to become bookable

1. Exact venue name and full address for Sunderland, Salford, Derby and Luton.
2. Seat capacity for each proposed week.
3. Monday–Thursday daily training start and finish times, including break arrangements (breaks are additional to the 20 guided learning hours).
4. Friday exam reporting time and confirmed exam appointment arrangements.
5. Separate training fee and exam fee in GBP, plus any tax treatment that applies.
6. Written confirmation that Al-Hayat can offer each proposed date and the exam provider has capacity.
7. The current eligibility rules and exact accepted Trinity qualification/exam format, with owner and version/effective date.
8. Current cancellation, transfer and refund terms and the current privacy notice version.

## Required to complete catalogue configuration

- Confirm exact exam/provider names and any specific A1/B1 product formats.
- Confirm exam-level/grade mapping for Trinity SELT assessments.
- Confirm which application types are valid for each product. Only the supplied UK home/foundation pathway is mapped to the Trinity B2 package in the seed data; other product mappings remain unassigned.
- Confirm whether Study Pack and Exam Protect are still offered, their prices and product restrictions before activating add-ons.
- Supply dates for Intake 2, Intake 3 and Intake 4 at each centre. The 2027 placeholders are already created, but no dates have been fabricated.

## Operational / hosting inputs

- VPS provider, CPU/RAM, disk type/size, operating system, cPanel/WHM version.
- PHP 8.3+ availability, PHP-FPM, required extensions, Composer and SSH access.
- MySQL/MariaDB version, InnoDB availability, database connection/resource limits.
- The preferred booking hostname/subdomain and current website hosting layout.
- SMTP provider and sending domain configuration.

## Privacy and document handling

- Confirm the lawful basis for candidate/application data and a retention schedule.
- For any adjustment/accessibility data that reveals health or disability, identify the applicable Article 9 condition and safeguards before collection.
- Decide whether offer letters will be uploaded to the platform or supplied through an existing secure process. If uploads are required, Phase 2 must add private object/file storage, malware scanning, retention rules and access audit.
- Confirm whether a typed-name declaration with timestamp is sufficient for the organisation's operational/legal requirements.

## Payment phase (deferred)

- Stripe and PayPal developer/sandbox accounts and webhook endpoint configuration.
- Confirm whether staff will be allowed to record bank transfer/cash payments as `manual` payment records.
