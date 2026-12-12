import { user } from '@/models/schema';
import { ValidateException } from '@/utils/errors';

export const roleIdentity = {
  uid: user.uid, status: user.status, isDel: user.isDel, deleteTime: user.deleteTime,
  divisionType: user.divisionType, divisionId: user.divisionId, agentId: user.agentId, staffId: user.staffId,
};

export const roleFields = {
  ...roleIdentity, divisionStatus: user.divisionStatus, divisionPercent: user.divisionPercent,
  divisionEndTime: user.divisionEndTime, divisionName: user.divisionName,
};
type Identity = Pick<typeof user.$inferSelect, keyof typeof roleIdentity>;

// Imported roots and agents can carry a zero self-reference. An explicit
// reference to someone else can never serve as evidence of ownership.
export function validRoleIdentity(row: Identity) {
  if (row.uid <= 0 || row.status !== 1 || row.isDel !== 0 || row.deleteTime !== null) return false;
  if (row.divisionType === 0) return !row.divisionId && !row.agentId && !row.staffId;
  if (row.divisionType === 1) return (!row.divisionId || row.divisionId === row.uid) && !row.agentId && !row.staffId;
  if (row.divisionId <= 0 || row.divisionId === row.uid) return false;
  if (row.divisionType === 2) return (!row.agentId || row.agentId === row.uid) && !row.staffId;
  return row.divisionType === 3 && row.agentId > 0 && row.agentId !== row.uid && row.agentId !== row.divisionId
    && (!row.staffId || row.staffId === row.uid);
}

export function assertRoleDestination(target: Identity, divisionId: number) {
  const original = target.divisionType === 1 ? target.uid : target.divisionId;
  if (!validRoleIdentity(target) || divisionId <= 0 || (target.divisionType !== 0 && original !== divisionId)) {
    throw new ValidateException('原事业部归属不一致，不能跨事业部调整角色');
  }
}
