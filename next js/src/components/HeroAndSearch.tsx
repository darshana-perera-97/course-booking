import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  MapPin,
  X,
} from 'lucide-react';
import {
  fetchCatalogMeta,
  fetchProducts,
  searchSessions,
  type CatalogMetaResponse,
} from '../lib/api.ts';
import {
  DEFAULT_CLASS_TIMES,
  formatGbpFromPence,
  formatUkDate,
  formatUkDateRange,
  type Product,
  type PublicSessionView,
} from '../shared/types.ts';

interface HeroAndSearchProps {
  onSelectSessionForApplication: (session: PublicSessionView, classTime: string) => void;
  onGoToTrack: () => void;
}

export function HeroAndSearch({
  onSelectSessionForApplication,
  onGoToTrack,
}: HeroAndSearchProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [meta, setMeta] = useState<CatalogMetaResponse | null>(null);
  const [allSessions, setAllSessions] = useState<PublicSessionView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [heroImgError, setHeroImgError] = useState(false);

  // Staged finder controls: 5 programmes -> 4 locations -> institute-provided date + class time
  const [selectedProductId, setSelectedProductId] = useState<string>('prod_b2_ise');
  const [selectedCentreId, setSelectedCentreId] = useState<string>('ctr_blackburn');
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [applyingSessionId, setApplyingSessionId] = useState<string | null>(null);
  const [selectedClassTime, setSelectedClassTime] = useState<string>(DEFAULT_CLASS_TIMES[0]);

  // Progressive detail modals (only shown on demand)
  const [detailSession, setDetailSession] = useState<PublicSessionView | null>(null);
  const [modalClassTime, setModalClassTime] = useState<string>(DEFAULT_CLASS_TIMES[0]);
  const [showCalendarModal, setShowCalendarModal] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([fetchProducts(), fetchCatalogMeta(), searchSessions({})])
      .then(([prodList, metaData, sessionRes]) => {
        if (!active) return;
        setProducts(prodList);
        setMeta(metaData);
        setAllSessions(sessionRes.sessions);

        const defaultProductId =
          prodList.find((p) => p.id === 'prod_b2_ise')?.id ?? prodList[0]?.id ?? '';
        const defaultCentreId =
          metaData.centres.find((c) => c.id === 'ctr_blackburn')?.id ??
          metaData.centres[0]?.id ??
          '';
        setSelectedProductId(defaultProductId);
        setSelectedCentreId(defaultCentreId);

        const firstMatch = sessionRes.sessions.find(
          (s) => s.product.id === defaultProductId && s.centre.id === defaultCentreId,
        );
        if (firstMatch) {
          setSelectedSessionId(firstMatch.id);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load programmes.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const availableSessions = useMemo(
    () =>
      allSessions
        .filter(
          (s) =>
            (!selectedProductId || s.product.id === selectedProductId) &&
            (!selectedCentreId || s.centre.id === selectedCentreId),
        )
        .sort((a, b) => a.courseStartDate.localeCompare(b.courseStartDate)),
    [allSessions, selectedProductId, selectedCentreId],
  );

  // Keep selected date and class time prompt in sync when exam or location changes
  useEffect(() => {
    if (availableSessions.length === 0) {
      setSelectedSessionId('');
      setApplyingSessionId(null);
      return;
    }
    const stillValid = availableSessions.some((s) => s.id === selectedSessionId);
    if (!stillValid) {
      setSelectedSessionId(availableSessions[0].id);
      setApplyingSessionId(null);
    }
  }, [availableSessions, selectedSessionId]);

  const selectedProduct = products.find((p) => p.id === selectedProductId) ?? null;
  const selectedCentre = meta?.centres.find((c) => c.id === selectedCentreId) ?? null;
  const selectedSession =
    availableSessions.find((s) => s.id === selectedSessionId) ?? availableSessions[0] ?? null;

  function openClassTimeSelector(session: PublicSessionView) {
    setSelectedSessionId(session.id);
    setApplyingSessionId(session.id);
    const times = session.classTimes?.length ? session.classTimes : [...DEFAULT_CLASS_TIMES];
    setSelectedClassTime(times[0]);
  }

  return (
    <div className="pb-20">
      {/* Modern Startup Hero matching alhayatlanguages.com palette */}
      <section
        className="relative overflow-hidden bg-white border-b border-[#E2E0EC]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 0% 100%, rgba(45, 98, 255, 0.08), transparent 45%), radial-gradient(circle at 100% 0%, rgba(222, 14, 122, 0.06), transparent 40%)',
        }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#DE0E7A]">
                Al-Hayat Languages · UK PRN 10093390
              </p>
              <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-[#14122B] leading-[1.1]">
                Book English exams and courses on scheduled centre dates.
              </h1>
              <p className="text-base sm:text-lg text-[#424155] leading-relaxed max-w-xl">
                Select your exam, choose one of our four centres in Blackburn, Manchester, Bradford,
                or Sunderland, and pick an institute-provided date to apply online.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href="#guided-booking"
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Select Exam &amp; Date
                  <ArrowRight className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={onGoToTrack}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#2D2A6D] bg-white hover:bg-[#F5F4F8] border border-[#D5D4E2] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Track Application
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 min-h-[240px] lg:min-h-[340px]">
              <div className="h-full w-full rounded-xl overflow-hidden border border-[#E2E0EC] bg-[#F5F4F8] shadow-sm">
                {!heroImgError ? (
                  <img
                    src="/src/assets/images/hero_seminar_hall_1797246845056.jpg"
                    alt="Al-Hayat Languages seminar classroom"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col justify-end p-6 bg-gradient-to-br from-[#2D2A6D]/10 to-[#DE0E7A]/10">
                    <p className="font-display text-lg font-semibold text-[#2D2A6D]">
                      Al-Hayat Study Centres
                    </p>
                    <p className="text-sm text-[#424155] mt-1">
                      Blackburn · Manchester · Bradford · Sunderland
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Staged Guided Booking Experience */}
      <section
        id="guided-booking"
        className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 mt-10 space-y-6"
      >
        {/* Stage 1: Select Exam or Class (5 Programmes) */}
        <div className="bg-white border border-[#E2E0EC] rounded-xl p-6 sm:p-8 shadow-[0_1px_3px_rgba(20,18,43,0.04)] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-xs font-mono font-medium text-[#DE0E7A]">STEP 01</p>
              <h2 className="font-display text-2xl font-semibold text-[#14122B]">
                Choose your exam or class
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowCalendarModal(true)}
              className="text-xs font-semibold text-[#2D40EA] hover:underline text-left sm:text-right cursor-pointer whitespace-nowrap shrink-0"
            >
              View all institute dates
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {products.map((product) => {
              const isSelected = selectedProductId === product.id;
              const isFsL2 = product.id === 'prod_fs_eng_l2';
              const sessionCount = allSessions.filter((s) => s.product.id === product.id).length;
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => {
                    setSelectedProductId(product.id);
                    setApplyingSessionId(null);
                  }}
                  className={`text-left p-4 rounded-lg border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                    isFsL2 ? 'sm:col-span-2 lg:col-span-2' : ''
                  } ${
                    isSelected
                      ? 'border-[#DE0E7A] bg-[#DE0E7A]/[0.04] ring-1 ring-[#DE0E7A]'
                      : 'border-[#E2E0EC] bg-white hover:border-[#B8B6CA]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-medium text-[#6E6D82]">
                        {isFsL2
                          ? '1-Week Class · University & Work · 20 GLH + Assessment'
                          : product.guidedLearningHours
                            ? `${product.guidedLearningHours} GLH + Exam`
                            : 'Exam'}
                      </p>
                      {isSelected && (
                        <Check className="w-4 h-4 text-[#DE0E7A] shrink-0" />
                      )}
                    </div>
                    <p className="font-display text-lg font-bold text-[#14122B] leading-snug">
                      {product.name}
                    </p>
                    <p className="text-xs text-[#6E6D82] line-clamp-2">{product.description}</p>
                  </div>
                  <p className="text-xs font-medium text-[#2D2A6D]">
                    {sessionCount} scheduled {sessionCount === 1 ? 'date' : 'dates'}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Stage 2: Choose Location (4 Centres Only) */}
        <div className="bg-white border border-[#E2E0EC] rounded-xl p-6 sm:p-8 shadow-[0_1px_3px_rgba(20,18,43,0.04)] space-y-5">
          <div>
            <p className="text-xs font-mono font-medium text-[#DE0E7A]">STEP 02</p>
            <h2 className="font-display text-2xl font-semibold text-[#14122B]">
              Select your location
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {meta?.centres.map((centre) => {
              const isSelected = selectedCentreId === centre.id;
              const centreSessions = allSessions
                .filter(
                  (s) =>
                    s.centre.id === centre.id &&
                    (!selectedProductId || s.product.id === selectedProductId),
                )
                .sort((a, b) => a.courseStartDate.localeCompare(b.courseStartDate));
              const nextDate = centreSessions[0]?.courseStartDate ?? null;

              return (
                <button
                  key={centre.id}
                  type="button"
                  onClick={() => setSelectedCentreId(centre.id)}
                  className={`text-left p-4 rounded-lg border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                    isSelected
                      ? 'border-[#2D2A6D] bg-[#2D2A6D]/[0.04] ring-1 ring-[#2D2A6D]'
                      : 'border-[#E2E0EC] bg-white hover:border-[#B8B6CA]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-base font-bold text-[#14122B]">
                      {centre.city}
                    </span>
                    <MapPin
                      className={`w-4 h-4 shrink-0 ${
                        isSelected ? 'text-[#DE0E7A]' : 'text-[#6E6D82]'
                      }`}
                    />
                  </div>
                  <p className="text-xs font-mono text-[#424155] tabular-nums">
                    {nextDate ? `Available: ${formatUkDate(nextDate)}` : 'No dates listed'}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Stage 3: Select Institute-Provided Available Date */}
        <div className="bg-white border border-[#E2E0EC] rounded-xl p-6 sm:p-8 shadow-[0_1px_3px_rgba(20,18,43,0.04)] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <p className="text-xs font-mono font-medium text-[#DE0E7A]">STEP 03</p>
              <h2 className="font-display text-2xl font-semibold text-[#14122B]">
                Select an available date
              </h2>
              <p className="text-xs text-[#6E6D82] mt-1">
                Courses and exams run only on dates provided by the institute for{' '}
                <strong className="text-[#14122B]">
                  {selectedProduct?.name ?? 'your exam'}
                </strong>{' '}
                in <strong className="text-[#14122B]">{selectedCentre?.city ?? 'your location'}</strong>.
              </p>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-[#F8E4E4] border border-[#E5B8B8] rounded-lg text-sm text-[#3B0B0B]">
              {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div key={i} className="h-20 bg-[#F5F4F8] rounded-lg animate-pulse" />
              ))}
            </div>
          ) : availableSessions.length === 0 ? (
            <div className="p-8 bg-[#F5F4F8] rounded-lg text-center space-y-2">
              <p className="text-sm font-semibold text-[#14122B]">
                No available dates currently scheduled for {selectedProduct?.name} in{' '}
                {selectedCentre?.city}.
              </p>
              <p className="text-xs text-[#6E6D82]">
                Select another location above or check back once admissions publishes new dates.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {availableSessions.map((s) => {
                const isSelected = selectedSession?.id === s.id;
                const isApplyingThis = applyingSessionId === s.id;
                const isProposed = s.status === 'proposed';
                const sessionClassTimes = s.classTimes?.length
                  ? s.classTimes
                  : [...DEFAULT_CLASS_TIMES];

                return (
                  <div
                    key={s.id}
                    onClick={() => {
                      setSelectedSessionId(s.id);
                      if (applyingSessionId && applyingSessionId !== s.id) {
                        setApplyingSessionId(null);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedSessionId(s.id);
                      }
                    }}
                    className={`p-5 rounded-xl border transition-all cursor-pointer space-y-4 ${
                      isSelected
                        ? 'border-[#2D2A6D] bg-[#2D2A6D]/[0.03] ring-1 ring-[#2D2A6D]'
                        : 'border-[#E2E0EC] hover:border-[#B8B6CA]'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3.5">
                        <div
                          className={`mt-1 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'border-[#2D2A6D] bg-[#2D2A6D] text-white'
                              : 'border-[#B8B6CA] bg-white'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3" />}
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6D82]">
                            <span className="font-display font-bold text-[#14122B] text-base tabular-nums">
                              {formatUkDate(s.courseStartDate)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{s.product.name}</span>
                            <span aria-hidden="true">·</span>
                            <span>{s.centre.city}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                isProposed
                                  ? 'text-[#B45309] font-medium'
                                  : s.status === 'full'
                                    ? 'text-[#3B0B0B] font-medium'
                                    : 'text-[#15803D] font-medium'
                              }
                            >
                              {isProposed
                                ? 'Admissions Review'
                                : s.status === 'full'
                                  ? 'Cohort Full'
                                  : 'Open for Booking'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs sm:text-sm text-[#424155]">
                            <span className="inline-flex items-center gap-1.5 tabular-nums">
                              <Calendar className="w-3.5 h-3.5 text-[#6E6D82]" />
                              Course: {formatUkDateRange(s.courseStartDate, s.courseEndDate)}
                            </span>
                            <span className="inline-flex items-center gap-1.5 tabular-nums">
                              <Clock className="w-3.5 h-3.5 text-[#6E6D82]" />
                              Exam: {formatUkDate(s.examDate)}
                            </span>
                            <span className="text-xs text-[#6E6D82] tabular-nums">
                              Class times: {sessionClassTimes.join(' · ')}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-3 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setDetailSession(s);
                            setModalClassTime(sessionClassTimes[0]);
                          }}
                          className="px-3 py-2 text-xs font-semibold text-[#424155] hover:text-[#2D2A6D] cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Schedule
                        </button>
                        <button
                          type="button"
                          disabled={s.status === 'full'}
                          onClick={() => openClassTimeSelector(s)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] disabled:bg-[#A6A4B8] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Apply
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Step 03 Class Time CTAs once user clicks Apply */}
                    {isApplyingThis && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="pt-4 border-t border-[#E2E0EC] flex flex-col sm:flex-row sm:items-end justify-between gap-4"
                      >
                        <div className="flex-1 space-y-2">
                          <p className="text-xs font-semibold text-[#14122B]">
                            Select Class Time *
                          </p>
                          <div className="flex flex-wrap items-center gap-2.5">
                            {sessionClassTimes.map((time) => {
                              const isTimeSelected = selectedClassTime === time;
                              return (
                                <button
                                  key={time}
                                  type="button"
                                  aria-pressed={isTimeSelected}
                                  onClick={() => setSelectedClassTime(time)}
                                  className={`inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                                    isTimeSelected
                                      ? 'border-[#DE0E7A] bg-[#DE0E7A] text-white shadow-xs'
                                      : 'border-[#D5D4E2] bg-white text-[#14122B] hover:border-[#2D2A6D] hover:bg-[#F5F4F8]'
                                  }`}
                                >
                                  <Clock className="w-3.5 h-3.5 shrink-0" />
                                  <span>{time}</span>
                                  {isTimeSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                          <p className="text-[11px] text-[#6E6D82]">
                            Choose one of the available class times for {s.product.name} at{' '}
                            {s.centre.city}, then proceed.
                          </p>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setApplyingSessionId(null)}
                            className="px-3.5 py-2.5 text-xs font-medium text-[#424155] border border-[#D5D4E2] bg-white hover:bg-[#F5F4F8] rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={s.status === 'full' || !selectedClassTime}
                            onClick={() => onSelectSessionForApplication(s, selectedClassTime)}
                            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] disabled:bg-[#A6A4B8] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Proceed ({selectedClassTime})
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {selectedSession && !applyingSessionId && (
                <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#E2E0EC]">
                  <p className="text-xs text-[#424155]">
                    Selected:{' '}
                    <strong className="text-[#14122B]">
                      {selectedSession.product.name} · {selectedSession.centre.city} ·{' '}
                      {formatUkDate(selectedSession.courseStartDate)}
                    </strong>
                  </p>
                  <button
                    type="button"
                    disabled={selectedSession.status === 'full'}
                    onClick={() => openClassTimeSelector(selectedSession)}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#DE0E7A] hover:bg-[#C10A69] disabled:bg-[#A6A4B8] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Apply for Selected Date
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Progressive Detail Modal: Schedule & Venue Transparency */}
      {detailSession && (
        <div
          className="fixed inset-0 z-50 bg-[#14122B]/40 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-[#E2E0EC] rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-5 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-[#E2E0EC] pb-4">
              <div>
                <p className="text-xs font-mono text-[#6E6D82]">{detailSession.code}</p>
                <h3 className="font-display text-2xl font-semibold text-[#14122B]">
                  {detailSession.product.name} — {detailSession.centre.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailSession(null)}
                className="p-1.5 text-[#6E6D82] hover:text-[#14122B] rounded-lg cursor-pointer"
                aria-label="Close details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-[#6E6D82]">Venue</p>
                <p className="font-medium text-[#14122B] mt-0.5">{detailSession.venueDisplay}</p>
              </div>
              <div>
                <p className="text-xs text-[#6E6D82]">Fees (Training + Exam)</p>
                <p className="font-medium text-[#14122B] mt-0.5">
                  {detailSession.fees.status === 'confirmed'
                    ? `${formatGbpFromPence(detailSession.fees.totalFeePence)} (Training ${formatGbpFromPence(detailSession.fees.trainingFeePence)} + Exam ${formatGbpFromPence(detailSession.fees.examFeePence)})`
                    : 'Confirmed separately in writing before payment'}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#6E6D82]">Daily Training Hours</p>
                <p className="text-[#424155] mt-0.5">{detailSession.trainingTimesDisplay}</p>
              </div>
              <div>
                <p className="text-xs text-[#6E6D82]">Exam Reporting Time</p>
                <p className="text-[#424155] mt-0.5">{detailSession.examReportingTimeDisplay}</p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-xs text-[#6E6D82] mb-2">Select Class Time</p>
                <div className="flex flex-wrap items-center gap-2">
                  {(detailSession.classTimes?.length
                    ? detailSession.classTimes
                    : [...DEFAULT_CLASS_TIMES]
                  ).map((time) => {
                    const isActive = modalClassTime === time;
                    return (
                      <button
                        key={time}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => setModalClassTime(time)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                          isActive
                            ? 'border-[#DE0E7A] bg-[#DE0E7A] text-white'
                            : 'border-[#D5D4E2] bg-white text-[#14122B] hover:border-[#2D2A6D] hover:bg-[#F5F4F8]'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>{time}</span>
                        {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="border-t border-[#E2E0EC] pt-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#6E6D82] mb-2">
                Scheduled Timetable ({detailSession.guidedLearningHours} Guided Learning Hours +
                Exam)
              </p>
              <div className="divide-y divide-[#E2E0EC] text-xs">
                {detailSession.meetings.map((m) => (
                  <div key={m.id} className="py-2.5 flex justify-between gap-4">
                    <div>
                      <p className="font-semibold text-[#14122B]">{m.dayLabel}</p>
                      <p className="text-[#6E6D82]">{m.notes}</p>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0 text-[#424155]">
                      <p>{formatUkDate(m.meetingDate)}</p>
                      <p>{m.guidedLearningHours ? `${m.guidedLearningHours} GLH` : 'Exam Day'}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-[#E2E0EC]">
              <button
                type="button"
                onClick={() => setDetailSession(null)}
                className="px-4 py-2 text-sm font-medium text-[#424155] border border-[#D5D4E2] rounded-lg cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={detailSession.status === 'full'}
                onClick={() => {
                  const chosen = detailSession;
                  const chosenTime = modalClassTime;
                  setDetailSession(null);
                  onSelectSessionForApplication(chosen, chosenTime);
                }}
                className="px-5 py-2 text-sm font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] disabled:bg-[#A6A4B8] rounded-lg cursor-pointer"
              >
                Apply ({modalClassTime})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* On-Demand Modal: All Institute Available Dates by Location */}
      {showCalendarModal && (
        <div
          className="fixed inset-0 z-50 bg-[#14122B]/40 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-[#E2E0EC] rounded-xl max-w-4xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-[#E2E0EC] pb-4">
              <div>
                <h3 className="font-display text-2xl font-semibold text-[#14122B]">
                  Institute Available Dates &amp; Exams
                </h3>
                <p className="text-xs text-[#6E6D82] mt-1">
                  Exams and courses are strictly scheduled on institute-provided dates across our
                  four centres.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCalendarModal(false)}
                className="p-1.5 text-[#6E6D82] hover:text-[#14122B] rounded-lg cursor-pointer"
                aria-label="Close schedule"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-x-auto border border-[#E2E0EC] rounded-lg">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#F5F4F8] border-b border-[#E2E0EC] text-[#6E6D82] uppercase">
                    <th className="py-2.5 px-3 font-semibold">Location</th>
                    <th className="py-2.5 px-3 font-semibold">Exam</th>
                    <th className="py-2.5 px-3 font-semibold">Course Window</th>
                    <th className="py-2.5 px-3 font-semibold">Exam Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E0EC]">
                  {allSessions
                    .slice()
                    .sort((a, b) => a.courseStartDate.localeCompare(b.courseStartDate))
                    .map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 px-3 font-semibold text-[#14122B]">{s.centre.city}</td>
                        <td className="py-2.5 px-3 font-medium text-[#2D2A6D]">{s.product.name}</td>
                        <td className="py-2.5 px-3 tabular-nums text-[#424155]">
                          {formatUkDateRange(s.courseStartDate, s.courseEndDate)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[#424155]">
                          {formatUkDate(s.examDate)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
