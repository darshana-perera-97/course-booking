import { useState } from 'react';
import { Menu, X } from 'lucide-react';

export type PortalView = 'search' | 'apply' | 'track' | 'staff';

interface TopBarProps {
  activeView: PortalView;
  onNavigate: (view: PortalView) => void;
}

const NAV_ITEMS: { id: PortalView; label: string }[] = [
  { id: 'search', label: 'Find Sessions' },
  { id: 'apply', label: 'Apply' },
  { id: 'track', label: 'Track Application' },
  { id: 'staff', label: 'Staff Portal' },
];

export function TopBar({ activeView, onNavigate }: TopBarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSelect = (view: PortalView) => {
    onNavigate(view);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#E2E0EC]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single clean wordmark */}
        <button
          type="button"
          onClick={() => handleSelect('search')}
          className="font-display text-xl font-bold tracking-tight text-[#2D2A6D] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2D40EA]"
        >
          Al-Hayat<span className="text-[#DE0E7A]">.</span>
        </button>

        {/* Zone 2: Concise single-line links */}
        <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2D40EA] ${
                  isActive
                    ? 'text-[#2D2A6D] border-[#DE0E7A]'
                    : 'text-[#424155] border-transparent hover:text-[#2D2A6D] hover:border-[#D5D4E2]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary CTA */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleSelect('apply')}
            className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold text-white bg-[#2D2A6D] hover:bg-[#221F54] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D40EA]"
          >
            Start Application
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#E2E0EC] text-[#2D2A6D] hover:bg-[#F5F4F8] cursor-pointer"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-[#E2E0EC] bg-white px-4 py-3 space-y-1">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`block w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg ${
                activeView === item.id
                  ? 'bg-[#2D2A6D]/8 text-[#2D2A6D]'
                  : 'text-[#424155] hover:bg-[#F5F4F8]'
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => handleSelect('apply')}
            className="w-full mt-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#2D2A6D] rounded-lg"
          >
            Start Application
          </button>
        </div>
      )}
    </header>
  );
}
