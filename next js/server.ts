import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  buildQuotedItems,
  checkPublicationGate,
  computeVoucherDiscount,
  createMeetingsForSession,
  decryptSupportText,
  encryptSupportText,
  generateBookingReference,
  getEffectiveSessionFees,
  isTerminalStatus,
  loadDatabase,
  reconcileExpiredHolds,
  sanitizeBookingForPublic,
  saveDatabase,
  staffSessions,
  toPublicSessionView,
  withStoreLock,
} from './src/server/store.ts';
import {
  DEFAULT_CLASS_TIMES,
  type BookingApplication,
  type BookingStatus,
  type SessionOffering,
  type StaffSession,
} from './src/shared/types.ts';

interface StaffRequest extends Request {
  staff?: StaffSession;
}

const DEMO_STAFF_ACCOUNTS: Record<
  string,
  { name: string; role: 'admissions_officer' | 'class_manager' | 'centre_manager'; email: string }
> = {
  admissions: {
    name: 'Nadia Rahman',
    role: 'admissions_officer',
    email: 'admissions@alhayatlanguages.co.uk',
  },
  class_manager: {
    name: 'Farhan Mahmood',
    role: 'class_manager',
    email: 'classes@alhayatlanguages.co.uk',
  },
  manager: {
    name: 'Tariq Siddiqui',
    role: 'centre_manager',
    email: 'director@alhayatlanguages.co.uk',
  },
};

function requireStaff(req: StaffRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Staff authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const session = staffSessions.get(token);
  if (!session) {
    res.status(401).json({ error: 'Invalid or expired staff session.' });
    return;
  }
  req.staff = session;
  next();
}

function requireCentreManager(req: StaffRequest, res: Response, next: NextFunction) {
  if (!req.staff || req.staff.role !== 'centre_manager') {
    res.status(403).json({ error: 'Centre Manager authorisation is required for this action.' });
    return;
  }
  next();
}

function daysBetweenIso(a: string, b: string): number {
  const t1 = new Date(`${a}T12:00:00Z`).getTime();
  const t2 = new Date(`${b}T12:00:00Z`).getTime();
  return Math.round((t1 - t2) / 86400000);
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Ensure initial DB exists on startup
  loadDatabase();

  // ---------------- PUBLIC CATALOGUE & SEARCH ----------------

  app.get('/api/v1/catalog/products', async (req, res) => {
    const db = loadDatabase();
    const { type, application_type_id, exam_level_id, active } = req.query;

    let list = db.products.slice();
    if (active === 'true') {
      list = list.filter((p) => p.active);
    }
    if (typeof type === 'string' && type) {
      list = list.filter((p) => p.type === type);
    }
    if (typeof application_type_id === 'string' && application_type_id) {
      list = list.filter(
        (p) => p.applicationTypeIds.length === 0 || p.applicationTypeIds.includes(application_type_id),
      );
    }
    if (typeof exam_level_id === 'string' && exam_level_id) {
      list = list.filter((p) => p.examLevelIds.includes(exam_level_id));
    }

    res.json({ products: list });
  });

  app.get('/api/v1/catalog/meta', (_req, res) => {
    const db = loadDatabase();
    res.json({
      centres: db.centres
        .filter((c) => c.active)
        .map((c) => ({
          ...c,
          venueName: null,
          venueAddress: null,
        })),
      examLevels: db.examLevels,
      applicationTypes: db.applicationTypes,
      eligibilityRules: db.eligibilityRules,
      addons: db.addons,
      intakes: db.intakes,
    });
  });

  app.get('/api/v1/centres', (_req, res) => {
    const db = loadDatabase();
    res.json({
      centres: db.centres
        .filter((c) => c.active)
        .map((c) => {
          const hasConfirmedOpenSession = db.sessionOfferings.some(
            (s) => s.centreId === c.id && s.status === 'open',
          );
          return {
            id: c.id,
            code: c.code,
            name: c.name,
            city: c.city,
            venueName: hasConfirmedOpenSession ? c.venueName : null,
            venueAddress: hasConfirmedOpenSession ? c.venueAddress : null,
            postcode: hasConfirmedOpenSession ? c.postcode : null,
            active: c.active,
          };
        }),
    });
  });

  app.get('/api/v1/sessions', async (req, res) => {
    const flexRaw = req.query.flex_days;
    let flexDays = 0;
    if (flexRaw !== undefined && flexRaw !== '') {
      const parsed = Number(flexRaw);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 3) {
        res.status(422).json({
          error: 'flex_days must be an integer between 0 and 3 (maximum ±3 calendar days allowed).',
        });
        return;
      }
      flexDays = parsed;
    }

    const result = await withStoreLock(async () => {
      const db = loadDatabase();
      if (reconcileExpiredHolds(db)) {
        saveDatabase(db);
      }

      const {
        product_code,
        product_type,
        application_type_id,
        exam_level_id,
        centre_id,
        date,
        date_basis,
        intake_year,
        intake_number,
      } = req.query;

      const basis: 'exam_date' | 'course_start_date' =
        date_basis === 'course_start_date' ? 'course_start_date' : 'exam_date';

      const items = db.sessionOfferings
        .filter((s) => s.status !== 'closed')
        .map((offering) => {
          const product = db.products.find((p) => p.id === offering.productId);
          const intake = db.intakes.find((i) => i.id === offering.intakeId);
          return { offering, product, intake };
        })
        .filter(({ offering, product, intake }) => {
          if (!product || !product.active || !intake) return false;
          if (typeof product_code === 'string' && product_code && product.code !== product_code) {
            return false;
          }
          if (typeof product_type === 'string' && product_type && product.type !== product_type) {
            return false;
          }
          if (
            typeof application_type_id === 'string' &&
            application_type_id &&
            !product.applicationTypeIds.includes(application_type_id)
          ) {
            return false;
          }
          if (
            typeof exam_level_id === 'string' &&
            exam_level_id &&
            !product.examLevelIds.includes(exam_level_id)
          ) {
            return false;
          }
          if (typeof centre_id === 'string' && centre_id && offering.centreId !== centre_id) {
            return false;
          }
          if (typeof intake_year === 'string' && intake_year && intake.year !== Number(intake_year)) {
            return false;
          }
          if (
            typeof intake_number === 'string' &&
            intake_number &&
            intake.intakeNumber !== Number(intake_number)
          ) {
            return false;
          }
          if (typeof date === 'string' && date) {
            const targetDate =
              basis === 'course_start_date' ? offering.courseStartDate : offering.examDate;
            const diff = Math.abs(daysBetweenIso(targetDate, date));
            if (diff > flexDays) return false;
          }
          return true;
        })
        .map(({ offering }) => {
          if (typeof date === 'string' && date) {
            const targetDate =
              basis === 'course_start_date' ? offering.courseStartDate : offering.examDate;
            const offsetDays = daysBetweenIso(targetDate, date);
            return toPublicSessionView(db, offering, { offsetDays, basis });
          }
          return toPublicSessionView(db, offering);
        })
        .sort((a, b) => a.courseStartDate.localeCompare(b.courseStartDate));

      return items;
    });

    res.json({
      sessions: result,
      flexDaysApplied: flexDays,
      requestedDate: typeof req.query.date === 'string' ? req.query.date || null : null,
    });
  });

  // ---------------- BOOKING APPLICATIONS (2-PAGE LEARNER FLOW) ----------------

  app.post('/api/v1/booking-applications', async (req, res) => {
    const body = req.body ?? {};

    // Explicit privacy invariant: never accept passport/ID numbers
    if (
      body.academic?.idNumber ||
      body.academic?.passportNumber ||
      body.candidate?.passportNumber ||
      body.candidate?.idNumber
    ) {
      res.status(422).json({
        error: 'Identity document numbers must not be submitted. Provide document type and expiry date only.',
      });
      return;
    }

    const {
      sessionOfferingId,
      applicationTypeId,
      examLevelId,
      selectedClassTime,
      candidate,
      academic,
      support,
      declaration,
    } = body;

    if (!sessionOfferingId) {
      res.status(422).json({ error: 'Selected institute session offering is required.' });
      return;
    }

    const requiredCandidateFields = [
      'fullNameOnId',
      'dateOfBirth',
      'mobile',
      'email',
      'addressLine1',
      'city',
      'postcode',
      'emergencyContactName',
      'emergencyContactRelationship',
      'emergencyContactPhone',
    ];
    for (const f of requiredCandidateFields) {
      if (!candidate?.[f] || String(candidate[f]).trim().length === 0) {
        res.status(422).json({ error: `Missing required candidate field: ${f}` });
        return;
      }
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(candidate.email).trim())) {
      res.status(422).json({ error: 'Please provide a valid email address.' });
      return;
    }

    const requiredAcademicFields = [
      'universityOrCollege',
      'intendedFoundationCourse',
      'englishRequirementFromOffer',
      'exactTrinityQualificationFormat',
      'idDocumentType',
      'idDocumentExpiryDate',
      'currentEnglishLevelOrResult',
    ];
    for (const f of requiredAcademicFields) {
      if (!academic?.[f] || String(academic[f]).trim().length === 0) {
        res.status(422).json({ error: `Missing required qualification or ID field: ${f}` });
        return;
      }
    }

    if (!academic.checkedQualificationAcceptance) {
      res.status(422).json({
        error: 'Please confirm that you checked qualification acceptance for your intended application.',
      });
      return;
    }

    if (
      !declaration?.termsAccepted ||
      !declaration?.privacyNoticeAccepted ||
      !declaration?.learnerDeclarationAccepted ||
      !declaration?.typedSignatureName?.trim()
    ) {
      res.status(422).json({
        error: 'All terms, privacy notice, learner declaration checkboxes, and typed full-name signature are required.',
      });
      return;
    }

    if (support?.requestsAdjustment && !support?.providerApprovalAcknowledged) {
      res.status(422).json({
        error: 'Please acknowledge that exam adjustment requests require discussion and exam-provider approval.',
      });
      return;
    }

    try {
      const created = await withStoreLock(async () => {
        const db = loadDatabase();
        reconcileExpiredHolds(db);

        const offering = db.sessionOfferings.find((s) => s.id === sessionOfferingId);
        if (!offering || offering.status === 'closed') {
          throw { status: 404, message: 'Selected session offering is no longer available.' };
        }

        const product = db.products.find((p) => p.id === offering.productId);
        if (!product) {
          throw { status: 404, message: 'Product not found.' };
        }

        const resolvedExamLevelId =
          examLevelId && product.examLevelIds.includes(String(examLevelId))
            ? String(examLevelId)
            : product.examLevelIds[0];
        const resolvedApplicationTypeId =
          applicationTypeId &&
          (product.applicationTypeIds.length === 0 ||
            product.applicationTypeIds.includes(String(applicationTypeId)))
            ? String(applicationTypeId)
            : product.applicationTypeIds[0] || 'app_uk_foundation';

        const rule =
          db.eligibilityRules.find((r) => r.id === offering.eligibilityRuleId) ?? db.eligibilityRules[0];

        let reference = generateBookingReference();
        while (db.bookings.some((b) => b.reference === reference)) {
          reference = generateBookingReference();
        }

        const nowIso = new Date().toISOString();
        const hasNotes = Boolean(support?.requestsAdjustment && support?.adjustmentNotes?.trim());
        const effectiveFees = getEffectiveSessionFees(offering);
        const initialQuote = buildQuotedItems(
          effectiveFees.trainingFeePence,
          effectiveFees.examFeePence,
          effectiveFees.taxTreatment,
          null,
        );

        const assignedTimes =
          Array.isArray(offering.classTimes) && offering.classTimes.length > 0
            ? offering.classTimes
            : [...DEFAULT_CLASS_TIMES];
        const resolvedClassTime = selectedClassTime
          ? String(selectedClassTime).trim()
          : assignedTimes[0];
        if (!assignedTimes.includes(resolvedClassTime)) {
          throw {
            status: 422,
            message: `Selected class time "${resolvedClassTime}" is not available for this session. Choose from: ${assignedTimes.join(', ')}.`,
          };
        }

        const newBooking: BookingApplication = {
          id: `bkg_${crypto.randomBytes(6).toString('hex')}`,
          reference,
          productId: product.id,
          sessionOfferingId: offering.id,
          applicationTypeId: resolvedApplicationTypeId,
          examLevelId: resolvedExamLevelId,
          selectedClassTime: resolvedClassTime,
          status: 'awaiting_payment',
          candidate: {
            fullNameOnId: String(candidate.fullNameOnId).trim(),
            dateOfBirth: String(candidate.dateOfBirth).trim(),
            mobile: String(candidate.mobile).trim(),
            email: String(candidate.email).trim().toLowerCase(),
            addressLine1: String(candidate.addressLine1).trim(),
            addressLine2: String(candidate.addressLine2 ?? '').trim(),
            city: String(candidate.city).trim(),
            postcode: String(candidate.postcode).trim().toUpperCase(),
            emergencyContactName: String(candidate.emergencyContactName).trim(),
            emergencyContactRelationship: String(candidate.emergencyContactRelationship).trim(),
            emergencyContactPhone: String(candidate.emergencyContactPhone).trim(),
          },
          academic: {
            universityOrCollege: String(academic.universityOrCollege).trim(),
            intendedFoundationCourse: String(academic.intendedFoundationCourse).trim(),
            intendedUniversityStartDate: String(academic.intendedUniversityStartDate ?? '').trim(),
            englishRequirementFromOffer: String(academic.englishRequirementFromOffer).trim(),
            exactTrinityQualificationFormat: String(academic.exactTrinityQualificationFormat).trim(),
            checkedQualificationAcceptance: Boolean(academic.checkedQualificationAcceptance),
            offerRequirementProvided: Boolean(academic.offerRequirementProvided),
            idDocumentType: String(academic.idDocumentType).trim(),
            idDocumentExpiryDate: String(academic.idDocumentExpiryDate).trim(),
            currentEnglishLevelOrResult: String(academic.currentEnglishLevelOrResult).trim(),
            initialAssessmentDate: String(academic.initialAssessmentDate ?? '').trim(),
            initialAssessmentOutcome: String(academic.initialAssessmentOutcome ?? '').trim(),
          },
          support: {
            requestsAdjustment: Boolean(support?.requestsAdjustment),
            hasAdjustmentNotes: hasNotes,
            adjustmentSummaryRedacted: support?.requestsAdjustment
              ? 'Adjustment request recorded (encrypted — authorised staff decryption required)'
              : 'No adjustment requested',
            adjustmentNarrativeEncrypted: hasNotes
              ? encryptSupportText(String(support.adjustmentNotes).trim())
              : null,
            providerApprovalAcknowledged: Boolean(support?.providerApprovalAcknowledged),
          },
          declaration: {
            termsAccepted: true,
            termsVersion: 'Phase-1-Terms-Draft',
            privacyNoticeAccepted: true,
            privacyNoticeVersion: 'Phase-1-Privacy-Draft',
            learnerDeclarationAccepted: true,
            typedSignatureName: String(declaration.typedSignatureName).trim(),
            signedAt: nowIso,
          },
          eligibilityAcceptance: {
            ruleId: rule.id,
            ruleVersion: rule.version,
            acceptedClauses: rule.clauses,
            acceptedAt: nowIso,
          },
          officeChecks: {
            entryRequirementChecked: false,
            idTypeAndExpiryChecked: false,
            feeConfirmed: false,
            examProviderBooked: false,
            confirmedBy: null,
            confirmedAt: null,
            staffNotes: '',
          },
          items: initialQuote.items,
          appliedVoucherCode: null,
          quotedTotalPence: initialQuote.totalPence,
          amountReceivedPence: 0,
          activeHoldId: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        db.bookings.unshift(newBooking);
        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: 'learner',
          actorLabel: 'Applicant Submission',
          action: 'APPLICATION_CREATED_AWAITING_PAYMENT',
          bookingReference: newBooking.reference,
          summary: `Recorded ${product.name} application for ${offering.code} (${resolvedClassTime}); awaiting learner example payment.`,
          createdAt: nowIso,
        });
        saveDatabase(db);

        return {
          booking: sanitizeBookingForPublic(newBooking),
          session: toPublicSessionView(db, offering),
        };
      });

      res.status(201).json(created);
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Could not submit application.' });
    }
  });

  app.get('/api/v1/booking-applications/:reference', async (req, res) => {
    const reference = String(req.params.reference || '').trim().toUpperCase();
    const dob = String(req.query.dob || '').trim();
    const email = String(req.query.email || '').trim().toLowerCase();

    if (!reference || !dob || !email) {
      res.status(401).json({
        error: 'Booking reference, candidate date of birth, and email are all required for verification.',
      });
      return;
    }

    const found = await withStoreLock(async () => {
      const db = loadDatabase();
      if (reconcileExpiredHolds(db)) {
        saveDatabase(db);
      }
      const booking = db.bookings.find((b) => b.reference.toUpperCase() === reference);
      if (
        !booking ||
        booking.candidate.dateOfBirth !== dob ||
        booking.candidate.email.toLowerCase() !== email
      ) {
        return null;
      }
      const offering = db.sessionOfferings.find((s) => s.id === booking.sessionOfferingId);
      const hold = booking.activeHoldId
        ? db.seatHolds.find((h) => h.id === booking.activeHoldId && h.status === 'active') ?? null
        : null;
      const payments = db.payments.filter((p) => p.bookingId === booking.id);
      return {
        booking: sanitizeBookingForPublic(booking),
        session: offering ? toPublicSessionView(db, offering) : null,
        activeHold: hold,
        payments,
      };
    });

    if (!found) {
      res.status(404).json({
        error: 'No matching application was found for that reference, date of birth, and email.',
      });
      return;
    }

    res.json(found);
  });

  app.post('/api/v1/vouchers/validate', async (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const reference = String(req.body?.reference || '').trim().toUpperCase();
    const dob = String(req.body?.dob || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();

    if (!code || !reference || !dob || !email) {
      res.status(422).json({ error: 'Voucher code and verified booking details are required.' });
      return;
    }

    const db = loadDatabase();
    const booking = db.bookings.find(
      (b) =>
        b.reference.toUpperCase() === reference &&
        b.candidate.dateOfBirth === dob &&
        b.candidate.email.toLowerCase() === email,
    );
    if (!booking) {
      res.status(404).json({ error: 'Verified application not found.' });
      return;
    }

    const voucher = db.vouchers.find((v) => v.code.toUpperCase() === code && v.active);
    if (!voucher) {
      res.status(404).json({ error: 'Voucher code is not recognised or no longer active.' });
      return;
    }

    if (voucher.redemptionsUsed >= voucher.maxRedemptions) {
      res.status(422).json({ error: 'Voucher redemption limit has been reached.' });
      return;
    }

    if (!voucher.appliesToProductIds.includes(booking.productId)) {
      res.status(422).json({ error: 'This voucher does not apply to the selected programme.' });
      return;
    }

    const trainingItem = booking.items.find((i) => i.itemType === 'training_fee');
    const examItem = booking.items.find((i) => i.itemType === 'exam_fee');
    if (!trainingItem || !examItem) {
      res.status(422).json({
        error: 'Voucher validation requires an issued fee quote from Admissions.',
      });
      return;
    }

    const gross = trainingItem.amountPence + examItem.amountPence;
    if (gross < voucher.minTotalPence) {
      res.status(422).json({ error: 'Quoted total does not meet the minimum value for this voucher.' });
      return;
    }

    const discountPence = computeVoucherDiscount(voucher, trainingItem.amountPence, examItem.amountPence);
    res.json({
      valid: true,
      code: voucher.code,
      description: voucher.description,
      discountPence,
      newTotalPence: Math.max(0, gross - discountPence),
    });
  });

  app.post('/api/v1/booking-applications/:reference/start-payment-hold', async (req, res) => {
    const reference = String(req.params.reference || '').trim().toUpperCase();
    const { dob, email, voucherCode } = req.body ?? {};

    try {
      const updated = await withStoreLock(async () => {
        const db = loadDatabase();
        reconcileExpiredHolds(db);

        const booking = db.bookings.find(
          (b) =>
            b.reference.toUpperCase() === reference &&
            b.candidate.dateOfBirth === String(dob || '').trim() &&
            b.candidate.email.toLowerCase() === String(email || '').trim().toLowerCase(),
        );
        if (!booking) {
          throw { status: 404, message: 'Verified application not found.' };
        }
        if (booking.status !== 'approved_pending_quote' && booking.status !== 'awaiting_payment' && booking.status !== 'expired' && booking.status !== 'payment_failed') {
          throw {
            status: 422,
            message: `Cannot start payment hold while application is in "${booking.status}" state.`,
          };
        }

        const offering = db.sessionOfferings.find((s) => s.id === booking.sessionOfferingId);
        if (!offering || offering.status === 'proposed' || offering.seatCapacity === null) {
          throw {
            status: 422,
            message: 'Session must be confirmed and opened by staff before a seat hold can be created.',
          };
        }

        // Release existing active hold for this booking if refreshing
        if (booking.activeHoldId) {
          const prevHold = db.seatHolds.find((h) => h.id === booking.activeHoldId && h.status === 'active');
          if (prevHold) {
            prevHold.status = 'released';
            offering.seatsHeld = Math.max(0, offering.seatsHeld - prevHold.quantity);
          }
        }

        if (offering.seatsHeld + offering.seatsConfirmed + 1 > offering.seatCapacity) {
          throw { status: 409, message: 'No seats remaining in this cohort.' };
        }

        // Apply voucher if provided and valid
        if (voucherCode) {
          const v = db.vouchers.find(
            (item) => item.code.toUpperCase() === String(voucherCode).trim().toUpperCase() && item.active,
          );
          const tItem = booking.items.find((i) => i.itemType === 'training_fee');
          const eItem = booking.items.find((i) => i.itemType === 'exam_fee');
          if (v && tItem && eItem && v.appliesToProductIds.includes(booking.productId)) {
            const rebuilt = buildQuotedItems(tItem.amountPence, eItem.amountPence, tItem.taxTreatment, v);
            booking.items = rebuilt.items;
            booking.quotedTotalPence = rebuilt.totalPence;
            booking.appliedVoucherCode = v.code;
          }
        }

        const now = new Date();
        const expiresAt = new Date(now.getTime() + 15 * 60 * 1000);
        const holdId = `hold_${crypto.randomBytes(6).toString('hex')}`;

        db.seatHolds.push({
          id: holdId,
          bookingId: booking.id,
          sessionOfferingId: offering.id,
          quantity: 1,
          status: 'active',
          createdAt: now.toISOString(),
          expiresAt: expiresAt.toISOString(),
        });

        offering.seatsHeld += 1;
        if (offering.seatsHeld + offering.seatsConfirmed >= offering.seatCapacity) {
          offering.status = 'full';
        }

        booking.activeHoldId = holdId;
        booking.status = 'awaiting_payment';
        booking.updatedAt = now.toISOString();

        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: 'learner',
          actorLabel: 'Applicant Checkout',
          action: 'SEAT_HOLD_CREATED',
          bookingReference: booking.reference,
          summary: '15-minute transactional seat hold created ahead of payment.',
          createdAt: now.toISOString(),
        });

        saveDatabase(db);

        return {
          booking: sanitizeBookingForPublic(booking),
          session: toPublicSessionView(db, offering),
          activeHold: db.seatHolds.find((h) => h.id === holdId)!,
        };
      });

      res.json(updated);
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Could not create seat hold.' });
    }
  });

  app.post('/api/v1/booking-applications/:reference/simulate-payment', async (req, res) => {
    const reference = String(req.params.reference || '').trim().toUpperCase();
    const { dob, email, outcome, provider, voucherCode } = req.body ?? {};
    const eventId = `evt_${crypto.randomBytes(8).toString('hex')}`;

    try {
      const result = await withStoreLock(async () => {
        const db = loadDatabase();
        reconcileExpiredHolds(db);

        if (db.webhookEventIds.includes(eventId)) {
          return { duplicate: true };
        }
        db.webhookEventIds.push(eventId);

        const booking = db.bookings.find(
          (b) =>
            b.reference.toUpperCase() === reference &&
            b.candidate.dateOfBirth === String(dob || '').trim() &&
            b.candidate.email.toLowerCase() === String(email || '').trim().toLowerCase(),
        );
        if (!booking) {
          throw { status: 404, message: 'Verified application not found.' };
        }

        if (booking.status === 'payment_received' || booking.status === 'confirmed') {
          throw { status: 409, message: 'Payment has already been completed for this application.' };
        }
        if (['rejected', 'withdrawn', 'cancelled'].includes(booking.status)) {
          throw { status: 422, message: 'Cannot process payment for a closed application.' };
        }

        const offering = db.sessionOfferings.find((s) => s.id === booking.sessionOfferingId);
        if (!offering || offering.status === 'closed') {
          throw { status: 404, message: 'Session offering is no longer available.' };
        }

        // Ensure fee items exist (recompute from effective fees if empty)
        if (booking.items.length === 0 || booking.quotedTotalPence === null) {
          const effectiveFees = getEffectiveSessionFees(offering);
          const rebuilt = buildQuotedItems(
            effectiveFees.trainingFeePence,
            effectiveFees.examFeePence,
            effectiveFees.taxTreatment,
            null,
          );
          booking.items = rebuilt.items;
          booking.quotedTotalPence = rebuilt.totalPence;
        }

        // Apply voucher if provided and valid
        if (voucherCode) {
          const v = db.vouchers.find(
            (item) => item.code.toUpperCase() === String(voucherCode).trim().toUpperCase() && item.active,
          );
          const tItem = booking.items.find((i) => i.itemType === 'training_fee');
          const eItem = booking.items.find((i) => i.itemType === 'exam_fee');
          if (
            v &&
            tItem &&
            eItem &&
            v.redemptionsUsed < v.maxRedemptions &&
            v.appliesToProductIds.includes(booking.productId)
          ) {
            const rebuilt = buildQuotedItems(tItem.amountPence, eItem.amountPence, tItem.taxTreatment, v);
            booking.items = rebuilt.items;
            booking.quotedTotalPence = rebuilt.totalPence;
            booking.appliedVoucherCode = v.code;
          }
        }

        const hold = booking.activeHoldId
          ? db.seatHolds.find((h) => h.id === booking.activeHoldId && h.status === 'active')
          : null;

        const nowIso = new Date().toISOString();

        if (outcome === 'fail') {
          if (hold) {
            hold.status = 'released';
            offering.seatsHeld = Math.max(0, offering.seatsHeld - hold.quantity);
            if (offering.status === 'full' && offering.seatCapacity !== null) {
              if (offering.seatsHeld + offering.seatsConfirmed < offering.seatCapacity) {
                offering.status = 'open';
              }
            }
          }
          booking.status = 'payment_failed';
          booking.activeHoldId = null;
          booking.updatedAt = nowIso;

          db.payments.push({
            id: `pay_${crypto.randomBytes(6).toString('hex')}`,
            bookingId: booking.id,
            provider: provider === 'paypal_sandbox' ? 'paypal_sandbox' : 'stripe_sandbox',
            providerReference: `DEMO-FAIL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
            amountPence: booking.quotedTotalPence ?? 0,
            currency: 'GBP',
            status: 'failed',
            recordedAt: nowIso,
          });

          db.auditLogs.unshift({
            id: `aud_${crypto.randomBytes(6).toString('hex')}`,
            actorRole: 'system',
            actorLabel: 'Example Payment Gateway',
            action: 'PAYMENT_FAILED',
            bookingReference: booking.reference,
            summary: 'Example payment attempt failed; applicant can retry payment.',
            createdAt: nowIso,
          });
          saveDatabase(db);
          return {
            booking: sanitizeBookingForPublic(booking),
            session: toPublicSessionView(db, offering),
            activeHold: null,
            payments: db.payments.filter((p) => p.bookingId === booking.id),
          };
        }

        // Successful example payment -> allocate seat if capacity tracked & transition to payment_received (awaiting final approval)
        if (hold) {
          hold.status = 'consumed';
          offering.seatsHeld = Math.max(0, offering.seatsHeld - hold.quantity);
          offering.seatsConfirmed += hold.quantity;
        } else {
          if (offering.seatCapacity !== null && offering.seatsHeld + offering.seatsConfirmed + 1 > offering.seatCapacity) {
            throw { status: 409, message: 'This cohort has reached full capacity.' };
          }
          offering.seatsConfirmed += 1;
        }

        if (offering.seatCapacity !== null && offering.seatsHeld + offering.seatsConfirmed >= offering.seatCapacity) {
          offering.status = 'full';
        }

        if (booking.appliedVoucherCode) {
          const v = db.vouchers.find((x) => x.code === booking.appliedVoucherCode);
          if (v) v.redemptionsUsed += 1;
        }

        booking.status = 'payment_received';
        booking.amountReceivedPence = booking.quotedTotalPence ?? 0;
        booking.officeChecks.feeConfirmed = true;
        booking.activeHoldId = null;
        booking.updatedAt = nowIso;

        db.payments.push({
          id: `pay_${crypto.randomBytes(6).toString('hex')}`,
          bookingId: booking.id,
          provider: provider === 'paypal_sandbox' ? 'paypal_sandbox' : 'stripe_sandbox',
          providerReference: `DEMO-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          amountPence: booking.quotedTotalPence ?? 0,
          currency: 'GBP',
          status: 'succeeded',
          recordedAt: nowIso,
        });

        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: 'learner',
          actorLabel: 'Applicant Checkout',
          action: 'PAYMENT_RECEIVED_PENDING_APPROVAL',
          bookingReference: booking.reference,
          summary: `Example payment (${booking.amountReceivedPence} pence) completed; awaiting Exam Manager / Admin verification and final approval.`,
          createdAt: nowIso,
        });

        saveDatabase(db);
        return {
          booking: sanitizeBookingForPublic(booking),
          session: toPublicSessionView(db, offering),
          activeHold: null,
          payments: db.payments.filter((p) => p.bookingId === booking.id),
        };
      });

      res.json(result);
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Payment processing failed.' });
    }
  });

  // ---------------- STAFF ADMIN ENDPOINTS ----------------

  app.post('/api/v1/admin/login', (req, res) => {
    const roleKey = String(req.body?.accountKey || 'admissions');
    const account = DEMO_STAFF_ACCOUNTS[roleKey];
    if (!account) {
      res.status(401).json({ error: 'Unknown staff profile.' });
      return;
    }
    const token = crypto.randomBytes(24).toString('hex');
    const session: StaffSession = { token, ...account };
    staffSessions.set(token, session);
    res.json({ session });
  });

  app.get('/api/v1/admin/overview', requireStaff, async (_req, res) => {
    const data = await withStoreLock(async () => {
      const db = loadDatabase();
      if (reconcileExpiredHolds(db)) {
        saveDatabase(db);
      }
      return {
        centres: db.centres,
        examLevels: db.examLevels,
        applicationTypes: db.applicationTypes,
        products: db.products,
        intakes: db.intakes,
        sessionOfferings: db.sessionOfferings,
        sessionMeetings: db.sessionMeetings,
        eligibilityRules: db.eligibilityRules,
        addons: db.addons,
        vouchers: db.vouchers,
        bookings: db.bookings.map(sanitizeBookingForPublic),
        seatHolds: db.seatHolds,
        payments: db.payments,
        auditLogs: db.auditLogs.slice(0, 100),
      };
    });
    res.json(data);
  });

  app.post('/api/v1/admin/booking-applications/:id/review', requireStaff, async (req: StaffRequest, res) => {
    const bookingId = req.params.id;
    const { nextStatus, note } = req.body ?? {};
    const allowed: BookingStatus[] = ['under_review', 'rejected', 'withdrawn', 'cancelled'];
    if (!allowed.includes(nextStatus)) {
      res.status(422).json({ error: 'Invalid review transition status.' });
      return;
    }

    try {
      const updated = await withStoreLock(async () => {
        const db = loadDatabase();
        reconcileExpiredHolds(db);

        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking) throw { status: 404, message: 'Application not found.' };

        // Release any active hold if moving to a negative terminal state
        if (['rejected', 'withdrawn', 'cancelled'].includes(nextStatus) && booking.activeHoldId) {
          const hold = db.seatHolds.find((h) => h.id === booking.activeHoldId && h.status === 'active');
          if (hold) {
            hold.status = 'released';
            const offering = db.sessionOfferings.find((s) => s.id === hold.sessionOfferingId);
            if (offering) {
              offering.seatsHeld = Math.max(0, offering.seatsHeld - hold.quantity);
            }
          }
          booking.activeHoldId = null;
        }

        booking.status = nextStatus;
        if (note) {
          booking.officeChecks.staffNotes = String(note);
        }
        booking.updatedAt = new Date().toISOString();

        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: req.staff!.role,
          actorLabel: req.staff!.name,
          action: `APPLICATION_${String(nextStatus).toUpperCase()}`,
          bookingReference: booking.reference,
          summary: `Updated application state to ${nextStatus}.`,
          createdAt: booking.updatedAt,
        });
        saveDatabase(db);
        return sanitizeBookingForPublic(booking);
      });

      res.json({ booking: updated });
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Review update failed.' });
    }
  });

  app.patch('/api/v1/admin/booking-applications/:id/class-time', requireStaff, async (req: StaffRequest, res) => {
    const bookingId = req.params.id;
    const { selectedClassTime, sessionOfferingId } = req.body ?? {};
    if (!selectedClassTime || !String(selectedClassTime).trim()) {
      res.status(422).json({ error: 'A valid class time is required.' });
      return;
    }

    try {
      const updated = await withStoreLock(async () => {
        const db = loadDatabase();
        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking) throw { status: 404, message: 'Application not found.' };

        const targetSessionId = sessionOfferingId ? String(sessionOfferingId) : booking.sessionOfferingId;
        const offering = db.sessionOfferings.find((s) => s.id === targetSessionId);
        if (!offering) throw { status: 404, message: 'Target session offering not found.' };

        const availableTimes =
          Array.isArray(offering.classTimes) && offering.classTimes.length > 0
            ? offering.classTimes
            : [...DEFAULT_CLASS_TIMES];
        const nextTime = String(selectedClassTime).trim();
        if (!availableTimes.includes(nextTime)) {
          throw {
            status: 422,
            message: `Class time "${nextTime}" is not assigned to ${offering.code}. Available: ${availableTimes.join(', ')}.`,
          };
        }

        booking.sessionOfferingId = offering.id;
        booking.selectedClassTime = nextTime;
        booking.updatedAt = new Date().toISOString();

        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: req.staff!.role,
          actorLabel: req.staff!.name,
          action: 'CLASS_TIME_ASSIGNED',
          bookingReference: booking.reference,
          summary: `Assigned class time ${nextTime} (${offering.code}).`,
          createdAt: booking.updatedAt,
        });
        saveDatabase(db);
        return sanitizeBookingForPublic(booking);
      });

      res.json({ booking: updated });
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Could not update class time.' });
    }
  });

  app.post('/api/v1/admin/booking-applications/:id/office-checks', requireStaff, async (req: StaffRequest, res) => {
    const bookingId = req.params.id;
    const checks = req.body ?? {};

    try {
      const updated = await withStoreLock(async () => {
        const db = loadDatabase();
        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking) throw { status: 404, message: 'Application not found.' };

        const nowIso = new Date().toISOString();
        booking.officeChecks = {
          entryRequirementChecked: Boolean(checks.entryRequirementChecked),
          idTypeAndExpiryChecked: Boolean(checks.idTypeAndExpiryChecked),
          feeConfirmed: Boolean(checks.feeConfirmed),
          examProviderBooked: Boolean(checks.examProviderBooked),
          confirmedBy: req.staff!.name,
          confirmedAt: nowIso,
          staffNotes: String(checks.staffNotes ?? booking.officeChecks.staffNotes ?? ''),
        };
        if (booking.status === 'submitted' || booking.status === 'payment_received') {
          booking.status = 'under_review';
        }
        booking.updatedAt = nowIso;

        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: req.staff!.role,
          actorLabel: req.staff!.name,
          action: 'OFFICE_CHECKS_UPDATED',
          bookingReference: booking.reference,
          summary: 'Updated internal office verification checks.',
          createdAt: nowIso,
        });
        saveDatabase(db);
        return sanitizeBookingForPublic(booking);
      });

      res.json({ booking: updated });
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Office checks update failed.' });
    }
  });

  app.post('/api/v1/admin/booking-applications/:id/final-approve', requireStaff, async (req: StaffRequest, res) => {
    const bookingId = req.params.id;
    const checks = req.body ?? {};

    try {
      const updated = await withStoreLock(async () => {
        const db = loadDatabase();
        reconcileExpiredHolds(db);

        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking) throw { status: 404, message: 'Application not found.' };
        if (['rejected', 'withdrawn', 'cancelled'].includes(booking.status)) {
          throw { status: 422, message: 'Closed or rejected applications cannot be approved.' };
        }
        if (booking.amountReceivedPence <= 0) {
          throw {
            status: 422,
            message: 'Learner payment must be completed (or manual payment recorded) before final approval.',
          };
        }

        const nowIso = new Date().toISOString();
        booking.officeChecks = {
          entryRequirementChecked: checks.entryRequirementChecked ?? true,
          idTypeAndExpiryChecked: checks.idTypeAndExpiryChecked ?? true,
          feeConfirmed: true,
          examProviderBooked: checks.examProviderBooked ?? true,
          confirmedBy: req.staff!.name,
          confirmedAt: nowIso,
          staffNotes: String(checks.staffNotes ?? booking.officeChecks.staffNotes ?? ''),
        };
        booking.status = 'confirmed';
        booking.updatedAt = nowIso;

        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: req.staff!.role,
          actorLabel: req.staff!.name,
          action: 'FINAL_APPROVAL_CONFIRMED',
          bookingReference: booking.reference,
          summary: `${req.staff!.name} verified checks and issued final approval.`,
          createdAt: nowIso,
        });
        saveDatabase(db);
        return sanitizeBookingForPublic(booking);
      });

      res.json({ booking: updated });
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Final approval failed.' });
    }
  });

  app.post('/api/v1/admin/booking-applications/:id/quote', requireStaff, async (req: StaffRequest, res) => {
    const bookingId = req.params.id;
    const { trainingFeePence, examFeePence, taxTreatment, voucherCode } = req.body ?? {};

    if (!Number.isInteger(trainingFeePence) || trainingFeePence < 0 || !Number.isInteger(examFeePence) || examFeePence < 0) {
      res.status(422).json({ error: 'Training fee and exam fee must be valid integer pence amounts.' });
      return;
    }

    try {
      const updated = await withStoreLock(async () => {
        const db = loadDatabase();
        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking) throw { status: 404, message: 'Application not found.' };
        if (isTerminalStatus(booking.status)) {
          throw { status: 422, message: 'Cannot quote a booking in a terminal state.' };
        }

        const voucher = voucherCode
          ? db.vouchers.find(
              (v) =>
                v.code.toUpperCase() === String(voucherCode).trim().toUpperCase() &&
                v.active &&
                v.appliesToProductIds.includes(booking.productId),
            ) ?? null
          : null;

        const { items, totalPence } = buildQuotedItems(
          trainingFeePence,
          examFeePence,
          taxTreatment ? String(taxTreatment) : null,
          voucher,
        );

        const nowIso = new Date().toISOString();
        booking.items = items;
        booking.appliedVoucherCode = voucher ? voucher.code : null;
        booking.quotedTotalPence = totalPence;
        booking.status = 'approved_pending_quote';
        booking.officeChecks.feeConfirmed = true;
        booking.officeChecks.confirmedBy = req.staff!.name;
        booking.officeChecks.confirmedAt = nowIso;
        booking.updatedAt = nowIso;

        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: req.staff!.role,
          actorLabel: req.staff!.name,
          action: 'QUOTE_ISSUED',
          bookingReference: booking.reference,
          summary: `Approved application and issued GBP fee quote (${totalPence} pence total).`,
          createdAt: nowIso,
        });

        saveDatabase(db);
        return sanitizeBookingForPublic(booking);
      });

      res.json({ booking: updated });
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Could not issue fee quote.' });
    }
  });

  app.post('/api/v1/admin/booking-applications/:id/payment-hold', requireStaff, async (req: StaffRequest, res) => {
    const bookingId = req.params.id;
    try {
      const result = await withStoreLock(async () => {
        const db = loadDatabase();
        reconcileExpiredHolds(db);

        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking) throw { status: 404, message: 'Application not found.' };
        if (booking.quotedTotalPence === null) {
          throw { status: 422, message: 'Issue a confirmed fee quote before creating a 15-minute seat hold.' };
        }

        const offering = db.sessionOfferings.find((s) => s.id === booking.sessionOfferingId);
        if (!offering || offering.status === 'proposed' || offering.seatCapacity === null) {
          throw {
            status: 422,
            message: 'Session offering must pass the Publication Gate (Open status with seat capacity) before holding a seat.',
          };
        }

        if (booking.activeHoldId) {
          const prev = db.seatHolds.find((h) => h.id === booking.activeHoldId && h.status === 'active');
          if (prev) {
            prev.status = 'released';
            offering.seatsHeld = Math.max(0, offering.seatsHeld - prev.quantity);
          }
        }

        if (offering.seatsHeld + offering.seatsConfirmed + 1 > offering.seatCapacity) {
          throw { status: 409, message: 'Cohort is at full capacity.' };
        }

        const now = new Date();
        const holdId = `hold_${crypto.randomBytes(6).toString('hex')}`;
        db.seatHolds.push({
          id: holdId,
          bookingId: booking.id,
          sessionOfferingId: offering.id,
          quantity: 1,
          status: 'active',
          createdAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + 15 * 60 * 1000).toISOString(),
        });
        offering.seatsHeld += 1;
        if (offering.seatsHeld + offering.seatsConfirmed >= offering.seatCapacity) {
          offering.status = 'full';
        }
        booking.activeHoldId = holdId;
        booking.status = 'awaiting_payment';
        booking.updatedAt = now.toISOString();

        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: req.staff!.role,
          actorLabel: req.staff!.name,
          action: 'STAFF_PAYMENT_HOLD_CREATED',
          bookingReference: booking.reference,
          summary: 'Staff issued a 15-minute payment seat hold.',
          createdAt: now.toISOString(),
        });
        saveDatabase(db);
        return sanitizeBookingForPublic(booking);
      });

      res.json({ booking: result });
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Could not create seat hold.' });
    }
  });

  app.post('/api/v1/admin/booking-applications/:id/manual-payment', requireStaff, requireCentreManager, async (req: StaffRequest, res) => {
    const bookingId = req.params.id;
    const { providerReference } = req.body ?? {};
    try {
      const updated = await withStoreLock(async () => {
        const db = loadDatabase();
        reconcileExpiredHolds(db);

        const booking = db.bookings.find((b) => b.id === bookingId);
        if (!booking) throw { status: 404, message: 'Application not found.' };
        if (booking.quotedTotalPence === null) {
          throw { status: 422, message: 'Fee quote must be issued before recording manual payment.' };
        }
        const offering = db.sessionOfferings.find((s) => s.id === booking.sessionOfferingId);
        if (!offering || offering.status === 'proposed' || offering.seatCapacity === null) {
          throw { status: 422, message: 'Session must be open with confirmed capacity.' };
        }

        const nowIso = new Date().toISOString();
        if (booking.activeHoldId) {
          const hold = db.seatHolds.find((h) => h.id === booking.activeHoldId && h.status === 'active');
          if (hold) {
            hold.status = 'consumed';
            offering.seatsHeld = Math.max(0, offering.seatsHeld - hold.quantity);
          }
        } else if (offering.seatsHeld + offering.seatsConfirmed + 1 > offering.seatCapacity) {
          throw { status: 409, message: 'No capacity remaining to confirm manual payment.' };
        }

        offering.seatsConfirmed += 1;
        if (offering.seatsHeld + offering.seatsConfirmed >= offering.seatCapacity) {
          offering.status = 'full';
        }
        booking.status = 'confirmed';
        booking.amountReceivedPence = booking.quotedTotalPence;
        booking.activeHoldId = null;
        booking.updatedAt = nowIso;

        db.payments.push({
          id: `pay_${crypto.randomBytes(6).toString('hex')}`,
          bookingId: booking.id,
          provider: 'manual',
          providerReference: String(providerReference || `BACS-${crypto.randomBytes(3).toString('hex').toUpperCase()}`),
          amountPence: booking.quotedTotalPence,
          currency: 'GBP',
          status: 'succeeded',
          recordedAt: nowIso,
        });

        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: req.staff!.role,
          actorLabel: req.staff!.name,
          action: 'MANUAL_PAYMENT_CONFIRMED',
          bookingReference: booking.reference,
          summary: 'Centre Manager recorded verified manual payment and confirmed booking.',
          createdAt: nowIso,
        });
        saveDatabase(db);
        return sanitizeBookingForPublic(booking);
      });

      res.json({ booking: updated });
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Manual payment failed.' });
    }
  });

  app.post('/api/v1/admin/booking-applications/:id/decrypt-support', requireStaff, async (req: StaffRequest, res) => {
    const bookingId = req.params.id;
    const result = await withStoreLock(async () => {
      const db = loadDatabase();
      const booking = db.bookings.find((b) => b.id === bookingId);
      if (!booking) return null;

      const plaintext = decryptSupportText(booking.support.adjustmentNarrativeEncrypted);
      db.auditLogs.unshift({
        id: `aud_${crypto.randomBytes(6).toString('hex')}`,
        actorRole: req.staff!.role,
        actorLabel: req.staff!.name,
        action: 'DECRYPTED_SUPPORT_NOTES',
        bookingReference: booking.reference,
        summary: 'Authorised staff accessed encrypted learning-support adjustment notes.',
        createdAt: new Date().toISOString(),
      });
      saveDatabase(db);
      return { narrative: plaintext };
    });

    if (!result) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    res.json(result);
  });

  app.post('/api/v1/admin/sessions', requireStaff, async (req: StaffRequest, res) => {
    const body = req.body ?? {};
    const {
      productId,
      centreId,
      courseStartDate,
      courseEndDate,
      examDate,
      guidedLearningHours,
      venueName,
      venueAddress,
      seatCapacity,
      trainingStartTime,
      trainingEndTime,
      breakArrangements,
      examReportingTime,
      trainingFeePence,
      examFeePence,
      taxTreatment,
      writtenConfirmationReceived,
      classTimes,
      status,
    } = body;

    if (!productId || !centreId || !courseStartDate) {
      res.status(422).json({
        error: 'Exam, location centre, and available start date are required.',
      });
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(courseStartDate))) {
      res.status(422).json({ error: 'Available date must be in YYYY-MM-DD format.' });
      return;
    }

    const addIsoDays = (iso: string, days: number): string => {
      const d = new Date(`${iso}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    };

    const resolvedStart = String(courseStartDate);
    const resolvedEnd =
      courseEndDate && /^\d{4}-\d{2}-\d{2}$/.test(String(courseEndDate))
        ? String(courseEndDate)
        : addIsoDays(resolvedStart, 3);
    const resolvedExam =
      examDate && /^\d{4}-\d{2}-\d{2}$/.test(String(examDate))
        ? String(examDate)
        : addIsoDays(resolvedStart, 4);

    if (resolvedEnd < resolvedStart || resolvedExam < resolvedStart) {
      res.status(422).json({
        error: 'Course end date and exam date cannot be earlier than the course start date.',
      });
      return;
    }

    try {
      const created = await withStoreLock(async () => {
        const db = loadDatabase();
        const product = db.products.find((p) => p.id === String(productId) && p.active);
        if (!product) throw { status: 404, message: 'Selected exam product was not found.' };

        const centre = db.centres.find((c) => c.id === String(centreId) && c.active);
        if (!centre) throw { status: 404, message: 'Selected centre location was not found.' };

        const duplicate = db.sessionOfferings.find(
          (s) =>
            s.productId === product.id &&
            s.centreId === centre.id &&
            s.courseStartDate === resolvedStart &&
            s.status !== 'closed',
        );
        if (duplicate) {
          throw {
            status: 409,
            message: `${product.name} at ${centre.city} already has an available date on ${resolvedStart}.`,
          };
        }

        const year = Number(resolvedStart.slice(0, 4));
        let intake = db.intakes.find(
          (i) => i.centreId === centre.id && i.year === year && i.proposedCourseStartDate === resolvedStart,
        );
        if (!intake) {
          intake =
            db.intakes.find((i) => i.centreId === centre.id && i.year === year && !i.proposedCourseStartDate) ??
            db.intakes.find((i) => i.centreId === centre.id);
          if (intake && !intake.proposedCourseStartDate) {
            intake.proposedCourseStartDate = resolvedStart;
            intake.proposedCourseEndDate = resolvedEnd;
            intake.proposedExamDate = resolvedExam;
          }
        }
        if (!intake) {
          const newIntakeId = `int_${centre.code.toLowerCase()}_${year}_${crypto.randomBytes(3).toString('hex')}`;
          intake = {
            id: newIntakeId,
            centreId: centre.id,
            year,
            intakeNumber: 1,
            label: `${year} Scheduled Intake`,
            proposedCourseStartDate: resolvedStart,
            proposedCourseEndDate: resolvedEnd,
            proposedExamDate: resolvedExam,
            datesConfirmed: false,
          };
          db.intakes.push(intake);
        }

        const shortProd = product.id.replace('prod_', '').toUpperCase();
        const dateTag = resolvedStart.slice(2).replace(/-/g, '');
        const offeringId = `off_${centre.code.toLowerCase()}_${product.id}_${dateTag}_${crypto.randomBytes(2).toString('hex')}`;
        const code = `${shortProd}-${centre.code}-${dateTag}`;

        const parsedCap =
          seatCapacity !== undefined && seatCapacity !== null && seatCapacity !== ''
            ? Number(seatCapacity)
            : null;
        const parsedTrainFee =
          trainingFeePence !== undefined && trainingFeePence !== null && trainingFeePence !== ''
            ? Number(trainingFeePence)
            : null;
        const parsedExamFee =
          examFeePence !== undefined && examFeePence !== null && examFeePence !== ''
            ? Number(examFeePence)
            : null;

        const normalizedClassTimes: string[] = Array.isArray(classTimes)
          ? Array.from(
              new Set(
                classTimes
                  .map((t: unknown) => String(t).trim())
                  .filter((t: string) => t.length > 0),
              ),
            )
          : [...DEFAULT_CLASS_TIMES];

        const newOffering: SessionOffering = {
          id: offeringId,
          code,
          productId: product.id,
          centreId: centre.id,
          intakeId: intake.id,
          timezone: 'Europe/London',
          courseStartDate: resolvedStart,
          courseEndDate: resolvedEnd,
          examDate: resolvedExam,
          guidedLearningHours: Number(guidedLearningHours) || product.guidedLearningHours || 20,
          trainingDaysSummary:
            product.id === 'prod_fs_eng_l2'
              ? 'One-week Monday–Thursday class + Friday assessment'
              : 'Institute-scheduled preparation + examination',
          trainingStartTime: trainingStartTime ? String(trainingStartTime).trim() : null,
          trainingEndTime: trainingEndTime ? String(trainingEndTime).trim() : null,
          breakArrangements: breakArrangements ? String(breakArrangements).trim() : null,
          examReportingTime: examReportingTime ? String(examReportingTime).trim() : null,
          examAppointmentNotes: null,
          venueName: venueName ? String(venueName).trim() : null,
          venueAddress: venueAddress ? String(venueAddress).trim() : null,
          seatCapacity: parsedCap,
          seatsHeld: 0,
          seatsConfirmed: 0,
          trainingFeePence: parsedTrainFee,
          examFeePence: parsedExamFee,
          taxTreatment: taxTreatment ? String(taxTreatment).trim() : null,
          currency: 'GBP',
          eligibilityRuleId:
            db.eligibilityRules.find((r) => r.productId === product.id)?.id ??
            db.eligibilityRules[0]?.id ??
            null,
          writtenConfirmationReceived: Boolean(writtenConfirmationReceived),
          status: status === 'open' ? 'open' : 'proposed',
          bookingPolicy: 'manual_review_then_hold',
          classTimes: normalizedClassTimes.length > 0 ? normalizedClassTimes : [...DEFAULT_CLASS_TIMES],
        };

        if (newOffering.status === 'open') {
          const missing = checkPublicationGate(db, newOffering);
          if (missing.length > 0) {
            throw {
              status: 422,
              message: `Publication Gate blocked opening immediately. Missing: ${missing.join('; ')}. Leave status as Proposed to publish date for applications first.`,
              missing,
            };
          }
        }

        const meetings = createMeetingsForSession(
          newOffering.id,
          newOffering.courseStartDate,
          newOffering.courseEndDate,
          newOffering.examDate,
          product.type,
          newOffering.trainingStartTime,
          newOffering.trainingEndTime,
          newOffering.examReportingTime,
        );

        db.sessionOfferings.push(newOffering);
        db.sessionMeetings.push(...meetings);
        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: req.staff!.role,
          actorLabel: req.staff!.name,
          action: 'SESSION_DATE_ADDED',
          bookingReference: null,
          summary: `Added institute-available date ${resolvedStart} for ${product.name} in ${centre.city} (${newOffering.code}).`,
          createdAt: new Date().toISOString(),
        });
        saveDatabase(db);
        return newOffering;
      });

      res.status(201).json({ sessionOffering: created });
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string; missing?: string[] };
      res.status(custom.status ?? 500).json({
        error: custom.message ?? 'Could not add available session date.',
        missing: custom.missing,
      });
    }
  });

  app.patch('/api/v1/admin/sessions/:id', requireStaff, async (req: StaffRequest, res) => {
    const sessionId = req.params.id;
    const patch = req.body ?? {};

    try {
      const updated = await withStoreLock(async () => {
        const db = loadDatabase();
        const offering = db.sessionOfferings.find((s) => s.id === sessionId);
        if (!offering) throw { status: 404, message: 'Session offering not found.' };

        const centre = db.centres.find((c) => c.id === offering.centreId);

        if (patch.venueName !== undefined) {
          offering.venueName = patch.venueName ? String(patch.venueName).trim() : null;
          if (centre && offering.venueName) centre.venueName = offering.venueName;
        }
        if (patch.venueAddress !== undefined) {
          offering.venueAddress = patch.venueAddress ? String(patch.venueAddress).trim() : null;
          if (centre && offering.venueAddress) centre.venueAddress = offering.venueAddress;
        }
        if (patch.seatCapacity !== undefined) {
          offering.seatCapacity = patch.seatCapacity === null || patch.seatCapacity === '' ? null : Number(patch.seatCapacity);
        }
        if (patch.trainingStartTime !== undefined) {
          offering.trainingStartTime = patch.trainingStartTime ? String(patch.trainingStartTime).trim() : null;
        }
        if (patch.trainingEndTime !== undefined) {
          offering.trainingEndTime = patch.trainingEndTime ? String(patch.trainingEndTime).trim() : null;
        }
        if (patch.breakArrangements !== undefined) {
          offering.breakArrangements = patch.breakArrangements ? String(patch.breakArrangements).trim() : null;
        }
        if (patch.examReportingTime !== undefined) {
          offering.examReportingTime = patch.examReportingTime ? String(patch.examReportingTime).trim() : null;
        }
        if (patch.examAppointmentNotes !== undefined) {
          offering.examAppointmentNotes = patch.examAppointmentNotes ? String(patch.examAppointmentNotes).trim() : null;
        }
        if (patch.trainingFeePence !== undefined) {
          offering.trainingFeePence =
            patch.trainingFeePence === null || patch.trainingFeePence === '' ? null : Number(patch.trainingFeePence);
        }
        if (patch.examFeePence !== undefined) {
          offering.examFeePence =
            patch.examFeePence === null || patch.examFeePence === '' ? null : Number(patch.examFeePence);
        }
        if (patch.taxTreatment !== undefined) {
          offering.taxTreatment = patch.taxTreatment ? String(patch.taxTreatment).trim() : null;
        }
        if (patch.writtenConfirmationReceived !== undefined) {
          offering.writtenConfirmationReceived = Boolean(patch.writtenConfirmationReceived);
        }
        if (patch.courseStartDate && /^\d{4}-\d{2}-\d{2}$/.test(String(patch.courseStartDate))) {
          offering.courseStartDate = String(patch.courseStartDate);
        }
        if (patch.courseEndDate && /^\d{4}-\d{2}-\d{2}$/.test(String(patch.courseEndDate))) {
          offering.courseEndDate = String(patch.courseEndDate);
        }
        if (patch.examDate && /^\d{4}-\d{2}-\d{2}$/.test(String(patch.examDate))) {
          offering.examDate = String(patch.examDate);
        }
        if (offering.courseEndDate < offering.courseStartDate || offering.examDate < offering.courseStartDate) {
          throw {
            status: 422,
            message: 'Course end date and exam date cannot be earlier than the course start date.',
          };
        }
        if (patch.classTimes !== undefined) {
          if (!Array.isArray(patch.classTimes)) {
            throw { status: 422, message: 'classTimes must be an array of time labels.' };
          }
          const cleaned: string[] = Array.from(
            new Set<string>(
              (patch.classTimes as unknown[])
                .map((t: unknown) => String(t).trim())
                .filter((t: string) => t.length > 0),
            ),
          );
          if (cleaned.length === 0) {
            throw { status: 422, message: 'At least one Class Time must be assigned to the session.' };
          }
          offering.classTimes = cleaned;
        }

        // Update eligibility rule confirmation if supplied
        if (patch.confirmEligibilityRule === true && offering.eligibilityRuleId) {
          const rule = db.eligibilityRules.find((r) => r.id === offering.eligibilityRuleId);
          if (rule) {
            rule.confirmedByOwner = true;
            rule.owner = String(patch.eligibilityOwner || req.staff!.name);
            rule.effectiveDate = String(patch.eligibilityEffectiveDate || new Date().toISOString().slice(0, 10));
            rule.version = String(patch.eligibilityVersion || '2027.1-Confirmed');
          }
        }

        // Sync or rebuild meeting dates/times
        const product = db.products.find((p) => p.id === offering.productId);
        if (patch.courseStartDate || patch.courseEndDate || patch.examDate) {
          db.sessionMeetings = db.sessionMeetings.filter((m) => m.sessionOfferingId !== offering.id);
          db.sessionMeetings.push(
            ...createMeetingsForSession(
              offering.id,
              offering.courseStartDate,
              offering.courseEndDate,
              offering.examDate,
              product?.type ?? 'course_exam',
              offering.trainingStartTime,
              offering.trainingEndTime,
              offering.examReportingTime,
            ),
          );
        } else {
          const meetings = db.sessionMeetings.filter((m) => m.sessionOfferingId === offering.id);
          for (const m of meetings) {
            if (m.meetingType === 'training') {
              m.startTime = offering.trainingStartTime;
              m.endTime = offering.trainingEndTime;
            } else {
              m.startTime = offering.examReportingTime;
            }
          }
        }

        // Enforce Publication Gate if transitioning to 'open'
        if (patch.status === 'open') {
          const missing = checkPublicationGate(db, offering);
          if (missing.length > 0) {
            throw {
              status: 422,
              message: `Publication Gate blocked opening session. Missing: ${missing.join('; ')}.`,
              missing,
            };
          }
          offering.status = 'open';
          const intake = db.intakes.find((i) => i.id === offering.intakeId);
          if (intake) intake.datesConfirmed = true;
        } else if (patch.status && ['proposed', 'closed', 'full'].includes(patch.status)) {
          offering.status = patch.status;
        }

        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: req.staff!.role,
          actorLabel: req.staff!.name,
          action: 'SESSION_OFFERING_UPDATED',
          bookingReference: null,
          summary: `Updated ${offering.code} (${offering.status}) · Class times: ${(offering.classTimes || DEFAULT_CLASS_TIMES).join(', ')}.`,
          createdAt: new Date().toISOString(),
        });
        saveDatabase(db);
        return offering;
      });

      res.json({ sessionOffering: updated });
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string; missing?: string[] };
      res.status(custom.status ?? 500).json({
        error: custom.message ?? 'Could not update session.',
        missing: custom.missing,
      });
    }
  });

  app.delete('/api/v1/admin/sessions/:id', requireStaff, async (req: StaffRequest, res) => {
    const sessionId = req.params.id;
    try {
      await withStoreLock(async () => {
        const db = loadDatabase();
        const idx = db.sessionOfferings.findIndex((s) => s.id === sessionId);
        if (idx === -1) throw { status: 404, message: 'Session offering not found.' };
        const offering = db.sessionOfferings[idx];
        const hasBookings = db.bookings.some((b) => b.sessionOfferingId === sessionId);
        if (hasBookings) {
          throw {
            status: 409,
            message: 'This session already has candidate applications. Close it instead of deleting.',
          };
        }
        db.sessionOfferings.splice(idx, 1);
        db.sessionMeetings = db.sessionMeetings.filter((m) => m.sessionOfferingId !== sessionId);
        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: req.staff!.role,
          actorLabel: req.staff!.name,
          action: 'SESSION_OFFERING_DELETED',
          bookingReference: null,
          summary: `Removed unused session ${offering.code}.`,
          createdAt: new Date().toISOString(),
        });
        saveDatabase(db);
      });
      res.json({ deleted: true });
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Could not delete session.' });
    }
  });

  app.patch('/api/v1/admin/intakes/:id', requireStaff, async (req: StaffRequest, res) => {
    const intakeId = req.params.id;
    const { proposedCourseStartDate, proposedCourseEndDate, proposedExamDate, datesConfirmed } = req.body ?? {};
    const updated = await withStoreLock(async () => {
      const db = loadDatabase();
      const intake = db.intakes.find((i) => i.id === intakeId);
      if (!intake) return null;
      intake.proposedCourseStartDate = proposedCourseStartDate || null;
      intake.proposedCourseEndDate = proposedCourseEndDate || null;
      intake.proposedExamDate = proposedExamDate || null;
      intake.datesConfirmed = Boolean(datesConfirmed);

      db.auditLogs.unshift({
        id: `aud_${crypto.randomBytes(6).toString('hex')}`,
        actorRole: req.staff!.role,
        actorLabel: req.staff!.name,
        action: 'INTAKE_UPDATED',
        bookingReference: null,
        summary: `Updated ${intake.label} dates.`,
        createdAt: new Date().toISOString(),
      });
      saveDatabase(db);
      return intake;
    });

    if (!updated) {
      res.status(404).json({ error: 'Intake not found.' });
      return;
    }
    res.json({ intake: updated });
  });

  // ---------------- CATALOGUE, CENTRES, VOUCHERS, ADDONS & RULES ----------------

  app.patch('/api/v1/admin/centres/:id', requireStaff, async (req: StaffRequest, res) => {
    const centreId = req.params.id;
    const { venueName, venueAddress, postcode, active } = req.body ?? {};
    const updated = await withStoreLock(async () => {
      const db = loadDatabase();
      const centre = db.centres.find((c) => c.id === centreId);
      if (!centre) return null;

      if (venueName !== undefined) centre.venueName = venueName ? String(venueName).trim() : null;
      if (venueAddress !== undefined) centre.venueAddress = venueAddress ? String(venueAddress).trim() : null;
      if (postcode !== undefined) centre.postcode = postcode ? String(postcode).trim().toUpperCase() : null;
      if (active !== undefined) centre.active = Boolean(active);

      db.auditLogs.unshift({
        id: `aud_${crypto.randomBytes(6).toString('hex')}`,
        actorRole: req.staff!.role,
        actorLabel: req.staff!.name,
        action: 'CENTRE_UPDATED',
        bookingReference: null,
        summary: `Updated ${centre.name} venue and availability settings.`,
        createdAt: new Date().toISOString(),
      });
      saveDatabase(db);
      return centre;
    });

    if (!updated) {
      res.status(404).json({ error: 'Centre not found.' });
      return;
    }
    res.json({ centre: updated });
  });

  app.patch('/api/v1/admin/products/:id', requireStaff, async (req: StaffRequest, res) => {
    const productId = req.params.id;
    const { name, description, guidedLearningHours, qualificationNote, active } = req.body ?? {};
    const updated = await withStoreLock(async () => {
      const db = loadDatabase();
      const product = db.products.find((p) => p.id === productId);
      if (!product) return null;

      if (name !== undefined && String(name).trim()) product.name = String(name).trim();
      if (description !== undefined) product.description = String(description).trim();
      if (guidedLearningHours !== undefined) {
        product.guidedLearningHours =
          guidedLearningHours === null || guidedLearningHours === ''
            ? null
            : Number(guidedLearningHours);
      }
      if (qualificationNote !== undefined) product.qualificationNote = String(qualificationNote).trim();
      if (active !== undefined) product.active = Boolean(active);

      db.auditLogs.unshift({
        id: `aud_${crypto.randomBytes(6).toString('hex')}`,
        actorRole: req.staff!.role,
        actorLabel: req.staff!.name,
        action: 'PRODUCT_UPDATED',
        bookingReference: null,
        summary: `Updated programme ${product.name} (${product.active ? 'Active' : 'Inactive'}).`,
        createdAt: new Date().toISOString(),
      });
      saveDatabase(db);
      return product;
    });

    if (!updated) {
      res.status(404).json({ error: 'Programme not found.' });
      return;
    }
    res.json({ product: updated });
  });

  app.post('/api/v1/admin/vouchers', requireStaff, async (req: StaffRequest, res) => {
    const { code, description, discountType, discountValue, appliesToProductIds, minTotalPence, maxRedemptions, expiresAt } =
      req.body ?? {};
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode || !description || !Number.isFinite(Number(discountValue)) || Number(discountValue) <= 0) {
      res.status(422).json({ error: 'Voucher code, description, and positive discount value are required.' });
      return;
    }

    try {
      const created = await withStoreLock(async () => {
        const db = loadDatabase();
        if (db.vouchers.some((v) => v.code.toUpperCase() === cleanCode)) {
          throw { status: 409, message: `Voucher ${cleanCode} already exists.` };
        }
        const voucher = {
          id: `vch_${crypto.randomBytes(4).toString('hex')}`,
          code: cleanCode,
          description: String(description).trim(),
          discountType: discountType === 'fixed_pence' ? ('fixed_pence' as const) : ('percent' as const),
          discountValue: Math.round(Number(discountValue)),
          appliesToProductIds:
            Array.isArray(appliesToProductIds) && appliesToProductIds.length > 0
              ? appliesToProductIds.map(String)
              : db.products.map((p) => p.id),
          minTotalPence: Number(minTotalPence) || 0,
          maxRedemptions: Math.max(1, Number(maxRedemptions) || 50),
          redemptionsUsed: 0,
          expiresAt: expiresAt ? String(expiresAt) : '2027-12-31',
          active: true,
        };
        db.vouchers.push(voucher);
        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: req.staff!.role,
          actorLabel: req.staff!.name,
          action: 'VOUCHER_CREATED',
          bookingReference: null,
          summary: `Created voucher ${voucher.code}.`,
          createdAt: new Date().toISOString(),
        });
        saveDatabase(db);
        return voucher;
      });
      res.status(201).json({ voucher: created });
    } catch (err: unknown) {
      const custom = err as { status?: number; message?: string };
      res.status(custom.status ?? 500).json({ error: custom.message ?? 'Could not create voucher.' });
    }
  });

  app.patch('/api/v1/admin/vouchers/:id', requireStaff, async (req: StaffRequest, res) => {
    const voucherId = req.params.id;
    const { active, maxRedemptions, expiresAt } = req.body ?? {};
    const updated = await withStoreLock(async () => {
      const db = loadDatabase();
      const voucher = db.vouchers.find((v) => v.id === voucherId);
      if (!voucher) return null;

      if (active !== undefined) voucher.active = Boolean(active);
      if (maxRedemptions !== undefined) voucher.maxRedemptions = Math.max(1, Number(maxRedemptions));
      if (expiresAt !== undefined) voucher.expiresAt = String(expiresAt);

      db.auditLogs.unshift({
        id: `aud_${crypto.randomBytes(6).toString('hex')}`,
        actorRole: req.staff!.role,
        actorLabel: req.staff!.name,
        action: 'VOUCHER_UPDATED',
        bookingReference: null,
        summary: `Updated voucher ${voucher.code} (${voucher.active ? 'Active' : 'Paused'}).`,
        createdAt: new Date().toISOString(),
      });
      saveDatabase(db);
      return voucher;
    });

    if (!updated) {
      res.status(404).json({ error: 'Voucher not found.' });
      return;
    }
    res.json({ voucher: updated });
  });

  app.patch('/api/v1/admin/addons/:id', requireStaff, async (req: StaffRequest, res) => {
    const addonId = req.params.id;
    const { pricePence, active, commerciallyConfirmed, description } = req.body ?? {};
    const updated = await withStoreLock(async () => {
      const db = loadDatabase();
      const addon = db.addons.find((a) => a.id === addonId);
      if (!addon) return null;

      if (pricePence !== undefined) {
        addon.pricePence = pricePence === null || pricePence === '' ? null : Number(pricePence);
      }
      if (active !== undefined) addon.active = Boolean(active);
      if (commerciallyConfirmed !== undefined) addon.commerciallyConfirmed = Boolean(commerciallyConfirmed);
      if (description !== undefined) addon.description = String(description).trim();

      db.auditLogs.unshift({
        id: `aud_${crypto.randomBytes(6).toString('hex')}`,
        actorRole: req.staff!.role,
        actorLabel: req.staff!.name,
        action: 'ADDON_UPDATED',
        bookingReference: null,
        summary: `Updated add-on ${addon.name} (${addon.active ? 'Active' : 'Inactive'}).`,
        createdAt: new Date().toISOString(),
      });
      saveDatabase(db);
      return addon;
    });

    if (!updated) {
      res.status(404).json({ error: 'Add-on not found.' });
      return;
    }
    res.json({ addon: updated });
  });

  app.patch('/api/v1/admin/eligibility-rules/:id', requireStaff, async (req: StaffRequest, res) => {
    const ruleId = req.params.id;
    const { version, effectiveDate, owner, confirmedByOwner, clauses } = req.body ?? {};
    const updated = await withStoreLock(async () => {
      const db = loadDatabase();
      const rule = db.eligibilityRules.find((r) => r.id === ruleId);
      if (!rule) return null;

      if (version !== undefined) rule.version = String(version).trim();
      if (effectiveDate !== undefined) rule.effectiveDate = effectiveDate ? String(effectiveDate) : null;
      if (owner !== undefined) rule.owner = owner ? String(owner).trim() : null;
      if (confirmedByOwner !== undefined) {
        rule.confirmedByOwner = Boolean(confirmedByOwner);
        if (rule.confirmedByOwner && !rule.owner) rule.owner = req.staff!.name;
        if (rule.confirmedByOwner && !rule.effectiveDate) {
          rule.effectiveDate = new Date().toISOString().slice(0, 10);
        }
      }
      if (Array.isArray(clauses)) {
        rule.clauses = clauses.map((c: unknown) => String(c).trim()).filter(Boolean);
      }

      db.auditLogs.unshift({
        id: `aud_${crypto.randomBytes(6).toString('hex')}`,
        actorRole: req.staff!.role,
        actorLabel: req.staff!.name,
        action: 'ELIGIBILITY_RULE_UPDATED',
        bookingReference: null,
        summary: `Updated eligibility rule ${rule.title} (${rule.confirmedByOwner ? 'Owner Confirmed' : 'Draft'}).`,
        createdAt: new Date().toISOString(),
      });
      saveDatabase(db);
      return rule;
    });

    if (!updated) {
      res.status(404).json({ error: 'Eligibility rule not found.' });
      return;
    }
    res.json({ eligibilityRule: updated });
  });

  app.get('/api/v1/admin/reports/bookings', requireStaff, (_req, res) => {
    const db = loadDatabase();
    const format = String(_req.query.format || 'json');
    if (format === 'csv') {
      const headers = [
        'Reference',
        'Status',
        'Candidate Name',
        'Email',
        'Programme',
        'Centre Session',
        'Class Time',
        'University / Employer / Body',
        'Intended Course / Route',
        'ID Document Type',
        'Quoted GBP',
        'Received GBP',
        'Submitted At',
      ];
      const rows = db.bookings.map((b) => {
        const s = db.sessionOfferings.find((x) => x.id === b.sessionOfferingId);
        const p = db.products.find((x) => x.id === b.productId);
        const cols = [
          b.reference,
          b.status,
          b.candidate.fullNameOnId,
          b.candidate.email,
          p?.name ?? b.productId,
          s?.code ?? b.sessionOfferingId,
          b.selectedClassTime || DEFAULT_CLASS_TIMES[0],
          b.academic.universityOrCollege,
          b.academic.intendedFoundationCourse,
          b.academic.idDocumentType,
          b.quotedTotalPence !== null ? (b.quotedTotalPence / 100).toFixed(2) : 'Pending',
          (b.amountReceivedPence / 100).toFixed(2),
          b.createdAt,
        ];
        return cols.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="alhayat-bookings-report.csv"');
      res.send([headers.join(','), ...rows].join('\n'));
      return;
    }

    res.json({ bookings: db.bookings.map(sanitizeBookingForPublic) });
  });

  // ---------------- VITE / STATIC SERVING ----------------

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Al-Hayat portal server listening on http://0.0.0.0:${port}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
