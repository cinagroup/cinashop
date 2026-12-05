/** Exact current-to-dated route bridge for the standalone October UniApp
 * frontend parity harness only. Runtime registries and earlier historical
 * readers retain their own independent whole-input checks. */
import { createHash } from 'node:crypto';
import { projectRoutesToMembership } from './membershipAuditReaderSourceBinding';
import { projectMembershipHistoricalRoutes } from './membershipContractSourceContinuity';
import { projectInviteDashboardRules } from './inviteDashboardRouteBinding';
import { reviewedRouteTailSourceBinding } from './reviewedRouteTailSourceBinding';

type Rule = { target: string; coverage: string; queryAliases?: Readonly<Record<string, string>> };
const sha = (value: string) => createHash('sha256').update(value).digest('hex');

// The same exact two successor rule inverses already established by the
// reviewed route-tail proof. Do not infer aliases from route names or remove
// an unrelated current rule merely because it was absent in October.
const reviewedSuccessorAliasEdits = [
  {
    key: '/pages/users/user_invoice_order/index',
    current: { target: '/pages/user/invoiceOrder', coverage: 'partial_replacement', queryAliases: { order_id: 'orderId' } },
    dated: { target: '/pages/user/invoice', coverage: 'partial_replacement' },
  },
  {
    key: '/pages/goods/goods_comment_con/index',
    current: { target: '/pages/order/reply', coverage: 'partial_replacement' },
    dated: { target: '/pages/order/reply', coverage: 'candidate_covered' },
  },
] as const;

/** Full native current routes are required: the existing reviewed leaves
 * validate every exact current and predecessor set before reaching 153. */
export function projectStandaloneFrontendParityDatedRoutes(current: ReadonlySet<string>): Set<string> {
  return projectMembershipHistoricalRoutes(projectRoutesToMembership(current));
}

/** Likewise admit the full native alias ledger, then the exact already-reviewed
 * later alias edits; the standalone caller still uses its original older
 * MembershipRights reversal to reach the historical assertion boundary. */
export function projectStandaloneFrontendParityDatedRules(current: Readonly<Record<string, Rule>>): Record<string, Rule> {
  current = projectInviteDashboardRules(current);
  if (Object.keys(current).length !== 115 || sha(JSON.stringify(current)) !== 'b62ea5fe89558400689158345b2bf4b6c2ff7b3dd2e96f98d43c5d3465d74f0b')
    throw Error('Standalone frontend parity complete successor route alias inventory differs');
  const dated = structuredClone(current) as Record<string, Rule>;
  for (const edit of reviewedSuccessorAliasEdits) {
    if (JSON.stringify(dated[edit.key]) !== JSON.stringify(edit.current))
      throw Error('Standalone frontend parity exact successor route alias differs');
    dated[edit.key] = structuredClone(edit.dated);
  }
  if (sha(JSON.stringify(dated)) !== reviewedRouteTailSourceBinding.route_stages.at(-1)!.after_rules_sha256)
    throw Error('Standalone frontend parity complete dated route alias inventory differs');
  return dated;
}
