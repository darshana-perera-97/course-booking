import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Search,
  Tag,
  XCircle,
} from 'lucide-react';
import {
  lookupApplication,
  simulatePayment,
  startPaymentHold,
  validateVoucher,
  type LookupResponse,
} from '../lib/api.ts';
import {
  BOOKING_STATUS_META,
  formatGbpFromPence,
  formatUkDate,
  formatUkDateRange,
  type BookingStatus,
} from '../shared/types.ts';

interface TrackApplicationViewProps {
  recentSubmission: {
    reference: string;
    dob: string;
    email: string;
  } | null;
}

const ORDERED_STATES: { status: BookingStatus; label: string }[] = [
  { status: 'awaiting_payment', label: 'Details & Payment' },
  { status: 'payment_received', label: 'Paid' },
  { status: 'under_review', label: 'Verification' },
  { status: 'confirmed', label: 'Finally Approved' },
];

type DetailTab = 'status' | 'payment' | 'details';

export function TrackApplicationView({ recentSubmission }: TrackApplicationViewProps) {
  const [reference, setReference] = useState(recentSubmission?.reference ?? '');
  const [dob, setDob] = useState(recentSubmission?.dob ?? '');
  const [email, setEmail] = useState(recentSubmission?.email ?? '');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [record, setRecord] = useState<LookupResponse | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('status');

  const [voucherCode, setVoucherCode] = useState('');
  const [appliedVoucherCode, setAppliedVoucherCode] = useState<string | undefined>(undefined);
  const [voucherFeedback, setVoucherFeedback] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  useEffect(() => {
    if (recentSubmission) {
      setReference(recentSubmission.reference);
      setDob(recentSubmission.dob);
      setEmail(recentSubmission.email);
      handleLookupValues(
        recentSubmission.reference,
        recentSubmission.dob,
        recentSubmission.email,
      );
    }
  }, [recentSubmission]);

  useEffect(() => {
    if (!record?.activeHold || record.activeHold.status !== 'active') {
      setRemainingSeconds(null);
      return;
    }
    const updateTick = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(record.activeHold!.expiresAt).getTime() - Date.now()) / 1000),
      );
      setRemainingSeconds(diff);
    };
    updateTick();
    const timer = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(timer);
  }, [record?.activeHold]);

  async function handleLookupValues(refVal: string, dobVal: string, emailVal: string) {
    setLoading(true);
    setError(null);
    setVoucherFeedback(null);
    setAppliedVoucherCode(undefined);
    try {
      const res = await lookupApplication(refVal, dobVal, emailVal);
      setRecord(res);
      if (
        res.booking.status === 'awaiting_payment' ||
        res.booking.status === 'payment_failed' ||
        res.booking.status === 'approved_pending_quote'
      ) {
        setDetailTab('payment');
      } else {
        setDetailTab('status');
      }
    } catch (err) {
      setRecord(null);
      setError(err instanceof Error ? err.message : 'Unable to locate application.');
    } finally {
      setLoading(false);
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    await handleLookupValues(reference, dob, email);
  }

  function handleFillSeededSample() {
    setReference('AH-8492-K3P1');
    setDob('2006-05-14');
    setEmail('amina.almansoor@example.co.uk');
    handleLookupValues('AH-8492-K3P1', '2006-05-14', 'amina.almansoor@example.co.uk');
  }

  async function handleValidateVoucher() {
    if (!record || !voucherCode.trim()) return;
    setError(null);
    setVoucherFeedback(null);
    try {
      const res = await validateVoucher({
        code: voucherCode.trim(),
        reference: record.booking.reference,
        dob,
        email,
      });
      setAppliedVoucherCode(res.code);
      setVoucherFeedback(
        `Valid voucher (${res.code}): -${formatGbpFromPence(res.discountPence)} · New total ${formatGbpFromPence(res.newTotalPence)}`,
      );
    } catch (err) {
      setAppliedVoucherCode(undefined);
      setError(err instanceof Error ? err.message : 'Voucher validation failed.');
    }
  }

  async function handleStartHold() {
    if (!record) return;
    setActionLoading(true);
    setError(null);
    try {
      const res = await startPaymentHold(record.booking.reference, {
        dob,
        email,
        voucherCode: appliedVoucherCode || voucherCode.trim() || undefined,
      });
      setRecord({
        booking: res.booking,
        session: res.session,
        activeHold: res.activeHold,
        payments: record.payments,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not initiate seat hold.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleSimulatePayment(
    outcome: 'succeed' | 'fail',
    provider: 'stripe_sandbox' | 'paypal_sandbox',
  ) {
    if (!record) return;
    setActionLoading(true);
    setError(null);
    try {
      const res = await simulatePayment(record.booking.reference, {
        dob,
        email,
        outcome,
        provider,
        voucherCode: appliedVoucherCode,
      });
      setRecord(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment step failed.');
    } finally {
      setActionLoading(false);
    }
  }

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#14122B]">
            Track Your Application
          </h1>
          <p className="text-sm text-[#424155] mt-1">
            Verify with your booking reference, date of birth, and email address.
          </p>
        </div>
        <button
          type="button"
          onClick={handleFillSeededSample}
          className="text-xs font-semibold text-[#2D40EA] hover:underline whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          Load sample (AH-8492-K3P1)
        </button>
      </div>

      {/* Compact Lookup Form */}
      <form
        onSubmit={handleLookup}
        className="bg-white border border-[#E2E0EC] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end shadow-sm"
      >
        <div>
          <label className="block text-xs font-semibold text-[#424155] mb-1">
            Booking Reference
          </label>
          <input
            type="text"
            required
            value={reference}
            onChange={(e) => setReference(e.target.value.toUpperCase())}
            placeholder="AH-XXXX-XXXX"
            className="w-full h-10 px-3 text-sm font-mono uppercase bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#424155] mb-1">
            Date of Birth
          </label>
          <input
            type="date"
            required
            value={dob}
            onChange={(e) => setDob(e.target.value)}
            className="w-full h-10 px-3 text-sm font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#424155] mb-1">
            Email Address
          </label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="candidate@example.co.uk"
            className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="h-10 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] rounded-lg cursor-pointer"
        >
          <Search className="w-4 h-4" />
          {loading ? 'Checking...' : 'Check Status'}
        </button>
      </form>

      {error && (
        <div className="p-3.5 bg-[#F8E4E4] border border-[#E5B8B8] rounded-lg text-sm text-[#3B0B0B]">
          {error}
        </div>
      )}

      {record && (
        <div className="bg-white border border-[#E2E0EC] rounded-xl p-6 sm:p-8 shadow-sm space-y-6">
          {/* Header + Current State */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E0EC] pb-5">
            <div>
              <p className="text-xs font-mono text-[#6E6D82]">
                Reference {record.booking.reference} · Class Time: {record.booking.selectedClassTime}
              </p>
              <h2 className="font-display text-2xl font-bold text-[#14122B] mt-0.5">
                {record.booking.candidate.fullNameOnId}
              </h2>
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-[#6E6D82]">Current Stage</p>
              <p
                className={`text-sm font-semibold mt-0.5 ${
                  BOOKING_STATUS_META[record.booking.status].tone === 'green'
                    ? 'text-[#114E0B]'
                    : BOOKING_STATUS_META[record.booking.status].tone === 'red'
                      ? 'text-[#B91C1C]'
                      : 'text-[#2D2A6D]'
                }`}
              >
                {BOOKING_STATUS_META[record.booking.status].label}
              </p>
            </div>
          </div>

          {/* 4-Stage Progress Bar (or Terminal Alert Banner) */}
          {['rejected', 'withdrawn', 'cancelled', 'expired', 'payment_failed'].includes(
            record.booking.status,
          ) ? (
            <div className="p-3.5 rounded-lg border border-[#E5B8B8] bg-[#F8E4E4] text-xs text-[#3B0B0B]">
              <span className="font-semibold">
                {BOOKING_STATUS_META[record.booking.status].label}:
              </span>{' '}
              {BOOKING_STATUS_META[record.booking.status].description}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ORDERED_STATES.map((step, idx) => {
                const rawIdx = ORDERED_STATES.findIndex((s) => s.status === record.booking.status);
                const currentIdx = rawIdx >= 0 ? rawIdx : 0;
                const isDone = currentIdx > idx || record.booking.status === 'confirmed';
                const isCurrent =
                  step.status === record.booking.status || (rawIdx === -1 && idx === 0);
                return (
                  <div
                    key={step.status}
                    className={`p-2.5 rounded-lg border text-xs ${
                      isCurrent
                        ? 'border-[#2D2A6D] bg-[#2D2A6D]/5 text-[#2D2A6D] font-semibold'
                        : isDone
                          ? 'border-[#D5D4E2] text-[#14122B]'
                          : 'border-[#E2E0EC] text-[#6E6D82]'
                    }`}
                  >
                    <div
                      className={`h-1 rounded-full mb-1.5 ${
                        isCurrent ? 'bg-[#DE0E7A]' : isDone ? 'bg-[#2D2A6D]' : 'bg-[#E2E0EC]'
                      }`}
                    />
                    <span>{step.label}</span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Staged Sub-Tabs inside Verified View */}
          <div className="flex items-center gap-2 border-b border-[#E2E0EC] pb-3">
            {(
              [
                { id: 'status', label: 'Status & Verification' },
                { id: 'payment', label: 'Payment & Receipt' },
                { id: 'details', label: 'Submitted Details' },
              ] as { id: DetailTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDetailTab(t.id)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  detailTab === t.id
                    ? 'bg-[#2D2A6D] text-white'
                    : 'text-[#424155] hover:bg-[#F5F4F8]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {detailTab === 'status' && (
            <div className="space-y-4">
              <p className="text-sm text-[#424155]">
                {BOOKING_STATUS_META[record.booking.status].description}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2">
                {[
                  {
                    ok: record.booking.amountReceivedPence > 0,
                    label:
                      record.booking.amountReceivedPence > 0
                        ? `Payment received (${formatGbpFromPence(record.booking.amountReceivedPence)})`
                        : 'Example payment pending',
                  },
                  {
                    ok: record.booking.officeChecks.entryRequirementChecked,
                    label: 'Qualification & eligibility checked',
                  },
                  {
                    ok: record.booking.officeChecks.idTypeAndExpiryChecked,
                    label: 'Photo ID type & expiry verified',
                  },
                  {
                    ok: record.booking.status === 'confirmed',
                    label:
                      record.booking.status === 'confirmed'
                        ? `Finally approved by ${record.booking.officeChecks.confirmedBy || 'Exam Manager'}`
                        : 'Final Exam Manager / Admin approval',
                  },
                ].map((item, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-2.5 p-3 rounded-lg bg-[#F5F4F8] text-[#14122B]"
                  >
                    {item.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-[#114E0B] shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-[#6E6D82] shrink-0" />
                    )}
                    <span>{item.label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {detailTab === 'payment' && (
            <div className="space-y-4">
              {record.booking.items.length > 0 ? (
                <div className="space-y-4">
                  <div className="divide-y divide-[#E2E0EC] text-sm">
                    {record.booking.items.map((item) => (
                      <div key={item.id} className="py-2.5 flex justify-between gap-4">
                        <span className="text-[#424155]">{item.label}</span>
                        <span className="font-mono tabular-nums text-[#14122B]">
                          {formatGbpFromPence(item.amountPence)}
                        </span>
                      </div>
                    ))}
                    <div className="py-3 flex justify-between gap-4 font-semibold text-[#14122B]">
                      <span>Total Payable</span>
                      <span className="font-mono tabular-nums">
                        {formatGbpFromPence(record.booking.quotedTotalPence)}
                      </span>
                    </div>
                  </div>

                  {(record.booking.status === 'awaiting_payment' ||
                    record.booking.status === 'submitted' ||
                    record.booking.status === 'approved_pending_quote' ||
                    record.booking.status === 'expired' ||
                    record.booking.status === 'payment_failed') && (
                    <div className="pt-3 border-t border-[#E2E0EC] space-y-3">
                      {remainingSeconds !== null && (
                        <div className="p-3 bg-[#FCF8D8] border border-[#E5D88B] rounded-lg flex items-center justify-between text-xs text-[#5E5515]">
                          <span>15-minute seat hold active</span>
                          <span className="font-mono font-semibold tabular-nums">
                            {formatTimer(remainingSeconds)}
                          </span>
                        </div>
                      )}

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={voucherCode}
                          onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                          placeholder="Voucher code (e.g. FOUNDATION10)"
                          className="flex-1 h-9 px-3 text-xs font-mono uppercase bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={handleValidateVoucher}
                          className="inline-flex items-center gap-1.5 px-3 h-9 text-xs font-semibold text-[#2D2A6D] border border-[#D5D4E2] rounded-lg hover:bg-[#F5F4F8] cursor-pointer"
                        >
                          <Tag className="w-3.5 h-3.5" />
                          Apply
                        </button>
                      </div>
                      {voucherFeedback && (
                        <p className="text-xs font-medium text-[#114E0B]">{voucherFeedback}</p>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={() => handleSimulatePayment('succeed', 'stripe_sandbox')}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#DE0E7A] hover:bg-[#C10A69] rounded-lg cursor-pointer"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          {actionLoading
                            ? 'Processing...'
                            : 'Complete Example Payment (Demo)'}
                        </button>
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={() => handleSimulatePayment('fail', 'stripe_sandbox')}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#3B0B0B] bg-[#F8E4E4] border border-[#E5B8B8] rounded-lg cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Simulate Failure
                        </button>
                      </div>
                    </div>
                  )}

                  {(record.booking.status === 'payment_received' ||
                    (record.booking.status === 'under_review' &&
                      record.booking.amountReceivedPence > 0)) && (
                    <div className="p-4 bg-[#FCF8D8] border border-[#E5D88B] rounded-lg text-xs text-[#5E5515] space-y-1">
                      <p className="font-semibold">
                        Payment Received ({formatGbpFromPence(record.booking.amountReceivedPence)})
                        — Pending Exam Manager / Admin Final Approval
                      </p>
                      {record.payments.find((p) => p.status === 'succeeded') && (
                        <p className="font-mono">
                          Demo Ref:{' '}
                          {record.payments.find((p) => p.status === 'succeeded')?.providerReference}
                        </p>
                      )}
                    </div>
                  )}

                  {record.booking.status === 'confirmed' && (
                    <div className="p-4 bg-[#CEF5CA] rounded-lg text-xs text-[#114E0B] space-y-1">
                      <p className="font-semibold">
                        Finally Approved · Paid{' '}
                        {formatGbpFromPence(record.booking.amountReceivedPence)}
                      </p>
                      <p>
                        Verified by {record.booking.officeChecks.confirmedBy || 'Exam Manager'}
                        {record.payments.find((p) => p.status === 'succeeded')
                          ? ` · Ref: ${record.payments.find((p) => p.status === 'succeeded')?.providerReference}`
                          : ''}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-[#424155]">
                  No fee items recorded yet for this application.
                </p>
              )}
            </div>
          )}

          {detailTab === 'details' && record.session && (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <dt className="text-[#6E6D82]">Programme &amp; Class Time</dt>
                <dd className="font-semibold text-[#14122B] mt-0.5">
                  {record.session.product.name} · {record.booking.selectedClassTime}
                </dd>
              </div>
              <div>
                <dt className="text-[#6E6D82]">Centre &amp; Cohort</dt>
                <dd className="font-semibold text-[#14122B] mt-0.5">
                  {record.session.centre.name} ·{' '}
                  {formatUkDateRange(
                    record.session.courseStartDate,
                    record.session.courseEndDate,
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#6E6D82]">Exam / Assessment Date</dt>
                <dd className="font-mono text-[#14122B] mt-0.5">
                  {formatUkDate(record.session.examDate)}
                </dd>
              </div>
              <div>
                <dt className="text-[#6E6D82]">University / Employer &amp; Route</dt>
                <dd className="text-[#14122B] mt-0.5">
                  {record.booking.academic.universityOrCollege} —{' '}
                  {record.booking.academic.intendedFoundationCourse}
                </dd>
              </div>
              <div>
                <dt className="text-[#6E6D82]">ID Type &amp; Expiry</dt>
                <dd className="font-mono text-[#14122B] mt-0.5">
                  {record.booking.academic.idDocumentType} (exp.{' '}
                  {record.booking.academic.idDocumentExpiryDate})
                </dd>
              </div>
            </dl>
          )}
        </div>
      )}
    </div>
  );
}
