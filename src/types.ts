export type UserRole = 'passenger' | 'driver' | 'admin';

export type RideStatus =
  | 'requested'
  | 'searching_driver'
  | 'driver_assigned'
  | 'driver_arriving'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  is_demo: number;
  is_suspended?: number;
  created_at?: string;
}

export interface DriverProfile {
  id: string;
  user_id: string;
  motorcycle_model: string;
  motorcycle_registration: string;
  license_number: string;
  cnic_number: string;
  verification_status: 'pending' | 'approved' | 'rejected';
  availability_status: 'offline' | 'online' | 'busy';
  current_latitude: number | null;
  current_longitude: number | null;
  last_location_update: string | null;
}

export interface FareOffer {
  id: string;
  ride_id: string;
  sender_id: string;
  sender_role: 'passenger' | 'driver';
  sender_name?: string;
  sender_is_demo?: number;
  motorcycle_model?: string;
  motorcycle_registration?: string;
  offered_amount: number;
  offer_status: 'pending' | 'accepted' | 'rejected' | 'expired';
  created_at: string;
}

export interface PaymentRecord {
  id: string;
  ride_id: string;
  passenger_id: string;
  amount: number;
  payment_method: 'cash' | 'jazzcash_sim' | 'easypaisa_sim' | 'card_sim';
  payment_status: 'pending' | 'completed' | 'failed';
  transaction_reference: string;
  created_at: string;
}

export interface RatingRecord {
  id: string;
  ride_id: string;
  passenger_id: string;
  driver_id: string;
  rating: number;
  review: string;
  created_at: string;
}

export interface RideRecord {
  id: string;
  passenger_id: string;
  driver_id: string | null;
  passenger_name?: string;
  passenger_phone?: string;
  driver_name?: string;
  driver_phone?: string;
  driver_is_demo?: number;
  driver_avg_rating?: number | null;
  motorcycle_model?: string;
  motorcycle_registration?: string;
  license_number?: string;
  driver_latitude?: number | null;
  driver_longitude?: number | null;
  pickup_address: string;
  destination_address: string;
  pickup_latitude: number;
  pickup_longitude: number;
  destination_latitude: number;
  destination_longitude: number;
  distance_km: number;
  estimated_duration_minutes: number;
  baseline_fare: number;
  ai_recommended_fare: number | null;
  ai_min_fare: number | null;
  ai_max_fare: number | null;
  ai_reasoning: string | null;
  ai_confidence: string | null;
  agreed_fare: number | null;
  payment_method: string;
  payment_status: 'unpaid' | 'pending' | 'paid';
  ride_status: RideStatus;
  cancellation_reason?: string | null;
  is_demo_ride?: number;
  created_at: string;
  completed_at?: string | null;
  offers?: FareOffer[];
  payment?: PaymentRecord | null;
  rating?: RatingRecord | null;
  passenger_rating?: number | null;
  distance_from_driver_km?: number;
  latest_passenger_offer?: number;
}

export interface FareRecommendation {
  baseline_fare: number;
  recommended_fare: number;
  minimum_suggested_fare: number;
  maximum_suggested_fare: number;
  currency: 'PKR';
  reasoning: string;
  factors_considered: string[];
  confidence: 'high' | 'medium' | 'low';
  ai_available: boolean;
  model_used: string | null;
  context_snapshot: {
    local_time_lahore: string;
    online_drivers_count: number;
    active_searching_rides: number;
    historical_sample_size: number;
    historical_avg_pkr_per_km: number | null;
  };
}

export interface PricingSettings {
  id: number;
  base_fare: number;
  per_km_rate: number;
  per_minute_rate: number;
  minimum_fare: number;
  maximum_fare: number;
  search_radius_km: number;
  gemini_model: string;
  updated_at: string;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  ride_id: string | null;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

export interface PlaceLocation {
  address: string;
  lat: number;
  lng: number;
}

export interface PublicConfig {
  mapsApiKey: string;
  mapsConfigured: boolean;
  geminiConfigured: boolean;
  adminExists: boolean;
  passcodeConfigured: boolean;
}

export const LAHORE_CENTER = { lat: 31.5204, lng: 74.3587 };

export const LAHORE_LANDMARKS: PlaceLocation[] = [
  { address: 'Liberty Market, Gulberg III, Lahore', lat: 31.5117, lng: 74.3422 },
  { address: 'Packages Mall, Walton Road, Lahore', lat: 31.4716, lng: 74.3547 },
  { address: 'Arfa Software Technology Park, Ferozepur Rd, Lahore', lat: 31.4757, lng: 74.3426 },
  { address: 'Emporium Mall, Johar Town, Lahore', lat: 31.4673, lng: 74.2662 },
  { address: 'DHA Phase 5 Commercial Market, Lahore', lat: 31.4631, lng: 74.4087 },
  { address: 'Fortress Stadium, Lahore Cantt', lat: 31.5313, lng: 74.3646 },
  { address: 'Model Town Link Road, Lahore', lat: 31.4828, lng: 74.3211 },
  { address: 'Data Darbar, Lower Mall, Lahore', lat: 31.5764, lng: 74.3052 },
];
