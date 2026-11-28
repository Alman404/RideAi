import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bike, Crosshair, DollarSign, ShieldAlert, Star } from 'lucide-react';
import { RideMap } from '../components/maps/RideMap';
import { Button, Card, Input, Label, RideStatusText } from '../components/ui/Primitives';
import { useAuth } from '../context/AuthContext';
import { formatPKR } from '../lib/api';
import {
  acceptRideDirectInFirestore,
  DEFAULT_PRICING,
  fetchDriverRatingsInFirestore,
  getPricingSettingsFromFirestore,
  registerDriverProfileInFirestore,
  submitOfferInFirestore,
  subscribeDriverDashboard,
  updateDriverAvailabilityInFirestore,
  updateDriverLocationInFirestore,
  updateRideStatusInFirestore,
} from '../lib/firestoreService';
import type { PricingSettings, RideRecord } from '../types';

interface RatingSummary {
  ratingCount: number;
  avgRating: number | null;
  reviews: Array<{
    id: string;
    passenger_name: string;
    rating: number;
    review: string;
    created_at: string;
  }>;
}

export function DriverDashboard({ mapsEnabled }: { mapsEnabled: boolean }) {
  const { user, firebaseUser, authReady, driver, refreshMe } = useAuth();
  const [tab, setTab] = useState<'dispatch' | 'earnings' | 'history' | 'profile'>('dispatch');
  const [rides, setRides] = useState<RideRecord[]>([]);
  const [incoming, setIncoming] = useState<RideRecord[]>([]);
  const [skippedIds, setSkippedIds] = useState<Record<string, boolean>>({});
  const [pricing, setPricing] = useState<PricingSettings>(DEFAULT_PRICING);
  const [ratingSummary, setRatingSummary] = useState<RatingSummary>({
    ratingCount: 0,
    avgRating: null,
    reviews: [],
  });
  const [counterInputs, setCounterInputs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string>('Lahore Default GPS');

  // Driver profile form
  const [motorcycleModel, setMotorcycleModel] = useState(driver?.motorcycle_model ?? '');
  const [motorcycleRegistration, setMotorcycleRegistration] = useState(driver?.motorcycle_registration ?? '');
  const [licenseNumber, setLicenseNumber] = useState(driver?.license_number ?? '');
  const [cnicNumber, setCnicNumber] = useState(driver?.cnic_number ?? '');
  const [profileSaved, setProfileSaved] = useState(false);

  useEffect(() => {
    getPricingSettingsFromFirestore()
      .then(setPricing)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (driver) {
      setMotorcycleModel(driver.motorcycle_model);
      setMotorcycleRegistration(driver.motorcycle_registration);
      setLicenseNumber(driver.license_number);
      setCnicNumber(driver.cnic_number);
    }
  }, [driver]);

  const loadRatings = useCallback(async () => {
    if (!authReady || !user) return;
    try {
      const res = await fetchDriverRatingsInFirestore(user.id);
      setRatingSummary(res);
    } catch {
      // Ignore transient ratings fetch error
    }
  }, [authReady, user]);

  useEffect(() => {
    void loadRatings();
  }, [loadRatings]);

  // Real-time Firestore listener for driver's assigned rides & nearby searching requests
  useEffect(() => {
    if (!authReady || !user || !driver) return;
    const isApprovedAndOnline =
      driver.verification_status === 'approved' && driver.availability_status === 'online';
    return subscribeDriverDashboard(
      user.id,
      driver.current_latitude ?? 31.5204,
      driver.current_longitude ?? 74.3587,
      pricing.search_radius_km,
      isApprovedAndOnline,
      ({ myRides, incomingRequests }) => {
        setRides(myRides);
        setIncoming(incomingRequests);
      }
    );
  }, [
    authReady,
    user,
    driver?.verification_status,
    driver?.availability_status,
    driver?.current_latitude,
    driver?.current_longitude,
    pricing.search_radius_km,
  ]);

  const activeRide = rides.find(
    (r) =>
      r.ride_status === 'driver_assigned' ||
      r.ride_status === 'driver_arriving' ||
      r.ride_status === 'in_progress'
  );

  const visibleIncoming = useMemo(
    () => incoming.filter((r) => !skippedIds[r.id]),
    [incoming, skippedIds]
  );

  const earnings = useMemo(() => {
    const completed = rides.filter((r) => r.ride_status === 'completed');
    const totalEarnings = completed.reduce(
      (sum, r) => sum + (r.agreed_fare ?? r.baseline_fare),
      0
    );
    const totalDistanceKm = Math.round(
      completed.reduce((sum, r) => sum + (r.distance_km ?? 0), 0) * 10
    ) / 10;
    return {
      completedRides: completed.length,
      totalEarnings,
      totalDistanceKm,
      ...ratingSummary,
    };
  }, [rides, ratingSummary]);

  const pushGpsLocation = useCallback(
    async (lat: number, lng: number, label: string) => {
      if (!user) return;
      try {
        await updateDriverLocationInFirestore(user.id, lat, lng, activeRide?.id ?? null);
        setGpsStatus(`${label} (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
        await refreshMe();
      } catch {
        // Ignore transient GPS sync errors
      }
    },
    [user, activeRide?.id, refreshMe]
  );

  const handleRequestBrowserGps = () => {
    if (!navigator.geolocation) {
      setError('Browser geolocation not available.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void pushGpsLocation(pos.coords.latitude, pos.coords.longitude, 'Live GPS');
      },
      () => {
        setError('Location permission denied. Using manual Lahore coordinates.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleToggleAvailability = async () => {
    if (!user || !driver) return;
    if (driver.verification_status !== 'approved') {
      setError('Your driver verification must be approved by an admin before going online.');
      return;
    }
    setError(null);
    setBusy(true);
    const next = driver.availability_status === 'online' ? 'offline' : 'online';
    try {
      await updateDriverAvailabilityInFirestore(user.id, next);
      await refreshMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update availability.');
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptDirect = async (ride: RideRecord) => {
    if (!user || !driver) return;
    setBusy(true);
    setError(null);
    try {
      await acceptRideDirectInFirestore(ride, user, driver);
      await refreshMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept ride.');
    } finally {
      setBusy(false);
    }
  };

  const handleCounteroffer = async (ride: RideRecord) => {
    if (!user || !driver) return;
    const amt = Number(counterInputs[ride.id]);
    if (!amt || amt <= 0) {
      setError('Enter a valid PKR counteroffer amount.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await submitOfferInFirestore({
        ride,
        senderId: user.id,
        senderName: user.full_name,
        senderRole: 'driver',
        amount: amt,
        driverVehicle: driver.motorcycle_model,
        driverPlate: driver.motorcycle_registration,
        isDemoOffer: false,
      });
      setCounterInputs((prev) => ({ ...prev, [ride.id]: '' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send counteroffer.');
    } finally {
      setBusy(false);
    }
  };

  const handleReject = (rideId: string) => {
    setSkippedIds((prev) => ({ ...prev, [rideId]: true }));
  };

  const handleAdvanceStatus = async (
    ride: RideRecord,
    status: 'driver_arriving' | 'in_progress' | 'completed' | 'cancelled'
  ) => {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      await updateRideStatusInFirestore(
        ride,
        status,
        status === 'cancelled' ? 'Cancelled by driver' : undefined
      );
      if (status === 'completed' || status === 'cancelled') {
        await updateDriverAvailabilityInFirestore(user.id, 'online');
        void loadRatings();
      }
      await refreshMe();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update trip status.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDriverProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !user) return;
    setBusy(true);
    setProfileSaved(false);
    setError(null);
    try {
      await registerDriverProfileInFirestore(firebaseUser, {
        fullName: user.full_name,
        phone: user.phone,
        motorcycleModel,
        motorcycleRegistration,
        licenseNumber,
        cnicNumber,
      });
      await refreshMe();
      setProfileSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update driver details.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 space-y-6">
      {/* Header & Online Toggle */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-neutral-500">
            Driver Operations · {driver?.motorcycle_model ?? 'Setup pending'} (
            {driver?.motorcycle_registration ?? 'No plate'})
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#111111]">
            {user?.full_name}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button size="sm" variant="secondary" onClick={handleRequestBrowserGps}>
            <Crosshair className="w-3.5 h-3.5" />
            Share GPS ({gpsStatus})
          </Button>
          <Button
            variant={driver?.availability_status === 'online' ? 'lime' : 'primary'}
            disabled={busy || !driver || driver.availability_status === 'busy'}
            onClick={() => void handleToggleAvailability()}
          >
            {driver?.availability_status === 'busy'
              ? 'On Active Ride'
              : driver?.availability_status === 'online'
              ? 'Online (Go Offline)'
              : 'Offline (Go Online)'}
          </Button>
        </div>
      </div>

      {/* Verification Status Alert */}
      {driver?.verification_status !== 'approved' && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-bold">
              Verification Status: {(driver?.verification_status ?? 'incomplete').toUpperCase()}
            </p>
            <p className="text-xs mt-0.5">
              An administrator must approve your motorcycle registration and license before you can go online and receive passenger requests.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-[#ffdad6] text-[#93000a] text-xs font-medium">
          {error}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#f5f5f7] rounded-xl w-fit">
        {[
          { id: 'dispatch', label: 'Dispatch & Active Ride' },
          { id: 'earnings', label: 'Earnings & Ratings' },
          { id: 'history', label: 'Ride History' },
          { id: 'profile', label: 'Bike & Verification' },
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

      {tab === 'dispatch' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-5">
            {activeRide ? (
              <Card className="space-y-4 border-2 border-[#111111]">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-emerald-700">Assigned Trip</p>
                    <h2 className="font-display text-xl font-bold text-[#111111]">
                      {activeRide.passenger_name}
                    </h2>
                  </div>
                  <span className="font-mono text-xl font-bold text-[#111111] tabular-nums">
                    {formatPKR(activeRide.agreed_fare)}
                  </span>
                </div>

                <div className="space-y-2 text-sm">
                  <p>
                    <span className="text-xs text-neutral-500 block">Pickup</span>
                    {activeRide.pickup_address}
                  </p>
                  <p>
                    <span className="text-xs text-neutral-500 block">Destination</span>
                    {activeRide.destination_address}
                  </p>
                  <p className="text-xs text-neutral-600">
                    Distance: {activeRide.distance_km} km · Status:{' '}
                    <RideStatusText status={activeRide.ride_status} />
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  {activeRide.ride_status === 'driver_assigned' && (
                    <Button
                      variant="lime"
                      disabled={busy}
                      onClick={() => void handleAdvanceStatus(activeRide, 'driver_arriving')}
                    >
                      Mark Arriving at Pickup
                    </Button>
                  )}
                  {activeRide.ride_status === 'driver_arriving' && (
                    <Button
                      variant="lime"
                      disabled={busy}
                      onClick={() => void handleAdvanceStatus(activeRide, 'in_progress')}
                    >
                      Start Ride
                    </Button>
                  )}
                  {activeRide.ride_status === 'in_progress' && (
                    <Button
                      variant="primary"
                      disabled={busy}
                      onClick={() => void handleAdvanceStatus(activeRide, 'completed')}
                    >
                      Complete Ride
                    </Button>
                  )}
                  {activeRide.ride_status !== 'in_progress' && (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void handleAdvanceStatus(activeRide, 'cancelled')}
                    >
                      Cancel
                    </Button>
                  )}
                </div>

                <div className="pt-3 border-t border-black/[0.06]">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const midLat =
                        ((driver?.current_latitude ?? activeRide.pickup_latitude) +
                          activeRide.destination_latitude) /
                        2;
                      const midLng =
                        ((driver?.current_longitude ?? activeRide.pickup_longitude) +
                          activeRide.destination_longitude) /
                        2;
                      void pushGpsLocation(midLat, midLng, 'En Route GPS');
                    }}
                  >
                    Emit GPS Update Toward Destination
                  </Button>
                </div>
              </Card>
            ) : (
              <Card className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-bold text-[#111111]">
                    Incoming Ride Requests ({visibleIncoming.length})
                  </h2>
                  <Bike className="w-5 h-5 text-[#111111]" />
                </div>

                {driver?.availability_status !== 'online' ? (
                  <p className="text-sm text-neutral-600">
                    Go online to receive nearby ride requests in Lahore.
                  </p>
                ) : visibleIncoming.length === 0 ? (
                  <p className="text-sm text-neutral-600">
                    No nearby ride requests right now. New requests appear here automatically.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {visibleIncoming.map((req) => (
                      <div
                        key={req.id}
                        className="p-4 rounded-xl bg-[#f5f5f7] space-y-3 border border-black/[0.06]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-bold text-[#111111]">
                              {req.passenger_name}
                            </p>
                            <p className="text-xs text-neutral-600">
                              {req.distance_from_driver_km ?? '?'} km from you · Trip {req.distance_km} km ({req.estimated_duration_minutes} min)
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[11px] text-neutral-500">Passenger Offer</p>
                            <p className="font-mono text-lg font-bold text-[#111111] tabular-nums">
                              {formatPKR(req.latest_passenger_offer ?? req.ai_recommended_fare ?? req.baseline_fare)}
                            </p>
                          </div>
                        </div>

                        <div className="text-xs text-neutral-700 space-y-1">
                          <p>Pickup: {req.pickup_address}</p>
                          <p>Drop-off: {req.destination_address}</p>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="lime"
                            disabled={busy}
                            onClick={() => void handleAcceptDirect(req)}
                          >
                            Accept Fare
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busy}
                            onClick={() => handleReject(req.id)}
                          >
                            Skip
                          </Button>
                        </div>

                        <div className="flex gap-2 pt-1">
                          <Input
                            type="number"
                            min={50}
                            step={5}
                            value={counterInputs[req.id] ?? ''}
                            onChange={(e) =>
                              setCounterInputs((prev) => ({
                                ...prev,
                                [req.id]: e.target.value,
                              }))
                            }
                            placeholder="Counteroffer PKR"
                            className="h-10 bg-white"
                          />
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={busy}
                            onClick={() => void handleCounteroffer(req)}
                          >
                            Counter
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            )}
          </div>

          <div className="lg:col-span-7 h-[420px] lg:h-[560px]">
            <RideMap
              pickup={
                activeRide
                  ? {
                      address: activeRide.pickup_address,
                      lat: activeRide.pickup_latitude,
                      lng: activeRide.pickup_longitude,
                    }
                  : visibleIncoming[0]
                  ? {
                      address: visibleIncoming[0].pickup_address,
                      lat: visibleIncoming[0].pickup_latitude,
                      lng: visibleIncoming[0].pickup_longitude,
                    }
                  : null
              }
              destination={
                activeRide
                  ? {
                      address: activeRide.destination_address,
                      lat: activeRide.destination_latitude,
                      lng: activeRide.destination_longitude,
                    }
                  : visibleIncoming[0]
                  ? {
                      address: visibleIncoming[0].destination_address,
                      lat: visibleIncoming[0].destination_latitude,
                      lng: visibleIncoming[0].destination_longitude,
                    }
                  : null
              }
              driverLocation={
                driver?.current_latitude && driver?.current_longitude
                  ? {
                      lat: driver.current_latitude,
                      lng: driver.current_longitude,
                      label: 'You',
                    }
                  : null
              }
              mapsEnabled={mapsEnabled}
            />
          </div>
        </div>
      )}

      {tab === 'earnings' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <Card>
              <p className="text-xs text-neutral-500 flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5" />
                Total Earnings
              </p>
              <p className="font-mono text-2xl font-bold text-[#111111] tabular-nums mt-1">
                {formatPKR(earnings.totalEarnings)}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-neutral-500">Completed Rides</p>
              <p className="font-mono text-2xl font-bold text-[#111111] tabular-nums mt-1">
                {earnings.completedRides}
              </p>
            </Card>
            <Card>
              <p className="text-xs text-neutral-500 flex items-center gap-1.5">
                <Star className="w-3.5 h-3.5" />
                Average Rating
              </p>
              <p className="font-mono text-2xl font-bold text-[#111111] tabular-nums mt-1">
                {earnings.avgRating ? `${earnings.avgRating} / 5` : 'No ratings yet'}
              </p>
            </Card>
          </div>

          <Card className="space-y-3">
            <h2 className="font-display text-lg font-bold text-[#111111]">Passenger Reviews</h2>
            {!earnings.reviews.length ? (
              <p className="text-sm text-neutral-500">No passenger reviews yet.</p>
            ) : (
              <div className="divide-y divide-black/[0.06]">
                {earnings.reviews.map((rev) => (
                  <div key={rev.id} className="py-3 flex items-start justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-[#111111]">{rev.passenger_name}</p>
                      <p className="text-xs text-neutral-600 mt-0.5">
                        {rev.review || 'No written comment'}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold text-[#111111]">
                      ★ {rev.rating}/5
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'history' && (
        <Card className="overflow-x-auto p-0">
          {rides.length === 0 ? (
            <div className="p-6 text-sm text-neutral-500">No assigned or completed rides yet.</div>
          ) : (
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-black/[0.06] text-xs text-neutral-500">
                  <th className="py-3.5 px-5 font-semibold">Route</th>
                  <th className="py-3.5 px-4 font-semibold">Passenger</th>
                  <th className="py-3.5 px-4 font-semibold">Status</th>
                  <th className="py-3.5 px-5 font-semibold text-right">Fare</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06]">
                {rides.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3.5 px-5">
                      <p className="font-medium text-[#111111]">{r.pickup_address}</p>
                      <p className="text-xs text-neutral-500">→ {r.destination_address}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-neutral-700">{r.passenger_name}</td>
                    <td className="py-3.5 px-4">
                      <RideStatusText status={r.ride_status} />
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono font-bold tabular-nums">
                      {formatPKR(r.agreed_fare ?? r.baseline_fare)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {tab === 'profile' && (
        <Card className="max-w-xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold text-[#111111]">
              Motorcycle & License Information
            </h2>
            <p className="text-xs text-neutral-600 mt-0.5">
              Verification status: <RideStatusText status={driver?.verification_status ?? 'pending'} />
            </p>
          </div>

          <form onSubmit={handleSaveDriverProfile} className="space-y-4">
            <div>
              <Label htmlFor="dp-model">Motorcycle Model</Label>
              <Input
                id="dp-model"
                required
                value={motorcycleModel}
                onChange={(e) => setMotorcycleModel(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="dp-plate">Registration Plate</Label>
              <Input
                id="dp-plate"
                required
                value={motorcycleRegistration}
                onChange={(e) => setMotorcycleRegistration(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="dp-license">Driving License Number</Label>
              <Input
                id="dp-license"
                required
                value={licenseNumber}
                onChange={(e) => setLicenseNumber(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="dp-cnic">CNIC Number</Label>
              <Input
                id="dp-cnic"
                value={cnicNumber}
                onChange={(e) => setCnicNumber(e.target.value)}
              />
            </div>

            {profileSaved && (
              <p className="text-xs font-semibold text-emerald-700">Driver profile updated in Cloud Firestore.</p>
            )}

            <Button type="submit" disabled={busy}>
              Save Vehicle Details
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
