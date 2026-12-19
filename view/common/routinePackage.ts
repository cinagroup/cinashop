export type RoutineSource = {live:0|1; bytes:number; sha256:string};
export type RoutineCatalog = {app_id:string; version:string; packages:RoutineSource[]};
export type RoutinePage = RoutineCatalog & {
  routine_name:string;
  routine_contact_type:0|1;
  store_user_avatar:0|1;
  routine_auth_type:(1|2)[];
  revision:string;
};
const invalid = ():never => {throw Error('小程序包信息无效');};
export function routineCatalog(value:unknown):RoutineCatalog {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const {app_id,version,packages} = value as RoutineCatalog;
  if (typeof app_id !== 'string' || !/^wx[a-z0-9]{16}$/u.test(app_id)
    || typeof version !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/u.test(version)
    || !Array.isArray(packages) || packages.length < 1 || packages.length > 2) return invalid();
  const seen = new Set<number>(), hashes = new Set<string>();
  return {app_id,version,packages:packages.map(entry => {
    if (!entry || typeof entry !== 'object' || Object.keys(entry).length !== 3) return invalid();
    const {live,sha256,bytes} = entry;
    if ((live !== 0 && live !== 1) || seen.has(live) || hashes.has(sha256)
      || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(sha256)
      || !Number.isSafeInteger(bytes) || bytes < 100 || bytes > 24 * 1024 * 1024) return invalid();
    seen.add(live); hashes.add(sha256);
    return {live,bytes,sha256};
  })};
}
export function routinePage(value:unknown):RoutinePage {
  const catalog = routineCatalog(value);
  const {routine_name,routine_contact_type,store_user_avatar,routine_auth_type,revision} = value as RoutinePage;
  if (typeof routine_name !== 'string' || !routine_name.trim() || routine_name.length > 128 || /[<>\p{C}]/u.test(routine_name)
    || ![0,1].includes(routine_contact_type) || ![0,1].includes(store_user_avatar)
    || !Array.isArray(routine_auth_type) || !routine_auth_type.length || routine_auth_type.length > 2
    || new Set(routine_auth_type).size !== routine_auth_type.length || routine_auth_type.some(v => v !== 1 && v !== 2)
    || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)) return invalid();
  return {...catalog,routine_name,routine_contact_type,store_user_avatar,routine_auth_type:[...routine_auth_type],revision};
}

export const routineFilename = (version:string,live:0|1) => `routine-${version}-${live ? 'live' : 'standard'}.zip`;
