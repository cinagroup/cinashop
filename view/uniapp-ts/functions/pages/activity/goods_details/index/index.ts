import { legacySeckillH5LandingResponse } from '../../../../../../common/legacySeckillH5Landing';

export const onRequest = ({ request, next }: { request: Request; next: () => Promise<Response> | Response }) =>
  legacySeckillH5LandingResponse(request, 'generic') ?? next();
