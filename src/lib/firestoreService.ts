import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { haversineKm } from './api';
import type {
  DriverProfile,
  FareOffer,
  NotificationItem,
  PricingSettings,
  RideRecord,
  UserProfile,
  UserRole,
} from '../types';

export const ADMIN_EMAIL = 'alman.siddiqui.805@gmail.com';

export const DEFAULT_PRICING: PricingSettings = {
  id: 1,
  base_fare: 50,
  per_km_rate: 25,
  per_minute_rate: 2,
  minimum_fare: 80,
  maximum_fare: 5000,
  search_radius_km: 15,
  gemini_model: 'google/gemini-2.5-flash',
  updated_at: new Date().toISOString(),
};

function clampStr(val: string | null | undefined, maxLen: number, fallback = ''): string {
  const s = (val ?? fallback).trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function toIsoString(ts: unknown): string {
  if (ts instanceof Timestamp) {
    return ts.toDate().toISOString();
  }
  if (typeof ts === 'string') return ts;
  return new Date().toISOString();
}

function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function isFirebaseAdminUser(firebaseUser: FirebaseUser): Promise<boolean> {
  if (firebaseUser.email?.toLowerCase() === ADMIN_EMAIL && firebaseUser.emailVerified) {
    return true;
  }
  try {
    const adminDoc = await getDoc(doc(db, 'admins', firebaseUser.uid));
    return adminDoc.exists();
  } catch {
    return false;
  }
}

const inFlightEnsureByUid = new Map<
  string,
  Promise<{ user: UserProfile; driver: DriverProfile | null }>
>();

async function ensureUserProfileInternal(
  firebaseUser: FirebaseUser,
  preferredRole: 'passenger' | 'driver' = 'passenger',
  extraPhone = '',
  explicitFullName = ''
): Promise<{ user: UserProfile; driver: DriverProfile | null }> {
  const uid = firebaseUser.uid;
  const userPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/info`;
  let currentPath = userPath;

  try {
    const adminAccess = await isFirebaseAdminUser(firebaseUser);
    if (adminAccess) {
      currentPath = `admins/${uid}`;
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (!adminSnap.exists()) {
        await setDoc(doc(db, 'admins', uid), {
          uid,
          email: clampStr(firebaseUser.email, 160, ADMIN_EMAIL),
          createdAt: serverTimestamp(),
        });
      }
    }

    currentPath = userPath;
    const userSnap = await getDoc(doc(db, 'users', uid));
    currentPath = privatePath;
    const privateSnap = await getDoc(doc(db, 'users', uid, 'private', 'info'));

    const rawName = (
      explicitFullName ||
      firebaseUser.displayName ||
      firebaseUser.email?.split('@')[0] ||
      'Ride AI User'
    ).trim();
    const displayName = clampStr(
      rawName.length >= 2 ? rawName : 'Ride AI User',
      120,
      'Ride AI User'
    );
    const email = clampStr(firebaseUser.email, 160, `${uid}@rideai.pk`);

    currentPath = userPath;
    if (!userSnap.exists()) {
      await setDoc(doc(db, 'users', uid), {
        uid,
        displayName,
        role: preferredRole,
        isSuspended: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (
      explicitFullName.trim().length >= 2 &&
      userSnap.data().displayName !== displayName
    ) {
      await updateDoc(doc(db, 'users', uid), {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }

    currentPath = privatePath;
    if (!privateSnap.exists()) {
      await setDoc(doc(db, 'users', uid, 'private', 'info'), {
        email,
        phone: clampStr(extraPhone, 40, ''),
        cnicNumber: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (extraPhone.trim() && !privateSnap.data().phone) {
      await updateDoc(doc(db, 'users', uid, 'private', 'info'), {
        phone: clampStr(extraPhone, 40, ''),
        updatedAt: serverTimestamp(),
      });
    }

    currentPath = userPath;
    const freshUserSnap = await getDoc(doc(db, 'users', uid));
    currentPath = privatePath;
    const freshPrivSnap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    const uData = freshUserSnap.data() ?? {};
    const pData = freshPrivSnap.data() ?? {};

    currentPath = `drivers/${uid}`;
    const driverSnap = await getDoc(doc(db, 'drivers', uid));
    let driverProfile: DriverProfile | null = null;
    if (driverSnap.exists()) {
      const d = driverSnap.data();
      driverProfile = {
        id: driverSnap.id,
        user_id: String(d.userId ?? uid),
        motorcycle_model: String(d.motorcycleModel ?? ''),
        motorcycle_registration: String(d.motorcycleRegistration ?? ''),
        license_number: String(d.licenseNumber ?? ''),
        cnic_number: String(pData.cnicNumber ?? ''),
        verification_status: (d.verificationStatus ?? 'pending') as DriverProfile['verification_status'],
        availability_status: (d.availabilityStatus ?? 'offline') as DriverProfile['availability_status'],
        current_latitude: typeof d.currentLatitude === 'number' ? d.currentLatitude : 31.5204,
        current_longitude: typeof d.currentLongitude === 'number' ? d.currentLongitude : 74.3587,
        last_location_update: toIsoString(d.updatedAt),
      };
    }

    const baseRole = (uData.role === 'driver' ? 'driver' : 'passenger') as UserRole;
    const effectiveRole: UserRole = adminAccess ? 'admin' : driverProfile ? 'driver' : baseRole;

    const user: UserProfile = {
      id: uid,
      full_name: String(uData.displayName ?? displayName),
      email: String(pData.email ?? email),
      phone: String(pData.phone ?? ''),
      role: effectiveRole,
      is_demo: 0,
      is_suspended: uData.isSuspended ? 1 : 0,
      created_at: toIsoString(uData.createdAt),
    };

    return { user, driver: driverProfile };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, currentPath);
  }
}

export function ensureUserProfile(
  firebaseUser: FirebaseUser,
  preferredRole: 'passenger' | 'driver' = 'passenger',
  extraPhone = '',
  explicitFullName = ''
): Promise<{ user: UserProfile; driver: DriverProfile | null }> {
  const uid = firebaseUser.uid;
  const existing = inFlightEnsureByUid.get(uid);
  if (existing) {
    return existing.then(() =>
      ensureUserProfileInternal(firebaseUser, preferredRole, extraPhone, explicitFullName)
    );
  }
  const run = ensureUserProfileInternal(
    firebaseUser,
    preferredRole,
    extraPhone,
    explicitFullName
  ).finally(() => {
    if (inFlightEnsureByUid.get(uid) === run) {
      inFlightEnsureByUid.delete(uid);
    }
  });
  inFlightEnsureByUid.set(uid, run);
  return run;
}

export async function registerDriverProfileInFirestore(
  firebaseUser: FirebaseUser,
  details: {
    fullName: string;
    phone: string;
    motorcycleModel: string;
    motorcycleRegistration: string;
    licenseNumber: string;
    cnicNumber: string;
  }
): Promise<void> {
  const uid = firebaseUser.uid;
  try {
    await ensureUserProfile(firebaseUser, 'driver', details.phone, details.fullName);

    const rawName = (details.fullName || firebaseUser.displayName || 'Driver').trim();
    const safeName = clampStr(rawName.length >= 2 ? rawName : 'Driver', 120, 'Driver');

    await updateDoc(doc(db, 'users', uid, 'private', 'info'), {
      phone: clampStr(details.phone, 40),
      cnicNumber: clampStr(details.cnicNumber, 40),
      updatedAt: serverTimestamp(),
    });

    const driverRef = doc(db, 'drivers', uid);
    const existingDriver = await getDoc(driverRef);
    if (!existingDriver.exists()) {
      await setDoc(driverRef, {
        userId: uid,
        displayName: safeName,
        motorcycleModel: clampStr(details.motorcycleModel, 120),
        motorcycleRegistration: clampStr(details.motorcycleRegistration.toUpperCase(), 40),
        licenseNumber: clampStr(details.licenseNumber.toUpperCase(), 60),
        verificationStatus: 'pending',
        availabilityStatus: 'offline',
        currentLatitude: 31.5204,
        currentLongitude: 74.3587,
        isDemo: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(driverRef, {
        motorcycleModel: clampStr(details.motorcycleModel, 120),
        motorcycleRegistration: clampStr(details.motorcycleRegistration.toUpperCase(), 40),
        licenseNumber: clampStr(details.licenseNumber.toUpperCase(), 60),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `drivers/${uid}`);
  }
}

export async function updateUserProfileInFirestore(
  uid: string,
  fullName: string,
  phone: string
): Promise<void> {
  try {
    const trimmedName = fullName.trim();
    const safeName = clampStr(trimmedName.length >= 2 ? trimmedName : 'Ride AI User', 120, 'Ride AI User');
    await updateDoc(doc(db, 'users', uid), {
      displayName: safeName,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid, 'private', 'info'), {
      phone: clampStr(phone, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function getPricingSettingsFromFirestore(): Promise<PricingSettings> {
  try {
    const snap = await getDoc(doc(db, 'pricing_settings', 'default'));
    if (!snap.exists()) return DEFAULT_PRICING;
    const d = snap.data();
    return {
      id: 1,
      base_fare: Number(d.base_fare ?? DEFAULT_PRICING.base_fare),
      per_km_rate: Number(d.per_km_rate ?? DEFAULT_PRICING.per_km_rate),
      per_minute_rate: Number(d.per_minute_rate ?? DEFAULT_PRICING.per_minute_rate),
      minimum_fare: Number(d.minimum_fare ?? DEFAULT_PRICING.minimum_fare),
      maximum_fare: Number(d.maximum_fare ?? DEFAULT_PRICING.maximum_fare),
      search_radius_km: Number(d.search_radius_km ?? DEFAULT_PRICING.search_radius_km),
      gemini_model: String(d.gemini_model ?? DEFAULT_PRICING.gemini_model),
      updated_at: toIsoString(d.updatedAt),
    };
  } catch {
    return DEFAULT_PRICING;
  }
}

export async function savePricingSettingsToFirestore(settings: PricingSettings): Promise<PricingSettings> {
  try {
    await setDoc(doc(db, 'pricing_settings', 'default'), {
      base_fare: Math.max(0, Math.round(settings.base_fare)),
      per_km_rate: Math.max(1, Math.round(settings.per_km_rate)),
      per_minute_rate: Math.max(0, Math.round(settings.per_minute_rate)),
      minimum_fare: Math.max(10, Math.round(settings.minimum_fare)),
      maximum_fare: Math.max(100, Math.round(settings.maximum_fare)),
      search_radius_km: Math.max(1, Number(settings.search_radius_km)),
      gemini_model: clampStr(settings.gemini_model, 120, 'google/gemini-2.5-flash'),
      updatedAt: serverTimestamp(),
    });
    return { ...settings, updated_at: new Date().toISOString() };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'pricing_settings/default');
  }
}

function mapRideDoc(id: string, d: Record<string, unknown>, offers?: FareOffer[]): RideRecord {
  const ratingVal = typeof d.ratingValue === 'number' ? d.ratingValue : null;
  return {
    id,
    passenger_id: String(d.passengerId ?? ''),
    driver_id: d.driverId ? String(d.driverId) : null,
    passenger_name: d.passengerName ? String(d.passengerName) : undefined,
    driver_name: d.driverName ? String(d.driverName) : undefined,
    motorcycle_model: d.driverVehicle ? String(d.driverVehicle) : undefined,
    motorcycle_registration: d.driverPlate ? String(d.driverPlate) : undefined,
    driver_latitude: typeof d.driverLatitude === 'number' ? d.driverLatitude : null,
    driver_longitude: typeof d.driverLongitude === 'number' ? d.driverLongitude : null,
    pickup_address: String(d.pickupAddress ?? ''),
    destination_address: String(d.destinationAddress ?? ''),
    pickup_latitude: Number(d.pickupLatitude ?? 0),
    pickup_longitude: Number(d.pickupLongitude ?? 0),
    destination_latitude: Number(d.destinationLatitude ?? 0),
    destination_longitude: Number(d.destinationLongitude ?? 0),
    distance_km: Number(d.distanceKm ?? 0),
    estimated_duration_minutes: Number(d.estimatedDurationMinutes ?? 0),
    baseline_fare: Number(d.baselineFare ?? 0),
    ai_recommended_fare: typeof d.aiRecommendedFare === 'number' ? d.aiRecommendedFare : null,
    ai_min_fare: typeof d.aiMinFare === 'number' ? d.aiMinFare : null,
    ai_max_fare: typeof d.aiMaxFare === 'number' ? d.aiMaxFare : null,
    ai_reasoning: d.aiReasoning ? String(d.aiReasoning) : null,
    ai_confidence: d.aiConfidence ? String(d.aiConfidence) : null,
    agreed_fare: typeof d.agreedFare === 'number' ? d.agreedFare : null,
    payment_method: String(d.paymentMethod ?? 'cash'),
    payment_status: (d.paymentStatus ?? 'unpaid') as RideRecord['payment_status'],
    ride_status: (d.rideStatus ?? 'searching_driver') as RideRecord['ride_status'],
    cancellation_reason: d.cancellationReason ? String(d.cancellationReason) : null,
    is_demo_ride: d.isDemoRide ? 1 : 0,
    created_at: toIsoString(d.createdAt),
    completed_at: d.completedAt ? toIsoString(d.completedAt) : null,
    offers,
    rating:
      ratingVal !== null
        ? {
            id,
            ride_id: id,
            passenger_id: String(d.passengerId ?? ''),
            driver_id: String(d.driverId ?? ''),
            rating: ratingVal,
            review: String(d.ratingReview ?? ''),
            created_at: toIsoString(d.updatedAt),
          }
        : null,
    passenger_rating: ratingVal,
  };
}

export async function createRideInFirestore(params: {
  passengerId: string;
  passengerName: string;
  pickupAddress: string;
  destinationAddress: string;
  pickupLat: number;
  pickupLng: number;
  destinationLat: number;
  destinationLng: number;
  distanceKm: number;
  durationMinutes: number;
  aiRecommendedFare?: number | null;
  aiMinFare?: number | null;
  aiMaxFare?: number | null;
  aiReasoning?: string | null;
  aiConfidence?: string | null;
  proposedFare: number;
  paymentMethod: 'cash' | 'jazzcash_sim' | 'easypaisa_sim' | 'card_sim';
  settings: PricingSettings;
}): Promise<string> {
  const rideId = makeDocId('ride');
  const offerId = makeDocId('offer');

  const rawBaseline =
    params.settings.base_fare +
    params.distanceKm * params.settings.per_km_rate +
    params.durationMinutes * params.settings.per_minute_rate;
  const baselineFare =
    Math.round(
      Math.max(
        params.settings.minimum_fare,
        Math.min(params.settings.maximum_fare, rawBaseline)
      ) / 5
    ) * 5;

  const rideData = {
    passengerId: params.passengerId,
    passengerName: clampStr(params.passengerName, 120, 'Passenger'),
    driverId: null,
    driverName: null,
    driverVehicle: null,
    driverPlate: null,
    pickupAddress: clampStr(params.pickupAddress, 300),
    destinationAddress: clampStr(params.destinationAddress, 300),
    pickupLatitude: params.pickupLat,
    pickupLongitude: params.pickupLng,
    destinationLatitude: params.destinationLat,
    destinationLongitude: params.destinationLng,
    distanceKm: Math.round(params.distanceKm * 100) / 100,
    estimatedDurationMinutes: Math.max(1, Math.round(params.durationMinutes)),
    baselineFare,
    aiRecommendedFare:
      typeof params.aiRecommendedFare === 'number' ? Math.round(params.aiRecommendedFare) : null,
    aiMinFare: typeof params.aiMinFare === 'number' ? Math.round(params.aiMinFare) : null,
    aiMaxFare: typeof params.aiMaxFare === 'number' ? Math.round(params.aiMaxFare) : null,
    aiReasoning: params.aiReasoning ? clampStr(params.aiReasoning, 800) : null,
    aiConfidence:
      params.aiConfidence === 'high' ||
      params.aiConfidence === 'medium' ||
      params.aiConfidence === 'low'
        ? params.aiConfidence
        : null,
    agreedFare: null,
    paymentMethod: params.paymentMethod,
    paymentStatus: 'unpaid',
    rideStatus: 'searching_driver',
    driverLatitude: null,
    driverLongitude: null,
    cancellationReason: null,
    isDemoRide: false,
    ratingValue: null,
    ratingReview: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    completedAt: null,
  };

  try {
    await setDoc(doc(db, 'rides', rideId), rideData);
    await setDoc(doc(db, 'rides', rideId, 'offers', offerId), {
      rideId,
      senderId: params.passengerId,
      senderName: clampStr(params.passengerName, 120, 'Passenger'),
      senderRole: 'passenger',
      offeredAmount: Math.round(params.proposedFare),
      offerStatus: 'pending',
      driverVehicle: null,
      driverPlate: null,
      isDemoOffer: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return rideId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `rides/${rideId}`);
  }
}

export function subscribeOnlineDrivers(
  onDrivers: (
    drivers: Array<{
      user_id: string;
      full_name: string;
      motorcycle_model: string;
      motorcycle_registration: string;
      current_latitude: number;
      current_longitude: number;
      is_demo: boolean;
    }>
  ) => void
): Unsubscribe {
  const q = query(
    collection(db, 'drivers'),
    where('verificationStatus', '==', 'approved'),
    where('availabilityStatus', '==', 'online')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          user_id: String(d.userId ?? docSnap.id),
          full_name: String(d.displayName ?? 'Driver'),
          motorcycle_model: String(d.motorcycleModel ?? 'Motorcycle'),
          motorcycle_registration: String(d.motorcycleRegistration ?? ''),
          current_latitude: Number(d.currentLatitude ?? 31.5204),
          current_longitude: Number(d.currentLongitude ?? 74.3587),
          is_demo: Boolean(d.isDemo),
        };
      });
      onDrivers(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'drivers');
    }
  );
}

export function subscribePassengerRides(
  uid: string,
  onRides: (rides: RideRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'rides'), where('passengerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((docSnap) => mapRideDoc(docSnap.id, docSnap.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      onRides(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'rides');
    }
  );
}

export function subscribeRideWithOffers(
  rideId: string,
  onUpdate: (ride: RideRecord | null) => void
): Unsubscribe {
  let latestRide: RideRecord | null = null;
  let latestOffers: FareOffer[] = [];

  const emit = () => {
    if (!latestRide) {
      onUpdate(null);
      return;
    }
    onUpdate({
      ...latestRide,
      offers: latestOffers,
    });
  };

  const unsubRide = onSnapshot(
    doc(db, 'rides', rideId),
    (snap) => {
      latestRide = snap.exists()
        ? mapRideDoc(snap.id, snap.data() as Record<string, unknown>)
        : null;
      emit();
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `rides/${rideId}`);
    }
  );

  const unsubOffers = onSnapshot(
    collection(db, 'rides', rideId, 'offers'),
    (snap) => {
      latestOffers = snap.docs
        .map((dSnap) => {
          const d = dSnap.data();
          return {
            id: dSnap.id,
            ride_id: String(d.rideId ?? rideId),
            sender_id: String(d.senderId ?? ''),
            sender_role: (d.senderRole ?? 'passenger') as 'passenger' | 'driver',
            sender_name: d.senderName ? String(d.senderName) : undefined,
            sender_is_demo: d.isDemoOffer ? 1 : 0,
            motorcycle_model: d.driverVehicle ? String(d.driverVehicle) : undefined,
            motorcycle_registration: d.driverPlate ? String(d.driverPlate) : undefined,
            offered_amount: Number(d.offeredAmount ?? 0),
            offer_status: (d.offerStatus ?? 'pending') as FareOffer['offer_status'],
            created_at: toIsoString(d.createdAt),
          };
        })
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      emit();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `rides/${rideId}/offers`);
    }
  );

  return () => {
    unsubRide();
    unsubOffers();
  };
}

export async function submitOfferInFirestore(params: {
  ride: RideRecord;
  senderId: string;
  senderName: string;
  senderRole: 'passenger' | 'driver';
  amount: number;
  driverVehicle?: string | null;
  driverPlate?: string | null;
  isDemoOffer?: boolean;
}): Promise<void> {
  const offerId = makeDocId('offer');
  const rounded = Math.round(params.amount);
  const path = `rides/${params.ride.id}/offers/${offerId}`;
  try {
    await setDoc(doc(db, 'rides', params.ride.id, 'offers', offerId), {
      rideId: params.ride.id,
      senderId: params.senderId,
      senderName: clampStr(params.senderName, 120),
      senderRole: params.senderRole,
      offeredAmount: rounded,
      offerStatus: 'pending',
      driverVehicle: params.driverVehicle ? clampStr(params.driverVehicle, 120) : null,
      driverPlate: params.driverPlate ? clampStr(params.driverPlate, 40) : null,
      isDemoOffer: Boolean(params.isDemoOffer),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (params.senderRole === 'driver') {
      const notifId = makeDocId('notif');
      await setDoc(doc(db, 'notifications', notifId), {
        userId: params.ride.passenger_id,
        senderId: params.isDemoOffer ? params.ride.passenger_id : params.senderId,
        rideId: params.ride.id,
        title: params.isDemoOffer ? 'Demo Driver Counteroffer' : 'Driver Counteroffer Received',
        message: clampStr(`${params.senderName} offered ₨${rounded} for your ride.`, 500),
        isRead: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function respondToOfferInFirestore(params: {
  ride: RideRecord;
  offer: FareOffer;
  action: 'accept' | 'reject';
  passengerUid: string;
}): Promise<void> {
  const rideRef = doc(db, 'rides', params.ride.id);
  const offerRef = doc(db, 'rides', params.ride.id, 'offers', params.offer.id);

  try {
    if (params.action === 'reject') {
      await updateDoc(offerRef, {
        offerStatus: 'rejected',
        updatedAt: serverTimestamp(),
      });
      return;
    }

    await runTransaction(db, async (tx) => {
      const rideSnap = await tx.get(rideRef);
      if (!rideSnap.exists()) throw new Error('Ride no longer exists.');
      const rd = rideSnap.data();
      if (rd.driverId || rd.rideStatus !== 'searching_driver') {
        throw new Error('This ride has already been assigned.');
      }

      const isDemo = Boolean(params.offer.sender_is_demo);
      let driverLat = 31.5105;
      let driverLng = 74.3441;
      if (!isDemo) {
        const drvSnap = await tx.get(doc(db, 'drivers', params.offer.sender_id));
        if (drvSnap.exists()) {
          const dd = drvSnap.data();
          driverLat = Number(dd.currentLatitude ?? 31.5105);
          driverLng = Number(dd.currentLongitude ?? 74.3441);
        }
      }

      tx.update(rideRef, {
        driverId: params.offer.sender_id,
        driverName: clampStr(params.offer.sender_name || 'Assigned Driver', 120),
        driverVehicle: clampStr(params.offer.motorcycle_model || 'Honda CD 70 (2024)', 120),
        driverPlate: clampStr(params.offer.motorcycle_registration || 'LEA-24-8812', 40),
        agreedFare: params.offer.offered_amount,
        rideStatus: 'driver_assigned',
        driverLatitude: driverLat,
        driverLongitude: driverLng,
        isDemoRide: isDemo,
        updatedAt: serverTimestamp(),
      });

      tx.update(offerRef, {
        offerStatus: 'accepted',
        updatedAt: serverTimestamp(),
      });
    });

    await setDoc(doc(db, 'notifications', makeDocId('notif')), {
      userId: params.passengerUid,
      senderId: params.passengerUid,
      rideId: params.ride.id,
      title: 'Driver Assigned',
      message: clampStr(`Fare agreed at ₨${params.offer.offered_amount}.`, 500),
      isRead: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('already been assigned')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `rides/${params.ride.id}`);
  }
}

export async function simulateDemoDriverInFirestore(
  ride: RideRecord,
  passengerUid: string,
  mode: 'counteroffer' | 'accept'
): Promise<void> {
  const demoDriver = {
    id: 'demo-driver-1',
    name: 'Bilal Ahmed (Demo)',
    vehicle: 'Honda CD 70 (2024)',
    plate: 'LEA-24-8812',
    lat: 31.5105,
    lng: 74.3441,
  };

  const latestPassengerOffer = (ride.offers ?? []).find(
    (o) => o.sender_role === 'passenger' && o.offer_status === 'pending'
  );
  const currentOffer =
    latestPassengerOffer?.offered_amount ?? ride.ai_recommended_fare ?? ride.baseline_fare;

  if (mode === 'counteroffer') {
    const aiTarget = ride.ai_recommended_fare ?? ride.baseline_fare;
    const counterAmt = Math.round(Math.max(currentOffer + 25, aiTarget + 15) / 5) * 5;
    await submitOfferInFirestore({
      ride,
      senderId: demoDriver.id,
      senderName: demoDriver.name,
      senderRole: 'driver',
      amount: counterAmt,
      driverVehicle: demoDriver.vehicle,
      driverPlate: demoDriver.plate,
      isDemoOffer: true,
    });
    return;
  }

  try {
    await runTransaction(db, async (tx) => {
      const rideRef = doc(db, 'rides', ride.id);
      const snap = await tx.get(rideRef);
      if (!snap.exists()) throw new Error('Ride not found.');
      const rd = snap.data();
      if (rd.driverId || rd.rideStatus !== 'searching_driver') {
        throw new Error('Ride is no longer searching for a driver.');
      }

      tx.update(rideRef, {
        driverId: demoDriver.id,
        driverName: demoDriver.name,
        driverVehicle: demoDriver.vehicle,
        driverPlate: demoDriver.plate,
        agreedFare: currentOffer,
        rideStatus: 'driver_assigned',
        driverLatitude: demoDriver.lat,
        driverLongitude: demoDriver.lng,
        isDemoRide: true,
        updatedAt: serverTimestamp(),
      });
    });

    await setDoc(doc(db, 'notifications', makeDocId('notif')), {
      userId: passengerUid,
      senderId: passengerUid,
      rideId: ride.id,
      title: 'Demo Driver Assigned',
      message: `${demoDriver.name} accepted ₨${currentOffer}.`,
      isRead: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rides/${ride.id}`);
  }
}

export async function updateRideStatusInFirestore(
  ride: RideRecord,
  status: 'driver_arriving' | 'in_progress' | 'completed' | 'cancelled',
  reason?: string
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      rideStatus: status,
      updatedAt: serverTimestamp(),
    };
    if (status === 'completed') {
      payload.completedAt = serverTimestamp();
    }
    if (status === 'cancelled') {
      payload.cancellationReason = clampStr(reason || 'Cancelled by user', 300);
    }
    await updateDoc(doc(db, 'rides', ride.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rides/${ride.id}`);
  }
}

export async function payRideInFirestore(
  ride: RideRecord,
  method: 'cash' | 'jazzcash_sim' | 'easypaisa_sim' | 'card_sim'
): Promise<void> {
  const paymentId = makeDocId('pay');
  const amount = ride.agreed_fare ?? ride.baseline_fare;
  const txRef = `${method.toUpperCase().slice(0, 4)}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

  const batch = writeBatch(db);
  batch.set(doc(db, 'payments', paymentId), {
    rideId: ride.id,
    passengerId: ride.passenger_id,
    driverId: ride.driver_id || 'demo-driver-1',
    amount,
    paymentMethod: method,
    paymentStatus: 'completed',
    transactionReference: txRef,
    createdAt: serverTimestamp(),
  });

  batch.update(doc(db, 'rides', ride.id), {
    paymentMethod: method,
    paymentStatus: 'paid',
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payments/${paymentId}`);
  }
}

export async function rateRideInFirestore(
  ride: RideRecord,
  rating: number,
  review: string
): Promise<void> {
  if (!ride.driver_id) throw new Error('Assigned driver missing.');
  const batch = writeBatch(db);
  batch.set(doc(db, 'ratings', ride.id), {
    rideId: ride.id,
    passengerId: ride.passenger_id,
    passengerName: clampStr(ride.passenger_name || 'Passenger', 120),
    driverId: ride.driver_id,
    driverName: clampStr(ride.driver_name || 'Driver', 120),
    rating: Math.round(rating),
    review: clampStr(review, 500),
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'rides', ride.id), {
    ratingValue: Math.round(rating),
    ratingReview: clampStr(review, 500),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `ratings/${ride.id}`);
  }
}

export function subscribeDriverDashboard(
  uid: string,
  driverLat: number,
  driverLng: number,
  searchRadiusKm: number,
  isApprovedAndOnline: boolean,
  onData: (data: { myRides: RideRecord[]; incomingRequests: RideRecord[] }) => void
): Unsubscribe {
  let myRides: RideRecord[] = [];
  let incomingRequests: RideRecord[] = [];

  const emit = () => onData({ myRides, incomingRequests });

  const unsubMy = onSnapshot(
    query(collection(db, 'rides'), where('driverId', '==', uid)),
    (snap) => {
      myRides = snap.docs
        .map((d) => mapRideDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      emit();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'rides');
    }
  );

  let unsubSearching: Unsubscribe = () => {};
  if (isApprovedAndOnline) {
    unsubSearching = onSnapshot(
      query(
        collection(db, 'rides'),
        where('rideStatus', '==', 'searching_driver'),
        where('driverId', '==', null)
      ),
      async (snap) => {
        const raw = snap.docs
          .map((d) => {
            const ride = mapRideDoc(d.id, d.data() as Record<string, unknown>);
            const dist = haversineKm(driverLat, driverLng, ride.pickup_latitude, ride.pickup_longitude);
            return { ...ride, distance_from_driver_km: dist };
          })
          .filter((r) => (r.distance_from_driver_km ?? 0) <= searchRadiusKm)
          .sort((a, b) => (a.distance_from_driver_km ?? 0) - (b.distance_from_driver_km ?? 0));

        // Fetch latest passenger offer for each incoming ride
        const hydrated = await Promise.all(
          raw.map(async (r) => {
            try {
              const offersSnap = await getDocs(collection(db, 'rides', r.id, 'offers'));
              const passengerOffers = offersSnap.docs
                .map((o) => o.data())
                .filter((o) => o.senderRole === 'passenger')
                .sort((a, b) => toIsoString(b.createdAt).localeCompare(toIsoString(a.createdAt)));
              return {
                ...r,
                latest_passenger_offer: passengerOffers[0]
                  ? Number(passengerOffers[0].offeredAmount)
                  : undefined,
              };
            } catch {
              return r;
            }
          })
        );
        incomingRequests = hydrated;
        emit();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'rides');
      }
    );
  }

  return () => {
    unsubMy();
    unsubSearching();
  };
}

export async function acceptRideDirectInFirestore(
  ride: RideRecord,
  driverUser: UserProfile,
  driverProfile: DriverProfile
): Promise<void> {
  if (driverProfile.verification_status !== 'approved') {
    throw new Error('Your driver verification is pending admin approval.');
  }
  const agreedFare =
    ride.latest_passenger_offer ?? ride.ai_recommended_fare ?? ride.baseline_fare;

  try {
    await runTransaction(db, async (tx) => {
      const rideRef = doc(db, 'rides', ride.id);
      const snap = await tx.get(rideRef);
      if (!snap.exists()) throw new Error('Ride not found.');
      const rd = snap.data();
      if (rd.driverId || rd.rideStatus !== 'searching_driver') {
        throw new Error('This ride was already claimed by another driver.');
      }

      tx.update(rideRef, {
        driverId: driverUser.id,
        driverName: clampStr(driverUser.full_name, 120),
        driverVehicle: clampStr(driverProfile.motorcycle_model, 120),
        driverPlate: clampStr(driverProfile.motorcycle_registration, 40),
        agreedFare,
        rideStatus: 'driver_assigned',
        driverLatitude: driverProfile.current_latitude ?? 31.5204,
        driverLongitude: driverProfile.current_longitude ?? 74.3587,
        updatedAt: serverTimestamp(),
      });
    });

    await updateDoc(doc(db, 'drivers', driverUser.id), {
      availabilityStatus: 'busy',
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'notifications', makeDocId('notif')), {
      userId: ride.passenger_id,
      senderId: driverUser.id,
      rideId: ride.id,
      title: 'Driver Accepted Your Fare',
      message: clampStr(`${driverUser.full_name} accepted ₨${agreedFare}.`, 500),
      isRead: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('claimed')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `rides/${ride.id}`);
  }
}

export async function updateDriverAvailabilityInFirestore(
  uid: string,
  status: 'online' | 'offline'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'drivers', uid), {
      availabilityStatus: status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `drivers/${uid}`);
  }
}

export async function updateDriverLocationInFirestore(
  uid: string,
  latitude: number,
  longitude: number,
  activeRideId?: string | null
): Promise<void> {
  try {
    await updateDoc(doc(db, 'drivers', uid), {
      currentLatitude: latitude,
      currentLongitude: longitude,
      updatedAt: serverTimestamp(),
    });
    if (activeRideId) {
      await updateDoc(doc(db, 'rides', activeRideId), {
        driverLatitude: latitude,
        driverLongitude: longitude,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `drivers/${uid}`);
  }
}

export async function fetchDriverRatingsInFirestore(uid: string) {
  try {
    const snap = await getDocs(query(collection(db, 'ratings'), where('driverId', '==', uid)));
    const reviews = snap.docs.map((d) => {
      const r = d.data();
      return {
        id: d.id,
        passenger_name: String(r.passengerName ?? 'Passenger'),
        rating: Number(r.rating ?? 5),
        review: String(r.review ?? ''),
        created_at: toIsoString(r.createdAt),
      };
    });
    const avg =
      reviews.length > 0
        ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10
        : null;
    return { reviews, avgRating: avg, ratingCount: reviews.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'ratings');
  }
}

export function subscribeUserNotifications(
  uid: string,
  onNotifications: (items: NotificationItem[]) => void
): Unsubscribe {
  const q = query(collection(db, 'notifications'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            user_id: String(d.userId ?? uid),
            ride_id: d.rideId ? String(d.rideId) : null,
            title: String(d.title ?? ''),
            message: String(d.message ?? ''),
            is_read: d.isRead ? 1 : 0,
            created_at: toIsoString(d.createdAt),
          };
        })
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      onNotifications(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'notifications');
    }
  );
}

export async function markNotificationsReadInFirestore(
  items: NotificationItem[]
): Promise<void> {
  const unread = items.filter((n) => !n.is_read);
  if (unread.length === 0) return;
  const batch = writeBatch(db);
  for (const n of unread) {
    batch.update(doc(db, 'notifications', n.id), {
      isRead: true,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

export async function submitContactMessageToFirestore(payload: {
  name: string;
  email: string;
  subject: string;
  message: string;
}): Promise<void> {
  const id = makeDocId('msg');
  try {
    await setDoc(doc(db, 'contact_messages', id), {
      name: clampStr(payload.name, 120),
      email: clampStr(payload.email.toLowerCase(), 160),
      subject: clampStr(payload.subject || 'General Inquiry', 160),
      message: clampStr(payload.message, 2000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `contact_messages/${id}`);
  }
}

// ---------- ADMIN FIRESTORE OPERATIONS ----------

export async function fetchAdminDashboardFromFirestore() {
  try {
    const [usersSnap, driversSnap, ridesSnap, ratingsSnap, msgsSnap, pricing] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'drivers')),
      getDocs(collection(db, 'rides')),
      getDocs(collection(db, 'ratings')),
      getDocs(collection(db, 'contact_messages')),
      getPricingSettingsFromFirestore(),
    ]);

    const privateByUid = new Map<string, { email: string; phone: string; cnicNumber: string }>();
    await Promise.all(
      usersSnap.docs.map(async (uDoc) => {
        try {
          const pSnap = await getDoc(doc(db, 'users', uDoc.id, 'private', 'info'));
          if (pSnap.exists()) {
            const p = pSnap.data();
            privateByUid.set(uDoc.id, {
              email: String(p.email ?? ''),
              phone: String(p.phone ?? ''),
              cnicNumber: String(p.cnicNumber ?? ''),
            });
          }
        } catch {
          // Ignore missing private info doc
        }
      })
    );

    const passengers: UserProfile[] = usersSnap.docs
      .filter((d) => d.data().role === 'passenger')
      .map((d) => {
        const u = d.data();
        const priv = privateByUid.get(d.id);
        return {
          id: d.id,
          full_name: String(u.displayName ?? 'Passenger'),
          email: priv?.email || '—',
          phone: priv?.phone || '',
          role: 'passenger',
          is_demo: 0,
          is_suspended: u.isSuspended ? 1 : 0,
          created_at: toIsoString(u.createdAt),
        };
      });

    const rides: RideRecord[] = ridesSnap.docs
      .map((d) => mapRideDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const ratings = ratingsSnap.docs
      .map((d) => {
        const r = d.data();
        return {
          id: d.id,
          driver_id: String(r.driverId ?? ''),
          passenger_name: String(r.passengerName ?? 'Passenger'),
          driver_name: String(r.driverName ?? 'Driver'),
          rating: Number(r.rating ?? 5),
          review: String(r.review ?? ''),
          created_at: toIsoString(r.createdAt),
        };
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const drivers = driversSnap.docs.map((d) => {
      const dr = d.data();
      const priv = privateByUid.get(String(dr.userId ?? d.id));
      const drvRatings = ratings.filter((rt) => rt.driver_id === String(dr.userId ?? d.id));
      const avgRating =
        drvRatings.length > 0
          ? Math.round((drvRatings.reduce((s, r) => s + r.rating, 0) / drvRatings.length) * 10) / 10
          : null;
      const completedCount = rides.filter(
        (rd) => rd.driver_id === String(dr.userId ?? d.id) && rd.ride_status === 'completed'
      ).length;

      return {
        id: d.id,
        user_id: String(dr.userId ?? d.id),
        full_name: String(dr.displayName ?? 'Driver'),
        email: priv?.email || (dr.isDemo ? 'demo-fleet@rideai.pk' : '—'),
        phone: priv?.phone || '',
        motorcycle_model: String(dr.motorcycleModel ?? ''),
        motorcycle_registration: String(dr.motorcycleRegistration ?? ''),
        license_number: String(dr.licenseNumber ?? ''),
        cnic_number: priv?.cnicNumber || '',
        verification_status: (dr.verificationStatus ?? 'pending') as 'pending' | 'approved' | 'rejected',
        availability_status: String(dr.availabilityStatus ?? 'offline'),
        avg_rating: avgRating,
        completed_rides: completedCount,
        is_demo: dr.isDemo ? 1 : 0,
      };
    });

    const contactMessages = msgsSnap.docs
      .map((d) => {
        const m = d.data();
        return {
          id: d.id,
          name: String(m.name ?? ''),
          email: String(m.email ?? ''),
          subject: String(m.subject ?? ''),
          message: String(m.message ?? ''),
          created_at: toIsoString(m.createdAt),
        };
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const activeStatuses = new Set([
      'requested',
      'searching_driver',
      'driver_assigned',
      'driver_arriving',
      'in_progress',
    ]);
    const completedRides = rides.filter((r) => r.ride_status === 'completed');
    const totalRevenue = completedRides.reduce(
      (sum, r) => sum + (r.agreed_fare ?? r.baseline_fare),
      0
    );

    return {
      metrics: {
        totalPassengers: passengers.length,
        totalDrivers: drivers.length,
        pendingVerifications: drivers.filter((d) => d.verification_status === 'pending').length,
        approvedDrivers: drivers.filter((d) => d.verification_status === 'approved').length,
        rejectedDrivers: drivers.filter((d) => d.verification_status === 'rejected').length,
        total_rides: rides.length,
        active_rides: rides.filter((r) => activeStatuses.has(r.ride_status)).length,
        completed_rides: completedRides.length,
        cancelled_rides: rides.filter((r) => r.ride_status === 'cancelled').length,
        total_revenue: totalRevenue,
      },
      passengers,
      drivers,
      rides,
      recentRides: rides.slice(0, 12),
      recentFeedback: ratings.slice(0, 10),
      contactMessages: contactMessages.slice(0, 15),
      pricing,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_overview');
  }
}

export async function verifyDriverInFirestore(
  driverId: string,
  status: 'approved' | 'rejected'
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      verificationStatus: status,
      updatedAt: serverTimestamp(),
    };
    if (status !== 'approved') {
      payload.availabilityStatus = 'offline';
    }
    await updateDoc(doc(db, 'drivers', driverId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `drivers/${driverId}`);
  }
}

export async function toggleSuspendUserInFirestore(
  userId: string,
  suspended: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', userId), {
      isSuspended: suspended,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
  }
}

export async function seedDemoFleetInFirestore(): Promise<void> {
  const batch = writeBatch(db);
  batch.set(doc(db, 'pricing_settings', 'default'), {
    base_fare: 50,
    per_km_rate: 25,
    per_minute_rate: 2,
    minimum_fare: 80,
    maximum_fare: 5000,
    search_radius_km: 15,
    gemini_model: 'google/gemini-2.5-flash',
    updatedAt: serverTimestamp(),
  });

  const demoDrivers = [
    {
      id: 'demo-driver-1',
      displayName: 'Bilal Ahmed (Demo)',
      motorcycleModel: 'Honda CD 70 (2024)',
      motorcycleRegistration: 'LEA-24-8812',
      licenseNumber: 'LHR-MC-90214',
      lat: 31.5105,
      lng: 74.3441,
    },
    {
      id: 'demo-driver-2',
      displayName: 'Usman Raza (Demo)',
      motorcycleModel: 'Honda CG 125 (2023)',
      motorcycleRegistration: 'LEB-23-4190',
      licenseNumber: 'LHR-MC-77412',
      lat: 31.4697,
      lng: 74.4106,
    },
    {
      id: 'demo-driver-3',
      displayName: 'Hamza Malik (Demo)',
      motorcycleModel: 'Yamaha YBR 125G (2024)',
      motorcycleRegistration: 'LEC-24-1055',
      licenseNumber: 'LHR-MC-61830',
      lat: 31.469,
      lng: 74.2728,
    },
  ];

  for (const d of demoDrivers) {
    batch.set(doc(db, 'drivers', d.id), {
      userId: d.id,
      displayName: d.displayName,
      motorcycleModel: d.motorcycleModel,
      motorcycleRegistration: d.motorcycleRegistration,
      licenseNumber: d.licenseNumber,
      verificationStatus: 'approved',
      availabilityStatus: 'online',
      currentLatitude: d.lat,
      currentLongitude: d.lng,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'drivers');
  }
}
