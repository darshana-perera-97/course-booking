export type ProductType = 'exam' | 'course' | 'course_exam';

export type SessionStatus = 'proposed' | 'open' | 'full' | 'closed';

export type BookingPolicy = 'manual_review_then_hold' | 'instant_hold';

export type BookingStatus =
  | 'draft'
  | 'submitted'
  | 'awaiting_payment'
  | 'payment_received'
  | 'under_review'
  | 'approved_pending_quote'
  | 'confirmed'
  | 'rejected'
  | 'withdrawn'
  | 'expired'
  | 'payment_failed'
  | 'cancelled';

export interface Centre {
  id: string;
  code: string;
  name: string;
  city: string;
  venueName: string | null;
  venueAddress: string | null;
  postcode: string | null;
  active: boolean;
}

export interface ExamLevel {
  id: string;
  code: string;
  name: string;
  description: string;
}

export interface ApplicationType {
  id: string;
  code: string;
  name: string;
  description: string;
}

export interface Product {
  id: string;
  code: string;
  name: string;
  type: ProductType;
  description: string;
  guidedLearningHours: number | null;
  examLevelIds: string[];
  applicationTypeIds: string[];
  active: boolean;
  requiresManualReview: boolean;
  qualificationNote: string;
}

export interface Intake {
  id: string;
  centreId: string;
  year: number;
  intakeNumber: 1 | 2 | 3 | 4;
  label: string;
  proposedCourseStartDate: string | null;
  proposedCourseEndDate: string | null;
  proposedExamDate: string | null;
  datesConfirmed: boolean;
}

export interface SessionMeeting {
  id: string;
  sessionOfferingId: string;
  meetingType: 'training' | 'exam';
  dayNumber: number;
  dayLabel: string;
  meetingDate: string;
  startTime: string | null;
  endTime: string | null;
  guidedLearningHours: number | null;
  notes: string | null;
}

export interface SessionOffering {
  id: string;
  code: string;
  productId: string;
  centreId: string;
  intakeId: string;
  timezone: 'Europe/London';
  courseStartDate: string;
  courseEndDate: string;
  examDate: string;
  guidedLearningHours: number;
  trainingDaysSummary: string;
  trainingStartTime: string | null;
  trainingEndTime: string | null;
  breakArrangements: string | null;
  examReportingTime: string | null;
  examAppointmentNotes: string | null;
  venueName: string | null;
  venueAddress: string | null;
  seatCapacity: number | null;
  seatsHeld: number;
  seatsConfirmed: number;
  trainingFeePence: number | null;
  examFeePence: number | null;
  taxTreatment: string | null;
  currency: 'GBP';
  eligibilityRuleId: string | null;
  writtenConfirmationReceived: boolean;
  status: SessionStatus;
  bookingPolicy: BookingPolicy;
  classTimes: string[];
}

export interface PublicSessionView {
  id: string;
  code: string;
  product: Product;
  centre: {
    id: string;
    code: string;
    name: string;
    city: string;
    venueName: string | null;
    venueAddress: string | null;
  };
  intake: Intake;
  timezone: 'Europe/London';
  courseStartDate: string;
  courseEndDate: string;
  examDate: string;
  guidedLearningHours: number;
  trainingDaysSummary: string;
  trainingTimesDisplay: string;
  examReportingTimeDisplay: string;
  meetings: SessionMeeting[];
  venueDisplay: string;
  capacityRemaining: number | null;
  seatCapacity: number | null;
  fees: {
    status: 'confirmed' | 'pending_confirmation';
    trainingFeePence: number | null;
    examFeePence: number | null;
    totalFeePence: number | null;
    currency: 'GBP';
    taxTreatment: string | null;
  };
  status: SessionStatus;
  bookingPolicy: BookingPolicy;
  classTimes: string[];
  dateMatchOffsetDays?: number;
  matchedBasis?: 'exam_date' | 'course_start_date';
}

export interface EligibilityRule {
  id: string;
  version: string;
  effectiveDate: string | null;
  owner: string | null;
  productId: string;
  applicationTypeId: string | null;
  title: string;
  clauses: string[];
  confirmedByOwner: boolean;
}

export interface Addon {
  id: string;
  code: string;
  name: string;
  description: string;
  pricePence: number | null;
  currency: 'GBP';
  active: boolean;
  commerciallyConfirmed: boolean;
}

export interface Voucher {
  id: string;
  code: string;
  description: string;
  discountType: 'percent' | 'fixed_pence';
  discountValue: number;
  appliesToProductIds: string[];
  minTotalPence: number;
  maxRedemptions: number;
  redemptionsUsed: number;
  expiresAt: string;
  active: boolean;
}

export interface BookingCandidate {
  fullNameOnId: string;
  dateOfBirth: string;
  mobile: string;
  email: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  postcode: string;
  emergencyContactName: string;
  emergencyContactRelationship: string;
  emergencyContactPhone: string;
}

export interface BookingAcademicDetails {
  universityOrCollege: string;
  intendedFoundationCourse: string;
  intendedUniversityStartDate: string;
  englishRequirementFromOffer: string;
  exactTrinityQualificationFormat: string;
  checkedQualificationAcceptance: boolean;
  offerRequirementProvided: boolean;
  idDocumentType: string;
  idDocumentExpiryDate: string;
  currentEnglishLevelOrResult: string;
  initialAssessmentDate: string;
  initialAssessmentOutcome: string;
}

export interface BookingSupportDetails {
  requestsAdjustment: boolean;
  hasAdjustmentNotes: boolean;
  adjustmentSummaryRedacted: string;
  adjustmentNarrativeEncrypted: string | null;
  providerApprovalAcknowledged: boolean;
}

export interface BookingDeclaration {
  termsAccepted: boolean;
  termsVersion: string;
  privacyNoticeAccepted: boolean;
  privacyNoticeVersion: string;
  learnerDeclarationAccepted: boolean;
  typedSignatureName: string;
  signedAt: string;
}

export interface BookingEligibilityAcceptance {
  ruleId: string;
  ruleVersion: string;
  acceptedClauses: string[];
  acceptedAt: string;
}

export interface BookingOfficeChecks {
  entryRequirementChecked: boolean;
  idTypeAndExpiryChecked: boolean;
  feeConfirmed: boolean;
  examProviderBooked: boolean;
  confirmedBy: string | null;
  confirmedAt: string | null;
  staffNotes: string;
}

export interface BookingItem {
  id: string;
  itemType: 'training_fee' | 'exam_fee' | 'voucher_discount';
  label: string;
  amountPence: number;
  currency: 'GBP';
  taxTreatment: string | null;
  createdAt: string;
}

export interface SeatHold {
  id: string;
  bookingId: string;
  sessionOfferingId: string;
  quantity: number;
  status: 'active' | 'consumed' | 'released' | 'expired';
  createdAt: string;
  expiresAt: string;
}

export interface PaymentRecord {
  id: string;
  bookingId: string;
  provider: 'stripe_sandbox' | 'paypal_sandbox' | 'manual';
  providerReference: string;
  amountPence: number;
  currency: 'GBP';
  status: 'pending' | 'succeeded' | 'failed';
  recordedAt: string;
}

export interface BookingApplication {
  id: string;
  reference: string;
  productId: string;
  sessionOfferingId: string;
  applicationTypeId: string;
  examLevelId: string;
  selectedClassTime: string;
  status: BookingStatus;
  candidate: BookingCandidate;
  academic: BookingAcademicDetails;
  support: BookingSupportDetails;
  declaration: BookingDeclaration;
  eligibilityAcceptance: BookingEligibilityAcceptance;
  officeChecks: BookingOfficeChecks;
  items: BookingItem[];
  appliedVoucherCode: string | null;
  quotedTotalPence: number | null;
  amountReceivedPence: number;
  activeHoldId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorRole: 'learner' | 'admissions_officer' | 'class_manager' | 'centre_manager' | 'system';
  actorLabel: string;
  action: string;
  bookingReference: string | null;
  summary: string;
  createdAt: string;
}

export interface StaffSession {
  token: string;
  name: string;
  role: 'admissions_officer' | 'class_manager' | 'centre_manager';
  email: string;
}

export const DEFAULT_CLASS_TIMES = ['9:00 am', '11:00 am'] as const;

export const BOOKING_STATUS_META: Record<
  BookingStatus,
  { label: string; description: string; tone: 'neutral' | 'amber' | 'green' | 'red' }
> = {
  draft: { label: 'Draft', description: 'Saved in progress prior to submission.', tone: 'neutral' },
  submitted: {
    label: 'Details Saved',
    description: 'Application details recorded. Proceed to example payment to submit for verification.',
    tone: 'amber',
  },
  awaiting_payment: {
    label: 'Awaiting Payment',
    description: 'Application details saved. Complete example payment to submit for Exam Manager verification.',
    tone: 'amber',
  },
  payment_received: {
    label: 'Paid — Pending Verification',
    description: 'Payment received. Exam Manager or Admin will check your details and ID to issue final approval.',
    tone: 'amber',
  },
  under_review: {
    label: 'Under Verification',
    description: 'Exam Manager or Admin is verifying your eligibility, ID expiry, and payment before final approval.',
    tone: 'amber',
  },
  approved_pending_quote: {
    label: 'Quote Issued',
    description: 'Fee quote issued. Complete payment to submit for final verification.',
    tone: 'amber',
  },
  confirmed: {
    label: 'Finally Approved',
    description: 'Payment verified and application checked and finally approved by Exam Manager / Admin.',
    tone: 'green',
  },
  rejected: {
    label: 'Not Approved',
    description: 'Application could not be approved for this cohort.',
    tone: 'red',
  },
  withdrawn: {
    label: 'Withdrawn',
    description: 'Withdrawn by candidate or admissions.',
    tone: 'neutral',
  },
  expired: {
    label: 'Hold Expired',
    description: 'The 15-minute payment hold expired prior to confirmation.',
    tone: 'red',
  },
  payment_failed: {
    label: 'Payment Failed',
    description: 'Payment attempt did not succeed; seat hold has been released.',
    tone: 'red',
  },
  cancelled: {
    label: 'Cancelled',
    description: 'Booking cancelled and seat released.',
    tone: 'red',
  },
};

export function formatGbpFromPence(pence: number | null | undefined): string {
  if (pence === null || pence === undefined) {
    return 'Pending confirmation';
  }
  const pounds = pence / 100;
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: 2,
  }).format(pounds);
}

export function formatUkDate(isoDate: string | null | undefined): string {
  if (!isoDate) return 'To be confirmed';
  const parsed = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Europe/London',
  }).format(parsed);
}

export function formatUkDateRange(start: string | null, end: string | null): string {
  if (!start || !end) return 'Dates to be confirmed';
  const s = new Date(`${start}T12:00:00Z`);
  const e = new Date(`${end}T12:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return `${start} – ${end}`;
  const sameMonth = s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear();
  if (sameMonth) {
    const monthYear = new Intl.DateTimeFormat('en-GB', {
      month: 'long',
      year: 'numeric',
      timeZone: 'Europe/London',
    }).format(e);
    return `${s.getUTCDate()}–${e.getUTCDate()} ${monthYear}`;
  }
  return `${formatUkDate(start)} – ${formatUkDate(end)}`;
}
