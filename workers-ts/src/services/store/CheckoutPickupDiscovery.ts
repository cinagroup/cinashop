import { formatPickupRange } from "@/services/system/PublicLocationStoreService";
import { ValidateException } from "@/utils/errors";

export interface CheckoutPickupCoordinates { latitude: number; longitude: number }

function coordinateKey(key: string): boolean {
  const lower = key.toLowerCase();
  return lower === "latitude" || lower === "longitude" || lower.startsWith("latitude[") || lower.startsWith("longitude[");
}
const DECIMAL = /^[+-]?\d{1,3}(?:\.\d+)?$/u;
const EARTH_RADIUS_METRES = 6_367_000; // Same radius as the legacy public-store reader.
const MAX_COORDINATE_LENGTH = 25; // Persisted system_store coordinate capacity.

export function hasCheckoutPickupCoordinateQuery(query: URLSearchParams): boolean {
  return [...query.keys()].some(key => coordinateKey(key));
}

function decimalCoordinate(value: string, maximum: number): number | null {
  if (value.length > MAX_COORDINATE_LENGTH || value !== value.trim() || !DECIMAL.test(value)) return null;
  // Check the decimal's true range before Number rounding: an arbitrarily
  // small nonzero tail beyond ±90 or ±180 is not a valid coordinate.
  const [whole, fraction = ""] = value.replace(/^[+-]/u, "").split(".");
  const degrees = Number(whole);
  if (degrees > maximum || (degrees === maximum && /[1-9]/u.test(fraction))) return null;
  const coordinate = Number(value);
  return Number.isFinite(coordinate) ? coordinate : null;
}

/** Strict singular pair for checkout discovery, without changing PHP's looser
 * single-coordinate or page-based public-store routes. No coordinates means
 * the original flat checkout catalogue, even with unrelated legacy queries. */
export function parseCheckoutPickupCoordinates(query: URLSearchParams): CheckoutPickupCoordinates | null {
  if (!hasCheckoutPickupCoordinateQuery(query)) return null;
  const latitudes = query.getAll("latitude"), longitudes = query.getAll("longitude");
  if (latitudes.length !== 1 || longitudes.length !== 1
    || [...query.keys()].some(key => coordinateKey(key) && key !== "latitude" && key !== "longitude")) {
    throw new ValidateException("请提供唯一完整的经纬度");
  }
  const latitude = decimalCoordinate(latitudes[0]!, 90);
  const longitude = decimalCoordinate(longitudes[0]!, 180);
  if (latitude === null || longitude === null) throw new ValidateException("经纬度格式错误");
  return { latitude, longitude };
}

interface PickupCoordinateRow { id: number; latitude: string; longitude: string }
interface PickupDistance { distance: number; range: string }

function storedCoordinates(row: PickupCoordinateRow): CheckoutPickupCoordinates | null {
  // PostgreSQL fixed-width char columns and imported PHP strings may be padded.
  // Malformed, absent or out-of-range destinations remain manual choices.
  // Match database btrim's ASCII-space padding; do not accept control characters.
  const unpad = (value: string) => value.replace(/^ +| +$/gu, "");
  const latitude = decimalCoordinate(unpad(row.latitude), 90);
  const longitude = decimalCoordinate(unpad(row.longitude), 180);
  return latitude === null || longitude === null ? null : { latitude, longitude };
}

export function checkoutPickupDistance(origin: CheckoutPickupCoordinates, destination: CheckoutPickupCoordinates): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const lat1 = radians(origin.latitude), lat2 = radians(destination.latitude);
  const deltaLatitude = lat2 - lat1;
  const deltaLongitude = radians(destination.longitude - origin.longitude);
  const a = Math.sin(deltaLatitude / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLongitude / 2) ** 2;
  return Math.round(EARTH_RADIUS_METRES * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a)))));
}

/** Project only rows from the authoritative existing eligible checkout list.
 * Never filter away manually selectable shops, fetch a provider, mutate an
 * order, or expose the buyer's position in an output row. */
export function locationOrderedPickupStores<T extends PickupCoordinateRow>(
  admitted: readonly T[], origin: CheckoutPickupCoordinates,
): Array<T & Partial<PickupDistance>> {
  return admitted.map(row => {
    const destination = storedCoordinates(row);
    return { row, distance: destination ? checkoutPickupDistance(origin, destination) : null };
  }).sort((a, b) => {
    if (a.distance === b.distance) return a.row.id - b.row.id;
    if (a.distance === null) return 1;
    if (b.distance === null) return -1;
    return a.distance - b.distance;
  }).map(({ row, distance }) => distance === null
    ? row
    : { ...row, distance, range: formatPickupRange(distance) });
}
