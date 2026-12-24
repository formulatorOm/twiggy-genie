const EARTH_RADIUS_KM = 6371;
/** Average urban delivery speed (~15 km/h => 4 minutes per km). */
const MINUTES_PER_KM = 4;
const MIN_TRAVEL_MINUTES = 5;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle distance in kilometers between two lat/lng coordinates.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

export function estimateTravelMinutes(distanceKm: number): number {
  return Math.max(MIN_TRAVEL_MINUTES, Math.round(distanceKm * MINUTES_PER_KM));
}

/**
 * Required contract: Delivery ETA = prep_minutes + distance-based travel time.
 */
export function calculateEta(
  prepMinutes: number,
  restaurantCoords: { lat: number; lng: number },
  userCoords: { lat: number; lng: number }
): {
  distanceKm: number;
  travelMinutes: number;
  prepMinutes: number;
  etaMinutes: number;
} {
  const distanceKm = haversineDistanceKm(
    restaurantCoords.lat,
    restaurantCoords.lng,
    userCoords.lat,
    userCoords.lng
  );
  const travelMinutes = estimateTravelMinutes(distanceKm);
  const safePrep = Math.max(0, Math.round(prepMinutes));
  return {
    distanceKm,
    travelMinutes,
    prepMinutes: safePrep,
    etaMinutes: safePrep + travelMinutes,
  };
}
