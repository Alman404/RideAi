import React from 'react';

interface FooterProps {
  onNavigate: (path: string) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  return (
    <footer className="border-t border-black/[0.08] bg-white mt-16">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 grid grid-cols-1 md:grid-cols-4 gap-8">
        <div className="space-y-3">
          <div className="font-display text-lg font-extrabold tracking-tight text-[#111111]">
            Ride AI
          </div>
          <p className="text-sm text-neutral-600 leading-relaxed max-w-xs">
            Motorcycle ride-hailing built for Lahore, Pakistan with transparent AI fare recommendations and direct passenger-driver fare agreement.
          </p>
          <p className="text-xs text-neutral-500">Currency: PKR (₨) · Launch City: Lahore</p>
        </div>

        <div>
          <h3 className="text-xs font-semibold text-[#111111] mb-3">Platform</h3>
          <ul className="space-y-2 text-sm text-neutral-600">
            <li>
              <button type="button" onClick={() => onNavigate('/book')} className="hover:text-[#111111] cursor-pointer">
                Book a Motorcycle Ride
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/driver-register')} className="hover:text-[#111111] cursor-pointer">
                Become a Driver
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/how-it-works')} className="hover:text-[#111111] cursor-pointer">
                How AI Pricing Works
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold text-[#111111] mb-3">Company</h3>
          <ul className="space-y-2 text-sm text-neutral-600">
            <li>
              <button type="button" onClick={() => onNavigate('/about')} className="hover:text-[#111111] cursor-pointer">
                About Ride AI
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/contact')} className="hover:text-[#111111] cursor-pointer">
                Contact & Support
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/login')} className="hover:text-[#111111] cursor-pointer">
                Passenger & Driver Login
              </button>
            </li>
            <li>
              <button type="button" onClick={() => onNavigate('/admin')} className="hover:text-[#111111] cursor-pointer">
                Admin Panel
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold text-[#111111] mb-3">Lahore Operations</h3>
          <p className="text-sm text-neutral-600 leading-relaxed">
            Gulberg III, Lahore, Pakistan
          </p>
          <p className="text-sm text-neutral-600 mt-1">support@rideai.pk</p>
          <p className="text-xs text-neutral-500 mt-3">
            Integrates Google Maps Platform subject to Google Maps Terms of Service.
          </p>
        </div>
      </div>

      <div className="border-t border-black/[0.06] py-5 px-4 sm:px-8 max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-neutral-500">
        <span>© {new Date().getFullYear()} Ride AI Mobility Pakistan. All rights reserved.</span>
        <span>Motorcycle Taxi · Fair PKR Pricing</span>
      </div>
    </footer>
  );
}
