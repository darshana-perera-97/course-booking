import { useState } from 'react';
import { ApplicationWizard } from './components/ApplicationWizard.tsx';
import { HeroAndSearch } from './components/HeroAndSearch.tsx';
import { StaffPortal } from './components/StaffPortal.tsx';
import { TopBar, type PortalView } from './components/TopBar.tsx';
import { TrackApplicationView } from './components/TrackApplicationView.tsx';
import type { PublicSessionView } from './shared/types.ts';

export default function App() {
  const [activeView, setActiveView] = useState<PortalView>('search');
  const [selectedSession, setSelectedSession] = useState<PublicSessionView | null>(null);
  const [selectedClassTime, setSelectedClassTime] = useState<string | null>(null);
  const [recentSubmission, setRecentSubmission] = useState<{
    reference: string;
    dob: string;
    email: string;
  } | null>(null);

  function handleNavigate(view: PortalView) {
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F4F8] text-[#14122B]">
      <TopBar activeView={activeView} onNavigate={handleNavigate} />

      <main className="flex-1">
        {activeView === 'search' && (
          <HeroAndSearch
            onSelectSessionForApplication={(session, classTime) => {
              setSelectedSession(session);
              setSelectedClassTime(classTime);
              handleNavigate('apply');
            }}
            onGoToTrack={() => handleNavigate('track')}
          />
        )}

        {activeView === 'apply' && (
          <ApplicationWizard
            initialSession={selectedSession}
            initialClassTime={selectedClassTime}
            onSubmitted={({ booking, dob, email }) => {
              setRecentSubmission({
                reference: booking.reference,
                dob,
                email,
              });
              handleNavigate('track');
            }}
            onBackToSearch={() => handleNavigate('search')}
          />
        )}

        {activeView === 'track' && (
          <TrackApplicationView recentSubmission={recentSubmission} />
        )}

        {activeView === 'staff' && <StaffPortal />}
      </main>

      <footer className="border-t border-[#E2E0EC] bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#6E6D82]">
          <div>
            <p className="font-semibold text-[#2D2A6D]">
              Al-Hayat Languages · Class &amp; Examination Booking
            </p>
            <p className="mt-0.5">
              UK PRN 10093390 · Blackburn · Manchester · Bradford · Sunderland
            </p>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => handleNavigate('search')}
              className="hover:text-[#2D2A6D] cursor-pointer"
            >
              Find Sessions
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('track')}
              className="hover:text-[#2D2A6D] cursor-pointer"
            >
              Track Application
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('staff')}
              className="hover:text-[#2D2A6D] cursor-pointer"
            >
              Staff Portal
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
