import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/Primitives';

interface NavbarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

export function Navbar({ currentPath, onNavigate }: NavbarProps) {
  const { user, unreadCount, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  const dashboardPath =
    user?.role === 'admin'
      ? '/admin'
      : user?.role === 'driver'
      ? '/driver'
      : '/passenger';

  const navItems = user
    ? [
        { label: 'Dashboard', path: dashboardPath },
        ...(user.role === 'passenger' || user.role === 'admin'
          ? [
              { label: 'Book Ride', path: '/book' },
              { label: 'History', path: '/passenger/history' },
            ]
          : []),
        { label: 'How It Works', path: '/how-it-works' },
        { label: 'Contact', path: '/contact' },
      ]
    : [
        { label: 'Book Ride', path: '/book' },
        { label: 'How It Works', path: '/how-it-works' },
        { label: 'About', path: '/about' },
        { label: 'Contact', path: '/contact' },
      ];

  const handleNav = (path: string) => {
    setMenuOpen(false);
    onNavigate(path);
  };

  return (
    <header className="sticky top-0 z-40 bg-[#fcf9f8]/95 backdrop-blur-md border-b border-black/[0.07]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => handleNav('/')}
          className="font-display text-xl font-extrabold tracking-tight text-[#111111] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Ride AI
        </button>

        {/* Zone 2: 4-5 concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-neutral-600">
          {navItems.map((item) => {
            const active = currentPath === item.path;
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => handleNav(item.path)}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer hover:text-[#111111] ${
                  active ? 'text-[#111111] underline underline-offset-8 decoration-2 decoration-[#111111]' : ''
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="hidden md:flex items-center gap-3 shrink-0">
          {user ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void logout().then(() => handleNav('/'));
              }}
            >
              Sign Out{unreadCount > 0 ? ` (${unreadCount})` : ''}
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={() => handleNav('/login')}>
              Sign In
            </Button>
          )}
        </div>

        {/* Mobile menu toggle */}
        <button
          type="button"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMenuOpen((o) => !o)}
          className="md:hidden h-10 w-10 flex items-center justify-center rounded-xl bg-[#f5f5f7] text-[#111111]"
        >
          {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {menuOpen && (
        <div className="md:hidden border-t border-black/[0.07] bg-white px-4 py-4 space-y-2">
          {navItems.map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => handleNav(item.path)}
              className={`block w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium ${
                currentPath === item.path ? 'bg-[#f5f5f7] text-[#111111] font-semibold' : 'text-neutral-700'
              }`}
            >
              {item.label}
            </button>
          ))}
          <div className="pt-2 border-t border-black/[0.06]">
            {user ? (
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => {
                  void logout().then(() => handleNav('/'));
                }}
              >
                Sign Out ({user.full_name})
              </Button>
            ) : (
              <Button variant="primary" className="w-full" onClick={() => handleNav('/login')}>
                Sign In / Register
              </Button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
