// Override the generic /api/admin rewrite only for the phone's upload ticket.
// This route never forwards the Pages site's cookies or an administrator JWT.
export async function onRequestPost({ request, env }: { request: Request; env: { WORKERS_API?: string } }) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const deny = () => new Response(null, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  if (request.method !== 'POST' || url.pathname !== '/adminapi/file/scan/upload' || url.search || url.hash ||
      origin !== url.origin || url.protocol !== 'https:' || !request.body ||
      ['cookie', 'authorization', 'authori-zation', 'content-encoding', 'x-http-method-override', 'x-method-override',
        'x-tenant-id', 'x-supplier-id', 'x-store-id', 'x-merchant-id'].some(key => request.headers.has(key))) return deny();
  const worker = new URL(env.WORKERS_API ?? 'https://cinashop-api.cinagroup.workers.dev');
  if (worker.protocol !== 'https:' || worker.username || worker.password || worker.origin === url.origin ||
      worker.pathname !== '/' || worker.search || worker.hash) return deny();
  const headers = new Headers({ Origin: origin });
  for (const name of ['Content-Type', 'X-Scan-Ticket', 'Sec-Fetch-Site']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  return fetch(worker.origin + url.pathname, { method: 'POST', body: request.body, headers, redirect: 'error' });
}
