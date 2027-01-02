export interface GeoCoordinates {
  lat: number;
  lng: number;
}

export interface RouteDistanceResult {
  distanceKm: number;
  durationMinutes: number | null;
  source: 'route' | 'direct';
}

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
  { names: ['matara', 'mathara', 'weligama', 'akuressa'], coords: { lat: 5.9549, lng: 80.555 } },
  { names: ['hambantota', 'tangalle', 'tissamaharama'], coords: { lat: 6.1429, lng: 81.1212 } },
  { names: ['embilipitiya'], coords: { lat: 6.3422, lng: 80.8481 } },
  { names: ['belihuloya', 'pambahinna'], coords: { lat: 6.7146, lng: 80.7872 } },
  { names: ['ratnapura', 'balangoda', 'pelmadulla', 'kahawatta', 'rakwana', 'eheliyagoda', 'sabaragamuwa'], coords: { lat: 6.7056, lng: 80.3847 } },
  { names: ['kegalle', 'mawanella', 'warakapola', 'rambukkana', 'ruwanwella', 'deraniyagoda'], coords: { lat: 7.2513, lng: 80.3464 } },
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

export function formatDrivingDuration(minutes?: number | null): string | null {
  if (minutes == null || !Number.isFinite(minutes) || minutes < 1) return null;
  const mins = Math.round(minutes);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

export function estimatePickupDistanceKm(
  pickupAddress: string | undefined | null,
  userLat: number,
  userLng: number
): number | null {
  const coords = findSriLankaCoordinates(pickupAddress);
  if (!coords) return null;
  return haversineDistanceKm(userLat, userLng, coords.lat, coords.lng);
}

/**
 * Fetches fastest road-driving route distances and travel durations from OSRM
 * for a batch of pickup addresses, falling back to Haversine only if unreachable.
 */
export async function getFastestDrivingDistances(
  userLat: number,
  userLng: number,
  pickupAddresses: Array<string | undefined | null>
): Promise<Array<RouteDistanceResult | null>> {
  const resolvedCoords = pickupAddresses.map((addr) => findSriLankaCoordinates(addr));
  const results: Array<RouteDistanceResult | null> = resolvedCoords.map((coords) =>
    coords
      ? {
          distanceKm: haversineDistanceKm(userLat, userLng, coords.lat, coords.lng),
          durationMinutes: null,
          source: 'direct',
        }
      : null
  );

  const uniqueCoords: GeoCoordinates[] = [];
  const keyToUniqueIdx = new Map<string, number>();
  const itemToUniqueIdx = resolvedCoords.map((coords) => {
    if (!coords) return null;
    const key = `${coords.lat.toFixed(5)},${coords.lng.toFixed(5)}`;
    let idx = keyToUniqueIdx.get(key);
    if (idx === undefined) {
      idx = uniqueCoords.length;
      uniqueCoords.push(coords);
      keyToUniqueIdx.set(key, idx);
    }
    return idx;
  });

  if (uniqueCoords.length === 0) return results;

  const uniqueResults = new Map<number, RouteDistanceResult>();
  const CHUNK_SIZE = 35;

  for (let start = 0; start < uniqueCoords.length; start += CHUNK_SIZE) {
    const chunk = uniqueCoords.slice(start, start + CHUNK_SIZE);
    const coordsPath = [
      `${userLng},${userLat}`,
      ...chunk.map((c) => `${c.lng},${c.lat}`),
    ].join(';');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const url = `https://router.project-osrm.org/table/v1/driving/${coordsPath}?sources=0&annotations=distance,duration`;
      const response = await fetch(url, {
        headers: { 'User-Agent': 'GreenHiveMobile/1.0' },
        signal: controller.signal,
      });
      if (!response.ok) continue;

      const json = (await response.json()) as {
        code?: string;
        distances?: Array<Array<number | null>>;
        durations?: Array<Array<number | null>>;
      };

      if (json.code !== 'Ok' || !Array.isArray(json.distances) || !Array.isArray(json.distances[0])) {
        continue;
      }

      const distRow = json.distances[0];
      const durRow = Array.isArray(json.durations) && Array.isArray(json.durations[0]) ? json.durations[0] : [];

      for (let i = 0; i < chunk.length; i++) {
        const meters = distRow[i + 1];
        const seconds = durRow[i + 1];
        if (typeof meters === 'number' && Number.isFinite(meters) && meters >= 0) {
          uniqueResults.set(start + i, {
            distanceKm: Math.round((meters / 1000) * 10) / 10,
            durationMinutes:
              typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0
                ? Math.max(1, Math.round(seconds / 60))
                : null,
            source: 'route',
          });
        }
      }
    } catch {
      // Fall back to direct distance when offline / timed out
    } finally {
      clearTimeout(timer);
    }
  }

  for (let i = 0; i < itemToUniqueIdx.length; i++) {
    const idx = itemToUniqueIdx[i];
    if (idx !== null) {
      const routed = uniqueResults.get(idx);
      if (routed) {
        results[i] = routed;
      }
    }
  }

  return results;
}
