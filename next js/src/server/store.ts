import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  Addon,
  ApplicationType,
  AuditLogEntry,
  BookingApplication,
  BookingItem,
  BookingStatus,
  Centre,
  DEFAULT_CLASS_TIMES,
  EligibilityRule,
  ExamLevel,
  Intake,
  PaymentRecord,
  Product,
  PublicSessionView,
  SeatHold,
  SessionMeeting,
  SessionOffering,
  StaffSession,
  Voucher,
} from '../shared/types.ts';

export interface PortalDatabase {
  seedVersion: number;
  centres: Centre[];
  examLevels: ExamLevel[];
  applicationTypes: ApplicationType[];
  products: Product[];
  intakes: Intake[];
  sessionOfferings: SessionOffering[];
  sessionMeetings: SessionMeeting[];
  eligibilityRules: EligibilityRule[];
  addons: Addon[];
  vouchers: Voucher[];
  bookings: BookingApplication[];
  seatHolds: SeatHold[];
  payments: PaymentRecord[];
  webhookEventIds: string[];
  auditLogs: AuditLogEntry[];
}

const CURRENT_SEED_VERSION = 4;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'alhayat-portal.json');
const SECRET_FILE = path.join(DATA_DIR, '.support-key');

let writeLock: Promise<void> = Promise.resolve();

export function withStoreLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeLock.then(fn, fn);
  writeLock = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function getSupportEncryptionKey(): Buffer {
  const envKey = process.env.SUPPORT_ENCRYPTION_KEY;
  if (envKey && envKey.length >= 32) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(SECRET_FILE)) {
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_FILE, generated, { mode: 0o600 });
  }
  const raw = fs.readFileSync(SECRET_FILE, 'utf8').trim();
  return crypto.createHash('sha256').update(raw).digest();
}

export function encryptSupportText(plainText: string): string {
  const key = getSupportEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSupportText(payload: string | null): string | null {
  if (!payload) return null;
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, encHex] = parts;
  const key = getSupportEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function generateBookingReference(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += alphabet[bytes[i] % alphabet.length];
    part2 += alphabet[bytes[i + 4] % alphabet.length];
  }
  return `AH-${part1}-${part2}`;
}

export function createMeetingsForSession(
  offeringId: string,
  courseStartDate: string,
  courseEndDate: string,
  examDate: string,
  productType: Product['type'],
  trainingStartTime: string | null = null,
  trainingEndTime: string | null = null,
  examReportingTime: string | null = null,
): SessionMeeting[] {
  const meetings: SessionMeeting[] = [];
  if (productType === 'exam') {
    meetings.push({
      id: `${offeringId}_m1`,
      sessionOfferingId: offeringId,
      meetingType: 'exam',
      dayNumber: 1,
      dayLabel: 'Scheduled Examination Session',
      meetingDate: examDate,
      startTime: examReportingTime,
      endTime: null,
      guidedLearningHours: null,
      notes: 'Institute-provided examination date (reporting time confirmed in writing)',
    });
    return meetings;
  }

  const startD = new Date(`${courseStartDate}T12:00:00Z`);
  const endD = new Date(`${courseEndDate}T12:00:00Z`);
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const totalDays = Math.max(
    1,
    Math.min(5, Math.round((endD.getTime() - startD.getTime()) / 86400000) + 1),
  );

  for (let d = 0; d < totalDays; d++) {
    const cur = new Date(startD.getTime() + d * 86400000);
    const iso = cur.toISOString().slice(0, 10);
    const dayName = dayNames[cur.getUTCDay()];
    meetings.push({
      id: `${offeringId}_m${d + 1}`,
      sessionOfferingId: offeringId,
      meetingType: 'training',
      dayNumber: d + 1,
      dayLabel: `${dayName} — Preparation Day ${d + 1}`,
      meetingDate: iso,
      startTime: trainingStartTime,
      endTime: trainingEndTime,
      guidedLearningHours: 5,
      notes: '5 guided learning hours (daily times confirmed in writing)',
    });
  }

  meetings.push({
    id: `${offeringId}_m${totalDays + 1}`,
    sessionOfferingId: offeringId,
    meetingType: 'exam',
    dayNumber: totalDays + 1,
    dayLabel: 'Examination Day',
    meetingDate: examDate,
    startTime: examReportingTime,
    endTime: null,
    guidedLearningHours: null,
    notes: 'Examination appointment details issued after admissions review',
  });

  return meetings;
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function buildSeedDatabase(): PortalDatabase {
  const centres: Centre[] = [
    {
      id: 'ctr_blackburn',
      code: 'BLA',
      name: 'Blackburn Centre',
      city: 'Blackburn',
      venueName: null,
      venueAddress: null,
      postcode: null,
      active: true,
    },
    {
      id: 'ctr_manchester',
      code: 'MAN',
      name: 'Manchester Centre',
      city: 'Manchester',
      venueName: null,
      venueAddress: null,
      postcode: null,
      active: true,
    },
    {
      id: 'ctr_bradford',
      code: 'BRA',
      name: 'Bradford Centre',
      city: 'Bradford',
      venueName: null,
      venueAddress: null,
      postcode: null,
      active: true,
    },
    {
      id: 'ctr_sunderland',
      code: 'SUN',
      name: 'Sunderland Centre',
      city: 'Sunderland',
      venueName: null,
      venueAddress: null,
      postcode: null,
      active: true,
    },
  ];

  const examLevels: ExamLevel[] = [
    {
      id: 'lvl_b1_l3',
      code: 'B1(L3)',
      name: 'B1 (L3)',
      description: 'B1 Level 3 English qualification & preparation.',
    },
    {
      id: 'lvl_b1_ise',
      code: 'B1(ISE)',
      name: 'B1 (ISE)',
      description: 'Trinity Integrated Skills in English (ISE I — CEFR B1).',
    },
    {
      id: 'lvl_b2_ise',
      code: 'B2(ISE)',
      name: 'B2 (ISE)',
      description: 'Trinity Integrated Skills in English (ISE II — CEFR B2).',
    },
    {
      id: 'lvl_lituk',
      code: 'Life in the UK',
      name: 'Life in the UK',
      description: 'Life in the UK citizenship & settlement preparation and test.',
    },
    {
      id: 'lvl_fs_eng_l2',
      code: 'FS English L2',
      name: 'Functional Skills English Level 2',
      description: 'Ofqual-regulated Level 2 Functional Skills English for university entry and employment.',
    },
  ];

  const applicationTypes: ApplicationType[] = [
    {
      id: 'app_uk_foundation',
      code: 'UK_FOUNDATION',
      name: 'UK Home / Foundation Entry',
      description: 'University or college foundation-course entry requirement.',
    },
    {
      id: 'app_work_employment',
      code: 'WORK_EMPLOYMENT',
      name: 'Work & Career Progression',
      description: 'Employment, apprenticeship, or workplace Level 2 English requirement.',
    },
    {
      id: 'app_visa_selt',
      code: 'VISA_SELT',
      name: 'Visa, Settlement & ILR',
      description: 'UKVI visa extension, settlement, or indefinite leave to remain.',
    },
    {
      id: 'app_citizenship',
      code: 'CITIZENSHIP',
      name: 'British Citizenship',
      description: 'Citizenship and naturalisation test pathway.',
    },
  ];

  // The 5 active exams & courses
  const products: Product[] = [
    {
      id: 'prod_b1_l3',
      code: 'B1(L3)',
      name: 'B1(L3)',
      type: 'course_exam',
      description: 'B1 Level 3 structured classroom preparation and examination.',
      guidedLearningHours: 20,
      examLevelIds: ['lvl_b1_l3'],
      applicationTypeIds: ['app_visa_selt', 'app_citizenship', 'app_uk_foundation'],
      active: true,
      requiresManualReview: true,
      qualificationNote: 'Available on institute-scheduled centre dates only.',
    },
    {
      id: 'prod_b1_ise',
      code: 'B1(ISE)',
      name: 'B1(ISE)',
      type: 'course_exam',
      description: 'Trinity B1 (ISE I) preparation course and examination booking.',
      guidedLearningHours: 20,
      examLevelIds: ['lvl_b1_ise'],
      applicationTypeIds: ['app_visa_selt', 'app_citizenship', 'app_uk_foundation'],
      active: true,
      requiresManualReview: true,
      qualificationNote: 'Available on institute-scheduled centre dates only.',
    },
    {
      id: 'prod_b2_ise',
      code: 'B2(ISE)',
      name: 'B2(ISE)',
      type: 'course_exam',
      description: 'Trinity B2 (ISE II) intensive preparation (20 GLH) and Friday examination.',
      guidedLearningHours: 20,
      examLevelIds: ['lvl_b2_ise'],
      applicationTypeIds: ['app_uk_foundation', 'app_visa_selt'],
      active: true,
      requiresManualReview: true,
      qualificationNote: 'Training and examination fees confirmed separately in writing.',
    },
    {
      id: 'prod_life_uk',
      code: 'Life in the UK',
      name: 'Life in the UK',
      type: 'course_exam',
      description: 'Life in the UK test preparation and scheduled examination sitting.',
      guidedLearningHours: 20,
      examLevelIds: ['lvl_lituk'],
      applicationTypeIds: ['app_citizenship', 'app_visa_selt'],
      active: true,
      requiresManualReview: true,
      qualificationNote: 'Available on institute-scheduled centre dates only.',
    },
    {
      id: 'prod_fs_eng_l2',
      code: 'FS-ENG-L2',
      name: 'Functional Skills English Level 2',
      type: 'course_exam',
      description: 'One-week Functional Skills English Level 2 class and assessment for university entry and work.',
      guidedLearningHours: 20,
      examLevelIds: ['lvl_fs_eng_l2'],
      applicationTypeIds: ['app_uk_foundation', 'app_work_employment'],
      active: true,
      requiresManualReview: true,
      qualificationNote: 'One-week intensive class (University & Work) on institute-scheduled centre dates.',
    },
  ];

  // Exact institute-provided dates:
  // Blackburn: Jan 25, Manchester: Feb 01, Bradford: Feb 08, Sunderland: Feb 15
  const centreSchedules: Record<string, { start: string; end: string; exam: string }> = {
    ctr_blackburn: {
      start: '2027-01-25',
      end: addDaysIso('2027-01-25', 3),
      exam: addDaysIso('2027-01-25', 4),
    },
    ctr_manchester: {
      start: '2027-02-01',
      end: addDaysIso('2027-02-01', 3),
      exam: addDaysIso('2027-02-01', 4),
    },
    ctr_bradford: {
      start: '2027-02-08',
      end: addDaysIso('2027-02-08', 3),
      exam: addDaysIso('2027-02-08', 4),
    },
    ctr_sunderland: {
      start: '2027-02-15',
      end: addDaysIso('2027-02-15', 3),
      exam: addDaysIso('2027-02-15', 4),
    },
  };

  const intakes: Intake[] = [];
  const sessionOfferings: SessionOffering[] = [];
  const sessionMeetings: SessionMeeting[] = [];

  for (const centre of centres) {
    const sched = centreSchedules[centre.id];
    for (const num of [1, 2, 3, 4] as const) {
      const intakeId = `int_${centre.code.toLowerCase()}_2027_${num}`;
      intakes.push({
        id: intakeId,
        centreId: centre.id,
        year: 2027,
        intakeNumber: num,
        label: `2027 Intake ${num}`,
        proposedCourseStartDate: num === 1 ? sched.start : null,
        proposedCourseEndDate: num === 1 ? sched.end : null,
        proposedExamDate: num === 1 ? sched.exam : null,
        datesConfirmed: false,
      });
    }

    // Create institute-available sessions on the centre's active date for each of the 5 programmes
    const intake1Id = `int_${centre.code.toLowerCase()}_2027_1`;
    for (const product of products) {
      const shortProd = product.id.replace('prod_', '').toUpperCase();
      const offeringId = `off_${centre.code.toLowerCase()}_${product.id}_2027_01`;
      sessionOfferings.push({
        id: offeringId,
        code: `${shortProd}-${centre.code}-${sched.start.slice(5).replace('-', '')}`,
        productId: product.id,
        centreId: centre.id,
        intakeId: intake1Id,
        timezone: 'Europe/London',
        courseStartDate: sched.start,
        courseEndDate: sched.end,
        examDate: sched.exam,
        guidedLearningHours: 20,
        trainingDaysSummary: 'Monday–Thursday preparation + Friday examination',
        trainingStartTime: null,
        trainingEndTime: null,
        breakArrangements: null,
        examReportingTime: null,
        examAppointmentNotes: null,
        venueName: null,
        venueAddress: null,
        seatCapacity: null,
        seatsHeld: 0,
        seatsConfirmed: 0,
        trainingFeePence: null,
        examFeePence: null,
        taxTreatment: null,
        currency: 'GBP',
        eligibilityRuleId: 'rule_alhayat_2027_v1',
        writtenConfirmationReceived: false,
        status: 'proposed',
        bookingPolicy: 'manual_review_then_hold',
        classTimes: [...DEFAULT_CLASS_TIMES],
      });

      sessionMeetings.push(
        ...createMeetingsForSession(
          offeringId,
          sched.start,
          sched.end,
          sched.exam,
          product.type,
        ),
      );
    }
  }

  const eligibilityRules: EligibilityRule[] = [
    {
      id: 'rule_alhayat_2027_v1',
      version: 'Phase-1-Draft (Pending Owner Confirmation)',
      effectiveDate: null,
      owner: null,
      productId: 'prod_b2_ise',
      applicationTypeId: null,
      title: 'Al-Hayat Course & Examination Application Requirements',
      clauses: [
        'I confirm that I have checked that the selected qualification (B1(L3), B1(ISE), B2(ISE), Life in the UK, or Functional Skills English Level 2) meets my university, employer, visa, or citizenship requirement.',
        'I understand that this submission is an application for an institute-scheduled date; fees, venue address, and daily reporting times are confirmed separately in writing prior to payment.',
        'I understand that my place is confirmed only after admissions verification and payment confirmation.',
        'I confirm that all personal details match my valid physical photo ID, which I will present on examination day.',
      ],
      confirmedByOwner: false,
    },
    {
      id: 'rule_fs_eng_l2_2027_v1',
      version: 'Phase-1-Draft (Pending Owner Confirmation)',
      effectiveDate: null,
      owner: null,
      productId: 'prod_fs_eng_l2',
      applicationTypeId: null,
      title: 'Functional Skills English Level 2 (University & Work) Eligibility',
      clauses: [
        'I confirm that Functional Skills English Level 2 is accepted by my target university, apprenticeship provider, or employer.',
        'I can attend the one-week classroom preparation schedule at my selected class time (9:00 am or 11:00 am) and complete the final assessment.',
        'I understand that my place is confirmed only after admissions verification and payment confirmation.',
        'I confirm that all personal details match my valid physical photo ID, which I will present on assessment day.',
      ],
      confirmedByOwner: false,
    },
  ];

  const addons: Addon[] = [
    {
      id: 'addon_study_pack',
      code: 'STUDY-PACK',
      name: 'Study Pack',
      description: 'Printed preparation workbook and practice materials.',
      pricePence: null,
      currency: 'GBP',
      active: false,
      commerciallyConfirmed: false,
    },
    {
      id: 'addon_exam_protect',
      code: 'EXAM-PROTECT',
      name: 'Exam Protect',
      description: 'Optional rescheduling cover subject to commercial terms.',
      pricePence: null,
      currency: 'GBP',
      active: false,
      commerciallyConfirmed: false,
    },
  ];

  const vouchers: Voucher[] = [
    {
      id: 'vch_foundation10',
      code: 'FOUNDATION10',
      description: '10% tuition fee reduction for eligible applicants.',
      discountType: 'percent',
      discountValue: 10,
      appliesToProductIds: ['prod_b1_l3', 'prod_b1_ise', 'prod_b2_ise', 'prod_life_uk', 'prod_fs_eng_l2'],
      minTotalPence: 5000,
      maxRedemptions: 100,
      redemptionsUsed: 0,
      expiresAt: '2027-12-31',
      active: true,
    },
  ];

  const sampleOfferingId = 'off_bla_prod_b2_ise_2027_01';
  const sampleOffering = sessionOfferings.find((s) => s.id === sampleOfferingId)!;
  const sampleFees = getEffectiveSessionFees(sampleOffering);
  const sampleQuote = buildQuotedItems(
    sampleFees.trainingFeePence,
    sampleFees.examFeePence,
    sampleFees.taxTreatment,
    null,
  );

  const sampleBooking: BookingApplication = {
    id: 'bkg_sample_1',
    reference: 'AH-8492-K3P1',
    productId: 'prod_b2_ise',
    sessionOfferingId: sampleOfferingId,
    applicationTypeId: 'app_uk_foundation',
    examLevelId: 'lvl_b2_ise',
    selectedClassTime: '9:00 am',
    status: 'payment_received',
    candidate: {
      fullNameOnId: 'Amina Tariq Al-Mansoor',
      dateOfBirth: '2006-05-14',
      mobile: '+44 7700 900412',
      email: 'amina.almansoor@example.co.uk',
      addressLine1: '18 Randal Street',
      addressLine2: '',
      city: 'Blackburn',
      postcode: 'BB1 7LG',
      emergencyContactName: 'Tariq Al-Mansoor',
      emergencyContactRelationship: 'Father',
      emergencyContactPhone: '+44 7700 900198',
    },
    academic: {
      universityOrCollege: 'University of Central Lancashire',
      intendedFoundationCourse: 'BSc (Hons) Business Management with Foundation Year',
      intendedUniversityStartDate: '2027-09-14',
      englishRequirementFromOffer: 'CEFR B2 (Trinity ISE II)',
      exactTrinityQualificationFormat: 'B2(ISE) — Confirmed with Admissions',
      checkedQualificationAcceptance: true,
      offerRequirementProvided: true,
      idDocumentType: 'UK Passport',
      idDocumentExpiryDate: '2031-08-22',
      currentEnglishLevelOrResult: 'B1+ / Internal diagnostic 62%',
      initialAssessmentDate: '2026-12-08',
      initialAssessmentOutcome: 'Recommended for 20-hour B2(ISE) intensive preparation',
    },
    support: {
      requestsAdjustment: true,
      hasAdjustmentNotes: true,
      adjustmentSummaryRedacted:
        'Adjustment request recorded (encrypted — authorised staff decryption required)',
      adjustmentNarrativeEncrypted: encryptSupportText(
        'Candidate requested quiet seating arrangement and 25% additional reading time due to visual processing fatigue.',
      ),
      providerApprovalAcknowledged: true,
    },
    declaration: {
      termsAccepted: true,
      termsVersion: 'Phase-1-Terms-Draft',
      privacyNoticeAccepted: true,
      privacyNoticeVersion: 'Phase-1-Privacy-Draft',
      learnerDeclarationAccepted: true,
      typedSignatureName: 'Amina Tariq Al-Mansoor',
      signedAt: '2026-12-14T08:00:00.000Z',
    },
    eligibilityAcceptance: {
      ruleId: 'rule_alhayat_2027_v1',
      ruleVersion: 'Phase-1-Draft (Pending Owner Confirmation)',
      acceptedClauses: eligibilityRules[0].clauses,
      acceptedAt: '2026-12-14T08:00:00.000Z',
    },
    officeChecks: {
      entryRequirementChecked: false,
      idTypeAndExpiryChecked: false,
      feeConfirmed: true,
      examProviderBooked: false,
      confirmedBy: null,
      confirmedAt: null,
      staffNotes: '',
    },
    items: sampleQuote.items,
    appliedVoucherCode: null,
    quotedTotalPence: sampleQuote.totalPence,
    amountReceivedPence: sampleQuote.totalPence,
    activeHoldId: null,
    createdAt: '2026-12-14T08:00:00.000Z',
    updatedAt: '2026-12-14T08:05:00.000Z',
  };

  const samplePayment: PaymentRecord = {
    id: 'pay_sample_1',
    bookingId: sampleBooking.id,
    provider: 'stripe_sandbox',
    providerReference: 'DEMO-8F29A1C4',
    amountPence: sampleQuote.totalPence,
    currency: 'GBP',
    status: 'succeeded',
    recordedAt: '2026-12-14T08:05:00.000Z',
  };

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'aud_seed_1',
      actorRole: 'system',
      actorLabel: 'Catalogue Seeder',
      action: 'SEED_INITIALIZED',
      bookingReference: null,
      summary:
        'Initialized Blackburn (Jan 25), Manchester (Feb 01), Bradford (Feb 08), and Sunderland (Feb 15) across B1(L3), B1(ISE), B2(ISE), and Life in the UK.',
      createdAt: '2026-12-14T08:00:00.000Z',
    },
    {
      id: 'aud_seed_2',
      actorRole: 'learner',
      actorLabel: 'Applicant Checkout',
      action: 'PAYMENT_RECEIVED_PENDING_APPROVAL',
      bookingReference: sampleBooking.reference,
      summary: 'Submitted B2(ISE) application for Blackburn (25 Jan 2027) and completed example payment; awaiting Exam Manager verification.',
      createdAt: '2026-12-14T08:05:00.000Z',
    },
  ];

  return {
    seedVersion: CURRENT_SEED_VERSION,
    centres,
    examLevels,
    applicationTypes,
    products,
    intakes,
    sessionOfferings,
    sessionMeetings,
    eligibilityRules,
    addons,
    vouchers,
    bookings: [sampleBooking],
    seatHolds: [],
    payments: [samplePayment],
    webhookEventIds: [],
    auditLogs,
  };
}

export function loadDatabase(): PortalDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const seeded = buildSeedDatabase();
    saveDatabase(seeded);
    return seeded;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw) as Partial<PortalDatabase>;
  if (parsed.seedVersion !== CURRENT_SEED_VERSION) {
    if (parsed.seedVersion === 3) {
      const migrated = migrateV3ToV4(parsed as PortalDatabase);
      saveDatabase(migrated);
      return migrated;
    }
    const seeded = buildSeedDatabase();
    saveDatabase(seeded);
    return seeded;
  }
  return parsed as PortalDatabase;
}

function migrateV3ToV4(existing: PortalDatabase): PortalDatabase {
  const fresh = buildSeedDatabase();

  for (const lvl of fresh.examLevels) {
    if (!existing.examLevels.some((e) => e.id === lvl.id)) {
      existing.examLevels.push(lvl);
    }
  }
  for (const at of fresh.applicationTypes) {
    if (!existing.applicationTypes.some((a) => a.id === at.id)) {
      existing.applicationTypes.push(at);
    }
  }
  for (const prod of fresh.products) {
    if (!existing.products.some((p) => p.id === prod.id)) {
      existing.products.push(prod);
    }
  }
  for (const rule of fresh.eligibilityRules) {
    if (!existing.eligibilityRules.some((r) => r.id === rule.id)) {
      existing.eligibilityRules.push(rule);
    }
  }
  for (const off of existing.sessionOfferings) {
    if (!Array.isArray(off.classTimes) || off.classTimes.length === 0) {
      off.classTimes = [...DEFAULT_CLASS_TIMES];
    }
  }
  for (const off of fresh.sessionOfferings) {
    if (!existing.sessionOfferings.some((s) => s.id === off.id)) {
      existing.sessionOfferings.push(off);
      const meetings = fresh.sessionMeetings.filter((m) => m.sessionOfferingId === off.id);
      existing.sessionMeetings.push(...meetings);
    }
  }
  for (const v of existing.vouchers) {
    if (!v.appliesToProductIds.includes('prod_fs_eng_l2')) {
      v.appliesToProductIds.push('prod_fs_eng_l2');
    }
  }
  for (const b of existing.bookings) {
    if (!b.selectedClassTime) {
      b.selectedClassTime = DEFAULT_CLASS_TIMES[0];
    }
  }
  existing.seedVersion = CURRENT_SEED_VERSION;
  existing.auditLogs.unshift({
    id: `aud_${crypto.randomBytes(6).toString('hex')}`,
    actorRole: 'system',
    actorLabel: 'Catalogue Migrator',
    action: 'CATALOGUE_UPGRADED_V4',
    bookingReference: null,
    summary:
      'Added one-week Functional Skills English Level 2 (University & Work) and default 9:00 am / 11:00 am class time slots.',
    createdAt: new Date().toISOString(),
  });
  return existing;
}

export function saveDatabase(db: PortalDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp.${process.pid}`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function reconcileExpiredHolds(db: PortalDatabase, now = new Date()): boolean {
  let changed = false;
  const nowMs = now.getTime();

  for (const hold of db.seatHolds) {
    if (hold.status === 'active' && new Date(hold.expiresAt).getTime() <= nowMs) {
      hold.status = 'expired';
      changed = true;

      const offering = db.sessionOfferings.find((s) => s.id === hold.sessionOfferingId);
      if (offering) {
        offering.seatsHeld = Math.max(0, offering.seatsHeld - hold.quantity);
        if (offering.status === 'full' && offering.seatCapacity !== null) {
          if (offering.seatsHeld + offering.seatsConfirmed < offering.seatCapacity) {
            offering.status = 'open';
          }
        }
      }

      const booking = db.bookings.find((b) => b.id === hold.bookingId);
      if (booking && booking.status === 'awaiting_payment') {
        booking.status = 'expired';
        booking.activeHoldId = null;
        booking.updatedAt = now.toISOString();
        db.auditLogs.unshift({
          id: `aud_${crypto.randomBytes(6).toString('hex')}`,
          actorRole: 'system',
          actorLabel: 'Reservation Expiry Engine',
          action: 'SEAT_HOLD_EXPIRED',
          bookingReference: booking.reference,
          summary: `15-minute seat hold expired and ${hold.quantity} seat returned to cohort inventory.`,
          createdAt: now.toISOString(),
        });
      }
    }
  }

  return changed;
}

export function toPublicSessionView(
  db: PortalDatabase,
  offering: SessionOffering,
  offsetMeta?: { offsetDays: number; basis: 'exam_date' | 'course_start_date' },
): PublicSessionView {
  const product = db.products.find((p) => p.id === offering.productId)!;
  const centre = db.centres.find((c) => c.id === offering.centreId)!;
  const intake =
    db.intakes.find((i) => i.id === offering.intakeId) ??
    db.intakes.find((i) => i.centreId === offering.centreId)!;
  const meetings = db.sessionMeetings
    .filter((m) => m.sessionOfferingId === offering.id)
    .sort((a, b) => a.dayNumber - b.dayNumber);

  const isProposed = offering.status === 'proposed';

  const capacityRemaining =
    isProposed || offering.seatCapacity === null
      ? null
      : Math.max(0, offering.seatCapacity - offering.seatsHeld - offering.seatsConfirmed);

  const trainingTimesDisplay =
    !isProposed && offering.trainingStartTime && offering.trainingEndTime
      ? `${offering.trainingStartTime}–${offering.trainingEndTime}${offering.breakArrangements ? ` (${offering.breakArrangements})` : ''}`
      : 'Daily start/finish times pending confirmation';

  const examReportingTimeDisplay =
    !isProposed && offering.examReportingTime
      ? `${offering.examReportingTime}${offering.examAppointmentNotes ? ` · ${offering.examAppointmentNotes}` : ''}`
      : 'Exam reporting time pending confirmation';

  const venueDisplay =
    !isProposed && (offering.venueName || centre.venueName)
      ? [offering.venueName || centre.venueName, offering.venueAddress || centre.venueAddress]
          .filter(Boolean)
          .join(', ')
      : `${centre.city} — Venue address confirmed prior to payment`;

  const feesConfirmed =
    !isProposed && offering.trainingFeePence !== null && offering.examFeePence !== null;

  return {
    id: offering.id,
    code: offering.code,
    product,
    centre: {
      id: centre.id,
      code: centre.code,
      name: centre.name,
      city: centre.city,
      venueName: isProposed ? null : offering.venueName || centre.venueName,
      venueAddress: isProposed ? null : offering.venueAddress || centre.venueAddress,
    },
    intake,
    timezone: offering.timezone,
    courseStartDate: offering.courseStartDate,
    courseEndDate: offering.courseEndDate,
    examDate: offering.examDate,
    guidedLearningHours: offering.guidedLearningHours,
    trainingDaysSummary: offering.trainingDaysSummary,
    trainingTimesDisplay,
    examReportingTimeDisplay,
    meetings,
    venueDisplay,
    capacityRemaining,
    seatCapacity: isProposed ? null : offering.seatCapacity,
    fees: {
      status: feesConfirmed ? 'confirmed' : 'pending_confirmation',
      trainingFeePence: feesConfirmed ? offering.trainingFeePence : null,
      examFeePence: feesConfirmed ? offering.examFeePence : null,
      totalFeePence: feesConfirmed
        ? (offering.trainingFeePence ?? 0) + (offering.examFeePence ?? 0)
        : null,
      currency: 'GBP',
      taxTreatment: feesConfirmed ? offering.taxTreatment : null,
    },
    status: offering.status,
    bookingPolicy: offering.bookingPolicy,
    classTimes:
      Array.isArray(offering.classTimes) && offering.classTimes.length > 0
        ? offering.classTimes
        : [...DEFAULT_CLASS_TIMES],
    dateMatchOffsetDays: offsetMeta?.offsetDays,
    matchedBasis: offsetMeta?.basis,
  };
}

export function checkPublicationGate(db: PortalDatabase, offering: SessionOffering): string[] {
  const missing: string[] = [];
  const centre = db.centres.find((c) => c.id === offering.centreId);
  const venueName = offering.venueName || centre?.venueName;
  const venueAddress = offering.venueAddress || centre?.venueAddress;

  if (!venueName || !venueAddress) {
    missing.push('Confirmed venue name and full address');
  }
  if (!offering.seatCapacity || offering.seatCapacity <= 0) {
    missing.push('Seat capacity (> 0)');
  }
  if (!offering.trainingStartTime || !offering.trainingEndTime) {
    missing.push('Daily training start and finish times');
  }
  if (!offering.examReportingTime) {
    missing.push('Exam reporting time');
  }
  if (offering.trainingFeePence === null || offering.trainingFeePence < 0) {
    missing.push('Confirmed training fee in GBP');
  }
  if (offering.examFeePence === null || offering.examFeePence < 0) {
    missing.push('Confirmed exam fee in GBP');
  }
  if (!offering.eligibilityRuleId) {
    missing.push('Linked eligibility rule version');
  } else {
    const rule = db.eligibilityRules.find((r) => r.id === offering.eligibilityRuleId);
    if (!rule || !rule.confirmedByOwner) {
      missing.push('Owner-confirmed eligibility rule version and effective date');
    }
  }
  if (!offering.writtenConfirmationReceived) {
    missing.push('Written confirmation of Al-Hayat dates and exam provider capacity');
  }
  if (!Array.isArray(offering.classTimes) || offering.classTimes.length === 0) {
    missing.push('At least one assigned Class Time slot');
  }
  return missing;
}

export function sanitizeBookingForPublic(booking: BookingApplication) {
  return {
    id: booking.id,
    reference: booking.reference,
    productId: booking.productId,
    sessionOfferingId: booking.sessionOfferingId,
    applicationTypeId: booking.applicationTypeId,
    examLevelId: booking.examLevelId,
    selectedClassTime: booking.selectedClassTime || DEFAULT_CLASS_TIMES[0],
    status: booking.status,
    candidate: booking.candidate,
    academic: booking.academic,
    support: {
      requestsAdjustment: booking.support.requestsAdjustment,
      hasAdjustmentNotes: booking.support.hasAdjustmentNotes,
      adjustmentSummaryRedacted: booking.support.adjustmentSummaryRedacted,
      providerApprovalAcknowledged: booking.support.providerApprovalAcknowledged,
    },
    declaration: booking.declaration,
    eligibilityAcceptance: booking.eligibilityAcceptance,
    officeChecks: {
      entryRequirementChecked: booking.officeChecks.entryRequirementChecked,
      idTypeAndExpiryChecked: booking.officeChecks.idTypeAndExpiryChecked,
      feeConfirmed: booking.officeChecks.feeConfirmed,
      examProviderBooked: booking.officeChecks.examProviderBooked,
      confirmedBy: booking.officeChecks.confirmedBy,
      confirmedAt: booking.officeChecks.confirmedAt,
    },
    items: booking.items,
    appliedVoucherCode: booking.appliedVoucherCode,
    quotedTotalPence: booking.quotedTotalPence,
    amountReceivedPence: booking.amountReceivedPence,
    activeHoldId: booking.activeHoldId,
    createdAt: booking.createdAt,
    updatedAt: booking.updatedAt,
  };
}

export const staffSessions = new Map<string, StaffSession>();

export function computeVoucherDiscount(
  voucher: Voucher,
  trainingFeePence: number,
  examFeePence: number,
): number {
  const total = trainingFeePence + examFeePence;
  if (voucher.discountType === 'percent') {
    return Math.round((trainingFeePence * voucher.discountValue) / 100);
  }
  return Math.min(total, voucher.discountValue);
}

export function buildQuotedItems(
  trainingFeePence: number,
  examFeePence: number,
  taxTreatment: string | null,
  voucher: Voucher | null,
): { items: BookingItem[]; totalPence: number } {
  const now = new Date().toISOString();
  const items: BookingItem[] = [
    {
      id: `itm_${crypto.randomBytes(4).toString('hex')}`,
      itemType: 'training_fee',
      label: 'Course Preparation Fee',
      amountPence: trainingFeePence,
      currency: 'GBP',
      taxTreatment,
      createdAt: now,
    },
    {
      id: `itm_${crypto.randomBytes(4).toString('hex')}`,
      itemType: 'exam_fee',
      label: 'Examination Entry Fee',
      amountPence: examFeePence,
      currency: 'GBP',
      taxTreatment,
      createdAt: now,
    },
  ];

  let total = trainingFeePence + examFeePence;
  if (voucher) {
    const discount = computeVoucherDiscount(voucher, trainingFeePence, examFeePence);
    if (discount > 0) {
      items.push({
        id: `itm_${crypto.randomBytes(4).toString('hex')}`,
        itemType: 'voucher_discount',
        label: `Voucher Discount (${voucher.code})`,
        amountPence: -discount,
        currency: 'GBP',
        taxTreatment: null,
        createdAt: now,
      });
      total = Math.max(0, total - discount);
    }
  }
  return { items, totalPence: total };
}

const DEFAULT_EXAM_FEES_PENCE: Record<
  string,
  { trainingFeePence: number; examFeePence: number; taxTreatment: string }
> = {
  prod_b1_l3: {
    trainingFeePence: 22000,
    examFeePence: 15000,
    taxTreatment: 'UK Educational Supply (Demo Fee)',
  },
  prod_b1_ise: {
    trainingFeePence: 25000,
    examFeePence: 18000,
    taxTreatment: 'UK Educational Supply (Demo Fee)',
  },
  prod_b2_ise: {
    trainingFeePence: 32000,
    examFeePence: 20000,
    taxTreatment: 'UK Educational Supply (Demo Fee)',
  },
  prod_life_uk: {
    trainingFeePence: 15000,
    examFeePence: 5000,
    taxTreatment: 'UK Educational Supply (Demo Fee)',
  },
  prod_fs_eng_l2: {
    trainingFeePence: 28000,
    examFeePence: 12000,
    taxTreatment: 'UK Educational Supply (Demo Fee)',
  },
};

export function getEffectiveSessionFees(offering: SessionOffering): {
  trainingFeePence: number;
  examFeePence: number;
  totalFeePence: number;
  taxTreatment: string;
  isStandardScheduleFee: boolean;
} {
  const defaults = DEFAULT_EXAM_FEES_PENCE[offering.productId] ?? {
    trainingFeePence: 25000,
    examFeePence: 15000,
    taxTreatment: 'UK Educational Supply (Demo Fee)',
  };
  const hasExplicit = offering.trainingFeePence !== null && offering.examFeePence !== null;
  const trainingFeePence = hasExplicit ? offering.trainingFeePence! : defaults.trainingFeePence;
  const examFeePence = hasExplicit ? offering.examFeePence! : defaults.examFeePence;
  return {
    trainingFeePence,
    examFeePence,
    totalFeePence: trainingFeePence + examFeePence,
    taxTreatment: offering.taxTreatment || defaults.taxTreatment,
    isStandardScheduleFee: !hasExplicit,
  };
}

export function isTerminalStatus(status: BookingStatus): boolean {
  return ['confirmed', 'rejected', 'withdrawn', 'cancelled'].includes(status);
}
