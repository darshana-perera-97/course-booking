import type {
  Addon,
  ApplicationType,
  AuditLogEntry,
  BookingApplication,
  Centre,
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

export interface CatalogMetaResponse {
  centres: Centre[];
  examLevels: ExamLevel[];
  applicationTypes: ApplicationType[];
  eligibilityRules: EligibilityRule[];
  addons: Addon[];
  intakes: Intake[];
}

export interface SessionSearchParams {
  product_code?: string;
  product_type?: string;
  application_type_id?: string;
  exam_level_id?: string;
  centre_id?: string;
  date?: string;
  date_basis?: 'exam_date' | 'course_start_date';
  flex_days?: number;
}

export interface LookupResponse {
  booking: Omit<BookingApplication, 'support'> & {
    support: {
      requestsAdjustment: boolean;
      hasAdjustmentNotes: boolean;
      adjustmentSummaryRedacted: string;
      providerApprovalAcknowledged: boolean;
    };
  };
  session: PublicSessionView | null;
  activeHold: SeatHold | null;
  payments: PaymentRecord[];
}

export interface AdminOverviewResponse {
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
  bookings: LookupResponse['booking'][];
  seatHolds: SeatHold[];
  payments: PaymentRecord[];
  auditLogs: AuditLogEntry[];
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchProducts(): Promise<Product[]> {
  const res = await fetch('/api/v1/catalog/products?active=true');
  const data = await parseJson<{ products: Product[] }>(res);
  return data.products;
}

export async function fetchCatalogMeta(): Promise<CatalogMetaResponse> {
  const res = await fetch('/api/v1/catalog/meta');
  return parseJson<CatalogMetaResponse>(res);
}

export async function searchSessions(params: SessionSearchParams): Promise<{
  sessions: PublicSessionView[];
  flexDaysApplied: number;
  requestedDate: string | null;
}> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      qs.set(k, String(v));
    }
  });
  const res = await fetch(`/api/v1/sessions?${qs.toString()}`);
  return parseJson(res);
}

export async function submitBookingApplication(payload: unknown): Promise<{
  booking: LookupResponse['booking'];
  session: PublicSessionView;
}> {
  const res = await fetch('/api/v1/booking-applications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function lookupApplication(
  reference: string,
  dob: string,
  email: string,
): Promise<LookupResponse> {
  const qs = new URLSearchParams({ dob, email });
  const res = await fetch(
    `/api/v1/booking-applications/${encodeURIComponent(reference.trim().toUpperCase())}?${qs.toString()}`,
  );
  return parseJson(res);
}

export async function validateVoucher(payload: {
  code: string;
  reference: string;
  dob: string;
  email: string;
}): Promise<{
  valid: boolean;
  code: string;
  description: string;
  discountPence: number;
  newTotalPence: number;
}> {
  const res = await fetch('/api/v1/vouchers/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function startPaymentHold(
  reference: string,
  payload: { dob: string; email: string; voucherCode?: string },
): Promise<{
  booking: LookupResponse['booking'];
  session: PublicSessionView;
  activeHold: SeatHold;
}> {
  const res = await fetch(
    `/api/v1/booking-applications/${encodeURIComponent(reference)}/start-payment-hold`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  return parseJson(res);
}

export async function simulatePayment(
  reference: string,
  payload: {
    dob: string;
    email: string;
    outcome: 'succeed' | 'fail';
    provider: 'stripe_sandbox' | 'paypal_sandbox';
    voucherCode?: string;
  },
): Promise<LookupResponse> {
  const res = await fetch(
    `/api/v1/booking-applications/${encodeURIComponent(reference)}/simulate-payment`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  return parseJson(res);
}

// ---------------- STAFF ADMIN API ----------------

export async function staffLogin(
  accountKey: 'admissions' | 'class_manager' | 'manager',
): Promise<StaffSession> {
  const res = await fetch('/api/v1/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountKey }),
  });
  const data = await parseJson<{ session: StaffSession }>(res);
  return data.session;
}

export async function fetchAdminOverview(token: string): Promise<AdminOverviewResponse> {
  const res = await fetch('/api/v1/admin/overview', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJson(res);
}

export async function adminReviewApplication(
  token: string,
  id: string,
  nextStatus: 'under_review' | 'rejected' | 'withdrawn' | 'cancelled',
  note?: string,
) {
  const res = await fetch(`/api/v1/admin/booking-applications/${id}/review`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ nextStatus, note }),
  });
  return parseJson<{ booking: LookupResponse['booking'] }>(res);
}

export async function adminUpdateBookingClassTime(
  token: string,
  id: string,
  selectedClassTime: string,
  sessionOfferingId?: string,
) {
  const res = await fetch(`/api/v1/admin/booking-applications/${id}/class-time`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ selectedClassTime, sessionOfferingId }),
  });
  return parseJson<{ booking: LookupResponse['booking'] }>(res);
}

export async function adminUpdateOfficeChecks(
  token: string,
  id: string,
  checks: {
    entryRequirementChecked: boolean;
    idTypeAndExpiryChecked: boolean;
    feeConfirmed: boolean;
    examProviderBooked: boolean;
    staffNotes: string;
  },
) {
  const res = await fetch(`/api/v1/admin/booking-applications/${id}/office-checks`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(checks),
  });
  return parseJson<{ booking: LookupResponse['booking'] }>(res);
}

export async function adminFinalApprove(
  token: string,
  id: string,
  checks: {
    entryRequirementChecked: boolean;
    idTypeAndExpiryChecked: boolean;
    feeConfirmed: boolean;
    examProviderBooked: boolean;
    staffNotes: string;
  },
) {
  const res = await fetch(`/api/v1/admin/booking-applications/${id}/final-approve`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(checks),
  });
  return parseJson<{ booking: LookupResponse['booking'] }>(res);
}

export async function adminIssueQuote(
  token: string,
  id: string,
  payload: {
    trainingFeePence: number;
    examFeePence: number;
    taxTreatment?: string;
    voucherCode?: string;
  },
) {
  const res = await fetch(`/api/v1/admin/booking-applications/${id}/quote`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return parseJson<{ booking: LookupResponse['booking'] }>(res);
}

export async function adminCreatePaymentHold(token: string, id: string) {
  const res = await fetch(`/api/v1/admin/booking-applications/${id}/payment-hold`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJson<{ booking: LookupResponse['booking'] }>(res);
}

export async function adminManualPayment(token: string, id: string, providerReference: string) {
  const res = await fetch(`/api/v1/admin/booking-applications/${id}/manual-payment`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ providerReference }),
  });
  return parseJson<{ booking: LookupResponse['booking'] }>(res);
}

export async function adminDecryptSupportNotes(token: string, id: string): Promise<string | null> {
  const res = await fetch(`/api/v1/admin/booking-applications/${id}/decrypt-support`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJson<{ narrative: string | null }>(res);
  return data.narrative;
}

export async function adminCreateSession(
  token: string,
  payload: {
    productId: string;
    centreId: string;
    courseStartDate: string;
    courseEndDate?: string;
    examDate?: string;
    seatCapacity?: number | null;
    venueName?: string;
    venueAddress?: string;
    trainingStartTime?: string;
    trainingEndTime?: string;
    breakArrangements?: string;
    examReportingTime?: string;
    trainingFeePence?: number | null;
    examFeePence?: number | null;
    taxTreatment?: string;
    writtenConfirmationReceived?: boolean;
    classTimes?: string[];
    status?: 'proposed' | 'open';
  },
): Promise<{ sessionOffering: SessionOffering }> {
  const res = await fetch('/api/v1/admin/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function adminUpdateSession(
  token: string,
  id: string,
  patch: Record<string, unknown>,
): Promise<{ sessionOffering: SessionOffering }> {
  const res = await fetch(`/api/v1/admin/sessions/${id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(patch),
  });
  return parseJson(res);
}

export async function adminDeleteSession(token: string, id: string): Promise<{ deleted: boolean }> {
  const res = await fetch(`/api/v1/admin/sessions/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJson(res);
}

export async function adminUpdateIntake(
  token: string,
  id: string,
  payload: {
    proposedCourseStartDate: string | null;
    proposedCourseEndDate: string | null;
    proposedExamDate: string | null;
    datesConfirmed: boolean;
  },
): Promise<{ intake: Intake }> {
  const res = await fetch(`/api/v1/admin/intakes/${id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function adminUpdateCentre(
  token: string,
  id: string,
  payload: { venueName?: string; venueAddress?: string; postcode?: string; active?: boolean },
): Promise<{ centre: Centre }> {
  const res = await fetch(`/api/v1/admin/centres/${id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function adminUpdateProduct(
  token: string,
  id: string,
  payload: {
    name?: string;
    description?: string;
    guidedLearningHours?: number | null;
    qualificationNote?: string;
    active?: boolean;
  },
): Promise<{ product: Product }> {
  const res = await fetch(`/api/v1/admin/products/${id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function adminCreateVoucher(
  token: string,
  payload: {
    code: string;
    description: string;
    discountType: 'percent' | 'fixed_pence';
    discountValue: number;
    appliesToProductIds?: string[];
    minTotalPence?: number;
    maxRedemptions?: number;
    expiresAt?: string;
  },
): Promise<{ voucher: Voucher }> {
  const res = await fetch('/api/v1/admin/vouchers', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function adminUpdateVoucher(
  token: string,
  id: string,
  payload: { active?: boolean; maxRedemptions?: number; expiresAt?: string },
): Promise<{ voucher: Voucher }> {
  const res = await fetch(`/api/v1/admin/vouchers/${id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function adminUpdateAddon(
  token: string,
  id: string,
  payload: { pricePence?: number | null; active?: boolean; commerciallyConfirmed?: boolean; description?: string },
): Promise<{ addon: Addon }> {
  const res = await fetch(`/api/v1/admin/addons/${id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function adminUpdateEligibilityRule(
  token: string,
  id: string,
  payload: { version?: string; effectiveDate?: string | null; owner?: string | null; confirmedByOwner?: boolean },
): Promise<{ eligibilityRule: EligibilityRule }> {
  const res = await fetch(`/api/v1/admin/eligibility-rules/${id}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function downloadBookingsCsv(token: string): Promise<string> {
  const res = await fetch('/api/v1/admin/reports/bookings?format=csv', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Failed to export CSV report.');
  return res.text();
}
