import React, { useEffect, useState } from 'react';
import { ArrowRight, Bike, CheckCircle2, ShieldCheck, Sparkles } from 'lucide-react';
import { Button, Card } from '../components/ui/Primitives';
import { formatPKR, haversineKm } from '../lib/api';
import { DEFAULT_PRICING, getPricingSettingsFromFirestore } from '../lib/firestoreService';
import { LAHORE_LANDMARKS, type PricingSettings } from '../types';

interface LandingPageProps {
  onNavigate: (path: string) => void;
}

const CORRIDORS = [
  {
    label: 'Liberty Market → Packages Mall',
    pickup: LAHORE_LANDMARKS[0],
    dest: LAHORE_LANDMARKS[1],
  },
  {
    label: 'Arfa Tower → Emporium Mall',
    pickup: LAHORE_LANDMARKS[2],
    dest: LAHORE_LANDMARKS[3],
  },
  {
    label: 'DHA Phase 5 → Fortress Stadium',
    pickup: LAHORE_LANDMARKS[4],
    dest: LAHORE_LANDMARKS[5],
  },
];

export function LandingPage({ onNavigate }: LandingPageProps) {
  const [selectedCorridor, setSelectedCorridor] = useState(0);
  const [pricing, setPricing] = useState<PricingSettings>(DEFAULT_PRICING);

  useEffect(() => {
    getPricingSettingsFromFirestore()
      .then(setPricing)
      .catch(() => {});
  }, []);

  const corridor = CORRIDORS[selectedCorridor];
  const estKm =
    Math.round(
      haversineKm(
        corridor.pickup.lat,
        corridor.pickup.lng,
        corridor.dest.lat,
        corridor.dest.lng
      ) *
        1.28 *
        10
    ) / 10;
  const estMin = Math.max(6, Math.round(estKm * 2.5));
  const estFare =
    Math.round(
      Math.max(
        pricing.minimum_fare,
        pricing.base_fare + estKm * pricing.per_km_rate + estMin * pricing.per_minute_rate
      ) / 5
    ) * 5;

  return (
    <div className="bg-[#fcf9f8]">
      {/* Hero Section */}
      <section className="max-w-[1440px] mx-auto px-4 sm:px-8 pt-10 pb-16 lg:pt-16 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
          {/* Left Copy Column */}
          <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
            <p className="text-xs font-semibold text-neutral-600 tracking-wide">
              Lahore, Pakistan · PKR (₨) · Motorcycle Ride-Hailing
            </p>

            <h1 className="font-display text-[clamp(2.35rem,4.4vw,3.75rem)] font-extrabold leading-[1.06] tracking-[-0.03em] text-[#111111] text-balance">
              Your Ride. Your Fare. Your Freedom.
            </h1>

            <p className="text-base sm:text-lg text-neutral-600 leading-relaxed max-w-xl">
              Book a motorcycle ride, get an AI-powered fair fare recommendation, and agree on a price that works for both you and your driver.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button size="lg" onClick={() => onNavigate('/book')}>
                Book a Ride
                <ArrowRight className="w-4 h-4" />
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={() => onNavigate('/driver-register')}
              >
                Become a Driver
              </Button>
            </div>

            <div className="pt-4 border-t border-black/[0.07] flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-neutral-600">
              <span>Verified motorcycle riders</span>
              <span aria-hidden="true">·</span>
              <span>Hybrid Gemini fare guidance</span>
              <span aria-hidden="true">·</span>
              <span>Zero hidden surge multipliers</span>
            </div>
          </div>

          {/* Right Kinetic Dispatch Visual + Interactive Corridor Preview */}
          <div className="lg:col-span-6 flex flex-col">
            <div className="bg-[#111111] text-white rounded-2xl p-6 sm:p-8 flex-1 flex flex-col justify-between shadow-[0_20px_50px_-12px_rgba(17,17,17,0.22)]">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-neutral-400">
                    Interactive Fare Preview · Lahore
                  </p>
                  <h2 className="font-display text-lg font-bold mt-0.5">
                    Motorcycle Dispatch & Fair Pricing
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#b8f34a] text-[#111111] text-[11px] font-bold whitespace-nowrap">
                  <Sparkles className="w-3.5 h-3.5" />
                  AI Benchmark
                </span>
              </div>

              {/* Custom Vector Motorcycle Route Illustration */}
              <div className="my-6 rounded-xl bg-[#1b1b1c] border border-white/10 p-5">
                <svg
                  viewBox="0 0 520 150"
                  className="w-full h-32 sm:h-36"
                  role="img"
                  aria-label="Motorcycle route schematic from pickup to drop-off across Lahore"
                >
                  {/* Subtle urban grid lines */}
                  <line x1="20" y1="35" x2="500" y2="35" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                  <line x1="20" y1="75" x2="500" y2="75" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                  <line x1="20" y1="115" x2="500" y2="115" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                  <line x1="130" y1="15" x2="130" y2="135" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                  <line x1="260" y1="15" x2="260" y2="135" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                  <line x1="390" y1="15" x2="390" y2="135" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

                  {/* Route path */}
                  <path
                    d="M 55 110 C 130 110, 155 48, 255 56 C 340 62, 375 38, 465 38"
                    fill="none"
                    stroke="#b8f34a"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />

                  {/* Pickup Node */}
                  <circle cx="55" cy="110" r="8" fill="#ffffff" stroke="#111111" strokeWidth="3" />
                  <text x="42" y="136" fill="#d4d4d8" fontSize="11" fontFamily="DM Sans, sans-serif">
                    Pickup
                  </text>

                  {/* Rider Icon in Motion */}
                  <g transform="translate(238, 36)">
                    <circle cx="17" cy="20" r="16" fill="#b8f34a" />
                    <circle cx="11" cy="24" r="4" fill="none" stroke="#111111" strokeWidth="2" />
                    <circle cx="24" cy="24" r="4" fill="none" stroke="#111111" strokeWidth="2" />
                    <path d="M11 24 L17 16 L22 16 L24 24 M17 16 L15 12 L19 12" fill="none" stroke="#111111" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </g>

                  {/* Destination Square */}
                  <rect x="457" y="30" width="16" height="16" fill="#b8f34a" stroke="#ffffff" strokeWidth="2.5" />
                  <text x="434" y="66" fill="#d4d4d8" fontSize="11" fontFamily="DM Sans, sans-serif">
                    Drop-off
                  </text>
                </svg>

                {/* Interactive Corridor Selector */}
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {CORRIDORS.map((c, idx) => (
                    <button
                      key={c.label}
                      type="button"
                      onClick={() => setSelectedCorridor(idx)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        selectedCorridor === idx
                          ? 'bg-[#b8f34a] text-[#111111] font-semibold'
                          : 'bg-white/10 text-neutral-300 hover:bg-white/15'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-white/10 pt-5">
                <div>
                  <p className="text-[11px] text-neutral-400">Est. Distance</p>
                  <p className="font-mono text-lg font-bold tabular-nums mt-0.5">
                    {estKm} km
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-neutral-400">Est. Time</p>
                  <p className="font-mono text-lg font-bold tabular-nums mt-0.5">
                    {estMin} min
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-neutral-400">Baseline Fare</p>
                  <p className="font-mono text-lg font-bold text-[#b8f34a] tabular-nums mt-0.5">
                    {formatPKR(estFare)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: How Ride AI Works */}
      <section className="max-w-[1440px] mx-auto px-4 sm:px-8 py-14 border-t border-black/[0.07]">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-xs font-semibold text-neutral-500">Workflow</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] mt-1">
              Four steps from pickup pin to agreed fare
            </h2>
          </div>
          <Button variant="ghost" onClick={() => onNavigate('/how-it-works')}>
            Full workflow details
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              num: '01.',
              title: 'Pin Pickup & Destination',
              desc: 'Search any Lahore neighborhood via Google Places or tap directly on the map. Routes API calculates two-wheeler distance and travel time.',
            },
            {
              num: '02.',
              title: 'Get AI Fare Benchmark',
              desc: 'Our backend calculates a transparent PKR baseline from distance and duration, then Gemini evaluates verified route context to suggest a fair range.',
            },
            {
              num: '03.',
              title: 'Negotiate in Real Time',
              desc: 'Accept the AI recommendation or propose your own fare. Nearby approved riders can accept immediately or send a counteroffer.',
            },
            {
              num: '04.',
              title: 'Track & Pay on Completion',
              desc: 'Once one driver locks in the agreed fare, track their live bike position on the map, pay via cash or digital flow, and rate your ride.',
            },
          ].map((step) => (
            <Card key={step.num} className="flex flex-col justify-between">
              <div>
                <p className="font-mono text-xs font-semibold text-neutral-500">{step.num}</p>
                <h3 className="font-display text-lg font-bold text-[#111111] mt-2">
                  {step.title}
                </h3>
                <p className="text-sm text-neutral-600 leading-relaxed mt-2">{step.desc}</p>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* Section 3: Hybrid AI Pricing Transparency */}
      <section className="max-w-[1440px] mx-auto px-4 sm:px-8 py-14 border-t border-black/[0.07]">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6 space-y-4">
            <p className="text-xs font-semibold text-neutral-500">AI Fare Recommendation</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111111] text-balance">
              Grounded math first. Gemini intelligence second.
            </h2>
            <p className="text-sm sm:text-base text-neutral-600 leading-relaxed">
              Ride AI never invents arbitrary prices or hidden surge multipliers. Every recommendation starts from our admin-configurable PKR pricing formula and passes verified route distance, duration, Lahore time of day, and live supply into Gemini.
            </p>
            <div className="pt-2 space-y-2.5 text-sm text-[#111111]">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                <span>Baseline = Base (₨{pricing.base_fare}) + Distance × ₨{pricing.per_km_rate}/km + Time × ₨{pricing.per_minute_rate}/min</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                <span>Strict backend min/max bounds (₨{pricing.minimum_fare} – ₨{pricing.maximum_fare}) validate every AI output</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                <span>Automatic deterministic fallback if the AI service is temporarily unreachable</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <Card className="bg-[#f5f5f7] border-black/[0.08] p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-black/[0.08] pb-4">
                <div>
                  <p className="text-xs text-neutral-500">Sample Output Structure</p>
                  <p className="font-display text-base font-bold text-[#111111]">
                    Hybrid Recommendation Breakdown
                  </p>
                </div>
                <span className="font-mono text-xl font-bold text-[#111111] tabular-nums">
                  {formatPKR(estFare)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4 text-sm">
                <div className="bg-white rounded-xl p-3.5 border border-black/[0.06]">
                  <p className="text-xs text-neutral-500">Suggested Floor</p>
                  <p className="font-mono font-bold text-[#111111] tabular-nums mt-0.5">
                    {formatPKR(Math.max(pricing.minimum_fare, Math.round((estFare * 0.85) / 5) * 5))}
                  </p>
                </div>
                <div className="bg-white rounded-xl p-3.5 border border-black/[0.06]">
                  <p className="text-xs text-neutral-500">Suggested Ceiling</p>
                  <p className="font-mono font-bold text-[#111111] tabular-nums mt-0.5">
                    {formatPKR(Math.round((estFare * 1.2) / 5) * 5)}
                  </p>
                </div>
              </div>

              <p className="text-xs text-neutral-600 leading-relaxed">
                You always stay in control: accept the recommended fare or propose a custom PKR offer directly to nearby riders.
              </p>
            </Card>
          </div>
        </div>
      </section>

      {/* Section 4: Passenger & Driver Benefits + Safety */}
      <section className="max-w-[1440px] mx-auto px-4 sm:px-8 py-14 border-t border-black/[0.07]">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="space-y-3">
            <h3 className="font-display text-lg font-bold text-[#111111]">For Passengers</h3>
            <p className="text-sm text-neutral-600 leading-relaxed">
              Beat Lahore traffic on nimble motorcycles while paying a price you negotiated fairly before the trip starts.
            </p>
            <ul className="space-y-1.5 text-sm text-neutral-700 pt-2">
              <li>· Transparent PKR benchmark before booking</li>
              <li>· Live driver counteroffers with no page refresh</li>
              <li>· Cash or simulated digital payment records</li>
            </ul>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#111111]">For Drivers</h3>
              <Bike className="w-5 h-5 text-[#111111]" />
            </div>
            <p className="text-sm text-neutral-600 leading-relaxed">
              See exact pickup, destination, and passenger offer upfront. Accept requests that fit your route or send a counteroffer.
            </p>
            <ul className="space-y-1.5 text-sm text-neutral-700 pt-2">
              <li>· Online/offline availability toggle anytime</li>
              <li>· Instant earnings & ride history tracking</li>
              <li>· Atomic assignment prevents double-booking</li>
            </ul>
          </Card>

          <Card className="bg-[#111111] text-white space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Safety & Verification</h3>
              <ShieldCheck className="w-5 h-5 text-[#b8f34a]" />
            </div>
            <p className="text-sm text-neutral-300 leading-relaxed">
              Every driver submits motorcycle registration, driving license, and CNIC details for admin verification before going online.
            </p>
            <ul className="space-y-1.5 text-sm text-neutral-200 pt-2">
              <li>· Admin-verified driver credentials</li>
              <li>· Live route & GPS status updates</li>
              <li>· Post-ride star ratings & feedback audit</li>
            </ul>
          </Card>
        </div>
      </section>
    </div>
  );
}
