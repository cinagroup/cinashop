import { legacyInviteLotteryResponse } from '../../../../../../../common/legacyInviteLottery';

export const onRequest = ({ request, next }: { request: Request; next: () => Promise<Response> | Response }) =>
  legacyInviteLotteryResponse(request) ?? next();
