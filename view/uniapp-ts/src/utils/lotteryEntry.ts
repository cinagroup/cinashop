import { legacyInviteLotteryPath, resolveLegacyInviteLotteryRoute } from '../../../common/legacyInviteLottery';

type EntryHost = { location: { hash: string; pathname: string; search: string }; history: Pick<History, 'replaceState'> };

/** Resolve the matching historical hash link before Uni's H5 router starts. */
export function prepareLotteryEntry(host: EntryHost | undefined = typeof window === 'undefined' ? undefined : window) {
  if (!host || new URLSearchParams(host.location.search).get('work_oauth') === '1') return;
  const raw = host.location.hash.slice(1), split = raw.indexOf('?');
  if (split < 0 || raw.slice(0, split) !== legacyInviteLotteryPath) return;
  const target = resolveLegacyInviteLotteryRoute(raw.slice(split + 1));
  if (target) host.history.replaceState(null, '', host.location.pathname + host.location.search + '#' + target);
}
