import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  requireAuth,
  requireRole,
  signAuthToken,
  type UserRole,
} from './server/auth.ts';
import {
  db,
  hashPassword,
  haversineKm,
  initDatabase,
  verifyPassword,
} from './server/db.ts';
import { getPricingSettings, recommendFare } from './server/gemini.ts';
import { emitToRole, emitToUser, emitToUsers, setupWebSocketServer } from './server/ws.ts';

initDatabase();

const app = express();
app.use(express.json({ limit: '1mb' }));

// Helper to persist + broadcast notification
function createNotification(
  userId: string,
  title: string,
  message: string,
  rideId: string | null = null
) {
  const id = crypto.randomUUID();
  db.prepare(
    'INSERT INTO notifications (id, user_id, ride_id, title, message) VALUES (?, ?, ?, ?, ?)'
  ).run(id, userId, rideId, title, message);

  const notification = db.prepare('SELECT * FROM notifications WHERE id = ?').get(id);
  emitToUser(userId, 'notification:new', notification);
  return notification;
}

// Helper to hydrate full ride record with passenger, driver, offers, payment, rating
function getHydratedRide(rideId: string) {
  const ride = db
    .prepare(
      `SELECT r.*,
              p.full_name as passenger_name, p.phone as passenger_phone, p.email as passenger_email,
              dp.full_name as driver_name, dp.phone as driver_phone, dp.is_demo as driver_is_demo,
              d.motorcycle_model, d.motorcycle_registration, d.license_number,
              d.current_latitude as driver_latitude, d.current_longitude as driver_longitude,
              d.last_location_update as driver_last_location_update
       FROM rides r
       JOIN profiles p ON p.id = r.passenger_id
       LEFT JOIN profiles dp ON dp.id = r.driver_id
       LEFT JOIN drivers d ON d.user_id = r.driver_id
       WHERE r.id = ?`
    )
    .get(rideId) as Record<string, unknown> | undefined;

  if (!ride) return null;

  const offers = db
    .prepare(
      `SELECT fo.*, pr.full_name as sender_name, pr.is_demo as sender_is_demo,
              d.motorcycle_model, d.motorcycle_registration
       FROM fare_offers fo
       JOIN profiles pr ON pr.id = fo.sender_id
       LEFT JOIN drivers d ON d.user_id = fo.sender_id
       WHERE fo.ride_id = ?
       ORDER BY fo.created_at DESC`
    )
    .all(rideId);

  const payment = db.prepare('SELECT * FROM payments WHERE ride_id = ? ORDER BY created_at DESC LIMIT 1').get(rideId) ?? null;
  const rating = db.prepare('SELECT * FROM ratings WHERE ride_id = ?').get(rideId) ?? null;

  let driverAvgRating: number | null = null;
  if (ride.driver_id) {
    const r = db
      .prepare('SELECT AVG(rating) as avg_rating FROM ratings WHERE driver_id = ?')
      .get(ride.driver_id) as { avg_rating: number | null };
    driverAvgRating = r.avg_rating ? Math.round(r.avg_rating * 10) / 10 : null;
  }

  return {
    ...(ride as Record<string, unknown>),
    driver_avg_rating: driverAvgRating,
    offers,
    payment,
    rating,
  } as Record<string, unknown>;
}

interface NearbyDriverRow {
  user_id: string;
  full_name: string;
  phone: string;
  motorcycle_model: string;
  current_latitude: number;
  current_longitude: number;
  avg_rating: number | null;
  is_demo: number;
  distance_from_pickup_km: number;
}

function findEligibleNearbyDrivers(
  pickupLat: number,
  pickupLng: number,
  radiusKm: number
): NearbyDriverRow[] {
  const drivers = db
    .prepare(
      `SELECT d.*, p.full_name, p.phone, p.is_demo,
              (SELECT ROUND(AVG(rating), 1) FROM ratings WHERE driver_id = d.user_id) as avg_rating
       FROM drivers d
       JOIN profiles p ON p.id = d.user_id
       WHERE d.verification_status = 'approved'
         AND d.availability_status = 'online'
         AND p.is_suspended = 0
         AND d.current_latitude IS NOT NULL
         AND d.current_longitude IS NOT NULL`
    )
    .all() as Array<Omit<NearbyDriverRow, 'distance_from_pickup_km'>>;

  return drivers
    .map((drv): NearbyDriverRow => {
      const distanceFromPickup = haversineKm(
        pickupLat,
        pickupLng,
        Number(drv.current_latitude),
        Number(drv.current_longitude)
      );
      return {
        ...drv,
        distance_from_pickup_km: distanceFromPickup,
      };
    })
    .filter((drv) => drv.distance_from_pickup_km <= radiusKm)
    .sort((a, b) => a.distance_from_pickup_km - b.distance_from_pickup_km);
}

// ---------- PUBLIC ROUTES ----------

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'ride-ai' });
});

app.get('/api/public-config', (_req, res) => {
  const adminCount = (
    db.prepare("SELECT COUNT(*) as cnt FROM profiles WHERE role = 'admin'").get() as { cnt: number }
  ).cnt;

  const mapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
  const geminiKey = process.env.GEMINI_API_KEY || '';
  const openRouterKey = process.env.OPENROUTER_API_KEY || '';

  res.json({
    mapsApiKey: mapsKey,
    mapsConfigured: Boolean(mapsKey && mapsKey !== 'MY_GOOGLE_MAPS_API_KEY'),
    geminiConfigured: Boolean(
      (geminiKey && geminiKey !== 'MY_GEMINI_API_KEY') ||
        (openRouterKey && openRouterKey !== 'MY_OPENROUTER_API_KEY')
    ),
    adminExists: adminCount > 0,
    passcodeConfigured: Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0),
  });
});

app.get('/api/pricing', (_req, res) => {
  res.json(getPricingSettings());
});

app.get('/api/demo-accounts', (_req, res) => {
  const accounts = db
    .prepare(
      `SELECT p.id, p.full_name, p.email, p.role, d.motorcycle_model, d.verification_status, d.availability_status
       FROM profiles p
       LEFT JOIN drivers d ON d.user_id = p.id
       WHERE p.is_demo = 1
       ORDER BY p.role, p.full_name`
    )
    .all();
  res.json({ accounts });
});

app.post('/api/contact', (req, res) => {
  const { name, email, subject, message } = req.body ?? {};
  if (
    typeof name !== 'string' ||
    name.trim().length < 2 ||
    typeof email !== 'string' ||
    !email.includes('@') ||
    typeof message !== 'string' ||
    message.trim().length < 5
  ) {
    res.status(400).json({ error: 'Please provide a valid name, email, and message.' });
    return;
  }

  const id = crypto.randomUUID();
  db.prepare(
    'INSERT INTO contact_messages (id, name, email, subject, message) VALUES (?, ?, ?, ?, ?)'
  ).run(
    id,
    name.trim().slice(0, 120),
    email.trim().toLowerCase().slice(0, 160),
    typeof subject === 'string' && subject.trim() ? subject.trim().slice(0, 160) : 'General Inquiry',
    message.trim().slice(0, 2000)
  );

  res.status(201).json({ id, message: 'Your message has been received by the Ride AI Lahore team.' });
});

// Optional server-side Routes API helper when JS SDK fallback is needed
app.post('/api/routes/compute', async (req, res) => {
  const { origin, destination } = req.body ?? {};
  if (
    !origin ||
    !destination ||
    typeof origin.lat !== 'number' ||
    typeof origin.lng !== 'number' ||
    typeof destination.lat !== 'number' ||
    typeof destination.lng !== 'number'
  ) {
    res.status(400).json({ error: 'Valid origin and destination coordinates are required.' });
    return;
  }

  const mapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (!mapsKey || mapsKey === 'MY_GOOGLE_MAPS_API_KEY') {
    res.status(503).json({ error: 'Google Maps API key is not configured.' });
    return;
  }

  const callRoutesApi = async (travelMode: 'TWO_WHEELER' | 'DRIVE') => {
    const resp = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': mapsKey,
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
        destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
        travelMode,
        routingPreference: 'TRAFFIC_AWARE',
      }),
    });
    return resp;
  };

  try {
    let resp = await callRoutesApi('TWO_WHEELER');
    if (!resp.ok) {
      resp = await callRoutesApi('DRIVE');
    }
    if (resp.status === 429) {
      res.status(429).json({ error: 'RESOURCE_EXHAUSTED: Google Routes API quota reached.' });
      return;
    }
    if (!resp.ok) {
      const errText = await resp.text();
      res.status(resp.status).json({ error: `Routes API error: ${errText}` });
      return;
    }
    const data = (await resp.json()) as {
      routes?: Array<{
        distanceMeters?: number;
        duration?: string;
        polyline?: { encodedPolyline?: string };
      }>;
    };
    const route = data.routes?.[0];
    if (!route) {
      res.status(404).json({ error: 'No route found between the selected points.' });
      return;
    }
    const durationSeconds = route.duration ? parseInt(route.duration.replace('s', ''), 10) || 600 : 600;
    res.json({
      distanceKm: Math.round(((route.distanceMeters ?? 1000) / 1000) * 100) / 100,
      durationMinutes: Math.max(2, Math.round(durationSeconds / 60)),
      encodedPolyline: route.polyline?.encodedPolyline ?? null,
    });
  } catch (err) {
    console.error('Server route proxy error:', err);
    res.status(502).json({ error: 'Failed to reach Google Routes API.' });
  }
});

// ---------- AUTH ROUTES ----------

app.post('/api/auth/register', (req, res) => {
  const {
    fullName,
    email,
    phone,
    password,
    role,
    motorcycleModel,
    motorcycleRegistration,
    licenseNumber,
    cnicNumber,
  } = req.body ?? {};

  if (typeof fullName !== 'string' || fullName.trim().length < 2) {
    res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    return;
  }
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  const targetRole: UserRole = role === 'driver' ? 'driver' : 'passenger';
  const normalizedEmail = email.trim().toLowerCase();

  const existing = db.prepare('SELECT id FROM profiles WHERE email = ?').get(normalizedEmail);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  if (targetRole === 'driver') {
    if (
      typeof motorcycleModel !== 'string' ||
      motorcycleModel.trim().length < 2 ||
      typeof motorcycleRegistration !== 'string' ||
      motorcycleRegistration.trim().length < 3 ||
      typeof licenseNumber !== 'string' ||
      licenseNumber.trim().length < 4
    ) {
      res.status(400).json({
        error: 'Motorcycle model, registration number, and driving license number are required for drivers.',
      });
      return;
    }
  }

  const userId = crypto.randomUUID();
  const pwHash = hashPassword(password);

  const tx = db.transaction(() => {
    db.prepare(
      'INSERT INTO profiles (id, full_name, email, phone, password_hash, role, is_demo) VALUES (?, ?, ?, ?, ?, ?, 0)'
    ).run(
      userId,
      fullName.trim(),
      normalizedEmail,
      typeof phone === 'string' ? phone.trim() : '',
      pwHash,
      targetRole
    );

    if (targetRole === 'driver') {
      db.prepare(
        `INSERT INTO drivers (
          id, user_id, motorcycle_model, motorcycle_registration, license_number, cnic_number,
          verification_status, availability_status, current_latitude, current_longitude, last_location_update
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', 'offline', 31.5204, 74.3587, datetime('now'))`
      ).run(
        crypto.randomUUID(),
        userId,
        motorcycleModel.trim(),
        motorcycleRegistration.trim().toUpperCase(),
        licenseNumber.trim().toUpperCase(),
        typeof cnicNumber === 'string' ? cnicNumber.trim() : ''
      );
    }
  });

  tx();

  const token = signAuthToken(userId, targetRole);
  const user = db
    .prepare('SELECT id, full_name, email, phone, role, is_demo, created_at FROM profiles WHERE id = ?')
    .get(userId);
  const driver =
    targetRole === 'driver'
      ? db.prepare('SELECT * FROM drivers WHERE user_id = ?').get(userId)
      : null;

  res.status(201).json({ token, user, driver });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const row = db
    .prepare('SELECT * FROM profiles WHERE email = ?')
    .get(normalizedEmail) as (Record<string, unknown> & { password_hash: string; role: UserRole; id: string; is_suspended: number }) | undefined;

  if (!row) {
    res.status(401).json({
      error: 'No account found with this email. Create a Passenger/Driver account first or use One-Click Demo.',
    });
    return;
  }

  if (row.is_demo && !verifyPassword(password, row.password_hash)) {
    res.status(401).json({
      error: 'Demo accounts use One-Click Demo sign-in. Click "Enter Demo →" on the right panel.',
    });
    return;
  }

  if (!verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Incorrect password for this email address.' });
    return;
  }

  if (row.is_suspended) {
    res.status(403).json({ error: 'This account has been suspended.' });
    return;
  }

  const token = signAuthToken(row.id, row.role);
  const driver =
    row.role === 'driver'
      ? db.prepare('SELECT * FROM drivers WHERE user_id = ?').get(row.id)
      : null;

  const { password_hash: _ignored, ...safeUser } = row;
  res.json({ token, user: safeUser, driver });
});

app.post('/api/auth/demo-login', (req, res) => {
  const { email } = req.body ?? {};
  if (typeof email !== 'string') {
    res.status(400).json({ error: 'Demo account email is required.' });
    return;
  }

  const row = db
    .prepare(
      "SELECT id, full_name, email, phone, role, is_demo, is_suspended, created_at FROM profiles WHERE email = ? AND is_demo = 1 AND role IN ('passenger', 'driver')"
    )
    .get(email.trim().toLowerCase()) as
    | { id: string; role: UserRole; is_suspended: number }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Demo account not found.' });
    return;
  }

  const token = signAuthToken(row.id, row.role);
  const driver =
    row.role === 'driver'
      ? db.prepare('SELECT * FROM drivers WHERE user_id = ?').get(row.id)
      : null;

  res.json({ token, user: row, driver });
});

// First-run Admin Claim / Passcode bootstrap (no hardcoded admin credentials)
app.post('/api/auth/admin-bootstrap', (req, res) => {
  const { fullName, email, password, passcode } = req.body ?? {};
  const configuredPasscode = process.env.ADMIN_PASSCODE?.trim();

  if (configuredPasscode) {
    if (typeof passcode !== 'string' || passcode !== configuredPasscode) {
      res.status(403).json({ error: 'Invalid admin passcode.' });
      return;
    }
  } else {
    const existingAdmin = db
      .prepare("SELECT id FROM profiles WHERE role = 'admin' LIMIT 1")
      .get();
    if (existingAdmin) {
      res.status(403).json({
        error: 'An admin account has already been claimed. Please sign in with your admin email and password.',
      });
      return;
    }
  }

  if (
    typeof email !== 'string' ||
    !email.includes('@') ||
    typeof password !== 'string' ||
    password.length < 6
  ) {
    res.status(400).json({ error: 'Provide a valid email and a password of at least 6 characters.' });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = db
    .prepare('SELECT * FROM profiles WHERE email = ?')
    .get(normalizedEmail) as { id: string; role: UserRole; password_hash: string } | undefined;

  if (existingUser) {
    if (!verifyPassword(password, existingUser.password_hash)) {
      res.status(401).json({ error: 'Incorrect password for existing account.' });
      return;
    }
    if (existingUser.role !== 'admin') {
      db.prepare("UPDATE profiles SET role = 'admin' WHERE id = ?").run(existingUser.id);
    }
    const token = signAuthToken(existingUser.id, 'admin');
    const user = db
      .prepare('SELECT id, full_name, email, phone, role, is_demo, created_at FROM profiles WHERE id = ?')
      .get(existingUser.id);
    res.json({ token, user, driver: null });
    return;
  }

  const adminId = crypto.randomUUID();
  const pwHash = hashPassword(password);
  db.prepare(
    "INSERT INTO profiles (id, full_name, email, phone, password_hash, role, is_demo) VALUES (?, ?, ?, '', ?, 'admin', 0)"
  ).run(
    adminId,
    typeof fullName === 'string' && fullName.trim().length >= 2 ? fullName.trim() : 'Ride AI Admin',
    normalizedEmail,
    pwHash
  );

  const token = signAuthToken(adminId, 'admin');
  const user = db
    .prepare('SELECT id, full_name, email, phone, role, is_demo, created_at FROM profiles WHERE id = ?')
    .get(adminId);
  res.status(201).json({ token, user, driver: null });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = req.user!;
  const driver =
    user.role === 'driver'
      ? db.prepare('SELECT * FROM drivers WHERE user_id = ?').get(user.id)
      : null;
  res.json({ user, driver });
});

app.patch('/api/profile', requireAuth, (req, res) => {
  const { fullName, phone, newPassword } = req.body ?? {};
  const user = req.user!;

  const nextName =
    typeof fullName === 'string' && fullName.trim().length >= 2 ? fullName.trim() : user.full_name;
  const nextPhone = typeof phone === 'string' ? phone.trim() : user.phone;

  if (typeof newPassword === 'string' && newPassword.length > 0) {
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    const pwHash = hashPassword(newPassword);
    db.prepare('UPDATE profiles SET full_name = ?, phone = ?, password_hash = ? WHERE id = ?').run(
      nextName,
      nextPhone,
      pwHash,
      user.id
    );
  } else {
    db.prepare('UPDATE profiles SET full_name = ?, phone = ? WHERE id = ?').run(
      nextName,
      nextPhone,
      user.id
    );
  }

  const updated = db
    .prepare('SELECT id, full_name, email, phone, role, is_demo, created_at FROM profiles WHERE id = ?')
    .get(user.id);
  res.json({ user: updated });
});

// ---------- AI FARE RECOMMENDATION ----------

app.post('/api/fare/recommend', async (req, res) => {
  const {
    pickupAddress,
    destinationAddress,
    distanceKm,
    durationMinutes,
    trafficSummary,
    pricingSettings,
    onlineDriversCount,
  } = req.body ?? {};

  if (
    typeof pickupAddress !== 'string' ||
    !pickupAddress.trim() ||
    typeof destinationAddress !== 'string' ||
    !destinationAddress.trim() ||
    typeof distanceKm !== 'number' ||
    distanceKm <= 0 ||
    typeof durationMinutes !== 'number' ||
    durationMinutes <= 0
  ) {
    res.status(400).json({
      error: 'Valid pickup address, destination address, distance, and duration are required.',
    });
    return;
  }

  const recommendation = await recommendFare({
    pickupAddress: pickupAddress.trim(),
    destinationAddress: destinationAddress.trim(),
    distanceKm: Math.round(distanceKm * 100) / 100,
    durationMinutes: Math.max(1, Math.round(durationMinutes)),
    trafficSummary: typeof trafficSummary === 'string' ? trafficSummary : null,
    pricingOverride: pricingSettings ?? null,
    onlineDriversCount: typeof onlineDriversCount === 'number' ? onlineDriversCount : null,
  });

  res.json(recommendation);
});

// ---------- RIDES, NEGOTIATION & MATCHING ----------

app.post('/api/rides', requireAuth, requireRole('passenger'), (req, res) => {
  const passenger = req.user!;
  const {
    pickupAddress,
    destinationAddress,
    pickupLat,
    pickupLng,
    destinationLat,
    destinationLng,
    distanceKm,
    durationMinutes,
    aiRecommendedFare,
    aiMinFare,
    aiMaxFare,
    aiReasoning,
    aiConfidence,
    proposedFare,
    paymentMethod,
  } = req.body ?? {};

  // Duplicate active ride protection
  const activeRide = db
    .prepare(
      "SELECT id, ride_status FROM rides WHERE passenger_id = ? AND ride_status IN ('requested', 'searching_driver', 'driver_assigned', 'driver_arriving', 'in_progress') LIMIT 1"
    )
    .get(passenger.id) as { id: string; ride_status: string } | undefined;

  if (activeRide) {
    res.status(409).json({
      error: 'You already have an active ride in progress. Complete or cancel it before booking another.',
      activeRideId: activeRide.id,
    });
    return;
  }

  if (
    typeof pickupAddress !== 'string' ||
    typeof destinationAddress !== 'string' ||
    typeof pickupLat !== 'number' ||
    typeof pickupLng !== 'number' ||
    typeof destinationLat !== 'number' ||
    typeof destinationLng !== 'number' ||
    typeof distanceKm !== 'number' ||
    distanceKm <= 0 ||
    typeof durationMinutes !== 'number' ||
    durationMinutes <= 0 ||
    typeof proposedFare !== 'number' ||
    proposedFare <= 0
  ) {
    res.status(400).json({ error: 'Incomplete ride booking parameters.' });
    return;
  }

  const settings = getPricingSettings();
  if (proposedFare < settings.minimum_fare || proposedFare > settings.maximum_fare) {
    res.status(400).json({
      error: `Proposed fare must be between ₨${settings.minimum_fare} and ₨${settings.maximum_fare}.`,
    });
    return;
  }

  const baselineFare = Math.round(
    Math.max(
      settings.minimum_fare,
      Math.min(
        settings.maximum_fare,
        settings.base_fare + distanceKm * settings.per_km_rate + durationMinutes * settings.per_minute_rate
      )
    ) / 5
  ) * 5;

  const rideId = crypto.randomUUID();
  const offerId = crypto.randomUUID();
  const roundedOffer = Math.round(proposedFare);
  const validPaymentMethod =
    paymentMethod === 'jazzcash_sim' || paymentMethod === 'easypaisa_sim' || paymentMethod === 'card_sim'
      ? paymentMethod
      : 'cash';

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO rides (
        id, passenger_id, pickup_address, destination_address,
        pickup_latitude, pickup_longitude, destination_latitude, destination_longitude,
        distance_km, estimated_duration_minutes, baseline_fare,
        ai_recommended_fare, ai_min_fare, ai_max_fare, ai_reasoning, ai_confidence,
        payment_method, ride_status, is_demo_ride
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'searching_driver', ?)`
    ).run(
      rideId,
      passenger.id,
      pickupAddress.trim(),
      destinationAddress.trim(),
      pickupLat,
      pickupLng,
      destinationLat,
      destinationLng,
      Math.round(distanceKm * 100) / 100,
      Math.max(1, Math.round(durationMinutes)),
      baselineFare,
      typeof aiRecommendedFare === 'number' ? Math.round(aiRecommendedFare) : null,
      typeof aiMinFare === 'number' ? Math.round(aiMinFare) : null,
      typeof aiMaxFare === 'number' ? Math.round(aiMaxFare) : null,
      typeof aiReasoning === 'string' ? aiReasoning : null,
      typeof aiConfidence === 'string' ? aiConfidence : null,
      validPaymentMethod,
      passenger.is_demo ? 1 : 0
    );

    db.prepare(
      "INSERT INTO fare_offers (id, ride_id, sender_id, sender_role, offered_amount, offer_status) VALUES (?, ?, ?, 'passenger', ?, 'pending')"
    ).run(offerId, rideId, passenger.id, roundedOffer);
  });

  tx();

  const nearbyDrivers = findEligibleNearbyDrivers(
    pickupLat,
    pickupLng,
    settings.search_radius_km
  );

  const hydrated = getHydratedRide(rideId);

  // Notify eligible online drivers
  const driverUserIds = nearbyDrivers.map((d) => String(d.user_id));
  for (const drv of nearbyDrivers) {
    createNotification(
      String(drv.user_id),
      'New Ride Request Nearby',
      `${pickupAddress.split(',')[0]} → ${destinationAddress.split(',')[0]} · Offer ₨${roundedOffer} (${drv.distance_from_pickup_km} km away)`,
      rideId
    );
  }
  emitToUsers(driverUserIds, 'ride:searching', hydrated);
  emitToUser(passenger.id, 'ride:updated', hydrated);
  emitToRole('admin', 'ride:updated', hydrated);

  res.status(201).json({
    ride: hydrated,
    nearbyDriversCount: nearbyDrivers.length,
    nearbyDrivers: nearbyDrivers.map((d) => ({
      user_id: d.user_id,
      full_name: d.full_name,
      motorcycle_model: d.motorcycle_model,
      distance_from_pickup_km: d.distance_from_pickup_km,
      avg_rating: d.avg_rating,
      is_demo: Boolean(d.is_demo),
    })),
  });
});

app.get('/api/rides', requireAuth, (req, res) => {
  const user = req.user!;

  if (user.role === 'passenger') {
    const rows = db
      .prepare(
        `SELECT r.*, dp.full_name as driver_name, dp.is_demo as driver_is_demo,
                d.motorcycle_model, d.motorcycle_registration,
                (SELECT rating FROM ratings WHERE ride_id = r.id) as passenger_rating
         FROM rides r
         LEFT JOIN profiles dp ON dp.id = r.driver_id
         LEFT JOIN drivers d ON d.user_id = r.driver_id
         WHERE r.passenger_id = ?
         ORDER BY r.created_at DESC`
      )
      .all(user.id);
    res.json({ rides: rows });
    return;
  }

  if (user.role === 'driver') {
    const driverRow = db.prepare('SELECT * FROM drivers WHERE user_id = ?').get(user.id) as
      | Record<string, unknown>
      | undefined;
    const settings = getPricingSettings();

    const myRides = db
      .prepare(
        `SELECT r.*, p.full_name as passenger_name, p.phone as passenger_phone,
                (SELECT rating FROM ratings WHERE ride_id = r.id) as passenger_rating
         FROM rides r
         JOIN profiles p ON p.id = r.passenger_id
         WHERE r.driver_id = ?
         ORDER BY r.created_at DESC`
      )
      .all(user.id);

    let incomingRequests: Array<Record<string, unknown>> = [];
    if (
      driverRow &&
      driverRow.verification_status === 'approved' &&
      driverRow.availability_status === 'online'
    ) {
      const searching = db
        .prepare(
          `SELECT r.*, p.full_name as passenger_name, p.is_demo as passenger_is_demo,
                  (SELECT offered_amount FROM fare_offers WHERE ride_id = r.id AND sender_role = 'passenger' ORDER BY created_at DESC LIMIT 1) as latest_passenger_offer
           FROM rides r
           JOIN profiles p ON p.id = r.passenger_id
           WHERE r.ride_status = 'searching_driver' AND r.driver_id IS NULL
           ORDER BY r.created_at DESC`
        )
        .all() as Array<Record<string, unknown>>;

      const lat = Number(driverRow.current_latitude ?? 31.5204);
      const lng = Number(driverRow.current_longitude ?? 74.3587);

      incomingRequests = searching
        .map((r) => {
          const dist = haversineKm(
            lat,
            lng,
            Number(r.pickup_latitude),
            Number(r.pickup_longitude)
          );
          const offers = db
            .prepare(
              `SELECT fo.*, pr.full_name as sender_name
               FROM fare_offers fo
               JOIN profiles pr ON pr.id = fo.sender_id
               WHERE fo.ride_id = ?
               ORDER BY fo.created_at DESC`
            )
            .all(String(r.id));
          return {
            ...r,
            distance_from_driver_km: dist,
            offers,
          };
        })
        .filter((r) => r.distance_from_driver_km <= settings.search_radius_km)
        .sort((a, b) => a.distance_from_driver_km - b.distance_from_driver_km);
    }

    res.json({ rides: myRides, incomingRequests, driver: driverRow });
    return;
  }

  // Admin
  const allRides = db
    .prepare(
      `SELECT r.*, p.full_name as passenger_name, dp.full_name as driver_name
       FROM rides r
       JOIN profiles p ON p.id = r.passenger_id
       LEFT JOIN profiles dp ON dp.id = r.driver_id
       ORDER BY r.created_at DESC`
    )
    .all();
  res.json({ rides: allRides });
});

app.get('/api/rides/:id', requireAuth, (req, res) => {
  const user = req.user!;
  const ride = getHydratedRide(req.params.id);
  if (!ride) {
    res.status(404).json({ error: 'Ride not found.' });
    return;
  }

  const isOwner = ride.passenger_id === user.id || ride.driver_id === user.id;
  const isAdmin = user.role === 'admin';
  const isEligibleDriver = user.role === 'driver' && ride.ride_status === 'searching_driver';

  if (!isOwner && !isAdmin && !isEligibleDriver) {
    res.status(403).json({ error: 'Access denied for this ride.' });
    return;
  }

  let nearbyDrivers: Array<Record<string, unknown>> = [];
  if (ride.ride_status === 'searching_driver') {
    const settings = getPricingSettings();
    nearbyDrivers = findEligibleNearbyDrivers(
      Number(ride.pickup_latitude),
      Number(ride.pickup_longitude),
      settings.search_radius_km
    ).map((d) => ({
      user_id: d.user_id,
      full_name: d.full_name,
      motorcycle_model: d.motorcycle_model,
      current_latitude: d.current_latitude,
      current_longitude: d.current_longitude,
      distance_from_pickup_km: d.distance_from_pickup_km,
      avg_rating: d.avg_rating,
      is_demo: Boolean(d.is_demo),
    }));
  }

  res.json({ ride, nearbyDrivers });
});

app.post('/api/rides/:id/offers', requireAuth, (req, res) => {
  const user = req.user!;
  const { offeredAmount } = req.body ?? {};
  const ride = db.prepare('SELECT * FROM rides WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;

  if (!ride) {
    res.status(404).json({ error: 'Ride not found.' });
    return;
  }
  if (ride.ride_status !== 'searching_driver' && ride.ride_status !== 'requested') {
    res.status(409).json({ error: 'Fare negotiation is closed for this ride.' });
    return;
  }
  if (user.role === 'passenger' && ride.passenger_id !== user.id) {
    res.status(403).json({ error: 'Only the booking passenger can submit a passenger offer.' });
    return;
  }
  if (user.role === 'driver') {
    const drv = db.prepare('SELECT * FROM drivers WHERE user_id = ?').get(user.id) as
      | { verification_status: string; availability_status: string }
      | undefined;
    if (!drv || drv.verification_status !== 'approved' || drv.availability_status !== 'online') {
      res.status(403).json({ error: 'You must be an approved and online driver to submit a counteroffer.' });
      return;
    }
  } else if (user.role !== 'passenger') {
    res.status(403).json({ error: 'Only passengers and drivers can negotiate fares.' });
    return;
  }

  const settings = getPricingSettings();
  if (
    typeof offeredAmount !== 'number' ||
    offeredAmount < settings.minimum_fare ||
    offeredAmount > settings.maximum_fare
  ) {
    res.status(400).json({
      error: `Offer amount must be between ₨${settings.minimum_fare} and ₨${settings.maximum_fare}.`,
    });
    return;
  }

  const roundedAmount = Math.round(offeredAmount);
  const offerId = crypto.randomUUID();

  db.transaction(() => {
    // Expire previous pending offer from the same sender
    db.prepare(
      "UPDATE fare_offers SET offer_status = 'expired' WHERE ride_id = ? AND sender_id = ? AND offer_status = 'pending'"
    ).run(req.params.id, user.id);

    db.prepare(
      'INSERT INTO fare_offers (id, ride_id, sender_id, sender_role, offered_amount, offer_status) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(offerId, req.params.id, user.id, user.role, roundedAmount, 'pending');
  })();

  const hydrated = getHydratedRide(req.params.id);

  if (user.role === 'driver') {
    createNotification(
      String(ride.passenger_id),
      'Driver Counteroffer Received',
      `${user.full_name} offered ₨${roundedAmount} for your ride.`,
      req.params.id
    );
    emitToUser(String(ride.passenger_id), 'offer:created', hydrated);
  } else {
    const nearby = findEligibleNearbyDrivers(
      Number(ride.pickup_latitude),
      Number(ride.pickup_longitude),
      settings.search_radius_km
    );
    emitToUsers(
      nearby.map((d) => String(d.user_id)),
      'offer:created',
      hydrated
    );
  }
  emitToUser(user.id, 'offer:created', hydrated);

  res.status(201).json({ ride: hydrated });
});

app.post('/api/rides/:id/offers/:offerId/respond', requireAuth, (req, res) => {
  const user = req.user!;
  const { action } = req.body ?? {};
  if (action !== 'accept' && action !== 'reject') {
    res.status(400).json({ error: 'Action must be "accept" or "reject".' });
    return;
  }

  try {
    const result = db.transaction(() => {
      const ride = db.prepare('SELECT * FROM rides WHERE id = ?').get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!ride) throw new Error('NOT_FOUND:Ride not found.');

      const offer = db
        .prepare('SELECT * FROM fare_offers WHERE id = ? AND ride_id = ?')
        .get(req.params.offerId, req.params.id) as
        | {
            id: string;
            sender_id: string;
            sender_role: 'passenger' | 'driver';
            offered_amount: number;
            offer_status: string;
          }
        | undefined;
      if (!offer) throw new Error('NOT_FOUND:Offer not found.');
      if (offer.offer_status !== 'pending') {
        throw new Error('CONFLICT:This fare offer is no longer pending.');
      }

      if (action === 'reject') {
        if (user.role === 'passenger' && ride.passenger_id !== user.id) {
          throw new Error('FORBIDDEN:Not your ride.');
        }
        db.prepare("UPDATE fare_offers SET offer_status = 'rejected' WHERE id = ?").run(offer.id);
        return { action: 'rejected', rideId: req.params.id, offer };
      }

      // ACCEPT path with strict duplicate-assignment guard
      if (
        ride.driver_id !== null ||
        (ride.ride_status !== 'searching_driver' && ride.ride_status !== 'requested')
      ) {
        throw new Error('CONFLICT:This ride has already been assigned or closed.');
      }

      let assignedDriverId: string;
      if (offer.sender_role === 'driver') {
        if (user.role !== 'passenger' || ride.passenger_id !== user.id) {
          throw new Error('FORBIDDEN:Only the booking passenger can accept a driver counteroffer.');
        }
        assignedDriverId = offer.sender_id;
      } else {
        // Passenger offer accepted by a driver
        if (user.role !== 'driver') {
          throw new Error('FORBIDDEN:Only an approved online driver can accept a passenger offer.');
        }
        assignedDriverId = user.id;
      }

      const driverCheck = db
        .prepare('SELECT verification_status, availability_status FROM drivers WHERE user_id = ?')
        .get(assignedDriverId) as
        | { verification_status: string; availability_status: string }
        | undefined;

      if (
        !driverCheck ||
        driverCheck.verification_status !== 'approved' ||
        driverCheck.availability_status !== 'online'
      ) {
        throw new Error('CONFLICT:The selected driver is no longer online or available.');
      }

      // Lock ride + driver atomically
      const updateRide = db
        .prepare(
          `UPDATE rides
           SET driver_id = ?, agreed_fare = ?, ride_status = 'driver_assigned'
           WHERE id = ? AND driver_id IS NULL AND ride_status IN ('searching_driver', 'requested')`
        )
        .run(assignedDriverId, offer.offered_amount, req.params.id);

      if (updateRide.changes === 0) {
        throw new Error('CONFLICT:Ride was just claimed by another driver.');
      }

      db.prepare("UPDATE drivers SET availability_status = 'busy' WHERE user_id = ?").run(
        assignedDriverId
      );
      db.prepare("UPDATE fare_offers SET offer_status = 'accepted' WHERE id = ?").run(offer.id);
      db.prepare(
        "UPDATE fare_offers SET offer_status = 'expired' WHERE ride_id = ? AND id != ? AND offer_status = 'pending'"
      ).run(req.params.id, offer.id);

      return { action: 'accepted', rideId: req.params.id, offer, assignedDriverId, passengerId: String(ride.passenger_id) };
    })();

    const hydrated = getHydratedRide(req.params.id);

    if (result.action === 'accepted' && result.assignedDriverId) {
      createNotification(
        result.passengerId,
        'Driver Assigned',
        `Fare agreed at ₨${result.offer.offered_amount}. Your motorcycle driver is assigned.`,
        req.params.id
      );
      createNotification(
        result.assignedDriverId,
        'Ride Confirmed',
        `Fare agreed at ₨${result.offer.offered_amount}. Proceed to pickup location.`,
        req.params.id
      );
      emitToUser(result.passengerId, 'ride:assigned', hydrated);
      emitToUser(result.assignedDriverId, 'ride:assigned', hydrated);
      emitToRole('driver', 'ride:closed', { rideId: req.params.id });
      emitToRole('admin', 'ride:updated', hydrated);
    } else {
      emitToUser(result.offer.sender_id, 'offer:updated', hydrated);
      emitToUser(user.id, 'offer:updated', hydrated);
    }

    res.json({ ride: hydrated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to respond to offer.';
    if (msg.startsWith('NOT_FOUND:')) res.status(404).json({ error: msg.slice(10) });
    else if (msg.startsWith('FORBIDDEN:')) res.status(403).json({ error: msg.slice(10) });
    else if (msg.startsWith('CONFLICT:')) res.status(409).json({ error: msg.slice(9) });
    else res.status(500).json({ error: msg });
  }
});

app.post('/api/rides/:id/accept-direct', requireAuth, requireRole('driver'), (req, res) => {
  const driverUser = req.user!;

  try {
    const result = db.transaction(() => {
      const ride = db.prepare('SELECT * FROM rides WHERE id = ?').get(req.params.id) as
        | Record<string, unknown>
        | undefined;
      if (!ride) throw new Error('NOT_FOUND:Ride not found.');
      if (ride.driver_id !== null || ride.ride_status !== 'searching_driver') {
        throw new Error('CONFLICT:This ride has already been assigned.');
      }

      const driverRow = db
        .prepare('SELECT verification_status, availability_status FROM drivers WHERE user_id = ?')
        .get(driverUser.id) as
        | { verification_status: string; availability_status: string }
        | undefined;
      if (!driverRow || driverRow.verification_status !== 'approved') {
        throw new Error('FORBIDDEN:Your driver account is not approved yet.');
      }
      if (driverRow.availability_status !== 'online') {
        throw new Error('CONFLICT:Go online first before accepting ride requests.');
      }

      const latestPassengerOffer = db
        .prepare(
          "SELECT * FROM fare_offers WHERE ride_id = ? AND sender_role = 'passenger' ORDER BY created_at DESC LIMIT 1"
        )
        .get(req.params.id) as { id: string; offered_amount: number } | undefined;

      const agreedFare = latestPassengerOffer
        ? latestPassengerOffer.offered_amount
        : Number(ride.ai_recommended_fare ?? ride.baseline_fare);

      const upd = db
        .prepare(
          `UPDATE rides
           SET driver_id = ?, agreed_fare = ?, ride_status = 'driver_assigned'
           WHERE id = ? AND driver_id IS NULL AND ride_status = 'searching_driver'`
        )
        .run(driverUser.id, agreedFare, req.params.id);

      if (upd.changes === 0) {
        throw new Error('CONFLICT:Ride was claimed by another driver.');
      }

      db.prepare("UPDATE drivers SET availability_status = 'busy' WHERE user_id = ?").run(
        driverUser.id
      );

      if (latestPassengerOffer) {
        db.prepare("UPDATE fare_offers SET offer_status = 'accepted' WHERE id = ?").run(
          latestPassengerOffer.id
        );
      }
      db.prepare(
        "UPDATE fare_offers SET offer_status = 'expired' WHERE ride_id = ? AND offer_status = 'pending'"
      ).run(req.params.id);

      return { passengerId: String(ride.passenger_id), agreedFare };
    })();

    const hydrated = getHydratedRide(req.params.id);
    createNotification(
      result.passengerId,
      'Driver Accepted Your Fare',
      `${driverUser.full_name} accepted ₨${result.agreedFare} and is preparing for pickup.`,
      req.params.id
    );
    emitToUser(result.passengerId, 'ride:assigned', hydrated);
    emitToUser(driverUser.id, 'ride:assigned', hydrated);
    emitToRole('driver', 'ride:closed', { rideId: req.params.id });
    emitToRole('admin', 'ride:updated', hydrated);

    res.json({ ride: hydrated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to accept ride.';
    if (msg.startsWith('NOT_FOUND:')) res.status(404).json({ error: msg.slice(10) });
    else if (msg.startsWith('FORBIDDEN:')) res.status(403).json({ error: msg.slice(10) });
    else if (msg.startsWith('CONFLICT:')) res.status(409).json({ error: msg.slice(9) });
    else res.status(500).json({ error: msg });
  }
});

app.post('/api/rides/:id/reject', requireAuth, requireRole('driver'), (req, res) => {
  const driverUser = req.user!;
  db.prepare(
    "UPDATE fare_offers SET offer_status = 'rejected' WHERE ride_id = ? AND sender_id = ? AND offer_status = 'pending'"
  ).run(req.params.id, driverUser.id);
  res.json({ ok: true });
});

app.patch('/api/rides/:id/status', requireAuth, (req, res) => {
  const user = req.user!;
  const { status, reason } = req.body ?? {};

  const ride = db.prepare('SELECT * FROM rides WHERE id = ?').get(req.params.id) as
    | (Record<string, unknown> & {
        ride_status: string;
        passenger_id: string;
        driver_id: string | null;
        agreed_fare: number | null;
      })
    | undefined;

  if (!ride) {
    res.status(404).json({ error: 'Ride not found.' });
    return;
  }

  const isPassenger = user.role === 'passenger' && ride.passenger_id === user.id;
  const isAssignedDriver = user.role === 'driver' && ride.driver_id === user.id;
  const isAdmin = user.role === 'admin';

  if (!isPassenger && !isAssignedDriver && !isAdmin) {
    res.status(403).json({ error: 'You are not authorized to update this ride.' });
    return;
  }

  const allowedTransitions: Record<string, string[]> = {
    requested: ['searching_driver', 'cancelled'],
    searching_driver: ['driver_assigned', 'cancelled'],
    driver_assigned: ['driver_arriving', 'cancelled'],
    driver_arriving: ['in_progress', 'cancelled'],
    in_progress: ['completed'],
    completed: [],
    cancelled: [],
  };

  const current = ride.ride_status;
  if (typeof status !== 'string' || !allowedTransitions[current]?.includes(status)) {
    res.status(400).json({
      error: `Invalid status transition from "${current}" to "${String(status)}".`,
    });
    return;
  }

  if (
    (status === 'driver_arriving' || status === 'in_progress' || status === 'completed') &&
    !isAssignedDriver &&
    !isAdmin
  ) {
    res.status(403).json({ error: 'Only the assigned driver can advance trip progress.' });
    return;
  }

  if (status === 'cancelled' && current === 'in_progress') {
    res.status(400).json({ error: 'Cannot cancel a ride that is already in progress.' });
    return;
  }

  db.transaction(() => {
    if (status === 'completed') {
      db.prepare(
        "UPDATE rides SET ride_status = 'completed', completed_at = datetime('now') WHERE id = ?"
      ).run(req.params.id);

      if (ride.driver_id) {
        db.prepare("UPDATE drivers SET availability_status = 'online' WHERE user_id = ?").run(
          ride.driver_id
        );
      }

      const existingPayment = db
        .prepare('SELECT id FROM payments WHERE ride_id = ?')
        .get(req.params.id);
      if (!existingPayment) {
        db.prepare(
          "INSERT INTO payments (id, ride_id, passenger_id, amount, payment_method, payment_status, transaction_reference) VALUES (?, ?, ?, ?, ?, 'pending', ?)"
        ).run(
          crypto.randomUUID(),
          req.params.id,
          ride.passenger_id,
          ride.agreed_fare ?? Number(ride.baseline_fare),
          String(ride.payment_method ?? 'cash'),
          `PEND-${req.params.id.slice(0, 8).toUpperCase()}`
        );
      }
    } else if (status === 'cancelled') {
      db.prepare(
        "UPDATE rides SET ride_status = 'cancelled', cancellation_reason = ? WHERE id = ?"
      ).run(typeof reason === 'string' ? reason.trim().slice(0, 200) : 'Cancelled by user', req.params.id);

      db.prepare(
        "UPDATE fare_offers SET offer_status = 'expired' WHERE ride_id = ? AND offer_status = 'pending'"
      ).run(req.params.id);

      if (ride.driver_id) {
        db.prepare("UPDATE drivers SET availability_status = 'online' WHERE user_id = ?").run(
          ride.driver_id
        );
      }
    } else {
      db.prepare('UPDATE rides SET ride_status = ? WHERE id = ?').run(status, req.params.id);
    }
  })();

  const hydrated = getHydratedRide(req.params.id);

  const labelMap: Record<string, string> = {
    driver_arriving: 'Driver Arriving',
    in_progress: 'Ride Started',
    completed: 'Ride Completed',
    cancelled: 'Ride Cancelled',
  };
  const title = labelMap[status] ?? 'Ride Update';

  createNotification(ride.passenger_id, title, `Your ride status is now ${status.replace('_', ' ')}.`, req.params.id);
  if (ride.driver_id) {
    createNotification(ride.driver_id, title, `Ride status updated to ${status.replace('_', ' ')}.`, req.params.id);
    emitToUser(ride.driver_id, 'ride:status', hydrated);
  }
  emitToUser(ride.passenger_id, 'ride:status', hydrated);
  emitToRole('admin', 'ride:updated', hydrated);

  res.json({ ride: hydrated });
});

// Explicit Demo Mode Driver Simulator (only interacts with clearly labeled is_demo = 1 drivers)
app.post('/api/rides/:id/demo-simulate', requireAuth, requireRole('passenger'), (req, res) => {
  const passenger = req.user!;
  const { mode } = req.body ?? {};
  const ride = db.prepare('SELECT * FROM rides WHERE id = ? AND passenger_id = ?').get(
    req.params.id,
    passenger.id
  ) as Record<string, unknown> | undefined;

  if (!ride) {
    res.status(404).json({ error: 'Ride not found.' });
    return;
  }

  if (ride.ride_status !== 'searching_driver') {
    res.status(409).json({ error: 'Demo simulator only runs while searching for a driver.' });
    return;
  }

  const demoDrivers = db
    .prepare(
      `SELECT d.*, p.full_name FROM drivers d
       JOIN profiles p ON p.id = d.user_id
       WHERE p.is_demo = 1 AND d.verification_status = 'approved' AND d.availability_status = 'online'`
    )
    .all() as Array<{ user_id: string; full_name: string; current_latitude: number; current_longitude: number }>;

  if (demoDrivers.length === 0) {
    res.status(409).json({ error: 'No online Demo Drivers are currently free.' });
    return;
  }

  const chosenDriver = demoDrivers[0];
  const latestPassengerOffer = db
    .prepare(
      "SELECT * FROM fare_offers WHERE ride_id = ? AND sender_role = 'passenger' ORDER BY created_at DESC LIMIT 1"
    )
    .get(req.params.id) as { id: string; offered_amount: number } | undefined;

  const currentOffer = latestPassengerOffer?.offered_amount ?? Number(ride.ai_recommended_fare ?? ride.baseline_fare);

  if (mode === 'counteroffer') {
    const aiTarget = Number(ride.ai_recommended_fare ?? ride.baseline_fare);
    const counter = Math.round(Math.max(currentOffer + 25, aiTarget + 15) / 5) * 5;
    const offerId = crypto.randomUUID();
    db.prepare(
      "INSERT INTO fare_offers (id, ride_id, sender_id, sender_role, offered_amount, offer_status) VALUES (?, ?, ?, 'driver', ?, 'pending')"
    ).run(offerId, req.params.id, chosenDriver.user_id, counter);

    const hydrated = getHydratedRide(req.params.id);
    createNotification(
      passenger.id,
      'Demo Driver Counteroffer',
      `${chosenDriver.full_name} counteroffered ₨${counter}.`,
      req.params.id
    );
    emitToUser(passenger.id, 'offer:created', hydrated);
    res.json({ ride: hydrated, simulatedAction: 'counteroffer' });
    return;
  }

  // mode === 'accept'
  db.transaction(() => {
    db.prepare(
      "UPDATE rides SET driver_id = ?, agreed_fare = ?, ride_status = 'driver_assigned', is_demo_ride = 1 WHERE id = ? AND driver_id IS NULL"
    ).run(chosenDriver.user_id, currentOffer, req.params.id);
    db.prepare("UPDATE drivers SET availability_status = 'busy' WHERE user_id = ?").run(
      chosenDriver.user_id
    );
    if (latestPassengerOffer) {
      db.prepare("UPDATE fare_offers SET offer_status = 'accepted' WHERE id = ?").run(
        latestPassengerOffer.id
      );
    }
    db.prepare(
      "UPDATE fare_offers SET offer_status = 'expired' WHERE ride_id = ? AND offer_status = 'pending'"
    ).run(req.params.id);
  })();

  const hydrated = getHydratedRide(req.params.id);
  createNotification(
    passenger.id,
    'Demo Driver Assigned',
    `${chosenDriver.full_name} accepted ₨${currentOffer}.`,
    req.params.id
  );
  emitToUser(passenger.id, 'ride:assigned', hydrated);
  res.json({ ride: hydrated, simulatedAction: 'accepted' });
});

// ---------- PAYMENTS & RATINGS ----------

app.post('/api/rides/:id/pay', requireAuth, requireRole('passenger'), (req, res) => {
  const passenger = req.user!;
  const { paymentMethod } = req.body ?? {};
  const ride = db
    .prepare('SELECT * FROM rides WHERE id = ? AND passenger_id = ?')
    .get(req.params.id, passenger.id) as Record<string, unknown> | undefined;

  if (!ride) {
    res.status(404).json({ error: 'Ride not found.' });
    return;
  }
  if (ride.ride_status !== 'completed') {
    res.status(400).json({ error: 'Payment can only be recorded after the ride is completed.' });
    return;
  }

  const method =
    paymentMethod === 'jazzcash_sim' || paymentMethod === 'easypaisa_sim' || paymentMethod === 'card_sim'
      ? paymentMethod
      : 'cash';

  const amount = Number(ride.agreed_fare ?? ride.baseline_fare);
  const txRef = `${method.toUpperCase().slice(0, 4)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  db.transaction(() => {
    db.prepare(
      "UPDATE rides SET payment_method = ?, payment_status = 'paid' WHERE id = ?"
    ).run(method, req.params.id);

    const existing = db.prepare('SELECT id FROM payments WHERE ride_id = ?').get(req.params.id) as
      | { id: string }
      | undefined;

    if (existing) {
      db.prepare(
        "UPDATE payments SET amount = ?, payment_method = ?, payment_status = 'completed', transaction_reference = ? WHERE id = ?"
      ).run(amount, method, txRef, existing.id);
    } else {
      db.prepare(
        "INSERT INTO payments (id, ride_id, passenger_id, amount, payment_method, payment_status, transaction_reference) VALUES (?, ?, ?, ?, ?, 'completed', ?)"
      ).run(crypto.randomUUID(), req.params.id, passenger.id, amount, method, txRef);
    }
  })();

  const hydrated = getHydratedRide(req.params.id);
  if (ride.driver_id) {
    emitToUser(String(ride.driver_id), 'ride:updated', hydrated);
  }
  res.json({ ride: hydrated });
});

app.post('/api/rides/:id/rate', requireAuth, requireRole('passenger'), (req, res) => {
  const passenger = req.user!;
  const { rating, review } = req.body ?? {};
  const ride = db
    .prepare('SELECT * FROM rides WHERE id = ? AND passenger_id = ?')
    .get(req.params.id, passenger.id) as Record<string, unknown> | undefined;

  if (!ride) {
    res.status(404).json({ error: 'Ride not found.' });
    return;
  }
  if (ride.ride_status !== 'completed' || !ride.driver_id) {
    res.status(400).json({ error: 'Only completed rides with an assigned driver can be rated.' });
    return;
  }
  if (typeof rating !== 'number' || rating < 1 || rating > 5) {
    res.status(400).json({ error: 'Rating must be between 1 and 5 stars.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM ratings WHERE ride_id = ?').get(req.params.id);
  if (existing) {
    res.status(409).json({ error: 'You have already rated this ride.' });
    return;
  }

  db.prepare(
    'INSERT INTO ratings (id, ride_id, passenger_id, driver_id, rating, review) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    crypto.randomUUID(),
    req.params.id,
    passenger.id,
    String(ride.driver_id),
    Math.round(rating),
    typeof review === 'string' ? review.trim().slice(0, 500) : ''
  );

  const hydrated = getHydratedRide(req.params.id);
  res.status(201).json({ ride: hydrated });
});

// ---------- DRIVER ENDPOINTS ----------

app.get('/api/driver/profile', requireAuth, requireRole('driver'), (req, res) => {
  const driver = db.prepare('SELECT * FROM drivers WHERE user_id = ?').get(req.user!.id);
  res.json({ driver });
});

app.patch('/api/driver/profile', requireAuth, requireRole('driver'), (req, res) => {
  const { motorcycleModel, motorcycleRegistration, licenseNumber, cnicNumber } = req.body ?? {};
  const driver = db.prepare('SELECT * FROM drivers WHERE user_id = ?').get(req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!driver) {
    res.status(404).json({ error: 'Driver profile not found.' });
    return;
  }

  db.prepare(
    `UPDATE drivers
     SET motorcycle_model = ?, motorcycle_registration = ?, license_number = ?, cnic_number = ?
     WHERE user_id = ?`
  ).run(
    typeof motorcycleModel === 'string' && motorcycleModel.trim()
      ? motorcycleModel.trim()
      : driver.motorcycle_model,
    typeof motorcycleRegistration === 'string' && motorcycleRegistration.trim()
      ? motorcycleRegistration.trim().toUpperCase()
      : driver.motorcycle_registration,
    typeof licenseNumber === 'string' && licenseNumber.trim()
      ? licenseNumber.trim().toUpperCase()
      : driver.license_number,
    typeof cnicNumber === 'string' ? cnicNumber.trim() : driver.cnic_number,
    req.user!.id
  );

  const updated = db.prepare('SELECT * FROM drivers WHERE user_id = ?').get(req.user!.id);
  res.json({ driver: updated });
});

app.patch('/api/driver/availability', requireAuth, requireRole('driver'), (req, res) => {
  const { availabilityStatus, latitude, longitude } = req.body ?? {};
  const driver = db.prepare('SELECT * FROM drivers WHERE user_id = ?').get(req.user!.id) as
    | { verification_status: string; availability_status: string; current_latitude: number; current_longitude: number }
    | undefined;

  if (!driver) {
    res.status(404).json({ error: 'Driver profile not found.' });
    return;
  }

  if (availabilityStatus === 'online' && driver.verification_status !== 'approved') {
    res.status(403).json({
      error: 'Your driver verification is still pending admin approval before you can go online.',
    });
    return;
  }

  const nextStatus =
    availabilityStatus === 'online' || availabilityStatus === 'offline'
      ? availabilityStatus
      : driver.availability_status;

  const nextLat = typeof latitude === 'number' ? latitude : driver.current_latitude ?? 31.5204;
  const nextLng = typeof longitude === 'number' ? longitude : driver.current_longitude ?? 74.3587;

  db.prepare(
    "UPDATE drivers SET availability_status = ?, current_latitude = ?, current_longitude = ?, last_location_update = datetime('now') WHERE user_id = ?"
  ).run(nextStatus, nextLat, nextLng, req.user!.id);

  const updated = db.prepare('SELECT * FROM drivers WHERE user_id = ?').get(req.user!.id);
  res.json({ driver: updated });
});

app.post('/api/driver/location', requireAuth, requireRole('driver'), (req, res) => {
  const { latitude, longitude } = req.body ?? {};
  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    res.status(400).json({ error: 'Valid latitude and longitude are required.' });
    return;
  }

  db.prepare(
    "UPDATE drivers SET current_latitude = ?, current_longitude = ?, last_location_update = datetime('now') WHERE user_id = ?"
  ).run(latitude, longitude, req.user!.id);

  // Broadcast live location to any passenger with an active ride assigned to this driver
  const activeRide = db
    .prepare(
      "SELECT id, passenger_id FROM rides WHERE driver_id = ? AND ride_status IN ('driver_assigned', 'driver_arriving', 'in_progress') LIMIT 1"
    )
    .get(req.user!.id) as { id: string; passenger_id: string } | undefined;

  if (activeRide) {
    emitToUser(activeRide.passenger_id, 'driver:location', {
      rideId: activeRide.id,
      driverId: req.user!.id,
      latitude,
      longitude,
      updatedAt: new Date().toISOString(),
    });
  }

  res.json({ ok: true, latitude, longitude });
});

app.get('/api/driver/earnings', requireAuth, requireRole('driver'), (req, res) => {
  const stats = db
    .prepare(
      `SELECT COUNT(*) as completed_rides,
              COALESCE(SUM(COALESCE(agreed_fare, baseline_fare)), 0) as total_earnings,
              COALESCE(SUM(distance_km), 0) as total_distance_km
       FROM rides
       WHERE driver_id = ? AND ride_status = 'completed'`
    )
    .get(req.user!.id) as { completed_rides: number; total_earnings: number; total_distance_km: number };

  const ratingStats = db
    .prepare(
      'SELECT COUNT(*) as rating_count, AVG(rating) as avg_rating FROM ratings WHERE driver_id = ?'
    )
    .get(req.user!.id) as { rating_count: number; avg_rating: number | null };

  const reviews = db
    .prepare(
      `SELECT r.*, p.full_name as passenger_name
       FROM ratings r
       JOIN profiles p ON p.id = r.passenger_id
       WHERE r.driver_id = ?
       ORDER BY r.created_at DESC`
    )
    .all(req.user!.id);

  res.json({
    completedRides: stats.completed_rides,
    totalEarnings: stats.total_earnings,
    totalDistanceKm: Math.round(stats.total_distance_km * 10) / 10,
    ratingCount: ratingStats.rating_count,
    avgRating: ratingStats.avg_rating ? Math.round(ratingStats.avg_rating * 10) / 10 : null,
    reviews,
  });
});

// ---------- NOTIFICATIONS ----------

app.get('/api/notifications', requireAuth, (req, res) => {
  const notifications = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(req.user!.id);
  res.json({ notifications });
});

app.post('/api/notifications/read-all', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

// ---------- ADMIN ROUTES ----------

app.get('/api/admin/overview', requireAuth, requireRole('admin'), (_req, res) => {
  const totalPassengers = (
    db.prepare("SELECT COUNT(*) as cnt FROM profiles WHERE role = 'passenger'").get() as { cnt: number }
  ).cnt;
  const totalDrivers = (
    db.prepare("SELECT COUNT(*) as cnt FROM profiles WHERE role = 'driver'").get() as { cnt: number }
  ).cnt;
  const pendingVerifications = (
    db.prepare("SELECT COUNT(*) as cnt FROM drivers WHERE verification_status = 'pending'").get() as {
      cnt: number;
    }
  ).cnt;
  const approvedDrivers = (
    db.prepare("SELECT COUNT(*) as cnt FROM drivers WHERE verification_status = 'approved'").get() as {
      cnt: number;
    }
  ).cnt;
  const rejectedDrivers = (
    db.prepare("SELECT COUNT(*) as cnt FROM drivers WHERE verification_status = 'rejected'").get() as {
      cnt: number;
    }
  ).cnt;

  const rideCounts = db
    .prepare(
      `SELECT
        COUNT(*) as total_rides,
        SUM(CASE WHEN ride_status IN ('requested','searching_driver','driver_assigned','driver_arriving','in_progress') THEN 1 ELSE 0 END) as active_rides,
        SUM(CASE WHEN ride_status = 'completed' THEN 1 ELSE 0 END) as completed_rides,
        SUM(CASE WHEN ride_status = 'cancelled' THEN 1 ELSE 0 END) as cancelled_rides,
        COALESCE(SUM(CASE WHEN ride_status = 'completed' THEN COALESCE(agreed_fare, baseline_fare) ELSE 0 END), 0) as total_revenue
       FROM rides`
    )
    .get();

  const recentRides = db
    .prepare(
      `SELECT r.*, p.full_name as passenger_name, dp.full_name as driver_name
       FROM rides r
       JOIN profiles p ON p.id = r.passenger_id
       LEFT JOIN profiles dp ON dp.id = r.driver_id
       ORDER BY r.created_at DESC LIMIT 20`
    )
    .all();

  const recentFeedback = db
    .prepare(
      `SELECT rt.*, p.full_name as passenger_name, dp.full_name as driver_name
       FROM ratings rt
       JOIN profiles p ON p.id = rt.passenger_id
       JOIN profiles dp ON dp.id = rt.driver_id
       ORDER BY rt.created_at DESC LIMIT 15`
    )
    .all();

  const contactMessages = db
    .prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 20')
    .all();

  res.json({
    metrics: {
      totalPassengers,
      totalDrivers,
      pendingVerifications,
      approvedDrivers,
      rejectedDrivers,
      ...(rideCounts as Record<string, number>),
    },
    recentRides,
    recentFeedback,
    contactMessages,
    pricing: getPricingSettings(),
  });
});

app.get('/api/admin/users', requireAuth, requireRole('admin'), (_req, res) => {
  const users = db
    .prepare(
      `SELECT id, full_name, email, phone, role, is_demo, is_suspended, created_at
       FROM profiles
       WHERE role = 'passenger'
       ORDER BY created_at DESC`
    )
    .all();
  res.json({ users });
});

app.patch('/api/admin/users/:id/suspend', requireAuth, requireRole('admin'), (req, res) => {
  const { suspended } = req.body ?? {};
  db.prepare("UPDATE profiles SET is_suspended = ? WHERE id = ? AND role != 'admin'").run(
    suspended ? 1 : 0,
    req.params.id
  );
  const updated = db
    .prepare('SELECT id, full_name, email, phone, role, is_demo, is_suspended, created_at FROM profiles WHERE id = ?')
    .get(req.params.id);
  res.json({ user: updated });
});

app.get('/api/admin/drivers', requireAuth, requireRole('admin'), (_req, res) => {
  const drivers = db
    .prepare(
      `SELECT d.*, p.full_name, p.email, p.phone, p.is_demo, p.is_suspended, p.created_at,
              (SELECT ROUND(AVG(rating), 1) FROM ratings WHERE driver_id = d.user_id) as avg_rating,
              (SELECT COUNT(*) FROM rides WHERE driver_id = d.user_id AND ride_status = 'completed') as completed_rides
       FROM drivers d
       JOIN profiles p ON p.id = d.user_id
       ORDER BY CASE WHEN d.verification_status = 'pending' THEN 0 ELSE 1 END, p.created_at DESC`
    )
    .all();
  res.json({ drivers });
});

app.patch('/api/admin/drivers/:id/verify', requireAuth, requireRole('admin'), (req, res) => {
  const { status } = req.body ?? {};
  if (status !== 'approved' && status !== 'rejected' && status !== 'pending') {
    res.status(400).json({ error: 'Status must be approved, rejected, or pending.' });
    return;
  }

  const drv = db.prepare('SELECT * FROM drivers WHERE id = ?').get(req.params.id) as
    | { id: string; user_id: string }
    | undefined;
  if (!drv) {
    res.status(404).json({ error: 'Driver record not found.' });
    return;
  }

  db.prepare(
    `UPDATE drivers
     SET verification_status = ?,
         availability_status = CASE WHEN ? != 'approved' THEN 'offline' ELSE availability_status END
     WHERE id = ?`
  ).run(status, status, req.params.id);

  createNotification(
    drv.user_id,
    `Driver Verification ${status === 'approved' ? 'Approved' : 'Updated'}`,
    status === 'approved'
      ? 'Your motorcycle documents have been approved. You can now go online and accept rides.'
      : `Your verification status was updated to ${status}.`
  );

  const updated = db
    .prepare(
      `SELECT d.*, p.full_name, p.email, p.phone, p.is_demo, p.is_suspended
       FROM drivers d JOIN profiles p ON p.id = d.user_id WHERE d.id = ?`
    )
    .get(req.params.id);
  res.json({ driver: updated });
});

app.get('/api/admin/rides', requireAuth, requireRole('admin'), (_req, res) => {
  const rides = db
    .prepare(
      `SELECT r.*, p.full_name as passenger_name, dp.full_name as driver_name
       FROM rides r
       JOIN profiles p ON p.id = r.passenger_id
       LEFT JOIN profiles dp ON dp.id = r.driver_id
       ORDER BY r.created_at DESC`
    )
    .all();
  res.json({ rides });
});

app.patch('/api/admin/pricing', requireAuth, requireRole('admin'), (req, res) => {
  const {
    base_fare,
    per_km_rate,
    per_minute_rate,
    minimum_fare,
    maximum_fare,
    search_radius_km,
    gemini_model,
  } = req.body ?? {};

  const current = getPricingSettings();
  const next = {
    base_fare: typeof base_fare === 'number' && base_fare >= 0 ? Math.round(base_fare) : current.base_fare,
    per_km_rate: typeof per_km_rate === 'number' && per_km_rate >= 1 ? Math.round(per_km_rate) : current.per_km_rate,
    per_minute_rate: typeof per_minute_rate === 'number' && per_minute_rate >= 0 ? Math.round(per_minute_rate) : current.per_minute_rate,
    minimum_fare: typeof minimum_fare === 'number' && minimum_fare >= 10 ? Math.round(minimum_fare) : current.minimum_fare,
    maximum_fare: typeof maximum_fare === 'number' && maximum_fare >= 100 ? Math.round(maximum_fare) : current.maximum_fare,
    search_radius_km: typeof search_radius_km === 'number' && search_radius_km >= 1 ? search_radius_km : current.search_radius_km,
    gemini_model: typeof gemini_model === 'string' && gemini_model.trim() ? gemini_model.trim() : current.gemini_model,
  };

  db.prepare(
    `UPDATE pricing_settings
     SET base_fare = ?, per_km_rate = ?, per_minute_rate = ?, minimum_fare = ?, maximum_fare = ?, search_radius_km = ?, gemini_model = ?, updated_at = datetime('now')
     WHERE id = 1`
  ).run(
    next.base_fare,
    next.per_km_rate,
    next.per_minute_rate,
    next.minimum_fare,
    next.maximum_fare,
    next.search_radius_km,
    next.gemini_model
  );

  res.json({ pricing: getPricingSettings() });
});

// ---------- SERVER STARTUP (VITE IN DEV, DIST IN PROD) ----------

async function startServer() {
  const server = http.createServer(app);
  setupWebSocketServer(server);

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Ride AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
