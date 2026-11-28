import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Bike,
  CheckCircle2,
  Clock,
  CreditCard,
  MapPin,
  Sparkles,
  Star,
  XCircle,
} from 'lucide-react';
import { PlaceSearchInput } from '../components/maps/PlaceSearchInput';
import {
  RideMap,
  type NearbyDriverPin,
  type RouteMetrics,
} from '../components/maps/RideMap';
import { Button, Card, Input, Label, RideStatusText } from '../components/ui/Primitives';
import { useAuth } from '../context/AuthContext';
import { apiFetch, formatPKR, haversineKm } from '../lib/api';
import {
  createRideInFirestore,
  DEFAULT_PRICING,
  getPricingSettingsFromFirestore,
  payRideInFirestore,
  rateRideInFirestore,
  respondToOfferInFirestore,
  simulateDemoDriverInFirestore,
  submitOfferInFirestore,
  subscribeOnlineDrivers,
  subscribePassengerRides,
  subscribeRideWithOffers,
  updateRideStatusInFirestore,
  updateUserProfileInFirestore,
} from '../lib/firestoreService';
import {
  LAHORE_LANDMARKS,
  type FareRecommendation,
  type PlaceLocation,
  type PricingSettings,
  type RideRecord,
} from '../types';

export function BookRidePage({
  mapsEnabled,
  onNavigate,
}: {
  mapsEnabled: boolean;
  onNavigate: (path: string) => void;
}) {
  const { user, authReady } = useAuth();

  const [pricingSettings, setPricingSettings] = useState<PricingSettings>(DEFAULT_PRICING);
  const [pickup, setPickup] = useState<PlaceLocation | null>(LAHORE_LANDMARKS[0]);
  const [destination, setDestination] = useState<PlaceLocation | null>(LAHORE_LANDMARKS[1]);
  const [selectionMode, setSelectionMode] = useState<'pickup' | 'destination' | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);

  const [routeMetrics, setRouteMetrics] = useState<RouteMetrics | null>(null);
  const [recommendation, setRecommendation] = useState<FareRecommendation | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const [offerInput, setOfferInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'jazzcash_sim' | 'easypaisa_sim'>('cash');

  const [activeRideId, setActiveRideId] = useState<string | null>(null);
  const [activeRide, setActiveRide] = useState<RideRecord | null>(null);
  const [nearbyDrivers, setNearbyDrivers] = useState<NearbyDriverPin[]>([]);
  const [driverLivePos, setDriverLivePos] = useState<{ lat: number; lng: number; label?: string } | null>(null);
  const [revisedOffer, setRevisedOffer] = useState('');

  const [ratingValue, setRatingValue] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  // Load Firestore pricing settings once
  useEffect(() => {
    getPricingSettingsFromFirestore()
      .then(setPricingSettings)
      .catch(() => {});
  }, []);

  // Subscribe to online verified drivers & passenger's ongoing ride when authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubDrivers = subscribeOnlineDrivers((list) => {
      setNearbyDrivers(list);
    });
    const unsubRides = subscribePassengerRides(user.id, (rides) => {
      const ongoing = rides.find(
        (r) => r.ride_status !== 'completed' && r.ride_status !== 'cancelled'
      );
      if (ongoing && !activeRideId) {
        setActiveRideId(ongoing.id);
      }
    });
    return () => {
      unsubDrivers();
      unsubRides();
    };
  }, [authReady, user, activeRideId]);

  // Subscribe to active ride + live offers in Firestore
  useEffect(() => {
    if (!authReady || !user || !activeRideId) return;
    return subscribeRideWithOffers(activeRideId, (ride) => {
      setActiveRide(ride);
      if (ride?.driver_latitude && ride?.driver_longitude) {
        setDriverLivePos({
          lat: ride.driver_latitude,
          lng: ride.driver_longitude,
          label: ride.driver_name ?? 'Driver',
        });
      }
    });
  }, [authReady, user, activeRideId]);

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by your browser. Please select a location manually.');
      return;
    }
    setGeoLoading(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoLoading(false);
        setPickup({
          address: `Current GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        setGeoLoading(false);
        setError('Location permission denied. Please choose your pickup point from search or tap the map.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleMapSelectPoint = (lat: number, lng: number) => {
    const label = `Pinned Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
    if (selectionMode === 'pickup') {
      setPickup({ address: label, lat, lng });
    } else if (selectionMode === 'destination') {
      setDestination({ address: label, lat, lng });
    }
    setSelectionMode(null);
    setRecommendation(null);
  };

  const handleRouteCalculated = useCallback((metrics: RouteMetrics) => {
    setRouteMetrics(metrics);
  }, []);

  const handleGetAiRecommendation = async () => {
    if (!user) {
      onNavigate('/login');
      return;
    }
    if (!pickup || !destination || !routeMetrics) {
      setError('Select both pickup and destination locations first.');
      return;
    }
    setError(null);
    setAiLoading(true);
    try {
      const rec = await apiFetch<FareRecommendation>('/api/fare/recommend', {
        method: 'POST',
        body: JSON.stringify({
          pickupAddress: pickup.address,
          destinationAddress: destination.address,
          distanceKm: routeMetrics.distanceKm,
          durationMinutes: routeMetrics.durationMinutes,
          pricingSettings,
          onlineDriversCount: nearbyDrivers.length,
        }),
      });
      setRecommendation(rec);
      setOfferInput(String(rec.recommended_fare));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to compute AI fare recommendation.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleFindDriver = async () => {
    if (!user) {
      onNavigate('/login');
      return;
    }
    if (!pickup || !destination || !routeMetrics) {
      setError('Select pickup and destination first.');
      return;
    }
    const parsedOffer = Number(offerInput || recommendation?.recommended_fare || 0);
    if (!parsedOffer || parsedOffer <= 0) {
      setError('Get an AI fare recommendation or enter your proposed PKR fare first.');
      return;
    }

    setError(null);
    setBusyAction(true);
    try {
      const rideId = await createRideInFirestore({
        passengerId: user.id,
        passengerName: user.full_name,
        pickupAddress: pickup.address,
        destinationAddress: destination.address,
        pickupLat: pickup.lat,
        pickupLng: pickup.lng,
        destinationLat: destination.lat,
        destinationLng: destination.lng,
        distanceKm: routeMetrics.distanceKm,
        durationMinutes: routeMetrics.durationMinutes,
        aiRecommendedFare: recommendation?.recommended_fare ?? null,
        aiMinFare: recommendation?.minimum_suggested_fare ?? null,
        aiMaxFare: recommendation?.maximum_suggested_fare ?? null,
        aiReasoning: recommendation?.reasoning ?? null,
        aiConfidence: recommendation?.confidence ?? null,
        proposedFare: parsedOffer,
        paymentMethod,
        settings: pricingSettings,
      });

      setActiveRideId(rideId);

      const inRadius = nearbyDrivers.filter(
        (d) =>
          haversineKm(pickup.lat, pickup.lng, d.current_latitude, d.current_longitude) <=
          pricingSettings.search_radius_km
      );
      if (inRadius.length === 0) {
        setInfoNotice(
          'No online drivers are currently within range. Use the Demo Driver Simulator below or approve & bring a driver online.'
        );
      } else {
        setInfoNotice(
          `Request saved to Cloud Firestore and broadcast to ${inRadius.length} nearby approved motorcycle driver(s).`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create ride request.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSendRevisedOffer = async () => {
    if (!activeRide || !user) return;
    const amt = Number(revisedOffer);
    if (!amt || amt <= 0) return;
    setBusyAction(true);
    setError(null);
    try {
      await submitOfferInFirestore({
        ride: activeRide,
        senderId: user.id,
        senderName: user.full_name,
        senderRole: 'passenger',
        amount: amt,
      });
      setRevisedOffer('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send revised offer.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRespondToOffer = async (offerId: string, action: 'accept' | 'reject') => {
    if (!activeRide || !user) return;
    const offer = (activeRide.offers ?? []).find((o) => o.id === offerId);
    if (!offer) return;
    setBusyAction(true);
    setError(null);
    try {
      await respondToOfferInFirestore({
        ride: activeRide,
        offer,
        action,
        passengerUid: user.id,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to respond to offer.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDemoSimulate = async (mode: 'counteroffer' | 'accept') => {
    if (!activeRide || !user) return;
    setBusyAction(true);
    setError(null);
    try {
      await simulateDemoDriverInFirestore(activeRide, user.id, mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo simulation unavailable.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCancelRide = async () => {
    if (!activeRide) return;
    setBusyAction(true);
    setError(null);
    try {
      await updateRideStatusInFirestore(activeRide, 'cancelled', 'Cancelled by passenger');
      setActiveRideId(null);
      setActiveRide(null);
      setDriverLivePos(null);
      setInfoNotice('Ride cancelled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot cancel ride.');
    } finally {
      setBusyAction(false);
    }
  };

  const handlePayRide = async (method: 'cash' | 'jazzcash_sim' | 'easypaisa_sim' | 'card_sim') => {
    if (!activeRide) return;
    setBusyAction(true);
    setError(null);
    try {
      await payRideInFirestore(activeRide, method);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment recording failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSubmitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRide) return;
    setBusyAction(true);
    setError(null);
    try {
      await rateRideInFirestore(activeRide, ratingValue, reviewText);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rating failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const mapPickup: PlaceLocation | null = activeRide
    ? {
        address: activeRide.pickup_address,
        lat: activeRide.pickup_latitude,
        lng: activeRide.pickup_longitude,
      }
    : pickup;

  const mapDestination: PlaceLocation | null = activeRide
    ? {
        address: activeRide.destination_address,
        lat: activeRide.destination_latitude,
        lng: activeRide.destination_longitude,
      }
    : destination;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Dispatch & Negotiation Column */}
        <div className="lg:col-span-5 space-y-5">
          {!user && (
            <Card className="bg-[#f5f5f7] flex items-center justify-between gap-4">
              <div className="text-xs text-neutral-700">
                Sign in or create an account to request AI fare recommendations and match with drivers.
              </div>
              <Button size="sm" onClick={() => onNavigate('/login')}>
                Sign In
              </Button>
            </Card>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-[#ffdad6] text-[#93000a] text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {infoNotice && (
            <div className="p-3.5 rounded-xl bg-[#f5f5f7] border border-black/10 text-xs text-[#111111]">
              {infoNotice}
            </div>
          )}

          {/* Active Ride / Negotiation View */}
          {activeRide ? (
            <Card className="space-y-5">
              <div className="flex items-start justify-between gap-4 border-b border-black/[0.06] pb-4">
                <div>
                  <p className="text-xs text-neutral-500">
                    {activeRide.is_demo_ride ? 'Demo Ride' : 'Live Ride'} · {activeRide.distance_km} km · {activeRide.estimated_duration_minutes} min
                  </p>
                  <h1 className="font-display text-xl font-bold text-[#111111] mt-0.5">
                    {activeRide.ride_status === 'searching_driver'
                      ? 'Fare Negotiation & Matching'
                      : activeRide.ride_status === 'completed'
                      ? 'Trip Completed'
                      : 'Active Motorcycle Ride'}
                  </h1>
                </div>
                <RideStatusText status={activeRide.ride_status} />
              </div>

              {/* Route Summary */}
              <div className="space-y-2.5 text-sm">
                <div className="flex items-start gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#111111] mt-1.5 shrink-0" />
                  <span className="text-[#111111] font-medium">{activeRide.pickup_address}</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-2.5 h-2.5 bg-[#b8f34a] border-[1.5px] border-[#111111] mt-1.5 shrink-0" />
                  <span className="text-[#111111] font-medium">{activeRide.destination_address}</span>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="space-y-1.5">
                <div className="h-2 rounded-full bg-[#f5f5f7] overflow-hidden">
                  <div
                    className="h-full bg-[#111111] transition-all duration-300"
                    style={{
                      width:
                        activeRide.ride_status === 'searching_driver'
                          ? '25%'
                          : activeRide.ride_status === 'driver_assigned'
                          ? '50%'
                          : activeRide.ride_status === 'driver_arriving'
                          ? '70%'
                          : activeRide.ride_status === 'in_progress'
                          ? '85%'
                          : '100%',
                    }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-neutral-500">
                  <span>Matching</span>
                  <span>Assigned</span>
                  <span>Arriving</span>
                  <span>En Route</span>
                  <span>Done</span>
                </div>
              </div>

              {/* Searching & Fare Negotiation Stream */}
              {activeRide.ride_status === 'searching_driver' && (
                <div className="space-y-4 pt-2 border-t border-black/[0.06]">
                  <div className="flex items-center justify-between text-xs text-neutral-600">
                    <span>AI Benchmark: {formatPKR(activeRide.ai_recommended_fare ?? activeRide.baseline_fare)}</span>
                    <span>Nearby Online Drivers: {nearbyDrivers.length}</span>
                  </div>

                  {/* Offer Stream */}
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {(activeRide.offers ?? []).map((offer) => (
                      <div
                        key={offer.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                          offer.sender_role === 'driver' && offer.offer_status === 'pending'
                            ? 'bg-[#fcf9f8] border-[#111111]'
                            : 'bg-[#f5f5f7] border-transparent'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-semibold text-[#111111]">
                            {offer.sender_role === 'passenger'
                              ? 'Your Offer'
                              : `${offer.sender_name ?? 'Driver'} Counteroffer`}
                          </p>
                          <p className="text-[11px] text-neutral-500">
                            {offer.motorcycle_model ? `${offer.motorcycle_model} · ` : ''}
                            Status: {offer.offer_status}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-sm font-bold text-[#111111] tabular-nums">
                            {formatPKR(offer.offered_amount)}
                          </span>
                          {offer.sender_role === 'driver' && offer.offer_status === 'pending' && (
                            <>
                              <Button
                                size="sm"
                                variant="lime"
                                disabled={busyAction}
                                onClick={() => void handleRespondToOffer(offer.id, 'accept')}
                              >
                                Accept
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={busyAction}
                                onClick={() => void handleRespondToOffer(offer.id, 'reject')}
                              >
                                Decline
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Send Revised Offer */}
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      min={50}
                      step={5}
                      value={revisedOffer}
                      onChange={(e) => setRevisedOffer(e.target.value)}
                      placeholder="Revise your offer (PKR)"
                    />
                    <Button
                      variant="primary"
                      disabled={busyAction || !revisedOffer}
                      onClick={() => void handleSendRevisedOffer()}
                    >
                      Send Offer
                    </Button>
                  </div>

                  {/* Explicit Demo Mode Simulator */}
                  <div className="p-3.5 rounded-xl bg-[#f5f5f7] space-y-2">
                    <p className="text-[11px] font-semibold text-neutral-600">
                      Demo Mode Simulator (Single-User Preview)
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyAction}
                        onClick={() => void handleDemoSimulate('counteroffer')}
                      >
                        Simulate Demo Driver Counteroffer
                      </Button>
                      <Button
                        size="sm"
                        variant="lime"
                        disabled={busyAction}
                        onClick={() => void handleDemoSimulate('accept')}
                      >
                        Simulate Demo Driver Accept
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {/* Assigned Driver Card */}
              {activeRide.driver_id && (
                <div className="p-4 rounded-xl bg-[#f5f5f7] space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-lg bg-[#111111] text-[#b8f34a] flex items-center justify-center">
                        <Bike className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-[#111111]">
                          {activeRide.driver_name}
                        </p>
                        <p className="text-xs text-neutral-600">
                          {activeRide.motorcycle_model} · {activeRide.motorcycle_registration}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-base font-bold text-[#111111] tabular-nums">
                        {formatPKR(activeRide.agreed_fare)}
                      </p>
                      {activeRide.driver_avg_rating && (
                        <p className="text-xs text-neutral-600 tabular-nums">
                          ★ {activeRide.driver_avg_rating}
                        </p>
                      )}
                    </div>
                  </div>
                  {activeRide.driver_phone && (
                    <p className="text-xs text-neutral-600">Contact: {activeRide.driver_phone}</p>
                  )}
                </div>
              )}

              {/* Demo Ride Quick Trip Advance Helper */}
              {activeRide.is_demo_ride === 1 &&
                (activeRide.ride_status === 'driver_assigned' ||
                  activeRide.ride_status === 'driver_arriving' ||
                  activeRide.ride_status === 'in_progress') && (
                  <div className="p-3.5 rounded-xl bg-[#f5f5f7] space-y-2">
                    <p className="text-[11px] font-semibold text-neutral-600">
                      Demo Trip Progress Simulator
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {activeRide.ride_status === 'driver_assigned' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyAction}
                          onClick={() => void updateRideStatusInFirestore(activeRide, 'driver_arriving')}
                        >
                          Simulate Driver Arriving
                        </Button>
                      )}
                      {activeRide.ride_status === 'driver_arriving' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyAction}
                          onClick={() => void updateRideStatusInFirestore(activeRide, 'in_progress')}
                        >
                          Simulate Trip Started
                        </Button>
                      )}
                      {activeRide.ride_status === 'in_progress' && (
                        <Button
                          size="sm"
                          variant="lime"
                          disabled={busyAction}
                          onClick={() => void updateRideStatusInFirestore(activeRide, 'completed')}
                        >
                          Simulate Trip Completed
                        </Button>
                      )}
                    </div>
                  </div>
                )}

              {/* Payment & Rating when completed */}
              {activeRide.ride_status === 'completed' && (
                <div className="space-y-4 pt-3 border-t border-black/[0.06]">
                  {activeRide.payment_status !== 'paid' ? (
                    <div className="space-y-2.5">
                      <p className="text-xs font-semibold text-[#111111]">
                        Complete Payment ({formatPKR(activeRide.agreed_fare ?? activeRide.baseline_fare)})
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busyAction}
                          onClick={() => void handlePayRide('cash')}
                        >
                          Confirm Cash Paid
                        </Button>
                        <Button
                          size="sm"
                          variant="lime"
                          disabled={busyAction}
                          onClick={() => void handlePayRide('jazzcash_sim')}
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          JazzCash (Demo)
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyAction}
                          onClick={() => void handlePayRide('easypaisa_sim')}
                        >
                          Easypaisa (Demo)
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyAction}
                          onClick={() => void handlePayRide('card_sim')}
                        >
                          Card (Demo)
                        </Button>
                      </div>
                      <p className="text-[11px] text-neutral-500">
                        Digital payment options record simulated test transactions without charging real money.
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="w-4 h-4" />
                      Payment Recorded ({activeRide.payment_method.replace('_sim', '')})
                    </div>
                  )}

                  {!activeRide.rating ? (
                    <form onSubmit={handleSubmitRating} className="space-y-3 pt-2 border-t border-black/[0.06]">
                      <p className="text-xs font-semibold text-[#111111]">Rate Your Driver</p>
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setRatingValue(star)}
                            className="p-1.5 rounded-lg hover:bg-[#f5f5f7] cursor-pointer"
                            aria-label={`Rate ${star} stars`}
                          >
                            <Star
                              className={`w-5 h-5 ${
                                star <= ratingValue
                                  ? 'fill-amber-400 text-amber-500'
                                  : 'text-neutral-300'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                      <Input
                        value={reviewText}
                        onChange={(e) => setReviewText(e.target.value)}
                        placeholder="Optional feedback (helmet, route, behavior)"
                      />
                      <Button type="submit" size="sm" disabled={busyAction}>
                        Submit Rating
                      </Button>
                    </form>
                  ) : (
                    <p className="text-xs text-neutral-600">
                      Rated ★ {activeRide.rating.rating}/5 · "{activeRide.rating.review || 'Thank you for riding with Ride AI'}"
                    </p>
                  )}

                  <Button
                    variant="secondary"
                    className="w-full"
                    onClick={() => {
                      setActiveRideId(null);
                      setActiveRide(null);
                      setDriverLivePos(null);
                      setRecommendation(null);
                    }}
                  >
                    Book Another Ride
                  </Button>
                </div>
              )}

              {/* Cancel Rule: Allowed before ride is in_progress */}
              {(activeRide.ride_status === 'searching_driver' ||
                activeRide.ride_status === 'driver_assigned' ||
                activeRide.ride_status === 'driver_arriving') && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busyAction}
                  onClick={() => void handleCancelRide()}
                  className="w-full text-[#ba1a1a]"
                >
                  <XCircle className="w-4 h-4" />
                  Cancel Ride Request
                </Button>
              )}
            </Card>
          ) : (
            /* Booking & AI Recommendation Flow */
            <Card className="space-y-5">
              <div>
                <p className="text-xs font-semibold text-neutral-500">Lahore Motorcycle Dispatch</p>
                <h1 className="font-display text-2xl font-extrabold text-[#111111] mt-0.5">
                  Book a Ride
                </h1>
              </div>

              <div className="space-y-3">
                <PlaceSearchInput
                  label="Pickup Location"
                  placeholder="Search Lahore pickup address..."
                  value={pickup}
                  onChange={(loc) => {
                    setPickup(loc);
                    setRecommendation(null);
                  }}
                  variant="pickup"
                  onUseCurrentLocation={handleUseCurrentGps}
                  geoLoading={geoLoading}
                  mapsEnabled={mapsEnabled}
                />

                <PlaceSearchInput
                  label="Destination"
                  placeholder="Search Lahore drop-off address..."
                  value={destination}
                  onChange={(loc) => {
                    setDestination(loc);
                    setRecommendation(null);
                  }}
                  variant="destination"
                  mapsEnabled={mapsEnabled}
                />

                {mapsEnabled && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      size="sm"
                      variant={selectionMode === 'pickup' ? 'lime' : 'secondary'}
                      onClick={() =>
                        setSelectionMode((m) => (m === 'pickup' ? null : 'pickup'))
                      }
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      {selectionMode === 'pickup' ? 'Click Map for Pickup' : 'Set Pickup on Map'}
                    </Button>
                    <Button
                      size="sm"
                      variant={selectionMode === 'destination' ? 'lime' : 'secondary'}
                      onClick={() =>
                        setSelectionMode((m) => (m === 'destination' ? null : 'destination'))
                      }
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      {selectionMode === 'destination'
                        ? 'Click Map for Drop-off'
                        : 'Set Drop-off on Map'}
                    </Button>
                  </div>
                )}
              </div>

              {/* Route Metrics Strip */}
              {routeMetrics && (
                <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#f5f5f7]">
                  <div>
                    <p className="text-[11px] text-neutral-500">Estimated Distance</p>
                    <p className="font-mono text-base font-bold text-[#111111] tabular-nums">
                      {routeMetrics.distanceKm} km
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-neutral-500">Estimated Travel Time</p>
                    <p className="font-mono text-base font-bold text-[#111111] tabular-nums">
                      {routeMetrics.durationMinutes} min
                    </p>
                  </div>
                </div>
              )}

              <Button
                variant="lime"
                size="lg"
                className="w-full"
                disabled={aiLoading || !pickup || !destination || !routeMetrics}
                onClick={() => void handleGetAiRecommendation()}
              >
                <Sparkles className="w-4 h-4" />
                {aiLoading ? 'Analyzing Route with Gemini…' : 'Get AI Fare Recommendation'}
              </Button>

              {/* AI Fare Recommendation Card */}
              {recommendation && (
                <div className="rounded-2xl bg-[#111111] text-white p-5 space-y-4 shadow-[0_12px_32px_-4px_rgba(17,17,17,0.16)]">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs text-[#b8f34a] font-semibold">
                        {recommendation.ai_available
                          ? 'Gemini AI Recommended Fare'
                          : 'Baseline Fare (AI Unavailable)'}
                      </p>
                      <p className="font-mono text-3xl font-bold tabular-nums mt-1">
                        {formatPKR(recommendation.recommended_fare)}
                      </p>
                    </div>
                    <div className="text-right text-xs text-neutral-300">
                      <p>Baseline: {formatPKR(recommendation.baseline_fare)}</p>
                      <p className="mt-0.5 capitalize">Confidence: {recommendation.confidence}</p>
                    </div>
                  </div>

                  <p className="text-xs text-neutral-300 leading-relaxed">
                    {recommendation.reasoning}
                  </p>

                  <div className="flex items-center justify-between text-[11px] text-neutral-400 border-t border-white/10 pt-3">
                    <span>
                      Range: {formatPKR(recommendation.minimum_suggested_fare)} –{' '}
                      {formatPKR(recommendation.maximum_suggested_fare)}
                    </span>
                    <span>
                      Online Drivers: {recommendation.context_snapshot.online_drivers_count}
                    </span>
                  </div>

                  <div className="space-y-3 pt-2">
                    <div>
                      <Label htmlFor="passenger-offer" className="text-neutral-300">
                        Your Offer (PKR) — Accept AI fare or propose custom amount
                      </Label>
                      <div className="flex gap-2">
                        <Input
                          id="passenger-offer"
                          type="number"
                          min={50}
                          step={5}
                          value={offerInput}
                          onChange={(e) => setOfferInput(e.target.value)}
                          className="bg-[#1e1e1e] text-white border-white/15 focus:bg-[#1e1e1e] focus:border-[#b8f34a] font-mono"
                        />
                        <Button
                          variant="secondary"
                          onClick={() =>
                            setOfferInput(String(recommendation.recommended_fare))
                          }
                        >
                          Use AI Fare
                        </Button>
                      </div>
                    </div>

                    <div>
                      <Label className="text-neutral-300">Preferred Payment</Label>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { id: 'cash', label: 'Cash' },
                          { id: 'jazzcash_sim', label: 'JazzCash' },
                          { id: 'easypaisa_sim', label: 'Easypaisa' },
                        ].map((pm) => (
                          <button
                            key={pm.id}
                            type="button"
                            onClick={() =>
                              setPaymentMethod(pm.id as 'cash' | 'jazzcash_sim' | 'easypaisa_sim')
                            }
                            className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                              paymentMethod === pm.id
                                ? 'bg-[#b8f34a] text-[#111111]'
                                : 'bg-[#1e1e1e] text-neutral-300 hover:bg-white/10'
                            }`}
                          >
                            {pm.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <Button
                      variant="lime"
                      size="lg"
                      className="w-full"
                      disabled={busyAction}
                      onClick={() => void handleFindDriver()}
                    >
                      {busyAction ? 'Dispatching Request…' : 'Find a Driver'}
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>

        {/* Right Interactive Google Map Column */}
        <div className="lg:col-span-7 lg:sticky lg:top-20 h-[440px] lg:h-[calc(100vh-120px)]">
          <RideMap
            pickup={mapPickup}
            destination={mapDestination}
            driverLocation={driverLivePos}
            nearbyDrivers={nearbyDrivers}
            selectionMode={selectionMode}
            onMapSelectPoint={handleMapSelectPoint}
            onRouteCalculated={handleRouteCalculated}
            mapsEnabled={mapsEnabled}
          />
        </div>
      </div>
    </div>
  );
}

export function PassengerDashboard({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { user, authReady, notifications, markAllNotificationsRead } = useAuth();
  const [rides, setRides] = useState<RideRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authReady || !user) return;
    return subscribePassengerRides(user.id, (list) => {
      setRides(list);
      setLoading(false);
    });
  }, [authReady, user]);

  const activeRide = rides.find(
    (r) => r.ride_status !== 'completed' && r.ride_status !== 'cancelled'
  );
  const completedCount = rides.filter((r) => r.ride_status === 'completed').length;

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-neutral-500">Passenger Workspace</p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#111111]">
            Welcome, {user?.full_name}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => onNavigate('/book')}>Book a Ride</Button>
          <Button variant="secondary" onClick={() => onNavigate('/passenger/profile')}>
            Profile & Settings
          </Button>
        </div>
      </div>

      {activeRide && (
        <Card className="bg-[#111111] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#b8f34a]">Active Ride in Progress</p>
            <p className="text-base font-bold mt-0.5">
              {activeRide.pickup_address} → {activeRide.destination_address}
            </p>
          </div>
          <Button variant="lime" onClick={() => onNavigate('/book')}>
            Open Live Tracking
          </Button>
        </Card>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <Card>
          <p className="text-xs text-neutral-500">Total Rides</p>
          <p className="font-mono text-2xl font-bold text-[#111111] tabular-nums mt-1">
            {rides.length}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-neutral-500">Completed Trips</p>
          <p className="font-mono text-2xl font-bold text-[#111111] tabular-nums mt-1">
            {completedCount}
          </p>
        </Card>
        <Card>
          <p className="text-xs text-neutral-500">Unread Alerts</p>
          <p className="font-mono text-2xl font-bold text-[#111111] tabular-nums mt-1">
            {notifications.filter((n) => !n.is_read).length}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#111111]">Recent Rides</h2>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('/passenger/history')}>
              View all
            </Button>
          </div>

          {loading ? (
            <p className="text-sm text-neutral-500">Loading rides…</p>
          ) : rides.length === 0 ? (
            <div className="py-6 text-sm text-neutral-600 space-y-3">
              <p>You have not booked any rides yet.</p>
              <Button size="sm" onClick={() => onNavigate('/book')}>
                Book First Ride
              </Button>
            </div>
          ) : (
            <div className="divide-y divide-black/[0.06]">
              {rides.slice(0, 5).map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#111111] truncate">
                      {r.pickup_address} → {r.destination_address}
                    </p>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      {r.distance_km} km · {new Date(r.created_at).toLocaleDateString()} ·{' '}
                      <RideStatusText status={r.ride_status} />
                    </p>
                  </div>
                  <span className="font-mono text-sm font-bold text-[#111111] tabular-nums shrink-0">
                    {formatPKR(r.agreed_fare ?? r.ai_recommended_fare ?? r.baseline_fare)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#111111] flex items-center gap-2">
              <Bell className="w-4 h-4" />
              Notifications
            </h2>
            {notifications.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => void markAllNotificationsRead()}>
                Mark read
              </Button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="text-sm text-neutral-500">No notifications yet.</p>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto">
              {notifications.slice(0, 10).map((n) => (
                <div
                  key={n.id}
                  className={`p-3 rounded-xl text-xs ${
                    n.is_read ? 'bg-[#f5f5f7] text-neutral-600' : 'bg-[#b8f34a]/25 text-[#111111]'
                  }`}
                >
                  <p className="font-semibold">{n.title}</p>
                  <p className="mt-0.5">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export function PassengerHistoryPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { user, authReady } = useAuth();
  const [rides, setRides] = useState<RideRecord[]>([]);
  const [filter, setFilter] = useState<'all' | 'completed' | 'cancelled'>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authReady || !user) return;
    return subscribePassengerRides(user.id, (list) => {
      setRides(list);
      setLoading(false);
    });
  }, [authReady, user]);

  const filtered = rides.filter((r) => (filter === 'all' ? true : r.ride_status === filter));

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#111111]">Ride History</h1>
          <p className="text-sm text-neutral-600">All your motorcycle trips and payment records</p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#f5f5f7] rounded-xl">
          {(['all', 'completed', 'cancelled'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize cursor-pointer ${
                filter === tab ? 'bg-white text-[#111111] shadow-sm' : 'text-neutral-600'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      <Card className="overflow-x-auto p-0">
        {loading ? (
          <div className="p-6 text-sm text-neutral-500">Loading ride history…</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <Clock className="w-6 h-6 text-neutral-400 mx-auto" />
            <p className="text-sm text-neutral-600">No rides match this filter.</p>
            <Button size="sm" onClick={() => onNavigate('/book')}>
              Book a Ride
            </Button>
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-black/[0.06] text-xs text-neutral-500">
                <th className="py-3.5 px-5 font-semibold">Route</th>
                <th className="py-3.5 px-4 font-semibold">Driver</th>
                <th className="py-3.5 px-4 font-semibold">Status</th>
                <th className="py-3.5 px-4 font-semibold">Payment</th>
                <th className="py-3.5 px-5 font-semibold text-right">Agreed Fare</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06]">
              {filtered.map((r) => (
                <tr key={r.id} className="hover:bg-[#fcf9f8]">
                  <td className="py-3.5 px-5">
                    <p className="font-medium text-[#111111]">{r.pickup_address}</p>
                    <p className="text-xs text-neutral-500">→ {r.destination_address} · {r.distance_km} km</p>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-neutral-700">
                    {r.driver_name ?? 'Unassigned'}
                    {r.motorcycle_registration ? ` (${r.motorcycle_registration})` : ''}
                  </td>
                  <td className="py-3.5 px-4">
                    <RideStatusText status={r.ride_status} />
                  </td>
                  <td className="py-3.5 px-4 text-xs text-neutral-600 capitalize">
                    {r.payment_status} ({r.payment_method.replace('_sim', '')})
                  </td>
                  <td className="py-3.5 px-5 text-right font-mono font-bold tabular-nums">
                    {formatPKR(r.agreed_fare ?? r.ai_recommended_fare ?? r.baseline_fare)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

export function PassengerProfilePage() {
  const { user, refreshMe, changePassword } = useAuth();
  const [fullName, setFullName] = useState(user?.full_name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name);
      setPhone(user.phone);
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setSaved(false);
    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (newPassword && newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    try {
      await updateUserProfileInFirestore(user.id, fullName.trim(), phone.trim());
      if (newPassword) {
        await changePassword(newPassword);
        setNewPassword('');
      }
      await refreshMe();
      setSaved(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save profile.';
      if (msg.includes('auth/requires-recent-login')) {
        setError('Please sign out and sign back in before changing your password.');
      } else {
        setError(msg);
      }
    }
  };

  return (
    <div className="max-w-[600px] mx-auto px-4 sm:px-8 py-10">
      <Card className="p-6 sm:p-8 space-y-5">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#111111]">
            Profile & Settings
          </h1>
          <p className="text-xs text-neutral-500 mt-1">{user?.email}</p>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <Label htmlFor="prof-name">Full Name</Label>
            <Input
              id="prof-name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="prof-phone">Phone Number</Label>
            <Input
              id="prof-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+92 300 1234567"
            />
          </div>
          <div>
            <Label htmlFor="prof-pw">New Password (leave blank to keep current)</Label>
            <Input
              id="prof-pw"
              type="password"
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="••••••"
            />
          </div>

          {error && <p className="text-xs font-medium text-[#ba1a1a]">{error}</p>}
          {saved && <p className="text-xs font-semibold text-emerald-700">Profile updated in Cloud Firestore.</p>}

          <Button type="submit">Save Changes</Button>
        </form>
      </Card>
    </div>
  );
}
