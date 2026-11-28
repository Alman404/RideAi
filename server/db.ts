import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'ride_ai.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('passenger', 'driver', 'admin')),
      profile_image TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      is_suspended INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS drivers (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
      motorcycle_model TEXT NOT NULL,
      motorcycle_registration TEXT NOT NULL,
      license_number TEXT NOT NULL,
      cnic_number TEXT NOT NULL DEFAULT '',
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected')),
      availability_status TEXT NOT NULL DEFAULT 'offline' CHECK (availability_status IN ('offline', 'online', 'busy')),
      current_latitude REAL,
      current_longitude REAL,
      last_location_update TEXT
    );

    CREATE TABLE IF NOT EXISTS rides (
      id TEXT PRIMARY KEY,
      passenger_id TEXT NOT NULL REFERENCES profiles(id),
      driver_id TEXT REFERENCES profiles(id),
      pickup_address TEXT NOT NULL,
      destination_address TEXT NOT NULL,
      pickup_latitude REAL NOT NULL,
      pickup_longitude REAL NOT NULL,
      destination_latitude REAL NOT NULL,
      destination_longitude REAL NOT NULL,
      distance_km REAL NOT NULL,
      estimated_duration_minutes REAL NOT NULL,
      baseline_fare INTEGER NOT NULL,
      ai_recommended_fare INTEGER,
      ai_min_fare INTEGER,
      ai_max_fare INTEGER,
      ai_reasoning TEXT,
      ai_confidence TEXT,
      agreed_fare INTEGER,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'pending', 'paid')),
      ride_status TEXT NOT NULL DEFAULT 'requested' CHECK (
        ride_status IN (
          'requested',
          'searching_driver',
          'driver_assigned',
          'driver_arriving',
          'in_progress',
          'completed',
          'cancelled'
        )
      ),
      cancellation_reason TEXT,
      is_demo_ride INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS fare_offers (
      id TEXT PRIMARY KEY,
      ride_id TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES profiles(id),
      sender_role TEXT NOT NULL CHECK (sender_role IN ('passenger', 'driver')),
      offered_amount INTEGER NOT NULL CHECK (offered_amount > 0),
      offer_status TEXT NOT NULL DEFAULT 'pending' CHECK (offer_status IN ('pending', 'accepted', 'rejected', 'expired')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      ride_id TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
      passenger_id TEXT NOT NULL REFERENCES profiles(id),
      amount INTEGER NOT NULL,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'jazzcash_sim', 'easypaisa_sim', 'card_sim')),
      payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'completed', 'failed')),
      transaction_reference TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ratings (
      id TEXT PRIMARY KEY,
      ride_id TEXT NOT NULL UNIQUE REFERENCES rides(id) ON DELETE CASCADE,
      passenger_id TEXT NOT NULL REFERENCES profiles(id),
      driver_id TEXT NOT NULL REFERENCES profiles(id),
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      review TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pricing_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      base_fare INTEGER NOT NULL DEFAULT 50,
      per_km_rate INTEGER NOT NULL DEFAULT 25,
      per_minute_rate INTEGER NOT NULL DEFAULT 2,
      minimum_fare INTEGER NOT NULL DEFAULT 80,
      maximum_fare INTEGER NOT NULL DEFAULT 5000,
      search_radius_km REAL NOT NULL DEFAULT 15,
      gemini_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      ride_id TEXT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_drivers_status ON drivers(verification_status, availability_status);
    CREATE INDEX IF NOT EXISTS idx_rides_passenger ON rides(passenger_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_rides_driver ON rides(driver_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_rides_status ON rides(ride_status);
    CREATE INDEX IF NOT EXISTS idx_offers_ride ON fare_offers(ride_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);
  `);

  seedInitialData();
}

function seedInitialData(): void {
  const existingPricing = db.prepare('SELECT id FROM pricing_settings WHERE id = 1').get();
  if (!existingPricing) {
    db.prepare(`
      INSERT INTO pricing_settings (id, base_fare, per_km_rate, per_minute_rate, minimum_fare, maximum_fare, search_radius_km, gemini_model)
      VALUES (1, 50, 25, 2, 80, 5000, 15, 'gemini-4-hydrogen')
    `).run();
  }

  const demoCount = (db.prepare('SELECT COUNT(*) as cnt FROM profiles WHERE is_demo = 1').get() as { cnt: number }).cnt;
  if (demoCount > 0) return;

  // Demo users use non-privileged demo-login flow; password_hash is salted random hash so credentials cannot be guessed externally
  const randomDemoSecret = () => hashPassword(crypto.randomBytes(24).toString('hex'));

  const demoPassengerId = 'demo-passenger-1';
  const demoPassenger2Id = 'demo-passenger-2';
  const demoDriver1UserId = 'demo-driver-1';
  const demoDriver2UserId = 'demo-driver-2';
  const demoDriver3UserId = 'demo-driver-3';
  const demoDriverPendingId = 'demo-driver-4';

  const insertProfile = db.prepare(`
    INSERT INTO profiles (id, full_name, email, phone, password_hash, role, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `);

  insertProfile.run(demoPassengerId, 'Ayesha Khan (Demo)', 'ayesha.demo@rideai.pk', '+92 300 4128901', randomDemoSecret(), 'passenger');
  insertProfile.run(demoPassenger2Id, 'Zainab Tariq (Demo)', 'zainab.demo@rideai.pk', '+92 321 9845120', randomDemoSecret(), 'passenger');
  insertProfile.run(demoDriver1UserId, 'Bilal Ahmed (Demo)', 'bilal.driver@rideai.pk', '+92 333 4512098', randomDemoSecret(), 'driver');
  insertProfile.run(demoDriver2UserId, 'Usman Raza (Demo)', 'usman.driver@rideai.pk', '+92 301 7782314', randomDemoSecret(), 'driver');
  insertProfile.run(demoDriver3UserId, 'Hamza Malik (Demo)', 'hamza.driver@rideai.pk', '+92 345 6621094', randomDemoSecret(), 'driver');
  insertProfile.run(demoDriverPendingId, 'Faisal Nawaz (Demo)', 'faisal.pending@rideai.pk', '+92 312 4401928', randomDemoSecret(), 'driver');

  const insertDriver = db.prepare(`
    INSERT INTO drivers (
      id, user_id, motorcycle_model, motorcycle_registration, license_number, cnic_number,
      verification_status, availability_status, current_latitude, current_longitude, last_location_update
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `);

  // Coordinates around Lahore: Gulberg III, DHA Phase 5, Johar Town, Model Town
  insertDriver.run('drv-1', demoDriver1UserId, 'Honda CD 70 (2024)', 'LEA-24-8812', 'LHR-MC-90214', '35202-4418920-1', 'approved', 'online', 31.5105, 74.3441);
  insertDriver.run('drv-2', demoDriver2UserId, 'Honda CG 125 (2023)', 'LEB-23-4190', 'LHR-MC-77412', '35201-8831024-5', 'approved', 'online', 31.4697, 74.4106);
  insertDriver.run('drv-3', demoDriver3UserId, 'Yamaha YBR 125G (2024)', 'LEC-24-1055', 'LHR-MC-61830', '35202-1920481-3', 'approved', 'online', 31.4690, 74.2728);
  insertDriver.run('drv-4', demoDriverPendingId, 'Suzuki GD 110S (2023)', 'LED-23-3391', 'LHR-MC-55102', '35202-7723104-9', 'pending', 'offline', 31.4820, 74.3160);

  // Sample historical demo rides in Lahore
  const insertRide = db.prepare(`
    INSERT INTO rides (
      id, passenger_id, driver_id, pickup_address, destination_address,
      pickup_latitude, pickup_longitude, destination_latitude, destination_longitude,
      distance_km, estimated_duration_minutes, baseline_fare, ai_recommended_fare,
      ai_min_fare, ai_max_fare, ai_reasoning, ai_confidence, agreed_fare,
      payment_method, payment_status, ride_status, is_demo_ride, created_at, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now', ?), datetime('now', ?))
  `);

  insertRide.run(
    'demo-ride-1',
    demoPassengerId,
    demoDriver1UserId,
    'Liberty Market, Gulberg III, Lahore',
    'Packages Mall, Walton Road, Lahore',
    31.5117, 74.3422, 31.4716, 74.3547,
    6.4, 16, 242, 250, 210, 290,
    'Calculated from 6.4 km distance and 16 min estimated Lahore arterial transit.',
    'high', 250, 'cash', 'paid', 'completed', '-2 days', '-2 days'
  );

  insertRide.run(
    'demo-ride-2',
    demoPassengerId,
    demoDriver2UserId,
    'Arfa Software Technology Park, Ferozepur Road, Lahore',
    'Emporium Mall, Johar Town, Lahore',
    31.4757, 74.3426, 31.4673, 74.2662,
    9.2, 22, 324, 340, 290, 380,
    'Based on 9.2 km cross-town route along Canal Bank / Khayaban-e-Jinnah.',
    'medium', 330, 'jazzcash_sim', 'paid', 'completed', '-1 days', '-1 days'
  );

  insertRide.run(
    'demo-ride-3',
    demoPassenger2Id,
    demoDriver3UserId,
    'Data Darbar, Lower Mall, Lahore',
    'Fortress Stadium, Lahore Cantt',
    31.5764, 74.3052, 31.5313, 74.3646,
    8.1, 21, 295, 310, 260, 350,
    'Accounts for denser inner-city traffic near Mall Road corridor.',
    'medium', 300, 'easypaisa_sim', 'paid', 'completed', '-5 hours', '-4 hours'
  );

  db.prepare(`
    INSERT INTO payments (id, ride_id, passenger_id, amount, payment_method, payment_status, transaction_reference)
    VALUES
      ('pay-demo-1', 'demo-ride-1', ?, 250, 'cash', 'completed', 'CASH-DEMO-8812'),
      ('pay-demo-2', 'demo-ride-2', ?, 330, 'jazzcash_sim', 'completed', 'JC-SIM-44019'),
      ('pay-demo-3', 'demo-ride-3', ?, 300, 'easypaisa_sim', 'completed', 'EP-SIM-77213')
  `).run(demoPassengerId, demoPassengerId, demoPassenger2Id);

  db.prepare(`
    INSERT INTO ratings (id, ride_id, passenger_id, driver_id, rating, review)
    VALUES
      ('rat-demo-1', 'demo-ride-1', ?, ?, 5, 'Helmet provided, smooth ride through Gulberg.'),
      ('rat-demo-2', 'demo-ride-2', ?, ?, 5, 'Punctual pickup at Arfa Tower and fair agreed price.')
  `).run(demoPassengerId, demoDriver1UserId, demoPassengerId, demoDriver2UserId);
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}
