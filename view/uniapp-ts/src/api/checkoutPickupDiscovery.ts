import { API_BASE, getFormType } from '@/utils/request';
import type { PickupStore } from '@/types/order';

export interface PickupCoordinates { latitude: number; longitude: number }
export interface PickupRank { id: number; distance: number | null; range: string | null }
export type PickupAdmission = Pick<PickupStore, 'id' | 'latitude' | 'longitude'>;

const invalid = () => Error('附近门店结果无效，请刷新配送信息后重试');
const MAX_STORES = 5000, MAX_DISTANCE = Math.ceil(Math.PI * 6_367_000);
const DECIMAL = /^[+-]?\d{1,3}(?:\.\d+)?$/u;
const validId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
function numberCoordinate(value: unknown, maximum: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= maximum ? value : null;
}
export function deviceCoordinates(value: unknown): PickupCoordinates | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>, latitude = numberCoordinate(row.latitude, 90), longitude = numberCoordinate(row.longitude, 180);
  return latitude === null || longitude === null ? null : { latitude, longitude };
}
function storedCoordinate(value: unknown, maximum: number): number | null {
  if (typeof value !== 'string') return null;
  const decimal = value.replace(/^ +| +$/gu, '');
  // Only imported ASCII-space padding is allowed. JavaScript's $ anchor
  // also matches before a terminal newline; the trim check rejects it.
  if (!decimal || decimal.length > 25 || decimal !== decimal.trim() || !DECIMAL.test(decimal)) return null;
  const [whole, fraction = ''] = decimal.replace(/^[+-]/u, '').split('.');
  const degrees = Number(whole);
  if (degrees > maximum || degrees === maximum && /[1-9]/u.test(fraction)) return null;
  return numberCoordinate(Number(decimal), maximum);
}
/** Match the checkout reader's strict persisted-coordinate boundary; absent
 * coordinates are not zero and are never eligible for a destination map. */
export function pickupStoreCoordinates(store: PickupAdmission): PickupCoordinates | null {
  const latitude = storedCoordinate(store.latitude, 90), longitude = storedCoordinate(store.longitude, 180);
  return latitude === null || longitude === null ? null : { latitude, longitude };
}
/** The browser permission API returns WGS84. The PHP store contract used
 * GCJ-02 for mainland checkout discovery. Approximate the transform locally
 * instead of invoking Uni H5's optional remote IP/coordinate providers.
 * Outside the transform bounds the device pair is unchanged. */
export function browserPickupCoordinates(value: unknown): PickupCoordinates | null {
  const position = deviceCoordinates(value);
  if (!position) return null;
  const { latitude, longitude } = position;
  if (longitude < 72.004 || longitude > 137.8347 || latitude < 0.8293 || latitude > 55.8271) return position;
  const pi = Math.PI, x = longitude - 105, y = latitude - 35;
  const base = (20 * Math.sin(6 * x * pi) + 20 * Math.sin(2 * x * pi)) * 2 / 3;
  const dlat = -100 + 2*x + 3*y + .2*y*y + .1*x*y + .2*Math.sqrt(Math.abs(x)) + base
    + (20*Math.sin(y*pi) + 40*Math.sin(y/3*pi))*2/3 + (160*Math.sin(y/12*pi) + 320*Math.sin(y*pi/30))*2/3;
  const dlng = 300 + x + 2*y + .1*x*x + .1*x*y + .1*Math.sqrt(Math.abs(x)) + base
    + (20*Math.sin(x*pi) + 40*Math.sin(x/3*pi))*2/3 + (150*Math.sin(x/12*pi) + 300*Math.sin(x/30*pi))*2/3;
  const rad = latitude*pi/180, sin = Math.sin(rad), ellipsoid = .00669342162296594323;
  const magic = 1 - ellipsoid*sin*sin, root = Math.sqrt(magic), axis = 6378245;
  return deviceCoordinates({ latitude: latitude + dlat*180/((axis*(1-ellipsoid))/(magic*root)*pi),
    longitude: longitude + dlng*180/(axis/root*Math.cos(rad)*pi) });
}
export function pickupAdmission(stores: readonly PickupStore[]): PickupAdmission[] | null {
  if (!Array.isArray(stores) || !stores.length || stores.length > MAX_STORES) return null;
  const ids = new Set<number>(), result: PickupAdmission[] = [];
  for (const store of stores) {
    if (!store || !validId(store.id) || ids.has(store.id)) return null;
    ids.add(store.id);
    result.push({ id: store.id, latitude: store.latitude, longitude: store.longitude });
  }
  return result;
}
function formatRange(distance: number) {
  return distance < 1000 ? distance + 'm' : (Math.trunc(distance / 100) / 10).toFixed(1) + 'km';
}
export function decodeNearbyPickupStores(value: unknown, admitted: readonly PickupAdmission[]): PickupRank[] {
  if (!Array.isArray(value) || value.length !== admitted.length || admitted.length > MAX_STORES) throw invalid();
  const source = new Map(admitted.map(row => [row.id, row])), seen = new Set<number>(), ranked: PickupRank[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid();
    const row = raw as Record<string, unknown>, id = row.id;
    if (!validId(id) || seen.has(id)) throw invalid();
    const prior = source.get(id);
    // A changed catalogue requires an explicit authoritative reload. The
    // nearby result cannot add/remove options or overwrite persisted metadata.
    if (!prior || row.latitude !== prior.latitude || row.longitude !== prior.longitude) throw invalid();
    seen.add(id);
    const hasDistance = Object.prototype.hasOwnProperty.call(row, 'distance'), hasRange = Object.prototype.hasOwnProperty.call(row, 'range');
    const destination = pickupStoreCoordinates(prior);
    if (!destination) {
      if (hasDistance || hasRange) throw invalid();
      ranked.push({ id, distance: null, range: null });
    } else {
      const distance = row.distance;
      if (!hasDistance || !hasRange || typeof distance !== 'number' || !Number.isSafeInteger(distance) ||
        distance < 0 || distance > MAX_DISTANCE || row.range !== formatRange(distance)) throw invalid();
      ranked.push({ id, distance, range: row.range as string });
    }
  }
  const compare = (a: PickupRank, b: PickupRank) =>
    a.distance === b.distance ? a.id - b.id : a.distance === null ? 1 : b.distance === null ? -1 : a.distance - b.distance;
  if (ranked.some((row, index) => index > 0 && compare(ranked[index - 1], row) > 0)) throw invalid();
  return ranked;
}

/** Only the two coordinates are sent to the same-origin checkout reader.
 * No authorization header, persistent storage, provider or order/quote write. */
export function readNearbyPickupStores(origin: PickupCoordinates) {
  const checked = deviceCoordinates(origin);
  if (!checked) throw invalid();
  let done = false, task: UniApp.RequestTask | undefined;
  let finish: (value?: unknown, error?: Error) => void = () => undefined;
  const promise = new Promise<unknown>((resolve, reject) => {
    finish = (value, error) => { if (done) return; done = true; if (error) reject(error); else resolve(value); };
    task = uni.request({ url: API_BASE + '/api/store/list', method: 'GET',
      // A small coordinate must never be serialized as rejected exponent notation.
      data: { latitude: checked.latitude.toFixed(8), longitude: checked.longitude.toFixed(8) },
      header: { 'Form-type': getFormType(), 'Cache-Control': 'no-store' }, timeout: 10_000,
      success: response => {
        const body = response.data as { status?: unknown; data?: unknown } | null;
        if (response.statusCode < 200 || response.statusCode >= 300 || !body || body.status !== 200) finish(undefined, invalid());
        else finish(body.data);
      },
      fail: () => finish(undefined, Error('附近门店读取失败，仍可手动选择')),
    });
  });
  return { promise, cancel: () => { if (!done) { finish(undefined, invalid()); task?.abort(); } } };
}
