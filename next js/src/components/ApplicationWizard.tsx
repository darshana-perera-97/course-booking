import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Lock,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import {
  fetchCatalogMeta,
  searchSessions,
  simulatePayment,
  submitBookingApplication,
  validateVoucher,
  type CatalogMetaResponse,
  type LookupResponse,
} from '../lib/api.ts';
import {
  DEFAULT_CLASS_TIMES,
  formatGbpFromPence,
  formatUkDate,
  formatUkDateRange,
  type PaymentRecord,
  type PublicSessionView,
} from '../shared/types.ts';

interface ApplicationWizardProps {
  initialSession: PublicSessionView | null;
  initialClassTime?: string | null;
  onSubmitted: (result: {
    booking: LookupResponse['booking'];
    dob: string;
    email: string;
  }) => void;
  onBackToSearch: () => void;
}

const ID_DOCUMENT_TYPES = [
  'UK Passport',
  'Non-UK Passport',
  'Biometric Residence Permit (BRP)',
  'UK Photocard Driving Licence',
  'National Identity Card',
];

const STAGES = [
  { num: 1, title: 'Candidate' },
  { num: 2, title: 'Address' },
  { num: 3, title: 'Entry & ID' },
  { num: 4, title: 'Sign' },
  { num: 5, title: 'Payment' },
] as const;

export function ApplicationWizard({
  initialSession,
  initialClassTime,
  onSubmitted,
  onBackToSearch,
}: ApplicationWizardProps) {
  const [stage, setStage] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [sessions, setSessions] = useState<PublicSessionView[]>([]);
  const [meta, setMeta] = useState<CatalogMetaResponse | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string>(initialSession?.id ?? '');
  const [selectedClassTime, setSelectedClassTime] = useState<string>(
    initialClassTime || initialSession?.classTimes?.[0] || DEFAULT_CLASS_TIMES[0],
  );
  const [selectedApplicationTypeId, setSelectedApplicationTypeId] = useState<string>(
    initialSession?.product.applicationTypeIds[0] || 'app_uk_foundation',
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingCheckout, setPendingCheckout] = useState<{
    booking: LookupResponse['booking'];
    session: PublicSessionView;
  } | null>(null);
  const [submittedConfirmation, setSubmittedConfirmation] = useState<{
    booking: LookupResponse['booking'];
    session: PublicSessionView;
    payment: PaymentRecord | null;
  } | null>(null);

  // Stage 5: Example Payment state
  const [paymentProvider, setPaymentProvider] = useState<'stripe_sandbox' | 'paypal_sandbox'>(
    'stripe_sandbox',
  );
  const [voucherCode, setVoucherCode] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState<{
    code: string;
    discountPence: number;
    newTotalPence: number;
  } | null>(null);
  const [paying, setPaying] = useState(false);

  // Stage 1: Candidate Details
  const [fullNameOnId, setFullNameOnId] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');

  // Stage 2: Address & Emergency Contact
  const [addressLine1, setAddressLine1] = useState('');
  const [addressLine2, setAddressLine2] = useState('');
  const [city, setCity] = useState('');
  const [postcode, setPostcode] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactRelationship, setEmergencyContactRelationship] = useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');

  // Stage 3: University Entry, ID (Type & Expiry Only) & English Level
  const [universityOrCollege, setUniversityOrCollege] = useState('');
  const [intendedFoundationCourse, setIntendedFoundationCourse] = useState('');
  const [intendedUniversityStartDate, setIntendedUniversityStartDate] = useState('');
  const [englishRequirementFromOffer, setEnglishRequirementFromOffer] = useState('');
  const [exactTrinityQualificationFormat, setExactTrinityQualificationFormat] = useState('');
  const [checkedQualificationAcceptance, setCheckedQualificationAcceptance] = useState(false);
  const [offerRequirementProvided, setOfferRequirementProvided] = useState(false);
  const [idDocumentType, setIdDocumentType] = useState('UK Passport');
  const [idDocumentExpiryDate, setIdDocumentExpiryDate] = useState('');
  const [currentEnglishLevelOrResult, setCurrentEnglishLevelOrResult] = useState('');
  const [showInitialAssessment, setShowInitialAssessment] = useState(false);
  const [initialAssessmentDate, setInitialAssessmentDate] = useState('');
  const [initialAssessmentOutcome, setInitialAssessmentOutcome] = useState('');

  // Stage 4: Support & Declarations
  const [requestsAdjustment, setRequestsAdjustment] = useState(false);
  const [adjustmentNotes, setAdjustmentNotes] = useState('');
  const [providerApprovalAcknowledged, setProviderApprovalAcknowledged] = useState(false);
  const [acceptedClauseIndexes, setAcceptedClauseIndexes] = useState<number[]>([]);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyNoticeAccepted, setPrivacyNoticeAccepted] = useState(false);
  const [learnerDeclarationAccepted, setLearnerDeclarationAccepted] = useState(false);
  const [typedSignatureName, setTypedSignatureName] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([searchSessions({}), fetchCatalogMeta()])
      .then(([sRes, metaData]) => {
        if (!active) return;
        setSessions(sRes.sessions);
        setMeta(metaData);
        if (!selectedSessionId && sRes.sessions.length > 0) {
          const first = sRes.sessions[0];
          setSelectedSessionId(first.id);
          setSelectedClassTime(first.classTimes?.[0] || DEFAULT_CLASS_TIMES[0]);
          setSelectedApplicationTypeId(first.product.applicationTypeIds[0] || 'app_uk_foundation');
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load session data.');
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedSession =
    sessions.find((s) => s.id === selectedSessionId) ?? initialSession ?? sessions[0] ?? null;

  useEffect(() => {
    if (!selectedSession) return;
    if (!exactTrinityQualificationFormat) {
      setExactTrinityQualificationFormat(selectedSession.product.name);
    }
    const validTimes = selectedSession.classTimes?.length
      ? selectedSession.classTimes
      : [...DEFAULT_CLASS_TIMES];
    if (!validTimes.includes(selectedClassTime)) {
      setSelectedClassTime(validTimes[0]);
    }
    if (
      selectedSession.product.applicationTypeIds.length > 0 &&
      !selectedSession.product.applicationTypeIds.includes(selectedApplicationTypeId)
    ) {
      setSelectedApplicationTypeId(selectedSession.product.applicationTypeIds[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSession?.id]);

  const activeRule =
    meta?.eligibilityRules.find((r) => r.productId === selectedSession?.product.id) ??
    meta?.eligibilityRules[0] ??
    null;

  const isWorkPathway = selectedApplicationTypeId === 'app_work_employment';
  const isFoundationOrFs =
    selectedSession?.product.id === 'prod_b2_ise' ||
    selectedSession?.product.id === 'prod_fs_eng_l2';
  const isFoundationB2 = isFoundationOrFs && !isWorkPathway;

  function validateStage(targetStage: 1 | 2 | 3): string | null {
    if (targetStage === 1) {
      if (!selectedSession) return 'Please select an institute-provided exam date.';
      if (!fullNameOnId.trim()) return 'Candidate full name (as shown on exam ID) is required.';
      if (!dateOfBirth) return 'Date of birth is required.';
      if (!mobile.trim()) return 'Mobile telephone number is required.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'A valid email address is required.';
    }
    if (targetStage === 2) {
      if (!addressLine1.trim() || !city.trim() || !postcode.trim()) {
        return 'Home address and postcode are required.';
      }
      if (
        !emergencyContactName.trim() ||
        !emergencyContactRelationship.trim() ||
        !emergencyContactPhone.trim()
      ) {
        return 'Emergency contact name, relationship, and telephone are required.';
      }
    }
    if (targetStage === 3) {
      if (
        !universityOrCollege.trim() ||
        !intendedFoundationCourse.trim() ||
        !englishRequirementFromOffer.trim() ||
        !(exactTrinityQualificationFormat.trim() || selectedSession?.product.name)
      ) {
        return 'Please complete your qualification requirement and pathway details.';
      }
      if (!checkedQualificationAcceptance) {
        return 'Please confirm you checked acceptance of this exact qualification.';
      }
      if (!idDocumentType || !idDocumentExpiryDate) {
        return 'Please enter your ID document type and expiry date.';
      }
      if (!currentEnglishLevelOrResult.trim()) {
        return 'Please enter your current English level or previous test result.';
      }
    }
    return null;
  }

  function handleNextStage() {
    if (stage < 4) {
      const err = validateStage(stage as 1 | 2 | 3);
      if (err) {
        setError(err);
        return;
      }
      setError(null);
      setStage((s) => (s + 1) as 1 | 2 | 3 | 4 | 5);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!selectedSession) {
      setError('No cohort selected.');
      return;
    }
    if (requestsAdjustment && !providerApprovalAcknowledged) {
      setError('Please acknowledge that adjustment requests require provider approval.');
      return;
    }
    if (activeRule && acceptedClauseIndexes.length < activeRule.clauses.length) {
      setError('Please acknowledge each eligibility statement before signing.');
      return;
    }
    if (!termsAccepted || !privacyNoticeAccepted || !learnerDeclarationAccepted) {
      setError('Please accept the terms, privacy notice, and learner declaration.');
      return;
    }
    if (!typedSignatureName.trim()) {
      setError('Please type your full name as your declaration signature.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitBookingApplication({
        sessionOfferingId: selectedSession.id,
        applicationTypeId:
          selectedApplicationTypeId ||
          selectedSession.product.applicationTypeIds[0] ||
          'app_uk_foundation',
        examLevelId: selectedSession.product.examLevelIds[0] || 'lvl_b2_ise',
        selectedClassTime,
        candidate: {
          fullNameOnId,
          dateOfBirth,
          mobile,
          email,
          addressLine1,
          addressLine2,
          city,
          postcode,
          emergencyContactName,
          emergencyContactRelationship,
          emergencyContactPhone,
        },
        academic: {
          universityOrCollege,
          intendedFoundationCourse,
          intendedUniversityStartDate,
          englishRequirementFromOffer,
          exactTrinityQualificationFormat:
            exactTrinityQualificationFormat.trim() || selectedSession.product.name,
          checkedQualificationAcceptance,
          offerRequirementProvided,
          idDocumentType,
          idDocumentExpiryDate,
          currentEnglishLevelOrResult,
          initialAssessmentDate,
          initialAssessmentOutcome,
        },
        support: {
          requestsAdjustment,
          adjustmentNotes,
          providerApprovalAcknowledged,
        },
        declaration: {
          termsAccepted,
          privacyNoticeAccepted,
          learnerDeclarationAccepted,
          typedSignatureName,
        },
      });
      setPendingCheckout(res);
      setStage(5);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApplyVoucher() {
    if (!pendingCheckout || !voucherCode.trim()) return;
    setError(null);
    try {
      const res = await validateVoucher({
        code: voucherCode.trim(),
        reference: pendingCheckout.booking.reference,
        dob: pendingCheckout.booking.candidate.dateOfBirth,
        email: pendingCheckout.booking.candidate.email,
      });
      setAppliedVoucher({
        code: res.code,
        discountPence: res.discountPence,
        newTotalPence: res.newTotalPence,
      });
    } catch (err) {
      setAppliedVoucher(null);
      setError(err instanceof Error ? err.message : 'Voucher validation failed.');
    }
  }

  async function handleCompleteExamplePayment(outcome: 'succeed' | 'fail') {
    if (!pendingCheckout) return;
    setError(null);
    setPaying(true);
    try {
      const res = await simulatePayment(pendingCheckout.booking.reference, {
        dob: pendingCheckout.booking.candidate.dateOfBirth,
        email: pendingCheckout.booking.candidate.email,
        outcome,
        provider: paymentProvider,
        voucherCode: appliedVoucher?.code,
      });
      if (outcome === 'fail') {
        setPendingCheckout({
          booking: res.booking,
          session: res.session ?? pendingCheckout.session,
        });
        setError('Example payment failed (demo). Please retry payment below.');
      } else {
        setSubmittedConfirmation({
          booking: res.booking,
          session: res.session ?? pendingCheckout.session,
          payment: res.payments[res.payments.length - 1] ?? null,
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Example payment failed.');
    } finally {
      setPaying(false);
    }
  }

  if (submittedConfirmation) {
    const { booking, session, payment } = submittedConfirmation;
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white border border-[#E2E0EC] rounded-xl p-8 space-y-6 shadow-sm">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-[#114E0B] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#DE0E7A]">
                Payment Received · Pending Verification
              </p>
              <h1 className="font-display text-3xl font-bold text-[#14122B]">
                Ref: <span className="font-mono text-[#2D2A6D]">{booking.reference}</span>
              </h1>
            </div>
          </div>

          <p className="text-sm text-[#424155] leading-relaxed">
            Thank you. Your registration and example payment of{' '}
            <strong className="text-[#14122B]">
              {formatGbpFromPence(booking.amountReceivedPence)}
            </strong>{' '}
            for <strong className="text-[#14122B]">{session.product.name}</strong> at{' '}
            <strong className="text-[#14122B]">{session.centre.name}</strong> (
            {formatUkDateRange(session.courseStartDate, session.courseEndDate)} · Exam{' '}
            {formatUkDate(session.examDate)}) have been received. Our Exam Manager or Admin will
            now verify your details and ID to issue final approval.
          </p>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-t border-b border-[#E2E0EC] text-xs">
            <div>
              <dt className="text-[#6E6D82]">Candidate</dt>
              <dd className="font-semibold text-[#14122B] mt-0.5">{booking.candidate.fullNameOnId}</dd>
            </div>
            <div>
              <dt className="text-[#6E6D82]">Payment Reference (Demo)</dt>
              <dd className="font-mono text-[#14122B] mt-0.5">
                {payment?.providerReference ?? 'Recorded'} ·{' '}
                {formatGbpFromPence(booking.amountReceivedPence)}
              </dd>
            </div>
            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <dt className="text-[#6E6D82]">Selected Class Time</dt>
                <dd className="font-mono font-semibold text-[#14122B] mt-0.5">
                  {booking.selectedClassTime}
                </dd>
              </div>
              <div>
                <dt className="text-[#6E6D82]">Verification Lookup Details</dt>
                <dd className="font-mono text-[#14122B] mt-0.5">
                  {booking.candidate.email} · {booking.candidate.dateOfBirth}
                </dd>
              </div>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() =>
                onSubmitted({
                  booking,
                  dob: booking.candidate.dateOfBirth,
                  email: booking.candidate.email,
                })
              }
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] rounded-lg cursor-pointer"
            >
              Track Application
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onBackToSearch}
              className="px-4 py-2.5 text-sm font-medium text-[#424155] border border-[#D5D4E2] rounded-lg hover:bg-[#F5F4F8] cursor-pointer"
            >
              Back to Finder
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackToSearch}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#424155] hover:text-[#2D2A6D] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Change Exam / Date
        </button>
        <p className="text-xs font-mono text-[#6E6D82]">Step {stage} of 5</p>
      </div>

      {/* Compact Selected Cohort Summary */}
      {selectedSession && (
        <div className="bg-white border border-[#E2E0EC] rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#6E6D82]">
              {selectedSession.product.name} · {selectedSession.intake.label}
            </p>
            <p className="text-sm font-semibold text-[#14122B] mt-0.5 tabular-nums">
              {selectedSession.centre.city} ·{' '}
              {formatUkDateRange(selectedSession.courseStartDate, selectedSession.courseEndDate)}{' '}
              (Exam {formatUkDate(selectedSession.examDate)})
            </p>
            <p className="text-xs text-[#6E6D82] mt-0.5">
              {selectedSession.fees.status === 'confirmed'
                ? `${formatGbpFromPence(selectedSession.fees.totalFeePence)} total`
                : 'Example payment at checkout · Exam Manager verifies before final approval'}
            </p>
          </div>

          <div className="sm:text-right shrink-0">
            <p className="text-[11px] uppercase tracking-wider text-[#6E6D82]">
              Selected Class Time
            </p>
            <p className="text-sm font-mono font-semibold text-[#DE0E7A] mt-0.5">
              {selectedClassTime}
            </p>
          </div>
        </div>
      )}

      {/* Clean 5-Stage Stepper */}
      <div className="grid grid-cols-5 gap-2">
        {STAGES.map((item) => {
          const isCurrent = stage === item.num;
          const isPast = stage > item.num;
          const canJumpBack = item.num < stage && stage < 5;
          return (
            <button
              key={item.num}
              type="button"
              onClick={() => {
                if (canJumpBack) {
                  setError(null);
                  setStage(item.num);
                }
              }}
              className={`text-left p-2.5 rounded-lg border transition-colors ${
                isCurrent
                  ? 'border-[#2D2A6D] bg-white text-[#2D2A6D]'
                  : isPast
                    ? 'border-[#D5D4E2] bg-white text-[#14122B]'
                    : 'border-[#E2E0EC] bg-[#F5F4F8] text-[#6E6D82]'
              } ${canJumpBack ? 'cursor-pointer' : ''}`}
            >
              <div
                className={`h-1 rounded-full mb-2 ${
                  isCurrent ? 'bg-[#DE0E7A]' : isPast ? 'bg-[#2D2A6D]' : 'bg-[#D5D4E2]'
                }`}
              />
              <p className="text-[11px] font-semibold truncate">
                0{item.num}. {item.title}
              </p>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3.5 bg-[#F8E4E4] border border-[#E5B8B8] rounded-lg text-sm text-[#3B0B0B]">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white border border-[#E2E0EC] rounded-xl p-6 sm:p-8 shadow-sm space-y-6">
        {stage === 1 && (
          <div className="space-y-5">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#14122B]">
                Candidate Details
              </h2>
              <p className="text-xs text-[#6E6D82] mt-1">
                Your name must match your valid photo ID document exactly.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Full Name (exactly as shown on exam ID) *
                </label>
                <input
                  type="text"
                  required
                  value={fullNameOnId}
                  onChange={(e) => setFullNameOnId(e.target.value)}
                  placeholder="e.g. Amina Tariq Al-Mansoor"
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg focus:outline-none focus:border-[#2D40EA]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Date of Birth *
                </label>
                <input
                  type="date"
                  required
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg focus:outline-none focus:border-[#2D40EA]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Mobile Number *
                </label>
                <input
                  type="tel"
                  required
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="+44 7700 900123"
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg focus:outline-none focus:border-[#2D40EA]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="candidate@example.co.uk"
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg focus:outline-none focus:border-[#2D40EA]"
                />
              </div>
            </div>
          </div>
        )}

        {stage === 2 && (
          <div className="space-y-5">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#14122B]">
                Home Address &amp; Emergency Contact
              </h2>
              <p className="text-xs text-[#6E6D82] mt-1">
                Used for candidate correspondence and emergency attendance contact.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Address Line 1 *
                </label>
                <input
                  type="text"
                  required
                  value={addressLine1}
                  onChange={(e) => setAddressLine1(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Address Line 2 (Optional)
                </label>
                <input
                  type="text"
                  value={addressLine2}
                  onChange={(e) => setAddressLine2(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Town / City *
                </label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  UK Postcode *
                </label>
                <input
                  type="text"
                  required
                  value={postcode}
                  onChange={(e) => setPostcode(e.target.value)}
                  placeholder="SR2 7DZ"
                  className="w-full h-10 px-3 text-sm font-mono uppercase bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-[#E2E0EC] grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Emergency Contact Name *
                </label>
                <input
                  type="text"
                  required
                  value={emergencyContactName}
                  onChange={(e) => setEmergencyContactName(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Relationship *
                </label>
                <input
                  type="text"
                  required
                  value={emergencyContactRelationship}
                  onChange={(e) => setEmergencyContactRelationship(e.target.value)}
                  placeholder="Parent / Spouse"
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Emergency Phone *
                </label>
                <input
                  type="tel"
                  required
                  value={emergencyContactPhone}
                  onChange={(e) => setEmergencyContactPhone(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
            </div>
          </div>
        )}

        {stage === 3 && (
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#14122B]">
                  {isWorkPathway
                    ? 'Workplace / Career Entry & ID Verification'
                    : isFoundationB2
                      ? 'University Entry & ID Verification'
                      : 'Qualification Purpose & ID Verification'}
                </h2>
                <p className="text-xs text-[#6E6D82] mt-1">
                  We collect ID document type and expiry date only—never your passport or ID
                  number.
                </p>
              </div>
              <ShieldCheck className="w-5 h-5 text-[#2D2A6D] shrink-0" />
            </div>

            {meta && selectedSession && selectedSession.product.applicationTypeIds.length > 1 && (
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Application Purpose *
                </label>
                <select
                  value={selectedApplicationTypeId}
                  onChange={(e) => setSelectedApplicationTypeId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                >
                  {meta.applicationTypes
                    .filter((at) => selectedSession.product.applicationTypeIds.includes(at.id))
                    .map((at) => (
                      <option key={at.id} value={at.id}>
                        {at.name} — {at.description}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  {isWorkPathway
                    ? 'Employer / Training Provider *'
                    : isFoundationB2
                      ? 'University / College *'
                      : 'Application Body / Purpose *'}
                </label>
                <input
                  type="text"
                  required
                  value={universityOrCollege}
                  onChange={(e) => setUniversityOrCollege(e.target.value)}
                  placeholder={
                    isWorkPathway
                      ? 'NHS Trust / Employer / Apprenticeship Provider'
                      : isFoundationB2
                        ? 'University of Central Lancashire'
                        : 'UKVI Settlement / Citizenship / Employer'
                  }
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  {isWorkPathway
                    ? 'Job Role / Apprenticeship *'
                    : isFoundationB2
                      ? 'Intended Course / Programme *'
                      : 'Visa / Qualification Route *'}
                </label>
                <input
                  type="text"
                  required
                  value={intendedFoundationCourse}
                  onChange={(e) => setIntendedFoundationCourse(e.target.value)}
                  placeholder={
                    isWorkPathway
                      ? 'Healthcare Support Worker / Business Admin'
                      : isFoundationB2
                        ? 'BSc Business Management / Foundation Year'
                        : 'Indefinite Leave to Remain / Naturalisation'
                  }
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  {isWorkPathway
                    ? 'Target Start Date (Optional)'
                    : isFoundationB2
                      ? 'Target University Start Date (Optional)'
                      : 'Target Application Date (Optional)'}
                </label>
                <input
                  type="date"
                  value={intendedUniversityStartDate}
                  onChange={(e) => setIntendedUniversityStartDate(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  {isFoundationB2 ? 'Offer English Requirement *' : 'Required Level / Standard *'}
                </label>
                <input
                  type="text"
                  required
                  value={englishRequirementFromOffer}
                  onChange={(e) => setEnglishRequirementFromOffer(e.target.value)}
                  placeholder={
                    selectedSession?.product.id === 'prod_fs_eng_l2'
                      ? 'Functional Skills English Level 2'
                      : isFoundationB2
                        ? 'CEFR B2'
                        : selectedSession?.product.name ?? 'CEFR B1 / Life in the UK'
                  }
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Selected Exam / Qualification Format *
                </label>
                <input
                  type="text"
                  required
                  value={exactTrinityQualificationFormat}
                  onChange={(e) => setExactTrinityQualificationFormat(e.target.value)}
                  placeholder={selectedSession?.product.name ?? 'B2(ISE)'}
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
            </div>

            <div className="space-y-2.5 text-xs text-[#14122B]">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checkedQualificationAcceptance}
                  onChange={(e) => setCheckedQualificationAcceptance(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#D5D4E2] text-[#2D2A6D]"
                />
                <span>
                  I have checked that this exact qualification (
                  {selectedSession?.product.name ?? 'selected exam'}) is accepted for my{' '}
                  {isFoundationB2 ? 'university offer' : 'application or immigration route'}. *
                </span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={offerRequirementProvided}
                  onChange={(e) => setOfferRequirementProvided(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#D5D4E2] text-[#2D2A6D]"
                />
                <span>I have supplied my offer letter or requirement details.</span>
              </label>
            </div>

            <div className="pt-4 border-t border-[#E2E0EC] grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Photo ID Type (No ID number) *
                </label>
                <select
                  value={idDocumentType}
                  onChange={(e) => setIdDocumentType(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                >
                  {ID_DOCUMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  ID Expiry Date *
                </label>
                <input
                  type="date"
                  required
                  value={idDocumentExpiryDate}
                  onChange={(e) => setIdDocumentExpiryDate(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Current English Level / Previous Test Result *
                </label>
                <input
                  type="text"
                  required
                  value={currentEnglishLevelOrResult}
                  onChange={(e) => setCurrentEnglishLevelOrResult(e.target.value)}
                  placeholder="e.g. CEFR B1+ / IELTS 5.0"
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowInitialAssessment((p) => !p)}
                className="text-xs font-semibold text-[#2D40EA] hover:underline cursor-pointer"
              >
                {showInitialAssessment
                  ? 'Hide initial assessment fields'
                  : '+ Add initial assessment date & outcome (optional)'}
              </button>
              {showInitialAssessment && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
                  <input
                    type="date"
                    value={initialAssessmentDate}
                    onChange={(e) => setInitialAssessmentDate(e.target.value)}
                    className="h-9 px-3 text-xs font-mono bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                  <input
                    type="text"
                    value={initialAssessmentOutcome}
                    onChange={(e) => setInitialAssessmentOutcome(e.target.value)}
                    placeholder="Initial assessment outcome"
                    className="h-9 px-3 text-xs bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {stage === 4 && (
          <div className="space-y-5">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#14122B]">
                Learning Support &amp; Final Declaration
              </h2>
              <p className="text-xs text-[#6E6D82] mt-1">
                Review eligibility terms and sign with your full legal name.
              </p>
            </div>

            <div className="p-4 bg-[#F5F4F8] border border-[#E2E0EC] rounded-lg space-y-3">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2.5 text-sm font-medium text-[#14122B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requestsAdjustment}
                    onChange={(e) => setRequestsAdjustment(e.target.checked)}
                    className="h-4 w-4 rounded border-[#D5D4E2] text-[#2D2A6D]"
                  />
                  <span>Request learning support or exam adjustments (Optional)</span>
                </label>
                <Lock className="w-4 h-4 text-[#6E6D82]" />
              </div>

              {requestsAdjustment && (
                <div className="space-y-3 pt-1">
                  <textarea
                    rows={3}
                    value={adjustmentNotes}
                    onChange={(e) => setAdjustmentNotes(e.target.value)}
                    placeholder="Adjustment notes are encrypted and restricted to authorised staff..."
                    className="w-full p-3 text-xs bg-white border border-[#D5D4E2] rounded-lg"
                  />
                  <label className="flex items-start gap-2.5 text-xs text-[#14122B] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={providerApprovalAcknowledged}
                      onChange={(e) => setProviderApprovalAcknowledged(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-[#D5D4E2]"
                    />
                    <span>
                      I understand requests require discussion and exam-provider approval. *
                    </span>
                  </label>
                </div>
              )}
            </div>

            {activeRule && (
              <div className="space-y-2.5 border-t border-b border-[#E2E0EC] py-4">
                <p className="text-xs font-mono text-[#6E6D82]">
                  Eligibility Acknowledgements ({activeRule.version})
                </p>
                {activeRule.clauses.map((clause, index) => (
                  <label
                    key={index}
                    className="flex items-start gap-2.5 text-xs text-[#14122B] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={acceptedClauseIndexes.includes(index)}
                      onChange={() =>
                        setAcceptedClauseIndexes((prev) =>
                          prev.includes(index)
                            ? prev.filter((i) => i !== index)
                            : [...prev, index],
                        )
                      }
                      className="mt-0.5 h-4 w-4 rounded border-[#D5D4E2] text-[#2D2A6D]"
                    />
                    <span>{clause}</span>
                  </label>
                ))}
              </div>
            )}

            <div className="space-y-2.5 text-xs text-[#14122B]">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#D5D4E2]"
                />
                <span>I accept the cancellation, transfer, and refund terms. *</span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={privacyNoticeAccepted}
                  onChange={(e) => setPrivacyNoticeAccepted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#D5D4E2]"
                />
                <span>I acknowledge the Privacy Notice for candidate records. *</span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={learnerDeclarationAccepted}
                  onChange={(e) => setLearnerDeclarationAccepted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#D5D4E2]"
                />
                <span>I declare that all submitted details are accurate and complete. *</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Typed Full-Name Signature *
                </label>
                <input
                  type="text"
                  required
                  value={typedSignatureName}
                  onChange={(e) => setTypedSignatureName(e.target.value)}
                  placeholder={fullNameOnId || 'Type full legal name'}
                  className="w-full h-10 px-3 text-sm bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#424155] mb-1.5">
                  Date
                </label>
                <input
                  type="text"
                  readOnly
                  value={new Date().toISOString().slice(0, 10)}
                  className="w-full h-10 px-3 text-sm font-mono bg-[#F5F4F8] border border-[#E2E0EC] rounded-lg text-[#6E6D82]"
                />
              </div>
            </div>
          </div>
        )}

        {stage === 5 && pendingCheckout && (
          <div className="space-y-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-mono font-semibold text-[#DE0E7A]">
                  REF: {pendingCheckout.booking.reference}
                </p>
                <h2 className="font-display text-2xl font-semibold text-[#14122B] mt-0.5">
                  Example Payment Checkout
                </h2>
                <p className="text-xs text-[#6E6D82] mt-1">
                  Complete your fee payment below so the Exam Manager or Admin can verify your
                  details and issue final approval.
                </p>
              </div>
              <CreditCard className="w-5 h-5 text-[#2D2A6D] shrink-0" />
            </div>

            {/* Itemised Fee Breakdown */}
            <div className="border border-[#E2E0EC] rounded-lg divide-y divide-[#E2E0EC] text-sm">
              {pendingCheckout.booking.items.map((item) => (
                <div key={item.id} className="px-4 py-3 flex justify-between gap-4">
                  <span className="text-[#424155]">{item.label}</span>
                  <span className="font-mono tabular-nums text-[#14122B]">
                    {formatGbpFromPence(item.amountPence)}
                  </span>
                </div>
              ))}
              {appliedVoucher && (
                <div className="px-4 py-3 flex justify-between gap-4 text-[#114E0B]">
                  <span>Voucher Applied ({appliedVoucher.code})</span>
                  <span className="font-mono tabular-nums">
                    -{formatGbpFromPence(appliedVoucher.discountPence)}
                  </span>
                </div>
              )}
              <div className="px-4 py-3.5 bg-[#F5F4F8] flex justify-between gap-4 font-semibold text-[#14122B]">
                <span>Total Due Now</span>
                <span className="font-mono tabular-nums text-[#2D2A6D]">
                  {formatGbpFromPence(
                    appliedVoucher
                      ? appliedVoucher.newTotalPence
                      : pendingCheckout.booking.quotedTotalPence,
                  )}
                </span>
              </div>
            </div>

            {/* Optional Voucher Input */}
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
                onClick={handleApplyVoucher}
                className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-semibold text-[#2D2A6D] border border-[#D5D4E2] rounded-lg hover:bg-[#F5F4F8] cursor-pointer"
              >
                <Tag className="w-3.5 h-3.5" />
                Apply
              </button>
            </div>

            {/* Example Payment Gateway Card Preview */}
            <div className="p-4 bg-[#F5F4F8] border border-[#E2E0EC] rounded-lg space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#14122B]">
                  Select Example Payment Method (Gateway Integration Ready)
                </p>
                <span className="text-[11px] font-mono text-[#6E6D82]">
                  DEMO MODE · NO REAL CHARGE
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPaymentProvider('stripe_sandbox')}
                  className={`p-3 text-left rounded-lg border cursor-pointer transition-colors ${
                    paymentProvider === 'stripe_sandbox'
                      ? 'border-[#2D2A6D] bg-white text-[#2D2A6D] font-semibold'
                      : 'border-[#D5D4E2] bg-white/70 text-[#424155]'
                  }`}
                >
                  Example Card Checkout (Stripe-Ready)
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentProvider('paypal_sandbox')}
                  className={`p-3 text-left rounded-lg border cursor-pointer transition-colors ${
                    paymentProvider === 'paypal_sandbox'
                      ? 'border-[#2D2A6D] bg-white text-[#2D2A6D] font-semibold'
                      : 'border-[#D5D4E2] bg-white/70 text-[#424155]'
                  }`}
                >
                  Example PayPal / Bank Checkout
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="sm:col-span-2">
                  <label className="block text-[#6E6D82] mb-1">Test Card Number</label>
                  <input
                    type="text"
                    readOnly
                    value="•••• •••• •••• 4242 (Test Card)"
                    className="w-full h-9 px-3 font-mono bg-white border border-[#D5D4E2] rounded-lg text-[#424155]"
                  />
                </div>
                <div>
                  <label className="block text-[#6E6D82] mb-1">Expiry / CVC</label>
                  <input
                    type="text"
                    readOnly
                    value="12/29 · 424"
                    className="w-full h-9 px-3 font-mono bg-white border border-[#D5D4E2] rounded-lg text-[#424155]"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Stage Navigation Footer */}
        <div className="flex items-center justify-between pt-4 border-t border-[#E2E0EC]">
          {stage > 1 && stage < 5 ? (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStage((s) => (s - 1) as 1 | 2 | 3 | 4 | 5);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-[#424155] border border-[#D5D4E2] rounded-lg hover:bg-[#F5F4F8] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
          ) : stage === 5 ? (
            <button
              type="button"
              disabled={paying}
              onClick={() => handleCompleteExamplePayment('fail')}
              className="px-3 py-2 text-xs font-medium text-[#6E6D82] hover:text-[#3B0B0B] cursor-pointer"
            >
              Simulate Failed Payment
            </button>
          ) : (
            <span />
          )}

          {stage < 4 ? (
            <button
              type="button"
              onClick={handleNextStage}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] rounded-lg cursor-pointer"
            >
              Continue
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : stage === 4 ? (
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] disabled:bg-[#A6A4B8] rounded-lg cursor-pointer"
            >
              {submitting ? 'Saving Details...' : 'Continue to Payment'}
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={paying}
              onClick={() => handleCompleteExamplePayment('succeed')}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[#DE0E7A] hover:bg-[#C10A69] disabled:bg-[#A6A4B8] rounded-lg cursor-pointer"
            >
              <CreditCard className="w-4 h-4" />
              {paying
                ? 'Processing Example Payment...'
                : `Pay ${formatGbpFromPence(
                    appliedVoucher
                      ? appliedVoucher.newTotalPence
                      : pendingCheckout?.booking.quotedTotalPence,
                  )} & Submit`}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
