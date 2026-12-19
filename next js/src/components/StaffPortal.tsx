import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Lock,
  LogOut,
  Plus,
  Search,
  Shield,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  adminCreatePaymentHold,
  adminCreateSession,
  adminCreateVoucher,
  adminDecryptSupportNotes,
  adminDeleteSession,
  adminFinalApprove,
  adminIssueQuote,
  adminManualPayment,
  adminReviewApplication,
  adminUpdateAddon,
  adminUpdateBookingClassTime,
  adminUpdateCentre,
  adminUpdateEligibilityRule,
  adminUpdateIntake,
  adminUpdateOfficeChecks,
  adminUpdateProduct,
  adminUpdateSession,
  adminUpdateVoucher,
  downloadBookingsCsv,
  fetchAdminOverview,
  staffLogin,
  type AdminOverviewResponse,
} from '../lib/api.ts';
import {
  BOOKING_STATUS_META,
  DEFAULT_CLASS_TIMES,
  formatGbpFromPence,
  formatUkDate,
  formatUkDateRange,
  type BookingStatus,
  type SessionOffering,
  type StaffSession,
} from '../shared/types.ts';

type AdminTab = 'applications' | 'sessions' | 'catalogue' | 'audit';
type BookingSubTab = 'review' | 'quote';

const ROLE_LABELS: Record<StaffSession['role'], string> = {
  admissions_officer: 'Admissions / Exam Admin',
  class_manager: 'Class Manager',
  centre_manager: 'Exam & Centre Manager',
};

export function StaffPortal() {
  const [staff, setStaff] = useState<StaffSession | null>(null);
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('applications');
  const [bookingSubTab, setBookingSubTab] = useState<BookingSubTab>('review');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Applications queue filters
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [bookingCentreFilter, setBookingCentreFilter] = useState<string>('all');
  const [bookingProductFilter, setBookingProductFilter] = useState<string>('all');
  const [bookingSearch, setBookingSearch] = useState<string>('');
  const [decryptedNote, setDecryptedNote] = useState<Record<string, string>>({});

  // Application review & class time form
  const [checkEntry, setCheckEntry] = useState(false);
  const [checkId, setCheckId] = useState(false);
  const [checkFee, setCheckFee] = useState(false);
  const [checkExam, setCheckExam] = useState(false);
  const [staffNotes, setStaffNotes] = useState('');
  const [bookingClassTimeDraft, setBookingClassTimeDraft] = useState<string>(DEFAULT_CLASS_TIMES[0]);

  // Quote & hold form
  const [trainingFeeGbp, setTrainingFeeGbp] = useState('320.00');
  const [examFeeGbp, setExamFeeGbp] = useState('200.00');
  const [taxTreatment, setTaxTreatment] = useState('UK Educational Supply (Demo Fee)');
  const [quoteVoucherCode, setQuoteVoucherCode] = useState('');
  const [manualPaymentRef, setManualPaymentRef] = useState('');

  // Sessions & Class Times management
  const [sessionCentreFilter, setSessionCentreFilter] = useState<string>('all');
  const [sessionProductFilter, setSessionProductFilter] = useState<string>('all');
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [showAddDateForm, setShowAddDateForm] = useState(false);
  const [creatingDate, setCreatingDate] = useState(false);
  const [newClassTimeInput, setNewClassTimeInput] = useState('');
  const [editClassTimeInput, setEditClassTimeInput] = useState('');

  const [newDateForm, setNewDateForm] = useState({
    productId: 'prod_fs_eng_l2',
    centreId: 'ctr_blackburn',
    courseStartDate: '2027-02-22',
    courseEndDate: '2027-02-25',
    examDate: '2027-02-26',
    seatCapacity: '',
    venueName: '',
    venueAddress: '',
    classTimes: [...DEFAULT_CLASS_TIMES] as string[],
  });

  const [sessionForm, setSessionForm] = useState({
    courseStartDate: '',
    courseEndDate: '',
    examDate: '',
    venueName: '',
    venueAddress: '',
    seatCapacity: '',
    trainingStartTime: '',
    trainingEndTime: '',
    breakArrangements: '',
    examReportingTime: '',
    examAppointmentNotes: '',
    trainingFeeGbp: '',
    examFeeGbp: '',
    taxTreatment: '',
    writtenConfirmationReceived: false,
    confirmEligibilityRule: false,
    classTimes: [...DEFAULT_CLASS_TIMES] as string[],
  });

  // Catalogue, Centres, Vouchers, Add-ons & Rules drafts
  const [centreDrafts, setCentreDrafts] = useState<
    Record<string, { venueName: string; venueAddress: string; postcode: string; active: boolean }>
  >({});
  const [addonPricesGbp, setAddonPricesGbp] = useState<Record<string, string>>({});
  const [newVoucherForm, setNewVoucherForm] = useState({
    code: '',
    description: '',
    discountType: 'percent' as 'percent' | 'fixed_pence',
    discountValue: '10',
    maxRedemptions: '50',
    expiresAt: '2027-12-31',
  });
  const [auditSearch, setAuditSearch] = useState('');

  const handleApiError = useCallback((err: unknown, fallback: string) => {
    const msg = err instanceof Error ? err.message : fallback;
    if (msg.toLowerCase().includes('session') && msg.toLowerCase().includes('invalid')) {
      setStaff(null);
      setOverview(null);
      setError('Your staff session expired after a server reload. Please sign in again.');
      return;
    }
    setError(msg);
  }, []);

  const refreshOverview = useCallback(
    async (token: string) => {
      setLoading(true);
      try {
        const data = await fetchAdminOverview(token);
        setOverview(data);
        setSelectedBookingId((prev) =>
          prev && data.bookings.some((b) => b.id === prev)
            ? prev
            : data.bookings[0]?.id ?? null,
        );

        const cDrafts: Record<
          string,
          { venueName: string; venueAddress: string; postcode: string; active: boolean }
        > = {};
        for (const c of data.centres) {
          cDrafts[c.id] = {
            venueName: c.venueName || '',
            venueAddress: c.venueAddress || '',
            postcode: c.postcode || '',
            active: c.active,
          };
        }
        setCentreDrafts(cDrafts);

        const aPrices: Record<string, string> = {};
        for (const a of data.addons) {
          aPrices[a.id] = a.pricePence !== null ? (a.pricePence / 100).toFixed(2) : '';
        }
        setAddonPricesGbp(aPrices);
      } catch (err) {
        handleApiError(err, 'Unable to load staff overview.');
      } finally {
        setLoading(false);
      }
    },
    [handleApiError],
  );

  async function handleStaffLogin(accountKey: 'admissions' | 'class_manager' | 'manager') {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const session = await staffLogin(accountKey);
      setStaff(session);
      await refreshOverview(session.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Staff sign-in failed.');
    } finally {
      setLoading(false);
    }
  }

  const filteredBookings = useMemo(() => {
    if (!overview) return [];
    const q = bookingSearch.trim().toLowerCase();
    return overview.bookings.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (bookingProductFilter !== 'all' && b.productId !== bookingProductFilter) return false;
      if (bookingCentreFilter !== 'all') {
        const s = overview.sessionOfferings.find((x) => x.id === b.sessionOfferingId);
        if (!s || s.centreId !== bookingCentreFilter) return false;
      }
      if (q) {
        const hay = `${b.reference} ${b.candidate.fullNameOnId} ${b.candidate.email} ${b.academic.universityOrCollege}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [overview, statusFilter, bookingCentreFilter, bookingProductFilter, bookingSearch]);

  const selectedBooking =
    filteredBookings.find((b) => b.id === selectedBookingId) ??
    overview?.bookings.find((b) => b.id === selectedBookingId) ??
    filteredBookings[0] ??
    null;

  const selectedBookingSession = useMemo(
    () =>
      selectedBooking && overview
        ? overview.sessionOfferings.find((s) => s.id === selectedBooking.sessionOfferingId) ?? null
        : null,
    [overview, selectedBooking],
  );

  const selectedBookingPayments = useMemo(
    () =>
      selectedBooking && overview
        ? overview.payments.filter((p) => p.bookingId === selectedBooking.id)
        : [],
    [overview, selectedBooking],
  );

  // Keep verification checks, class time draft, and fee quote inputs synced to selected booking
  useEffect(() => {
    if (!selectedBooking) return;
    setCheckEntry(selectedBooking.officeChecks.entryRequirementChecked);
    setCheckId(selectedBooking.officeChecks.idTypeAndExpiryChecked);
    setCheckFee(selectedBooking.officeChecks.feeConfirmed);
    setCheckExam(selectedBooking.officeChecks.examProviderBooked);
    setStaffNotes(selectedBooking.officeChecks.staffNotes || '');
    setBookingClassTimeDraft(
      selectedBooking.selectedClassTime ||
        selectedBookingSession?.classTimes?.[0] ||
        DEFAULT_CLASS_TIMES[0],
    );

    const tItem = selectedBooking.items.find((i) => i.itemType === 'training_fee');
    const eItem = selectedBooking.items.find((i) => i.itemType === 'exam_fee');
    if (tItem) {
      setTrainingFeeGbp((tItem.amountPence / 100).toFixed(2));
      if (tItem.taxTreatment) setTaxTreatment(tItem.taxTreatment);
    } else if (selectedBookingSession?.trainingFeePence !== null && selectedBookingSession?.trainingFeePence !== undefined) {
      setTrainingFeeGbp((selectedBookingSession.trainingFeePence / 100).toFixed(2));
    }
    if (eItem) {
      setExamFeeGbp((eItem.amountPence / 100).toFixed(2));
    } else if (selectedBookingSession?.examFeePence !== null && selectedBookingSession?.examFeePence !== undefined) {
      setExamFeeGbp((selectedBookingSession.examFeePence / 100).toFixed(2));
    }
    setQuoteVoucherCode(selectedBooking.appliedVoucherCode || '');
  }, [selectedBooking?.id, selectedBooking?.updatedAt, selectedBookingSession?.id]);

  function openSessionEditor(s: SessionOffering) {
    const centre = overview?.centres.find((c) => c.id === s.centreId);
    const rule = overview?.eligibilityRules.find((r) => r.id === s.eligibilityRuleId);
    setEditingSessionId(s.id);
    setEditClassTimeInput('');
    setSessionForm({
      courseStartDate: s.courseStartDate,
      courseEndDate: s.courseEndDate,
      examDate: s.examDate,
      venueName: s.venueName || centre?.venueName || '',
      venueAddress: s.venueAddress || centre?.venueAddress || '',
      seatCapacity: s.seatCapacity !== null ? String(s.seatCapacity) : '',
      trainingStartTime: s.trainingStartTime || '',
      trainingEndTime: s.trainingEndTime || '',
      breakArrangements: s.breakArrangements || '',
      examReportingTime: s.examReportingTime || '',
      examAppointmentNotes: s.examAppointmentNotes || '',
      trainingFeeGbp: s.trainingFeePence !== null ? (s.trainingFeePence / 100).toFixed(2) : '',
      examFeeGbp: s.examFeePence !== null ? (s.examFeePence / 100).toFixed(2) : '',
      taxTreatment: s.taxTreatment || 'UK Educational Supply',
      writtenConfirmationReceived: s.writtenConfirmationReceived,
      confirmEligibilityRule: Boolean(rule?.confirmedByOwner),
      classTimes:
        Array.isArray(s.classTimes) && s.classTimes.length > 0
          ? [...s.classTimes]
          : [...DEFAULT_CLASS_TIMES],
    });
  }

  function handleNewStartDateChange(iso: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      setNewDateForm((f) => ({ ...f, courseStartDate: iso }));
      return;
    }
    const base = new Date(`${iso}T12:00:00Z`);
    const end = new Date(base.getTime() + 3 * 86400000).toISOString().slice(0, 10);
    const exam = new Date(base.getTime() + 4 * 86400000).toISOString().slice(0, 10);
    setNewDateForm((f) => ({
      ...f,
      courseStartDate: iso,
      courseEndDate: end,
      examDate: exam,
    }));
  }

  function addClassTimeToList(
    rawInput: string,
    current: string[],
    setter: (next: string[]) => void,
    clearInput: () => void,
  ) {
    const val = rawInput.trim();
    if (!val) return;
    if (!current.includes(val)) {
      setter([...current, val]);
    }
    clearInput();
  }

  async function handleCreateAvailableDate(e: React.FormEvent) {
    e.preventDefault();
    if (!staff) return;
    setError(null);
    setNotice(null);
    if (newDateForm.classTimes.length === 0) {
      setError('Please assign at least one Class Time slot.');
      return;
    }
    setCreatingDate(true);
    try {
      const res = await adminCreateSession(staff.token, {
        productId: newDateForm.productId,
        centreId: newDateForm.centreId,
        courseStartDate: newDateForm.courseStartDate,
        courseEndDate: newDateForm.courseEndDate || undefined,
        examDate: newDateForm.examDate || undefined,
        seatCapacity: newDateForm.seatCapacity ? Number(newDateForm.seatCapacity) : null,
        venueName: newDateForm.venueName || undefined,
        venueAddress: newDateForm.venueAddress || undefined,
        classTimes: newDateForm.classTimes,
        status: 'proposed',
      });
      await refreshOverview(staff.token);
      const prodName =
        overview?.products.find((p) => p.id === newDateForm.productId)?.name ?? 'Programme';
      const centreCity =
        overview?.centres.find((c) => c.id === newDateForm.centreId)?.city ?? 'Centre';
      setNotice(
        `Added ${formatUkDate(res.sessionOffering.courseStartDate)} for ${prodName} in ${centreCity} with class times: ${res.sessionOffering.classTimes.join(', ')}.`,
      );
      setShowAddDateForm(false);
    } catch (err) {
      handleApiError(err, 'Failed to add available date.');
    } finally {
      setCreatingDate(false);
    }
  }

  async function handleSaveSession(targetStatus?: 'open' | 'proposed' | 'closed') {
    if (!staff || !editingSessionId) return;
    setError(null);
    setNotice(null);
    if (sessionForm.classTimes.length === 0) {
      setError('At least one Class Time must be assigned before saving.');
      return;
    }
    try {
      const trainingFeePence =
        sessionForm.trainingFeeGbp.trim() !== ''
          ? Math.round(Number(sessionForm.trainingFeeGbp) * 100)
          : null;
      const examFeePence =
        sessionForm.examFeeGbp.trim() !== ''
          ? Math.round(Number(sessionForm.examFeeGbp) * 100)
          : null;

      await adminUpdateSession(staff.token, editingSessionId, {
        courseStartDate: sessionForm.courseStartDate,
        courseEndDate: sessionForm.courseEndDate,
        examDate: sessionForm.examDate,
        venueName: sessionForm.venueName,
        venueAddress: sessionForm.venueAddress,
        seatCapacity: sessionForm.seatCapacity ? Number(sessionForm.seatCapacity) : null,
        trainingStartTime: sessionForm.trainingStartTime,
        trainingEndTime: sessionForm.trainingEndTime,
        breakArrangements: sessionForm.breakArrangements,
        examReportingTime: sessionForm.examReportingTime,
        examAppointmentNotes: sessionForm.examAppointmentNotes,
        trainingFeePence,
        examFeePence,
        taxTreatment: sessionForm.taxTreatment,
        writtenConfirmationReceived: sessionForm.writtenConfirmationReceived,
        confirmEligibilityRule: sessionForm.confirmEligibilityRule,
        classTimes: sessionForm.classTimes,
        status: targetStatus,
      });
      await refreshOverview(staff.token);
      setNotice(
        targetStatus === 'open'
          ? 'Session passed the Publication Gate and is now Open for bookings.'
          : targetStatus === 'closed'
            ? 'Session marked Closed.'
            : 'Session configuration & assigned class times saved.',
      );
    } catch (err) {
      handleApiError(err, 'Failed to update session.');
    }
  }

  async function handleExportCsv() {
    if (!staff) return;
    try {
      const csv = await downloadBookingsCsv(staff.token);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `alhayat-bookings-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      handleApiError(err, 'CSV export failed.');
    }
  }

  if (!staff) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white border border-[#E2E0EC] rounded-xl p-8 space-y-6 shadow-sm">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#DE0E7A]">
              Staff Operations Console
            </p>
            <h1 className="font-display text-3xl font-bold text-[#14122B]">
              Al-Hayat Admin, Class Manager &amp; Centre Portal
            </h1>
            <p className="text-sm text-[#424155]">
              Select your staff role to manage bookings, assign class times, configure session
              schedules and venues, or validate the Publication Gate.
            </p>
          </div>

          {error && (
            <div className="p-3 bg-[#F8E4E4] border border-[#E5B8B8] rounded-lg text-sm text-[#3B0B0B]">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => handleStaffLogin('admissions')}
              className="p-5 text-left border border-[#E2E0EC] rounded-xl hover:border-[#2D2A6D] hover:bg-[#F5F4F8]/60 transition-colors cursor-pointer space-y-1.5"
            >
              <p className="text-sm font-semibold text-[#14122B]">Admissions / Exam Admin</p>
              <p className="text-xs text-[#6E6D82]">
                Nadia Rahman · Verify paid applications, check ID &amp; eligibility, assign class
                times, and issue final approval.
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleStaffLogin('class_manager')}
              className="p-5 text-left border border-[#E2E0EC] rounded-xl hover:border-[#2D2A6D] hover:bg-[#F5F4F8]/60 transition-colors cursor-pointer space-y-1.5"
            >
              <p className="text-sm font-semibold text-[#14122B]">Class Manager</p>
              <p className="text-xs text-[#6E6D82]">
                Farhan Mahmood · Configure class times (9:00 am / 11:00 am / custom), cohort
                dates, and student class allocations.
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleStaffLogin('manager')}
              className="p-5 text-left border border-[#E2E0EC] rounded-xl hover:border-[#2D2A6D] hover:bg-[#F5F4F8]/60 transition-colors cursor-pointer space-y-1.5"
            >
              <p className="text-sm font-semibold text-[#14122B]">Exam &amp; Centre Manager</p>
              <p className="text-xs text-[#6E6D82]">
                Tariq Siddiqui · Full operational control, manual BACS payments, Publication Gate,
                and catalogue management.
              </p>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Real live metrics from overview
  const metrics = overview
    ? {
        totalBookings: overview.bookings.length,
        pendingVerification: overview.bookings.filter(
          (b) => b.status === 'payment_received' || b.status === 'under_review',
        ).length,
        confirmedCount: overview.bookings.filter((b) => b.status === 'confirmed').length,
        receivedPence: overview.bookings.reduce((acc, b) => acc + (b.amountReceivedPence || 0), 0),
        openSessions: overview.sessionOfferings.filter((s) => s.status === 'open').length,
        totalSessions: overview.sessionOfferings.filter((s) => s.status !== 'closed').length,
      }
    : null;

  const filteredSessions =
    overview?.sessionOfferings.filter((s) => {
      if (sessionCentreFilter !== 'all' && s.centreId !== sessionCentreFilter) return false;
      if (sessionProductFilter !== 'all' && s.productId !== sessionProductFilter) return false;
      return true;
    }) ?? [];

  const filteredAuditLogs =
    overview?.auditLogs.filter((l) => {
      if (!auditSearch.trim()) return true;
      const q = auditSearch.trim().toLowerCase();
      return `${l.action} ${l.actorLabel} ${l.bookingReference ?? ''} ${l.summary}`
        .toLowerCase()
        .includes(q);
    }) ?? [];

  // Live Publication Gate checklist for editing session
  const gateChecklist = editingSessionId
    ? [
        {
          label: 'Venue name & full address',
          ok: Boolean(sessionForm.venueName.trim() && sessionForm.venueAddress.trim()),
        },
        {
          label: 'Seat capacity (> 0)',
          ok: Boolean(sessionForm.seatCapacity && Number(sessionForm.seatCapacity) > 0),
        },
        {
          label: 'Assigned class times',
          ok: sessionForm.classTimes.length > 0,
        },
        {
          label: 'Daily training start & end',
          ok: Boolean(sessionForm.trainingStartTime && sessionForm.trainingEndTime),
        },
        {
          label: 'Exam reporting time',
          ok: Boolean(sessionForm.examReportingTime),
        },
        {
          label: 'Training & exam fees (£)',
          ok: sessionForm.trainingFeeGbp.trim() !== '' && sessionForm.examFeeGbp.trim() !== '',
        },
        {
          label: 'Written confirmation received',
          ok: sessionForm.writtenConfirmationReceived,
        },
        {
          label: 'Owner-signed eligibility rule',
          ok: sessionForm.confirmEligibilityRule,
        },
      ]
    : [];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Staff Header */}
      <div className="bg-white border border-[#E2E0EC] rounded-xl px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div>
          <p className="text-xs font-mono text-[#6E6D82]">
            {staff.name} · {ROLE_LABELS[staff.role]}
          </p>
          <h1 className="font-display text-2xl font-bold text-[#14122B]">
            Staff Operations &amp; Class Management Console
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#2D2A6D] border border-[#D5D4E2] rounded-lg hover:bg-[#F5F4F8] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setStaff(null);
              setOverview(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#424155] border border-[#E2E0EC] rounded-lg hover:bg-[#F5F4F8] cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Live Operational KPIs */}
      {metrics && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-[#E2E0EC] rounded-xl p-4">
            <p className="text-xs text-[#6E6D82]">Applications</p>
            <p className="font-display text-2xl font-bold text-[#14122B] tabular-nums mt-1">
              {metrics.totalBookings}
            </p>
            <p className="text-[11px] text-[#B45309] mt-0.5 tabular-nums">
              {metrics.pendingVerification} pending verification
            </p>
          </div>
          <div className="bg-white border border-[#E2E0EC] rounded-xl p-4">
            <p className="text-xs text-[#6E6D82]">Finally Approved</p>
            <p className="font-display text-2xl font-bold text-[#114E0B] tabular-nums mt-1">
              {metrics.confirmedCount}
            </p>
            <p className="text-[11px] text-[#6E6D82] mt-0.5">Verified &amp; confirmed seats</p>
          </div>
          <div className="bg-white border border-[#E2E0EC] rounded-xl p-4">
            <p className="text-xs text-[#6E6D82]">Fees Received</p>
            <p className="font-display text-2xl font-bold text-[#2D2A6D] tabular-nums mt-1">
              {formatGbpFromPence(metrics.receivedPence)}
            </p>
            <p className="text-[11px] text-[#6E6D82] mt-0.5">Confirmed receipts</p>
          </div>
          <div className="bg-white border border-[#E2E0EC] rounded-xl p-4">
            <p className="text-xs text-[#6E6D82]">Active Sessions</p>
            <p className="font-display text-2xl font-bold text-[#14122B] tabular-nums mt-1">
              {metrics.openSessions} / {metrics.totalSessions}
            </p>
            <p className="text-[11px] text-[#6E6D82] mt-0.5">Open vs. scheduled dates</p>
          </div>
        </div>
      )}

      {/* Console Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E2E0EC] pb-3">
        {(
          [
            { id: 'applications', label: `Applications (${overview?.bookings.length ?? 0})` },
            { id: 'sessions', label: 'Sessions, Class Times & Gate' },
            { id: 'catalogue', label: 'Catalogue, Centres & Vouchers' },
            { id: 'audit', label: `Audit (${overview?.auditLogs.length ?? 0})` },
          ] as { id: AdminTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setError(null);
              setNotice(null);
            }}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-[#2D2A6D] text-white'
                : 'bg-white text-[#424155] border border-[#E2E0EC] hover:text-[#2D2A6D]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-3.5 bg-[#F8E4E4] border border-[#E5B8B8] rounded-lg text-sm text-[#3B0B0B] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 bg-[#CEF5CA] rounded-lg text-sm text-[#114E0B] flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB 1: APPLICATIONS */}
      {activeTab === 'applications' && overview && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-[#E2E0EC] rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-[#E2E0EC] space-y-2.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6E6D82] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={bookingSearch}
                  onChange={(e) => setBookingSearch(e.target.value)}
                  placeholder="Search reference, name, email..."
                  className="w-full h-8 pl-8 pr-3 text-xs bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-8 px-2 text-[11px] bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                >
                  <option value="all">All states</option>
                  <option value="payment_received">Paid — Pending</option>
                  <option value="under_review">Under Review</option>
                  <option value="confirmed">Approved</option>
                  <option value="awaiting_payment">Awaiting Pay</option>
                  <option value="rejected">Rejected</option>
                  <option value="cancelled">Cancelled</option>
                </select>
                <select
                  aria-label="Filter by centre"
                  value={bookingCentreFilter}
                  onChange={(e) => setBookingCentreFilter(e.target.value)}
                  className="h-8 px-2 text-[11px] bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                >
                  <option value="all">All centres</option>
                  {overview.centres.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.city}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by programme"
                  value={bookingProductFilter}
                  onChange={(e) => setBookingProductFilter(e.target.value)}
                  className="h-8 px-2 text-[11px] bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                >
                  <option value="all">All exams</option>
                  {overview.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredBookings.length === 0 ? (
              <div className="p-6 text-xs text-[#6E6D82]">No applications match these filters.</div>
            ) : (
              <div className="divide-y divide-[#E2E0EC] max-h-[680px] overflow-y-auto">
                {filteredBookings.map((b) => {
                  const session = overview.sessionOfferings.find(
                    (s) => s.id === b.sessionOfferingId,
                  );
                  const centre = overview.centres.find((c) => c.id === session?.centreId);
                  const product = overview.products.find((p) => p.id === b.productId);
                  const isSelected = selectedBooking?.id === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setSelectedBookingId(b.id);
                        setError(null);
                        setNotice(null);
                      }}
                      className={`w-full text-left p-4 transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#2D2A6D]/5' : 'hover:bg-[#F5F4F8]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#2D2A6D]">
                          {b.reference}
                        </span>
                        <span
                          className={`font-medium ${
                            b.status === 'confirmed'
                              ? 'text-[#114E0B]'
                              : b.status === 'payment_received'
                                ? 'text-[#DE0E7A]'
                                : b.status === 'rejected' || b.status === 'cancelled'
                                  ? 'text-[#B91C1C]'
                                  : 'text-[#6E6D82]'
                          }`}
                        >
                          {BOOKING_STATUS_META[b.status].label}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#14122B] mt-1">
                        {b.candidate.fullNameOnId}
                      </p>
                      <p className="text-xs text-[#6E6D82] mt-0.5 tabular-nums">
                        {product?.name ?? session?.code} · {centre?.city ?? 'Centre'} ·{' '}
                        {b.selectedClassTime} ·{' '}
                        {b.amountReceivedPence > 0
                          ? `Paid ${formatGbpFromPence(b.amountReceivedPence)}`
                          : 'Unpaid'}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {selectedBooking && (
            <div className="lg:col-span-7 bg-white border border-[#E2E0EC] rounded-xl p-6 space-y-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E0EC] pb-4">
                <div>
                  <p className="text-xs font-mono text-[#6E6D82]">
                    {selectedBooking.reference} · {selectedBooking.createdAt.slice(0, 10)} · Class{' '}
                    {selectedBooking.selectedClassTime}
                  </p>
                  <h2 className="font-display text-2xl font-bold text-[#14122B] mt-0.5">
                    {selectedBooking.candidate.fullNameOnId}
                  </h2>
                  <p className="text-xs text-[#424155]">
                    {selectedBooking.candidate.email} · {selectedBooking.candidate.mobile}
                  </p>
                </div>

                {/* Staged Sub-Tabs inside Booking Detail */}
                <div className="flex gap-1.5 bg-[#F5F4F8] p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setBookingSubTab('review')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                      bookingSubTab === 'review'
                        ? 'bg-white text-[#2D2A6D] shadow-xs'
                        : 'text-[#6E6D82]'
                    }`}
                  >
                    Review &amp; Class Time
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookingSubTab('quote')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                      bookingSubTab === 'quote'
                        ? 'bg-white text-[#2D2A6D] shadow-xs'
                        : 'text-[#6E6D82]'
                    }`}
                  >
                    Quote, Hold &amp; Payments
                  </button>
                </div>
              </div>

              {bookingSubTab === 'review' && (
                <div className="space-y-5">
                  <div
                    className={`p-3.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                      selectedBooking.status === 'confirmed'
                        ? 'bg-[#CEF5CA] border-[#9BD894] text-[#114E0B]'
                        : selectedBooking.amountReceivedPence > 0
                          ? 'bg-[#FCF8D8] border-[#E5D88B] text-[#5E5515]'
                          : 'bg-[#F5F4F8] border-[#E2E0EC] text-[#424155]'
                    }`}
                  >
                    <div>
                      <p className="font-semibold">
                        {selectedBooking.status === 'confirmed'
                          ? `Finally Approved · Paid ${formatGbpFromPence(selectedBooking.amountReceivedPence)}`
                          : selectedBooking.amountReceivedPence > 0
                            ? `Paid ${formatGbpFromPence(selectedBooking.amountReceivedPence)} — Ready for Verification & Final Approval`
                            : `Awaiting Learner Payment (${formatGbpFromPence(selectedBooking.quotedTotalPence)})`}
                      </p>
                      {selectedBooking.officeChecks.confirmedBy && (
                        <p className="mt-0.5 opacity-90">
                          Last checked by {selectedBooking.officeChecks.confirmedBy}
                        </p>
                      )}
                    </div>
                    <span className="font-mono">
                      {BOOKING_STATUS_META[selectedBooking.status].label}
                    </span>
                  </div>

                  {/* Assigned Class Time Editor */}
                  <div className="p-3.5 bg-[#F5F4F8] border border-[#E2E0EC] rounded-lg flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                    <div className="flex-1 space-y-1">
                      <label className="block text-xs font-semibold text-[#14122B]">
                        Assigned Class Time (Cohort: {selectedBookingSession?.code ?? 'N/A'})
                      </label>
                      <select
                        value={bookingClassTimeDraft}
                        onChange={(e) => setBookingClassTimeDraft(e.target.value)}
                        className="w-full sm:w-56 h-9 px-3 text-xs bg-white border border-[#D5D4E2] rounded-lg"
                      >
                        {(selectedBookingSession?.classTimes?.length
                          ? selectedBookingSession.classTimes
                          : [...DEFAULT_CLASS_TIMES]
                        ).map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setError(null);
                        try {
                          await adminUpdateBookingClassTime(
                            staff.token,
                            selectedBooking.id,
                            bookingClassTimeDraft,
                          );
                          await refreshOverview(staff.token);
                          setNotice(`Assigned class time ${bookingClassTimeDraft} to ${selectedBooking.reference}.`);
                        } catch (err) {
                          handleApiError(err, 'Could not update class time.');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-semibold text-[#2D2A6D] bg-white border border-[#D5D4E2] hover:bg-[#F5F4F8] rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Save Class Time
                    </button>
                  </div>

                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-[#6E6D82]">Pathway / Institution</dt>
                      <dd className="font-medium text-[#14122B] mt-0.5">
                        {selectedBooking.academic.universityOrCollege} —{' '}
                        {selectedBooking.academic.intendedFoundationCourse}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#6E6D82]">Exam / Qualification Format</dt>
                      <dd className="text-[#14122B] mt-0.5">
                        {selectedBooking.academic.exactTrinityQualificationFormat}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#6E6D82]">ID Type &amp; Expiry</dt>
                      <dd className="font-mono text-[#14122B] mt-0.5">
                        {selectedBooking.academic.idDocumentType} · exp.{' '}
                        {selectedBooking.academic.idDocumentExpiryDate}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#6E6D82]">English Level</dt>
                      <dd className="text-[#14122B] mt-0.5">
                        {selectedBooking.academic.currentEnglishLevelOrResult}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#6E6D82]">Address</dt>
                      <dd className="text-[#14122B] mt-0.5">
                        {selectedBooking.candidate.addressLine1}, {selectedBooking.candidate.city}{' '}
                        {selectedBooking.candidate.postcode}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#6E6D82]">Emergency Contact</dt>
                      <dd className="text-[#14122B] mt-0.5">
                        {selectedBooking.candidate.emergencyContactName} (
                        {selectedBooking.candidate.emergencyContactRelationship}) ·{' '}
                        {selectedBooking.candidate.emergencyContactPhone}
                      </dd>
                    </div>
                  </dl>

                  {/* Encrypted Support Note */}
                  <div className="p-3.5 bg-[#F5F4F8] border border-[#E2E0EC] rounded-lg space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#14122B]">
                        <Lock className="w-3.5 h-3.5 text-[#6E6D82]" />
                        Learning Support Note
                      </span>
                      {selectedBooking.support.hasAdjustmentNotes &&
                        !decryptedNote[selectedBooking.id] && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const text = await adminDecryptSupportNotes(
                                  staff.token,
                                  selectedBooking.id,
                                );
                                setDecryptedNote((prev) => ({
                                  ...prev,
                                  [selectedBooking.id]: text || 'No note stored.',
                                }));
                                await refreshOverview(staff.token);
                              } catch (err) {
                                handleApiError(err, 'Unable to decrypt.');
                              }
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2D40EA] hover:underline cursor-pointer"
                          >
                            <Unlock className="w-3 h-3" />
                            Decrypt (Audit Logged)
                          </button>
                        )}
                    </div>
                    <p className="text-xs text-[#424155]">
                      {decryptedNote[selectedBooking.id] ??
                        selectedBooking.support.adjustmentSummaryRedacted}
                    </p>
                  </div>

                  {/* Office Checks */}
                  <div className="space-y-3 pt-2 border-t border-[#E2E0EC]">
                    <p className="text-xs font-semibold text-[#14122B]">Verification Checklist</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checkEntry}
                          onChange={(e) => setCheckEntry(e.target.checked)}
                          className="h-4 w-4 rounded border-[#D5D4E2]"
                        />
                        <span>Entry requirement verified</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checkId}
                          onChange={(e) => setCheckId(e.target.checked)}
                          className="h-4 w-4 rounded border-[#D5D4E2]"
                        />
                        <span>ID type &amp; expiry verified</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checkFee}
                          onChange={(e) => setCheckFee(e.target.checked)}
                          className="h-4 w-4 rounded border-[#D5D4E2]"
                        />
                        <span>Payment verified</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checkExam}
                          onChange={(e) => setCheckExam(e.target.checked)}
                          className="h-4 w-4 rounded border-[#D5D4E2]"
                        />
                        <span>Exam provider slot confirmed</span>
                      </label>
                    </div>

                    <textarea
                      rows={2}
                      value={staffNotes}
                      onChange={(e) => setStaffNotes(e.target.value)}
                      placeholder="Verification notes..."
                      className="w-full p-2.5 text-xs bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                    />

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={
                          selectedBooking.status === 'confirmed' ||
                          selectedBooking.amountReceivedPence <= 0
                        }
                        onClick={async () => {
                          setError(null);
                          try {
                            await adminFinalApprove(staff.token, selectedBooking.id, {
                              entryRequirementChecked: true,
                              idTypeAndExpiryChecked: true,
                              feeConfirmed: true,
                              examProviderBooked: checkExam,
                              staffNotes,
                            });
                            await refreshOverview(staff.token);
                            setNotice('Application verified and Finally Approved.');
                          } catch (err) {
                            handleApiError(err, 'Final approval failed.');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#114E0B] hover:bg-[#0D3C08] disabled:bg-[#A6A4B8] rounded-lg cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {selectedBooking.status === 'confirmed'
                          ? 'Finally Approved'
                          : 'Verify & Final Approve'}
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await adminUpdateOfficeChecks(staff.token, selectedBooking.id, {
                              entryRequirementChecked: checkEntry,
                              idTypeAndExpiryChecked: checkId,
                              feeConfirmed: checkFee,
                              examProviderBooked: checkExam,
                              staffNotes,
                            });
                            await refreshOverview(staff.token);
                            setNotice('Verification checks saved.');
                          } catch (err) {
                            handleApiError(err, 'Save failed.');
                          }
                        }}
                        className="px-3.5 py-2 text-xs font-semibold text-[#2D2A6D] border border-[#D5D4E2] hover:bg-[#F5F4F8] rounded-lg cursor-pointer"
                      >
                        Save Checks
                      </button>

                      {(
                        [
                          { next: 'rejected', label: 'Reject' },
                          { next: 'withdrawn', label: 'Withdraw' },
                          { next: 'cancelled', label: 'Cancel' },
                        ] as { next: Extract<BookingStatus, 'rejected' | 'withdrawn' | 'cancelled'>; label: string }[]
                      ).map((act) => (
                        <button
                          key={act.next}
                          type="button"
                          onClick={async () => {
                            setError(null);
                            try {
                              await adminReviewApplication(
                                staff.token,
                                selectedBooking.id,
                                act.next,
                                staffNotes,
                              );
                              await refreshOverview(staff.token);
                              setNotice(`Application marked ${BOOKING_STATUS_META[act.next].label}.`);
                            } catch (err) {
                              handleApiError(err, 'Action failed.');
                            }
                          }}
                          className="px-3 py-2 text-xs font-semibold text-[#3B0B0B] border border-[#E5B8B8] rounded-lg hover:bg-[#F8E4E4] cursor-pointer"
                        >
                          {act.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {bookingSubTab === 'quote' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-[#6E6D82] mb-1">Training Fee (£)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={trainingFeeGbp}
                        onChange={(e) => setTrainingFeeGbp(e.target.value)}
                        className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[#6E6D82] mb-1">Exam Fee (£)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={examFeeGbp}
                        onChange={(e) => setExamFeeGbp(e.target.value)}
                        className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[#6E6D82] mb-1">Tax Treatment</label>
                      <input
                        type="text"
                        value={taxTreatment}
                        onChange={(e) => setTaxTreatment(e.target.value)}
                        className="w-full h-9 px-3 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[#6E6D82] mb-1">Voucher (Optional)</label>
                      <input
                        type="text"
                        value={quoteVoucherCode}
                        onChange={(e) => setQuoteVoucherCode(e.target.value.toUpperCase())}
                        placeholder="FOUNDATION10"
                        className="w-full h-9 px-3 font-mono uppercase bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={async () => {
                        setError(null);
                        try {
                          await adminIssueQuote(staff.token, selectedBooking.id, {
                            trainingFeePence: Math.round(Number(trainingFeeGbp) * 100),
                            examFeePence: Math.round(Number(examFeeGbp) * 100),
                            taxTreatment,
                            voucherCode: quoteVoucherCode || undefined,
                          });
                          await refreshOverview(staff.token);
                          setNotice('Application approved and GBP fee quote issued.');
                        } catch (err) {
                          handleApiError(err, 'Quote failed.');
                        }
                      }}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] rounded-lg cursor-pointer"
                    >
                      Approve &amp; Issue Quote
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        setError(null);
                        try {
                          await adminCreatePaymentHold(staff.token, selectedBooking.id);
                          await refreshOverview(staff.token);
                          setNotice('15-minute transactional seat hold created.');
                        } catch (err) {
                          handleApiError(err, 'Hold failed.');
                        }
                      }}
                      className="px-4 py-2 text-xs font-semibold text-[#2D2A6D] border border-[#D5D4E2] hover:bg-[#F5F4F8] rounded-lg cursor-pointer"
                    >
                      Create 15-Min Hold
                    </button>
                  </div>

                  {staff.role === 'centre_manager' && (
                    <div className="pt-3 border-t border-[#E2E0EC] flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={manualPaymentRef}
                        onChange={(e) => setManualPaymentRef(e.target.value)}
                        placeholder="BACS / Manual Reference"
                        className="h-9 px-3 text-xs font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await adminManualPayment(
                              staff.token,
                              selectedBooking.id,
                              manualPaymentRef,
                            );
                            await refreshOverview(staff.token);
                            setNotice('Manual payment confirmed and seat allocated.');
                          } catch (err) {
                            handleApiError(err, 'Manual payment failed.');
                          }
                        }}
                        className="px-3.5 py-2 text-xs font-semibold text-[#DE0E7A] border border-[#DE0E7A] hover:bg-[#DE0E7A]/5 rounded-lg cursor-pointer"
                      >
                        Confirm Manual Payment
                      </button>
                    </div>
                  )}

                  {/* Payment History Table */}
                  <div className="pt-3 border-t border-[#E2E0EC] space-y-2">
                    <p className="text-xs font-semibold text-[#14122B]">Recorded Payments</p>
                    {selectedBookingPayments.length === 0 ? (
                      <p className="text-xs text-[#6E6D82]">No payment attempts recorded yet.</p>
                    ) : (
                      <div className="divide-y divide-[#E2E0EC] border border-[#E2E0EC] rounded-lg text-xs">
                        {selectedBookingPayments.map((p) => (
                          <div key={p.id} className="px-3 py-2 flex items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-semibold text-[#14122B]">
                                {p.providerReference}
                              </span>
                              <span className="text-[#6E6D82] ml-2">({p.provider})</span>
                            </div>
                            <div className="font-mono tabular-nums">
                              <span className="mr-3">{formatGbpFromPence(p.amountPence)}</span>
                              <span
                                className={
                                  p.status === 'succeeded' ? 'text-[#114E0B]' : 'text-[#B91C1C]'
                                }
                              >
                                {p.status.toUpperCase()}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SESSIONS, CLASS TIMES & PUBLICATION GATE */}
      {activeTab === 'sessions' && overview && (
        <div className="space-y-6">
          {/* Add Available Date Toolbar & Form */}
          <div className="bg-white border border-[#E2E0EC] rounded-xl p-5 space-y-4 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#14122B]">
                  Institute-Available Dates &amp; Assigned Class Times
                </h2>
                <p className="text-xs text-[#6E6D82]">
                  Publish cohorts and assign selectable Class Times (default: 9:00 am &amp; 11:00
                  am) shown to learners on Step 03.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddDateForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#DE0E7A] hover:bg-[#C10A69] rounded-lg cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                <Plus className="w-3.5 h-3.5" />
                {showAddDateForm ? 'Close Add Date' : 'Add Available Date'}
              </button>
            </div>

            {showAddDateForm && (
              <form
                onSubmit={handleCreateAvailableDate}
                className="pt-4 border-t border-[#E2E0EC] space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-[#424155] mb-1">Programme *</label>
                    <select
                      value={newDateForm.productId}
                      onChange={(e) =>
                        setNewDateForm((f) => ({ ...f, productId: e.target.value }))
                      }
                      className="w-full h-9 px-3 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                    >
                      {overview.products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#424155] mb-1">Location *</label>
                    <select
                      value={newDateForm.centreId}
                      onChange={(e) =>
                        setNewDateForm((f) => ({ ...f, centreId: e.target.value }))
                      }
                      className="w-full h-9 px-3 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                    >
                      {overview.centres.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.city}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#424155] mb-1">
                      Start Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={newDateForm.courseStartDate}
                      onChange={(e) => handleNewStartDateChange(e.target.value)}
                      className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#424155] mb-1">End Date</label>
                    <input
                      type="date"
                      value={newDateForm.courseEndDate}
                      onChange={(e) =>
                        setNewDateForm((f) => ({ ...f, courseEndDate: e.target.value }))
                      }
                      className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#424155] mb-1">Exam Date</label>
                    <input
                      type="date"
                      value={newDateForm.examDate}
                      onChange={(e) =>
                        setNewDateForm((f) => ({ ...f, examDate: e.target.value }))
                      }
                      className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[#6E6D82] mb-1">Seat Capacity (Optional)</label>
                    <input
                      type="number"
                      min={1}
                      value={newDateForm.seatCapacity}
                      onChange={(e) =>
                        setNewDateForm((f) => ({ ...f, seatCapacity: e.target.value }))
                      }
                      placeholder="Set now or via Gate"
                      className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[#6E6D82] mb-1">Venue Name (Optional)</label>
                    <input
                      type="text"
                      value={newDateForm.venueName}
                      onChange={(e) =>
                        setNewDateForm((f) => ({ ...f, venueName: e.target.value }))
                      }
                      placeholder="Confirmed prior to payment"
                      className="w-full h-9 px-3 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[#6E6D82] mb-1">Venue Address (Optional)</label>
                    <input
                      type="text"
                      value={newDateForm.venueAddress}
                      onChange={(e) =>
                        setNewDateForm((f) => ({ ...f, venueAddress: e.target.value }))
                      }
                      placeholder="Street & postcode"
                      className="w-full h-9 px-3 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                    />
                  </div>
                </div>

                {/* Assign Class Times on Creation */}
                <div className="p-3.5 bg-[#F5F4F8] border border-[#E2E0EC] rounded-lg space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#14122B]">
                      Assigned Class Times (Step 03 Dropdown Options)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setNewDateForm((f) => ({ ...f, classTimes: [...DEFAULT_CLASS_TIMES] }))
                      }
                      className="text-[11px] font-semibold text-[#2D40EA] hover:underline cursor-pointer"
                    >
                      Reset to default (9:00 am, 11:00 am)
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {newDateForm.classTimes.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-[#D5D4E2] rounded-md font-mono text-[#14122B]"
                      >
                        {t}
                        <button
                          type="button"
                          onClick={() =>
                            setNewDateForm((f) => ({
                              ...f,
                              classTimes: f.classTimes.filter((x) => x !== t),
                            }))
                          }
                          aria-label={`Remove ${t}`}
                          className="text-[#6E6D82] hover:text-[#B91C1C] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 pt-1 max-w-sm">
                    <input
                      type="text"
                      value={newClassTimeInput}
                      onChange={(e) => setNewClassTimeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addClassTimeToList(
                            newClassTimeInput,
                            newDateForm.classTimes,
                            (next) => setNewDateForm((f) => ({ ...f, classTimes: next })),
                            () => setNewClassTimeInput(''),
                          );
                        }
                      }}
                      placeholder="Add time e.g. 2:00 pm"
                      className="flex-1 h-8 px-2.5 bg-white border border-[#D5D4E2] rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        addClassTimeToList(
                          newClassTimeInput,
                          newDateForm.classTimes,
                          (next) => setNewDateForm((f) => ({ ...f, classTimes: next })),
                          () => setNewClassTimeInput(''),
                        )
                      }
                      className="px-3 h-8 text-xs font-semibold text-[#2D2A6D] bg-white border border-[#D5D4E2] rounded-lg hover:bg-[#F5F4F8] cursor-pointer"
                    >
                      Add Time
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setShowAddDateForm(false)}
                    className="px-4 py-2 text-xs font-medium text-[#424155] border border-[#D5D4E2] rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creatingDate}
                    className="px-5 py-2 text-xs font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] disabled:bg-[#A6A4B8] rounded-lg cursor-pointer"
                  >
                    {creatingDate ? 'Adding...' : 'Publish Available Date'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Session Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter sessions by programme"
              value={sessionProductFilter}
              onChange={(e) => setSessionProductFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white border border-[#D5D4E2] rounded-lg"
            >
              <option value="all">All programmes</option>
              {overview.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter sessions by centre"
              value={sessionCentreFilter}
              onChange={(e) => setSessionCentreFilter(e.target.value)}
              className="h-9 px-3 text-xs bg-white border border-[#D5D4E2] rounded-lg"
            >
              <option value="all">All centres</option>
              {overview.centres.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.city}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white border border-[#E2E0EC] rounded-xl overflow-x-auto shadow-sm">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E0EC] bg-[#F5F4F8] text-[#6E6D82] uppercase">
                  <th className="py-3 px-4 font-semibold">Programme</th>
                  <th className="py-3 px-4 font-semibold">Location</th>
                  <th className="py-3 px-4 font-semibold">Dates</th>
                  <th className="py-3 px-4 font-semibold">Class Times</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Seats (H/C/Cap)</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E0EC]">
                {filteredSessions.map((s) => {
                  const centre = overview.centres.find((c) => c.id === s.centreId);
                  const product = overview.products.find((p) => p.id === s.productId);
                  const times =
                    Array.isArray(s.classTimes) && s.classTimes.length > 0
                      ? s.classTimes
                      : [...DEFAULT_CLASS_TIMES];
                  return (
                    <tr key={s.id} className="hover:bg-[#F5F4F8]/50">
                      <td className="py-3 px-4 font-semibold text-[#2D2A6D]">
                        <div>{product?.name}</div>
                        <div className="font-mono text-[11px] font-normal text-[#6E6D82]">
                          {s.code}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#14122B]">{centre?.city}</td>
                      <td className="py-3 px-4 tabular-nums">
                        {formatUkDateRange(s.courseStartDate, s.courseEndDate)} (Exam{' '}
                        {formatUkDate(s.examDate)})
                      </td>
                      <td className="py-3 px-4 font-mono text-[#14122B]">{times.join(', ')}</td>
                      <td className="py-3 px-4 font-semibold">
                        <span
                          className={
                            s.status === 'open'
                              ? 'text-[#114E0B]'
                              : s.status === 'proposed'
                                ? 'text-[#5E5515]'
                                : 'text-[#3B0B0B]'
                          }
                        >
                          {s.status.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        {s.seatsHeld} / {s.seatsConfirmed} / {s.seatCapacity ?? 'Unset'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openSessionEditor(s)}
                            className="px-3 py-1.5 text-xs font-semibold text-[#2D2A6D] border border-[#D5D4E2] rounded-lg hover:bg-[#F5F4F8] cursor-pointer"
                          >
                            Configure / Class Times
                          </button>
                          <button
                            type="button"
                            title="Delete session (if no bookings)"
                            onClick={async () => {
                              setError(null);
                              setNotice(null);
                              try {
                                await adminDeleteSession(staff.token, s.id);
                                if (editingSessionId === s.id) setEditingSessionId(null);
                                await refreshOverview(staff.token);
                                setNotice(`Removed session ${s.code}.`);
                              } catch (err) {
                                handleApiError(err, 'Could not delete session.');
                              }
                            }}
                            className="p-1.5 text-[#6E6D82] hover:text-[#B91C1C] border border-[#E2E0EC] rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {editingSessionId && (
            <div className="bg-white border border-[#E2E0EC] rounded-xl p-6 space-y-5 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#E2E0EC] pb-3">
                <div>
                  <h2 className="font-display text-xl font-bold text-[#14122B]">
                    Cohort Class Times &amp; Publication Gate
                  </h2>
                  <p className="text-xs text-[#6E6D82]">
                    Configure venue, dates, capacity, assigned class times, and fees.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingSessionId(null)}
                  className="text-xs font-medium text-[#6E6D82] hover:text-[#14122B] cursor-pointer"
                >
                  Close
                </button>
              </div>

              {/* Live Gate Readiness Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                {gateChecklist.map((g) => (
                  <div
                    key={g.label}
                    className={`px-2.5 py-2 rounded-lg border flex items-center gap-1.5 ${
                      g.ok
                        ? 'border-[#9BD894] bg-[#CEF5CA]/40 text-[#114E0B]'
                        : 'border-[#E2E0EC] bg-[#F5F4F8] text-[#6E6D82]'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{g.label}</span>
                  </div>
                ))}
              </div>

              {/* Class Times Assignment Section */}
              <div className="p-4 bg-[#F5F4F8] border border-[#E2E0EC] rounded-lg space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#14122B]">
                    Assigned Class Times (Selectable on Step 03 Apply Dropdown)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSessionForm((f) => ({ ...f, classTimes: [...DEFAULT_CLASS_TIMES] }))
                    }
                    className="text-[11px] font-semibold text-[#2D40EA] hover:underline cursor-pointer"
                  >
                    Reset to default (9:00 am, 11:00 am)
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {sessionForm.classTimes.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-[#D5D4E2] rounded-md font-mono text-[#14122B]"
                    >
                      {t}
                      <button
                        type="button"
                        onClick={() =>
                          setSessionForm((f) => ({
                            ...f,
                            classTimes: f.classTimes.filter((x) => x !== t),
                          }))
                        }
                        aria-label={`Remove ${t}`}
                        className="text-[#6E6D82] hover:text-[#B91C1C] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-1 max-w-sm">
                  <input
                    type="text"
                    value={editClassTimeInput}
                    onChange={(e) => setEditClassTimeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addClassTimeToList(
                          editClassTimeInput,
                          sessionForm.classTimes,
                          (next) => setSessionForm((f) => ({ ...f, classTimes: next })),
                          () => setEditClassTimeInput(''),
                        );
                      }
                    }}
                    placeholder="Add class time e.g. 2:00 pm"
                    className="flex-1 h-8 px-2.5 bg-white border border-[#D5D4E2] rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      addClassTimeToList(
                        editClassTimeInput,
                        sessionForm.classTimes,
                        (next) => setSessionForm((f) => ({ ...f, classTimes: next })),
                        () => setEditClassTimeInput(''),
                      )
                    }
                    className="px-3 h-8 text-xs font-semibold text-[#2D2A6D] bg-white border border-[#D5D4E2] rounded-lg hover:bg-[#F5F4F8] cursor-pointer"
                  >
                    Add Time
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block text-[#6E6D82] mb-1">Course Start Date</label>
                  <input
                    type="date"
                    value={sessionForm.courseStartDate}
                    onChange={(e) =>
                      setSessionForm((f) => ({ ...f, courseStartDate: e.target.value }))
                    }
                    className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#6E6D82] mb-1">Course End Date</label>
                  <input
                    type="date"
                    value={sessionForm.courseEndDate}
                    onChange={(e) =>
                      setSessionForm((f) => ({ ...f, courseEndDate: e.target.value }))
                    }
                    className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#6E6D82] mb-1">Exam Date</label>
                  <input
                    type="date"
                    value={sessionForm.examDate}
                    onChange={(e) => setSessionForm((f) => ({ ...f, examDate: e.target.value }))}
                    className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#6E6D82] mb-1">Venue Name</label>
                  <input
                    type="text"
                    value={sessionForm.venueName}
                    onChange={(e) => setSessionForm((f) => ({ ...f, venueName: e.target.value }))}
                    className="w-full h-9 px-3 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[#6E6D82] mb-1">Full Venue Address</label>
                  <input
                    type="text"
                    value={sessionForm.venueAddress}
                    onChange={(e) =>
                      setSessionForm((f) => ({ ...f, venueAddress: e.target.value }))
                    }
                    className="w-full h-9 px-3 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#6E6D82] mb-1">Seat Capacity</label>
                  <input
                    type="number"
                    min={1}
                    value={sessionForm.seatCapacity}
                    onChange={(e) =>
                      setSessionForm((f) => ({ ...f, seatCapacity: e.target.value }))
                    }
                    className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#6E6D82] mb-1">Daily Start Time</label>
                  <input
                    type="time"
                    value={sessionForm.trainingStartTime}
                    onChange={(e) =>
                      setSessionForm((f) => ({ ...f, trainingStartTime: e.target.value }))
                    }
                    className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#6E6D82] mb-1">Daily End Time</label>
                  <input
                    type="time"
                    value={sessionForm.trainingEndTime}
                    onChange={(e) =>
                      setSessionForm((f) => ({ ...f, trainingEndTime: e.target.value }))
                    }
                    className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#6E6D82] mb-1">Break Arrangements</label>
                  <input
                    type="text"
                    value={sessionForm.breakArrangements}
                    onChange={(e) =>
                      setSessionForm((f) => ({ ...f, breakArrangements: e.target.value }))
                    }
                    className="w-full h-9 px-3 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#6E6D82] mb-1">Exam Reporting Time</label>
                  <input
                    type="time"
                    value={sessionForm.examReportingTime}
                    onChange={(e) =>
                      setSessionForm((f) => ({ ...f, examReportingTime: e.target.value }))
                    }
                    className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#6E6D82] mb-1">Training Fee (£)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={sessionForm.trainingFeeGbp}
                    onChange={(e) =>
                      setSessionForm((f) => ({ ...f, trainingFeeGbp: e.target.value }))
                    }
                    className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[#6E6D82] mb-1">Exam Fee (£)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={sessionForm.examFeeGbp}
                    onChange={(e) => setSessionForm((f) => ({ ...f, examFeeGbp: e.target.value }))}
                    className="w-full h-9 px-3 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-2 text-xs pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sessionForm.writtenConfirmationReceived}
                    onChange={(e) =>
                      setSessionForm((f) => ({
                        ...f,
                        writtenConfirmationReceived: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 rounded border-[#D5D4E2]"
                  />
                  <span>Written confirmation received from Al-Hayat &amp; exam provider</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sessionForm.confirmEligibilityRule}
                    onChange={(e) =>
                      setSessionForm((f) => ({
                        ...f,
                        confirmEligibilityRule: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 rounded border-[#D5D4E2]"
                  />
                  <span>Eligibility rule &amp; accepted qualification format signed off by owner</span>
                </label>
              </div>

              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => handleSaveSession()}
                  className="px-4 py-2 text-xs font-semibold text-[#424155] border border-[#D5D4E2] rounded-lg hover:bg-[#F5F4F8] cursor-pointer"
                >
                  Save Changes
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveSession('open')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] rounded-lg cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Validate Gate &amp; Open Session
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveSession('closed')}
                  className="px-3.5 py-2 text-xs font-semibold text-[#3B0B0B] border border-[#E5B8B8] rounded-lg hover:bg-[#F8E4E4] cursor-pointer"
                >
                  Close Session
                </button>
              </div>
            </div>
          )}

          <IntakePlaceholdersGrid
            intakes={overview.intakes}
            centres={overview.centres}
            token={staff.token}
            onUpdated={() => refreshOverview(staff.token)}
            onError={(msg) => setError(msg)}
            onQuickCreate={(intake) => {
              setNewDateForm((f) => ({
                ...f,
                centreId: intake.centreId,
                courseStartDate: intake.proposedCourseStartDate || '2027-04-05',
                courseEndDate: intake.proposedCourseEndDate || '2027-04-08',
                examDate: intake.proposedExamDate || '2027-04-09',
              }));
              setShowAddDateForm(true);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </div>
      )}

      {/* TAB 3: CATALOGUE, CENTRES & VOUCHERS */}
      {activeTab === 'catalogue' && overview && (
        <div className="space-y-6">
          {/* Centres & Default Venues */}
          <div className="bg-white border border-[#E2E0EC] rounded-xl p-6 space-y-4 shadow-sm">
            <h2 className="font-display text-lg font-bold text-[#14122B]">
              Centres &amp; Default Venues
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {overview.centres.map((c) => {
                const draft = centreDrafts[c.id] ?? {
                  venueName: c.venueName || '',
                  venueAddress: c.venueAddress || '',
                  postcode: c.postcode || '',
                  active: c.active,
                };
                return (
                  <div key={c.id} className="p-4 border border-[#E2E0EC] rounded-lg space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-[#14122B]">
                        {c.name} ({c.code})
                      </span>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.active}
                          onChange={(e) =>
                            setCentreDrafts((prev) => ({
                              ...prev,
                              [c.id]: { ...draft, active: e.target.checked },
                            }))
                          }
                          className="h-3.5 w-3.5 rounded"
                        />
                        <span>Active</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      value={draft.venueName}
                      onChange={(e) =>
                        setCentreDrafts((prev) => ({
                          ...prev,
                          [c.id]: { ...draft, venueName: e.target.value },
                        }))
                      }
                      placeholder="Default Venue Name"
                      className="w-full h-8 px-2.5 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={draft.venueAddress}
                        onChange={(e) =>
                          setCentreDrafts((prev) => ({
                            ...prev,
                            [c.id]: { ...draft, venueAddress: e.target.value },
                          }))
                        }
                        placeholder="Street Address"
                        className="col-span-2 h-8 px-2.5 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                      />
                      <input
                        type="text"
                        value={draft.postcode}
                        onChange={(e) =>
                          setCentreDrafts((prev) => ({
                            ...prev,
                            [c.id]: { ...draft, postcode: e.target.value },
                          }))
                        }
                        placeholder="Postcode"
                        className="h-8 px-2.5 font-mono uppercase bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setError(null);
                        try {
                          await adminUpdateCentre(staff.token, c.id, draft);
                          await refreshOverview(staff.token);
                          setNotice(`Saved venue settings for ${c.name}.`);
                        } catch (err) {
                          handleApiError(err, 'Failed to update centre.');
                        }
                      }}
                      className="px-3 py-1.5 font-semibold text-[#2D2A6D] border border-[#D5D4E2] rounded-lg hover:bg-[#F5F4F8] cursor-pointer"
                    >
                      Save Centre
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Programmes */}
            <div className="bg-white border border-[#E2E0EC] rounded-xl p-6 space-y-3 shadow-sm">
              <h2 className="font-display text-lg font-bold text-[#14122B]">
                Active Exam &amp; Class Catalogue
              </h2>
              <div className="divide-y divide-[#E2E0EC] text-xs">
                {overview.products.map((p) => (
                  <div key={p.id} className="py-3 flex items-start justify-between gap-4">
                    <div>
                      <p className="font-semibold text-[#14122B]">{p.name}</p>
                      <p className="text-[#6E6D82] mt-0.5">{p.description}</p>
                      <p className="text-[11px] font-mono text-[#6E6D82] mt-1">
                        {p.code} · {p.guidedLearningHours ?? 20} GLH
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setError(null);
                        try {
                          await adminUpdateProduct(staff.token, p.id, { active: !p.active });
                          await refreshOverview(staff.token);
                          setNotice(
                            `${p.name} is now ${!p.active ? 'active in public finder' : 'hidden from public finder'}.`,
                          );
                        } catch (err) {
                          handleApiError(err, 'Failed to update programme.');
                        }
                      }}
                      className={`px-3 py-1.5 font-semibold rounded-lg border shrink-0 cursor-pointer ${
                        p.active
                          ? 'text-[#114E0B] border-[#9BD894] bg-[#CEF5CA]/40'
                          : 'text-[#6E6D82] border-[#D5D4E2] bg-[#F5F4F8]'
                      }`}
                    >
                      {p.active ? 'Active' : 'Paused'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-6">
              {/* Vouchers */}
              <div className="bg-white border border-[#E2E0EC] rounded-xl p-6 space-y-4 shadow-sm">
                <h2 className="font-display text-lg font-bold text-[#14122B]">
                  Discount Vouchers
                </h2>
                <div className="divide-y divide-[#E2E0EC] text-xs">
                  {overview.vouchers.map((v) => (
                    <div key={v.id} className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-mono font-semibold text-[#2D2A6D]">
                          {v.code} ·{' '}
                          {v.discountType === 'percent'
                            ? `${v.discountValue}% off`
                            : formatGbpFromPence(v.discountValue)}
                        </p>
                        <p className="text-[#6E6D82]">{v.description}</p>
                        <p className="text-[11px] font-mono text-[#6E6D82]">
                          Used {v.redemptionsUsed}/{v.maxRedemptions} · Exp {v.expiresAt}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await adminUpdateVoucher(staff.token, v.id, { active: !v.active });
                            await refreshOverview(staff.token);
                            setNotice(`Voucher ${v.code} ${!v.active ? 'activated' : 'paused'}.`);
                          } catch (err) {
                            handleApiError(err, 'Failed to update voucher.');
                          }
                        }}
                        className={`px-3 py-1.5 font-semibold rounded-lg border shrink-0 cursor-pointer ${
                          v.active
                            ? 'text-[#114E0B] border-[#9BD894] bg-[#CEF5CA]/40'
                            : 'text-[#6E6D82] border-[#D5D4E2] bg-[#F5F4F8]'
                        }`}
                      >
                        {v.active ? 'Active' : 'Paused'}
                      </button>
                    </div>
                  ))}
                </div>

                {/* Create Voucher Form */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setError(null);
                    try {
                      await adminCreateVoucher(staff.token, {
                        code: newVoucherForm.code,
                        description: newVoucherForm.description,
                        discountType: newVoucherForm.discountType,
                        discountValue:
                          newVoucherForm.discountType === 'fixed_pence'
                            ? Math.round(Number(newVoucherForm.discountValue) * 100)
                            : Math.round(Number(newVoucherForm.discountValue)),
                        maxRedemptions: Number(newVoucherForm.maxRedemptions),
                        expiresAt: newVoucherForm.expiresAt,
                      });
                      await refreshOverview(staff.token);
                      setNewVoucherForm({
                        code: '',
                        description: '',
                        discountType: 'percent',
                        discountValue: '10',
                        maxRedemptions: '50',
                        expiresAt: '2027-12-31',
                      });
                      setNotice('Created new discount voucher.');
                    } catch (err) {
                      handleApiError(err, 'Could not create voucher.');
                    }
                  }}
                  className="pt-3 border-t border-[#E2E0EC] grid grid-cols-2 gap-2 text-xs"
                >
                  <input
                    type="text"
                    required
                    value={newVoucherForm.code}
                    onChange={(e) =>
                      setNewVoucherForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))
                    }
                    placeholder="Code (e.g. WORK20)"
                    className="h-8 px-2.5 font-mono uppercase bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                  <input
                    type="text"
                    required
                    value={newVoucherForm.description}
                    onChange={(e) =>
                      setNewVoucherForm((f) => ({ ...f, description: e.target.value }))
                    }
                    placeholder="Description"
                    className="h-8 px-2.5 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                  <select
                    value={newVoucherForm.discountType}
                    onChange={(e) =>
                      setNewVoucherForm((f) => ({
                        ...f,
                        discountType: e.target.value as 'percent' | 'fixed_pence',
                      }))
                    }
                    className="h-8 px-2 bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  >
                    <option value="percent">Percent (%)</option>
                    <option value="fixed_pence">Fixed (£)</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    required
                    value={newVoucherForm.discountValue}
                    onChange={(e) =>
                      setNewVoucherForm((f) => ({ ...f, discountValue: e.target.value }))
                    }
                    placeholder="Value"
                    className="h-8 px-2.5 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                  <button
                    type="submit"
                    className="col-span-2 h-8 text-xs font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] rounded-lg cursor-pointer"
                  >
                    Create Voucher
                  </button>
                </form>
              </div>

              {/* Add-Ons */}
              <div className="bg-white border border-[#E2E0EC] rounded-xl p-6 space-y-3 shadow-sm">
                <h2 className="font-display text-lg font-bold text-[#14122B]">Commercial Add-Ons</h2>
                <div className="divide-y divide-[#E2E0EC] text-xs">
                  {overview.addons.map((a) => (
                    <div key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[#14122B]">{a.name}</p>
                        <p className="text-[#6E6D82]">{a.description}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="0.01"
                          value={addonPricesGbp[a.id] ?? ''}
                          onChange={(e) =>
                            setAddonPricesGbp((prev) => ({ ...prev, [a.id]: e.target.value }))
                          }
                          placeholder="£"
                          className="w-20 h-8 px-2 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            setError(null);
                            try {
                              const val = addonPricesGbp[a.id]?.trim();
                              const pricePence = val ? Math.round(Number(val) * 100) : null;
                              await adminUpdateAddon(staff.token, a.id, {
                                pricePence,
                                active: !a.active,
                                commerciallyConfirmed: pricePence !== null && !a.active,
                              });
                              await refreshOverview(staff.token);
                              setNotice(`Updated add-on ${a.name}.`);
                            } catch (err) {
                              handleApiError(err, 'Failed to update add-on.');
                            }
                          }}
                          className="px-2.5 h-8 font-semibold text-[#2D2A6D] border border-[#D5D4E2] rounded-lg hover:bg-[#F5F4F8] cursor-pointer"
                        >
                          {a.active ? 'Save & Pause' : 'Save & Activate'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Eligibility Rules */}
          <div className="bg-white border border-[#E2E0EC] rounded-xl p-6 space-y-3 shadow-sm">
            <h2 className="font-display text-lg font-bold text-[#14122B]">
              Eligibility Rules &amp; Owner Sign-Off
            </h2>
            <div className="divide-y divide-[#E2E0EC] text-xs">
              {overview.eligibilityRules.map((rule) => (
                <div key={rule.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-[#14122B]">{rule.title}</p>
                    <p className="text-[#6E6D82] mt-0.5">
                      Version: {rule.version} ·{' '}
                      {rule.confirmedByOwner
                        ? `Confirmed by ${rule.owner} (${rule.effectiveDate})`
                        : 'Pending Owner Confirmation'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setError(null);
                      try {
                        await adminUpdateEligibilityRule(staff.token, rule.id, {
                          confirmedByOwner: !rule.confirmedByOwner,
                          version: !rule.confirmedByOwner ? '2027.1-Confirmed' : 'Phase-1-Draft',
                        });
                        await refreshOverview(staff.token);
                        setNotice(`Updated sign-off for ${rule.title}.`);
                      } catch (err) {
                        handleApiError(err, 'Failed to update rule.');
                      }
                    }}
                    className={`px-3.5 py-1.5 font-semibold rounded-lg border shrink-0 cursor-pointer ${
                      rule.confirmedByOwner
                        ? 'text-[#114E0B] border-[#9BD894] bg-[#CEF5CA]/40'
                        : 'text-[#2D2A6D] border-[#D5D4E2] hover:bg-[#F5F4F8]'
                    }`}
                  >
                    {rule.confirmedByOwner ? 'Owner Confirmed' : 'Confirm Rule as Owner'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: AUDIT TRAIL */}
      {activeTab === 'audit' && overview && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-3.5 h-3.5 text-[#6E6D82] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter audit logs by actor, action, or reference..."
              className="w-full h-9 pl-8 pr-3 text-xs bg-white border border-[#D5D4E2] rounded-lg"
            />
          </div>

          <div className="bg-white border border-[#E2E0EC] rounded-xl overflow-x-auto shadow-sm">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E0EC] bg-[#F5F4F8] text-[#6E6D82] uppercase">
                  <th className="py-3 px-4 font-semibold">Timestamp</th>
                  <th className="py-3 px-4 font-semibold">Actor</th>
                  <th className="py-3 px-4 font-semibold">Action</th>
                  <th className="py-3 px-4 font-semibold">Reference</th>
                  <th className="py-3 px-4 font-semibold">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E0EC]">
                {filteredAuditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-[#6E6D82] whitespace-nowrap">
                      {log.createdAt.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="py-2.5 px-4 text-[#14122B]">{log.actorLabel}</td>
                    <td className="py-2.5 px-4 font-mono text-[#14122B]">{log.action}</td>
                    <td className="py-2.5 px-4 font-mono text-[#2D2A6D]">
                      {log.bookingReference ?? '—'}
                    </td>
                    <td className="py-2.5 px-4 text-[#424155]">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {loading && !overview && (
        <div className="p-8 bg-white border border-[#E2E0EC] rounded-xl text-sm text-[#6E6D82]">
          Loading staff console...
        </div>
      )}
    </div>
  );
}

function IntakePlaceholdersGrid({
  intakes,
  centres,
  token,
  onUpdated,
  onError,
  onQuickCreate,
}: {
  intakes: AdminOverviewResponse['intakes'];
  centres: AdminOverviewResponse['centres'];
  token: string;
  onUpdated: () => Promise<void>;
  onError: (msg: string) => void;
  onQuickCreate: (intake: AdminOverviewResponse['intakes'][number]) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [startDate, setStartDate] = useState('2027-04-05');
  const [endDate, setEndDate] = useState('2027-04-08');
  const [examDate, setExamDate] = useState('2027-04-09');
  const [saving, setSaving] = useState(false);

  return (
    <div className="bg-white border border-[#E2E0EC] rounded-xl p-6 space-y-4 shadow-sm">
      <h3 className="font-display text-lg font-bold text-[#14122B]">
        2027 Annual Intakes (16 Slots)
      </h3>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        {intakes.map((intake) => {
          const centre = centres.find((c) => c.id === intake.centreId);
          const isEditing = editingId === intake.id;
          return (
            <div
              key={intake.id}
              className="p-3.5 border border-[#E2E0EC] rounded-lg text-xs space-y-2"
            >
              <p className="font-semibold text-[#14122B]">
                {centre?.city} · {intake.label}
              </p>
              <p className="font-mono text-[#6E6D82]">
                {intake.proposedCourseStartDate
                  ? formatUkDateRange(
                      intake.proposedCourseStartDate,
                      intake.proposedCourseEndDate,
                    )
                  : 'Dates unset'}
              </p>
              {isEditing ? (
                <div className="space-y-2 pt-2 border-t border-[#E2E0EC]">
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full h-7 px-2 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded"
                  />
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full h-7 px-2 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded"
                  />
                  <input
                    type="date"
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className="w-full h-7 px-2 font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={async () => {
                        setSaving(true);
                        try {
                          await adminUpdateIntake(token, intake.id, {
                            proposedCourseStartDate: startDate,
                            proposedCourseEndDate: endDate,
                            proposedExamDate: examDate,
                            datesConfirmed: false,
                          });
                          await onUpdated();
                          setEditingId(null);
                        } catch (err) {
                          onError(err instanceof Error ? err.message : 'Failed to save intake.');
                        } finally {
                          setSaving(false);
                        }
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#2D2A6D] rounded cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-2 py-1 text-[11px] text-[#6E6D82] border border-[#D5D4E2] rounded cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(intake.id);
                      setStartDate(intake.proposedCourseStartDate || '2027-04-05');
                      setEndDate(intake.proposedCourseEndDate || '2027-04-08');
                      setExamDate(intake.proposedExamDate || '2027-04-09');
                    }}
                    className="text-[#2D40EA] font-semibold hover:underline cursor-pointer"
                  >
                    {intake.proposedCourseStartDate ? 'Edit dates' : 'Assign dates'}
                  </button>
                  {intake.proposedCourseStartDate && (
                    <button
                      type="button"
                      onClick={() => onQuickCreate(intake)}
                      className="text-[#DE0E7A] font-semibold hover:underline cursor-pointer"
                    >
                      + Publish session
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
