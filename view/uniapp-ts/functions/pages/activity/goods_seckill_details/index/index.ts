import { legacySeckillH5LandingResponse } from '../../../../../../common/legacySeckillH5Landing';

export const onRequest = ({ request }: { request: Request }) =>
  legacySeckillH5LandingResponse(request, 'dedicated');
