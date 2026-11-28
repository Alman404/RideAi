import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, Input, Label, RideStatusText } from '../components/ui/Primitives';
import { useAuth } from '../context/AuthContext';
import { formatPKR } from '../lib/api';
import {
  fetchAdminDashboardFromFirestore,
  savePricingSettingsToFirestore,
  seedDemoFleetInFirestore,
  toggleSuspendUserInFirestore,
  verifyDriverInFirestore,
} from '../lib/firestoreService';
import type { PricingSettings, RideRecord, UserProfile } from '../types';

interface AdminOverview {
  metrics: {
    totalPassengers: number;
    totalDrivers: number;
    pendingVerifications: number;
    approvedDrivers: number;
    rejectedDrivers: number;
    total_rides: number;
    active_rides: number;
    completed_rides: number;
    cancelled_rides: number;
    total_revenue: number;
  };
  recentRides: RideRecord[];
  recentFeedback: Array<{
    id: string;
    passenger_name: string;
    driver_name: string;
    rating: number;
    review: string;
    created_at: string;
  }>;
  contactMessages: Array<{
    id: string;
    name: string;
    email: string;
    subject: string;
    message: string;
    created_at: string;
  }>;
  pricing: PricingSettings;
}

interface AdminDriverRow {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  phone: string;
  motorcycle_model: string;
  motorcycle_registration: string;
  license_number: string;
  cnic_number: string;
  verification_status: 'pending' | 'approved' | 'rejected';
  availability_status: string;
  avg_rating: number | null;
  completed_rides: number;
  is_demo: number;
}

export function AdminDashboard() {
  const { user, authReady } = useAuth();
  const [tab, setTab] = useState<'overview' | 'drivers' | 'passengers' | 'rides' | 'pricing'>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [drivers, setDrivers] = useState<AdminDriverRow[]>([]);
  const [passengers, setPassengers] = useState<UserProfile[]>([]);
  const [rides, setRides] = useState<RideRecord[]>([]);
  const [pricingForm, setPricingForm] = useState<PricingSettings | null>(null);
  const [pricingSaved, setPricingSaved] = useState(false);
  const [seedNotice, setSeedNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!authReady || !user) return;
    setError(null);
    try {
      const data = await fetchAdminDashboardFromFirestore();
      setOverview({
        metrics: data.metrics,
        recentRides: data.recentRides,
        recentFeedback: data.recentFeedback,
        contactMessages: data.contactMessages,
        pricing: data.pricing,
      });
      setDrivers(data.drivers);
      setPassengers(data.passengers);
      setRides(data.rides);
      setPricingForm(data.pricing);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Firestore admin data.');
    }
  }, [authReady, user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSeedDemoFleet = async () => {
    setBusy(true);
    setError(null);
    setSeedNotice(null);
    try {
      await seedDemoFleetInFirestore();
      await loadAll();
      setSeedNotice('Lahore demo drivers and default PKR pricing initialized in Cloud Firestore.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to seed Lahore demo fleet.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyDriver = async (driverId: string, status: 'approved' | 'rejected') => {
    setBusy(true);
    setError(null);
    try {
      await verifyDriverInFirestore(driverId, status);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update driver verification.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSuspend = async (userId: string, suspended: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await toggleSuspendUserInFirestore(userId, suspended);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user status.');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pricingForm) return;
    setBusy(true);
    setPricingSaved(false);
    setError(null);
    try {
      const updated = await savePricingSettingsToFirestore(pricingForm);
      setPricingForm(updated);
      setPricingSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save pricing settings.');
    } finally {
      setBusy(false);
    }
  };

  const m = overview?.metrics;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-neutral-500">
            Operations Control Center · Cloud Firestore
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#111111]">
            Ride AI Admin Dashboard
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="lime" size="sm" disabled={busy} onClick={() => void handleSeedDemoFleet()}>
            Seed Lahore Demo Drivers & Pricing
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void loadAll()}>
            Refresh Metrics
          </Button>
        </div>
      </div>

      {seedNotice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium">
          {seedNotice}
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-[#ffdad6] text-[#93000a] text-xs font-medium">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      {m && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-4">
          <Card>
            <p className="text-xs text-neutral-500">Passengers</p>
            <p className="font-mono text-2xl font-bold tabular-nums mt-1">{m.totalPassengers}</p>
          </Card>
          <Card>
            <p className="text-xs text-neutral-500">Drivers (Approved / Pending)</p>
            <p className="font-mono text-2xl font-bold tabular-nums mt-1">
              {m.totalDrivers}{' '}
              <span className="text-xs font-normal text-neutral-500">
                ({m.approvedDrivers} / {m.pendingVerifications})
              </span>
            </p>
          </Card>
          <Card>
            <p className="text-xs text-neutral-500">Total Rides</p>
            <p className="font-mono text-2xl font-bold tabular-nums mt-1">{m.total_rides}</p>
          </Card>
          <Card>
            <p className="text-xs text-neutral-500">Active / Completed / Cancelled</p>
            <p className="font-mono text-lg font-bold tabular-nums mt-1">
              {m.active_rides} · {m.completed_rides} · {m.cancelled_rides}
            </p>
          </Card>
          <Card className="bg-[#111111] text-white">
            <p className="text-xs text-neutral-400">Recorded Completed Fares</p>
            <p className="font-mono text-2xl font-bold text-[#b8f34a] tabular-nums mt-1">
              {formatPKR(m.total_revenue)}
            </p>
          </Card>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#f5f5f7] rounded-xl w-fit">
        {[
          { id: 'overview', label: 'Overview & Feedback' },
          { id: 'drivers', label: `Driver Verification (${m?.pendingVerifications ?? 0})` },
          { id: 'passengers', label: 'Manage Passengers' },
          { id: 'rides', label: 'Manage Rides' },
          { id: 'pricing', label: 'Pricing & AI Settings' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as typeof tab)}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              tab === item.id ? 'bg-white text-[#111111] shadow-sm' : 'text-neutral-600'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && overview && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-7 space-y-4">
            <h2 className="font-display text-lg font-bold text-[#111111]">Recent Ride Activity</h2>
            {overview.recentRides.length === 0 ? (
              <p className="text-xs text-neutral-500">No rides logged yet.</p>
            ) : (
              <div className="divide-y divide-black/[0.06]">
                {overview.recentRides.slice(0, 8).map((r) => (
                  <div key={r.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#111111] truncate">
                        {r.pickup_address} → {r.destination_address}
                      </p>
                      <p className="text-xs text-neutral-500">
                        Passenger: {r.passenger_name} · Driver: {r.driver_name ?? 'Pending'} ·{' '}
                        <RideStatusText status={r.ride_status} />
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold tabular-nums shrink-0">
                      {formatPKR(r.agreed_fare ?? r.ai_recommended_fare ?? r.baseline_fare)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="lg:col-span-5 space-y-5">
            <Card className="space-y-3">
              <h2 className="font-display text-lg font-bold text-[#111111]">
                Recent Ratings & Reviews
              </h2>
              {overview.recentFeedback.length === 0 ? (
                <p className="text-xs text-neutral-500">No ratings submitted yet.</p>
              ) : (
                <div className="space-y-3">
                  {overview.recentFeedback.slice(0, 5).map((fb) => (
                    <div key={fb.id} className="text-xs border-b border-black/[0.06] pb-2.5 last:border-0">
                      <div className="flex justify-between font-semibold text-[#111111]">
                        <span>{fb.passenger_name} → {fb.driver_name}</span>
                        <span className="font-mono">★ {fb.rating}/5</span>
                      </div>
                      <p className="text-neutral-600 mt-0.5">{fb.review || 'No text review'}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="space-y-3">
              <h2 className="font-display text-lg font-bold text-[#111111]">
                Support & Contact Messages
              </h2>
              {overview.contactMessages.length === 0 ? (
                <p className="text-xs text-neutral-500">No support inquiries logged.</p>
              ) : (
                <div className="space-y-3">
                  {overview.contactMessages.slice(0, 5).map((msg) => (
                    <div key={msg.id} className="text-xs border-b border-black/[0.06] pb-2.5 last:border-0">
                      <p className="font-semibold text-[#111111]">
                        {msg.subject} — {msg.name} ({msg.email})
                      </p>
                      <p className="text-neutral-600 mt-0.5">{msg.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {tab === 'drivers' && (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-black/[0.06] text-xs text-neutral-500">
                <th className="py-3.5 px-5 font-semibold">Driver</th>
                <th className="py-3.5 px-4 font-semibold">Motorcycle & Plate</th>
                <th className="py-3.5 px-4 font-semibold">License / CNIC</th>
                <th className="py-3.5 px-4 font-semibold">Status</th>
                <th className="py-3.5 px-5 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06]">
              {drivers.map((d) => (
                <tr key={d.id} className="hover:bg-[#fcf9f8]">
                  <td className="py-3.5 px-5">
                    <p className="font-semibold text-[#111111]">{d.full_name}</p>
                    <p className="text-xs text-neutral-500">{d.email} {d.phone ? `· ${d.phone}` : ''}</p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-neutral-700">
                    {d.motorcycle_model} · {d.motorcycle_registration}
                  </td>
                  <td className="py-3.5 px-4 text-xs font-mono text-neutral-700">
                    {d.license_number} {d.cnic_number ? `/ ${d.cnic_number}` : ''}
                  </td>
                  <td className="py-3.5 px-4">
                    <RideStatusText status={d.verification_status} />
                  </td>
                  <td className="py-3.5 px-5 text-right space-x-2 whitespace-nowrap">
                    {d.verification_status !== 'approved' && (
                      <Button
                        size="sm"
                        variant="lime"
                        disabled={busy}
                        onClick={() => void handleVerifyDriver(d.id, 'approved')}
                      >
                        Approve
                      </Button>
                    )}
                    {d.verification_status !== 'rejected' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void handleVerifyDriver(d.id, 'rejected')}
                      >
                        Reject
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'passengers' && (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-black/[0.06] text-xs text-neutral-500">
                <th className="py-3.5 px-5 font-semibold">Passenger</th>
                <th className="py-3.5 px-4 font-semibold">Email</th>
                <th className="py-3.5 px-4 font-semibold">Phone</th>
                <th className="py-3.5 px-4 font-semibold">Status</th>
                <th className="py-3.5 px-5 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06]">
              {passengers.map((p) => (
                <tr key={p.id}>
                  <td className="py-3.5 px-5 font-semibold text-[#111111]">{p.full_name}</td>
                  <td className="py-3.5 px-4 text-xs text-neutral-600">{p.email}</td>
                  <td className="py-3.5 px-4 text-xs text-neutral-600">{p.phone || '—'}</td>
                  <td className="py-3.5 px-4 text-xs">
                    {p.is_suspended ? (
                      <span className="text-[#ba1a1a] font-semibold">Suspended</span>
                    ) : (
                      <span className="text-emerald-700 font-semibold">Active</span>
                    )}
                  </td>
                  <td className="py-3.5 px-5 text-right">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void handleToggleSuspend(p.id, !p.is_suspended)}
                    >
                      {p.is_suspended ? 'Restore' : 'Suspend'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'rides' && (
        <Card className="overflow-x-auto p-0">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-black/[0.06] text-xs text-neutral-500">
                <th className="py-3.5 px-5 font-semibold">Route</th>
                <th className="py-3.5 px-4 font-semibold">Passenger / Driver</th>
                <th className="py-3.5 px-4 font-semibold">Status</th>
                <th className="py-3.5 px-4 font-semibold">Baseline / AI</th>
                <th className="py-3.5 px-5 font-semibold text-right">Agreed Fare</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06]">
              {rides.map((r) => (
                <tr key={r.id}>
                  <td className="py-3.5 px-5">
                    <p className="font-medium text-[#111111]">{r.pickup_address}</p>
                    <p className="text-xs text-neutral-500">→ {r.destination_address} · {r.distance_km} km</p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-neutral-700">
                    {r.passenger_name} / {r.driver_name ?? 'Unassigned'}
                  </td>
                  <td className="py-3.5 px-4">
                    <RideStatusText status={r.ride_status} />
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-neutral-600">
                    {formatPKR(r.baseline_fare)} / {formatPKR(r.ai_recommended_fare)}
                  </td>
                  <td className="py-3.5 px-5 text-right font-mono font-bold tabular-nums">
                    {formatPKR(r.agreed_fare)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'pricing' && pricingForm && (
        <Card className="max-w-2xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-[#111111]">
              PKR Pricing Rules & Gemini Model Configuration
            </h2>
            <p className="text-xs text-neutral-600 mt-0.5">
              Saved directly in Cloud Firestore and applied immediately to all fare calculations and AI recommendations.
            </p>
          </div>

          <form onSubmit={handleSavePricing} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="pr-base">Base Fare (PKR)</Label>
                <Input
                  id="pr-base"
                  type="number"
                  value={pricingForm.base_fare}
                  onChange={(e) =>
                    setPricingForm({ ...pricingForm, base_fare: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <Label htmlFor="pr-km">Per Kilometer Rate (PKR)</Label>
                <Input
                  id="pr-km"
                  type="number"
                  value={pricingForm.per_km_rate}
                  onChange={(e) =>
                    setPricingForm({ ...pricingForm, per_km_rate: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <Label htmlFor="pr-min">Per Minute Rate (PKR)</Label>
                <Input
                  id="pr-min"
                  type="number"
                  value={pricingForm.per_minute_rate}
                  onChange={(e) =>
                    setPricingForm({ ...pricingForm, per_minute_rate: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <Label htmlFor="pr-minfare">Minimum Fare (PKR)</Label>
                <Input
                  id="pr-minfare"
                  type="number"
                  value={pricingForm.minimum_fare}
                  onChange={(e) =>
                    setPricingForm({ ...pricingForm, minimum_fare: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <Label htmlFor="pr-maxfare">Maximum Fare (PKR)</Label>
                <Input
                  id="pr-maxfare"
                  type="number"
                  value={pricingForm.maximum_fare}
                  onChange={(e) =>
                    setPricingForm({ ...pricingForm, maximum_fare: Number(e.target.value) })
                  }
                />
              </div>
              <div>
                <Label htmlFor="pr-radius">Driver Search Radius (km)</Label>
                <Input
                  id="pr-radius"
                  type="number"
                  value={pricingForm.search_radius_km}
                  onChange={(e) =>
                    setPricingForm({ ...pricingForm, search_radius_km: Number(e.target.value) })
                  }
                />
              </div>
            </div>

            <div>
              <Label htmlFor="pr-model">Configured Gemini Model ID</Label>
              <Input
                id="pr-model"
                value={pricingForm.gemini_model}
                onChange={(e) =>
                  setPricingForm({ ...pricingForm, gemini_model: e.target.value })
                }
              />
            </div>

            {pricingSaved && (
              <p className="text-xs font-semibold text-emerald-700">
                Pricing and AI settings updated in Cloud Firestore.
              </p>
            )}

            <Button type="submit" disabled={busy}>
              Save Pricing Settings
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
