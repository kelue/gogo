export type AuthChannel = 'phone' | 'email';

export interface OtpRequestPayload {
  channel: AuthChannel;
  identifier: string;
}

export interface OtpRequestResponse {
  message: string;
  expires_in_seconds: number;
}

export interface OtpVerifyPayload {
  channel: AuthChannel;
  identifier: string;
  code: string;
}

export interface UserDto {
  id: string;
  phone: string | null;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  default_payment_method: string;
  card_display_label: string | null;
  rating_avg: number;
  created_at: string;
  updated_at: string;
}

export interface OtpVerifyResponse {
  token: string;
  user: UserDto;
  is_new_user: boolean;
}

export interface EmailLoginPayload {
  email: string;
  password: string;
}

export interface EmailLoginResponse {
  token: string;
  user: UserDto;
}

export interface CompleteProfilePayload {
  full_name: string;
  email?: string;
  password?: string;
}

export interface PatchMePayload {
  full_name?: string;
  email?: string;
  default_payment_method?: PaymentMethod;
  card_display_label?: string;
}

export type ReportCategory =
  | 'unsafe_driver_behaviour'
  | 'incorrect_fare'
  | 'vehicle_problems'
  | 'other';

export interface ReportRidePayload {
  category: ReportCategory;
  details?: string;
}

export interface RideReportDto {
  id: string;
  ride_id: string;
  reporter_user_id: string;
  category: ReportCategory;
  details: string | null;
  created_at: string;
}

export interface UpdateScheduledRidePayload {
  pickup_address?: string;
  pickup_lat?: number;
  pickup_lng?: number;
  destination_address?: string;
  destination_lat?: number;
  destination_lng?: number;
  ride_type?: RideType;
  scheduled_for?: string;
}

export type ShareInitiator = 'owner_invite' | 'corider_request';
export type ShareStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

export interface RideShareDto {
  id: string;
  ride_id: string;
  owner_user_id: string;
  corider_user_id: string;
  initiated_by: ShareInitiator;
  corider_pickup_address: string;
  corider_destination_address: string;
  status: ShareStatus;
  other_rider_first_name: string;
  other_rider_rating: number;
  created_at: string;
  updated_at: string;
}

export interface IncomingSharePreviewDto {
  share_id: string;
  ride_id: string;
  initiated_by: ShareInitiator;
  other_rider_first_name: string;
  other_rider_rating: number;
  pickup_address: string;
  destination_address: string;
  created_at: string;
}

export interface ListRideSharesResponse {
  shares: RideShareDto[];
}

export interface ListIncomingSharesResponse {
  shares: IncomingSharePreviewDto[];
}

export interface AcceptShareResponse {
  share: RideShareDto;
  ride: RideDto;
}

export type RideType = 'gogo_basic' | 'gogo_luxury' | 'gogo_share';

export type RideStatus =
  | 'scheduled'
  | 'searching'
  | 'driver_on_the_way'
  | 'arrived'
  | 'on_trip'
  | 'finished'
  | 'cancelled';

export type PaymentMethod = 'cash' | 'bank_transfer' | 'ussd' | 'card';

export interface Coords {
  lat: number;
  lng: number;
}

export interface DriverDto {
  id: string;
  full_name: string;
  vehicle_make_model: string;
  vehicle_color: string;
  plate_number: string;
  rating: number;
  current_lat: number | null;
  current_lng: number | null;
}

export interface RideDto {
  id: string;
  rider_id: string;
  driver_id: string | null;
  driver: DriverDto | null;
  ride_type: RideType;
  status: RideStatus;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  destination_address: string;
  destination_lat: number;
  destination_lng: number;
  scheduled_for: string | null;
  distance_km: number;
  base_fare_kobo: number;
  discount_kobo: number;
  final_fare_kobo: number;
  payment_status: string;
  rating: number | null;
  rating_comment: string | null;
  stage_updated_at: string;
  created_at: string;
  updated_at: string;
}

export interface CreateRidePayload {
  ride_type: RideType;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  destination_address: string;
  destination_lat: number;
  destination_lng: number;
  scheduled_for?: string | null;
}

export interface ListRidesResponse {
  rides: RideDto[];
}

export interface RateRidePayload {
  rating: number;
  comment?: string | null;
}

export interface PayRidePayload {
  method: PaymentMethod;
}

export interface PaymentDto {
  id: string;
  ride_id: string;
  payer_user_id: string;
  amount_kobo: number;
  method: string;
  status: string;
  reference: string;
  created_at: string;
}

export interface PayRideResponse {
  payment: PaymentDto;
  ride: RideDto;
}

export interface LocationDto {
  id: string;
  name: string;
  address: string;
  area: string;
  lat: number;
  lng: number;
}

export interface ListLocationsResponse {
  locations: LocationDto[];
}

export interface FareEstimatePayload {
  pickup_lat: number;
  pickup_lng: number;
  destination_lat: number;
  destination_lng: number;
}

export interface TierFareEstimate {
  ride_type: RideType;
  label: string;
  distance_km: number;
  base_fare_kobo: number;
  discount_kobo: number;
  final_fare_kobo: number;
  eta_minutes: number;
  seats: number;
}

export interface FareEstimateResponse {
  currency: string;
  distance_km: number;
  estimates: TierFareEstimate[];
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    active_ride_id?: string;
    [key: string]: unknown;
  };
}
