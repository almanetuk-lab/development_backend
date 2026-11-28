/**
 * Shared geographic distance helpers.
 *
 * Proximity is communicated to clients via `distance_meters` only — never raw
 * latitude/longitude coordinates.
 */

const EARTH_RADIUS_KM = 6371.0;

const toValidCoord = (val, min, max) => {
  if (val === null || val === undefined || val === "") return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
};

/**
 * Computes great-circle distance in meters between two lat/lon pairs using the
 * Haversine formula. Returns `null` if either coordinate pair is missing or invalid.
 */
export function computeDistanceMeters(lat1, lon1, lat2, lon2) {
  const aLat = toValidCoord(lat1, -90, 90);
  const aLon = toValidCoord(lon1, -180, 180);
  const bLat = toValidCoord(lat2, -90, 90);
  const bLon = toValidCoord(lon2, -180, 180);

  if (aLat === null || aLon === null || bLat === null || bLon === null) {
    return null;
  }

  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLon = Math.sin(dLon / 2);

  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * sinHalfLon * sinHalfLon;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(EARTH_RADIUS_KM * 1000 * c);
}

