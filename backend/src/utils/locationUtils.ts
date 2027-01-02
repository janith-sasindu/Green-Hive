import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db';

export interface GeoCoordinates {
  lat: number;
  lng: number;
}

/**
 * Coordinates for all 25 Sri Lankan districts and key agricultural/market hubs.
 * Used as a fast offline fallback when exact street-level geocoding is unavailable.
 */
const SRI_LANKA_PLACES: Array<{ names: string[]; coords: GeoCoordinates }> = [
  { names: ['colombo', 'pettah', 'fort', 'narahenpita', 'borella', 'maradana'], coords: { lat: 6.9271, lng: 79.8612 } },
  { names: ['dehiwala', 'mount lavinia', 'moratuwa', 'ratmalana'], coords: { lat: 6.8402, lng: 79.8712 } },
  { names: ['maharagama', 'kottawa', 'homagama', 'nugegoda'], coords: { lat: 6.848, lng: 79.9265 } },
  { names: ['gampaha', 'ja-ela', 'wattala', 'kadawatha', 'kelaniya'], coords: { lat: 7.0873, lng: 79.9924 } },
  { names: ['negombo', 'katunayake'], coords: { lat: 7.2008, lng: 79.8737 } },
  { names: ['kalutara', 'panadura', 'horana', 'beruwala'], coords: { lat: 6.5854, lng: 79.9607 } },
  { names: ['kandy', 'peradeniya', 'katugastota', 'gampola'], coords: { lat: 7.2906, lng: 80.6337 } },
  { names: ['matale', 'dambulla', 'sigiriya'], coords: { lat: 7.8742, lng: 80.6511 } },
  { names: ['nuwara eliya', 'nuwaraeliya', 'hatton', 'nanu oya'], coords: { lat: 6.9497, lng: 80.7891 } },
  { names: ['welimada', 'keppetipola'], coords: { lat: 6.9016, lng: 80.9125 } },
  { names: ['badulla', 'bandarawela', 'haputale'], coords: { lat: 6.9934, lng: 81.055 } },
  { names: ['monaragala', 'moneragala', 'wellawaya'], coords: { lat: 6.8728, lng: 81.3507 } },
  { names: ['mahiyanganaya'], coords: { lat: 7.3315, lng: 80.9998 } },
  { names: ['galle', 'hikkaduwa', 'ambalangoda'], coords: { lat: 6.0535, lng: 80.221 } },
  { names: ['matara', 'weligama', 'akuressa'], coords: { lat: 5.9549, lng: 80.555 } },
  { names: ['hambantota', 'tangalle', 'tissamaharama'], coords: { lat: 6.1429, lng: 81.1212 } },
  { names: ['embilipitiya'], coords: { lat: 6.3422, lng: 80.8481 } },
  { names: ['ratnapura', 'balangoda', 'pelmadulla'], coords: { lat: 6.7056, lng: 80.3847 } },
  { names: ['kegalle', 'mawanella', 'warakapola'], coords: { lat: 7.2513, lng: 80.3464 } },
  { names: ['kurunegala', 'kuliyapitiya', 'narammala'], coords: { lat: 7.4863, lng: 80.3647 } },
  { names: ['puttalam', 'chilaw', 'wennappuwa'], coords: { lat: 8.0408, lng: 79.8394 } },
  { names: ['anuradhapura', 'kekirawa', 'thambuttegama'], coords: { lat: 8.3114, lng: 80.4037 } },
  { names: ['polonnaruwa', 'hingurakgoda', 'kaduruwela'], coords: { lat: 7.9403, lng: 81.0188 } },
  { names: ['ampara', 'kalmunai', 'akkaraipattu'], coords: { lat: 7.2975, lng: 81.682 } },
  { names: ['batticaloa', 'kattankudy'], coords: { lat: 7.731, lng: 81.6747 } },
  { names: ['trincomalee', 'kinniya'], coords: { lat: 8.5874, lng: 81.2152 } },
  { names: ['jaffna', 'chavakachcheri', 'point pedro'], coords: { lat: 9.6615, lng: 80.0255 } },
  { names: ['kilinochchi'], coords: { lat: 9.3803, lng: 80.377 } },
  { names: ['mannar'], coords: { lat: 8.981, lng: 79.9044 } },
  { names: ['mullaitivu'], coords: { lat: 9.2671, lng: 80.8142 } },
  { names: ['vavuniya'], coords: { lat: 8.7542, lng: 80.4982 } },
];

export function findSriLankaCoordinates(address?: string | null): GeoCoordinates | null {
  if (!address || typeof address !== 'string') return null;
  const lower = address.trim().toLowerCase();
  if (!lower) return null;

  for (const place of SRI_LANKA_PLACES) {
    if (place.names.some((name) => lower.includes(name))) {
      return place.coords;
    }
  }
  return null;
}

/**
 * Resolves an address string to latitude/longitude via OpenStreetMap Nominatim (Sri Lanka bias)
 * with instant fallback to the built-in Sri Lankan city/district table.
 */
export async function geocodeAddress(address?: string | null): Promise<GeoCoordinates | null> {
  const cleaned = typeof address === 'string' ? address.trim() : '';
  if (!cleaned) return null;

  if (process.env.NODE_ENV !== 'test' && process.env.DISABLE_EXTERNAL_GEOCODE !== '1') {
    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
        cleaned
      )}&countrycodes=lk&format=json&limit=1`;
      const response = await fetch(url, {
        headers: { 'User-Agent': 'GreenHiveMarketplace/1.0' },
        signal: AbortSignal.timeout(2500),
      });
      if (response.ok) {
        const results = (await response.json()) as Array<{ lat?: string; lon?: string }>;
        if (Array.isArray(results) && results.length > 0) {
          const lat = Number(results[0].lat);
          const lng = Number(results[0].lon);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            return { lat, lng };
          }
        }
      }
    } catch {
      // Fall back to district/city coordinate table below.
    }
  }

  return findSriLankaCoordinates(cleaned);
}

/**
 * Computes great-circle distance in kilometers rounded to 1 decimal place.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(earthRadiusKm * c * 10) / 10;
}

let transportLocationColsEnsured = false;

/**
 * Lazily ensures coordinate columns exist on transport_jobs for radius search.
 */
export async function ensureTransportLocationColumns(
  executor: Pick<PoolConnection, 'query'> = pool
): Promise<void> {
  if (transportLocationColsEnsured) return;

  const [cols] = await executor.query<RowDataPacket[]>(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'transport_jobs'
       AND COLUMN_NAME IN ('pickup_lat', 'pickup_lng', 'drop_lat', 'drop_lng')`
  );
  const existing = new Set(cols.map((c) => String(c.COLUMN_NAME)));

  if (!existing.has('pickup_lat')) {
    await executor.query('ALTER TABLE transport_jobs ADD COLUMN pickup_lat DECIMAL(10,7) DEFAULT NULL');
  }
  if (!existing.has('pickup_lng')) {
    await executor.query('ALTER TABLE transport_jobs ADD COLUMN pickup_lng DECIMAL(10,7) DEFAULT NULL');
  }
  if (!existing.has('drop_lat')) {
    await executor.query('ALTER TABLE transport_jobs ADD COLUMN drop_lat DECIMAL(10,7) DEFAULT NULL');
  }
  if (!existing.has('drop_lng')) {
    await executor.query('ALTER TABLE transport_jobs ADD COLUMN drop_lng DECIMAL(10,7) DEFAULT NULL');
  }

  transportLocationColsEnsured = true;
}
