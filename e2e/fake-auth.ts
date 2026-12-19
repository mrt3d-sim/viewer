import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

/**
 * Stands in for auth (platform/contracts/auth/openapi.yaml) and for the control endpoints of the api in the live e2e
 * build. Whom a browser is, its cookies say: `mrt3d_access=<login>` is valid, only `mrt3d_refresh=<login>` is expired.
 */
const PORT = Number(process.argv[2]);
const ORIGIN = process.argv[3]!;
const ISSUER = `http://localhost:${PORT}`;

const PEOPLE: Record<string, { display_name: string; permissions: string[]; admin_url: string | null }> = {
  operator: { display_name: 'Operator One', permissions: ['sim.control'], admin_url: null },
  owner: { display_name: 'Raden Ajeng Kartini Djojo Adhiningrat Sosroningrat', permissions: ['content.view', 'sim.control'], admin_url: `${ISSUER}/admin` },
  viewer: { display_name: 'Viewer One', permissions: ['content.view'], admin_url: `${ISSUER}/admin` },
};

const cookie = (req: IncomingMessage, name: string) => new RegExp(`(?:^|; )mrt3d_${name}=([^;]+)`).exec(req.headers.cookie ?? '')?.[1];
const person = (req: IncomingMessage) => PEOPLE[cookie(req, 'access') ?? ''];
const set = (access: string, refresh: string) => [
  `mrt3d_access=${access}; Path=/; HttpOnly; SameSite=Lax${access ? '' : '; Max-Age=0'}`,
  `mrt3d_refresh=${refresh}; Path=/v1/session; HttpOnly; SameSite=Lax${refresh ? '' : '; Max-Age=0'}`,
];

function json(res: ServerResponse, status: number, body?: object): void {
  res.writeHead(status, { 'content-type': 'application/json' }).end(body && JSON.stringify(body));
}
const refuse = (res: ServerResponse, status: number, reason: string) => json(res, status, { reason, message: reason });

createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url!, ISSUER);
  const at = `${req.method} ${pathname}`;
  if (req.headers.origin === ORIGIN) {
    res.setHeader('access-control-allow-origin', ORIGIN);
    res.setHeader('access-control-allow-credentials', 'true');
    res.setHeader('vary', 'Origin');
  }
  if (at === 'GET /healthz') return json(res, 200, { status: 'ok' });
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type' }).end();
    return;
  }
  if (at === 'GET /v1/session') {
    const who = person(req);
    if (who) {
      const login = cookie(req, 'access')!;
      return json(res, 200, { state: 'signed_in', user: { id: '019bd3a1-6f0e-7c3a-9d2b-5a1c0e7f4b22', login, ...who, expires_at: new Date(Date.now() + 600_000).toISOString() } });
    }
    return json(res, 200, { state: cookie(req, 'refresh') ? 'expired' : 'signed_out', user: null });
  }
  if (at === 'GET /sign-in') {
    res.writeHead(303, { location: searchParams.get('return_to')!, 'set-cookie': set('operator', 'operator') }).end();
    return;
  }
  if (req.method !== 'GET' && req.headers.origin !== ORIGIN) return refuse(res, 403, 'origin');
  if (at === 'POST /v1/session/refresh') {
    const login = cookie(req, 'refresh') ?? '';
    res.setHeader('set-cookie', PEOPLE[login] ? set(login, login) : set('', ''));
    return PEOPLE[login] ? json(res, 204) : refuse(res, 401, 'session_ended');
  }
  if (at === 'POST /v1/session/sign-out') {
    let form = '';
    for await (const chunk of req) form += String(chunk);
    const back = new URL(new URLSearchParams(form).get('return_to')!);
    if (back.origin !== ORIGIN) return refuse(res, 403, 'origin');
    res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': set('', '') }).end(`<a href="${back.href}">back</a>`);
    return;
  }
  if (pathname.startsWith('/api/v1/control/')) {
    const who = person(req);
    if (!who) return refuse(res, 401, 'unauthenticated');
    if (!who.permissions.includes('sim.control')) return refuse(res, 403, 'permission_denied');
    return json(res, 200, { status: 'ack', command: 'return_to_realtime', correlation_id: '3f6b2a1c-8d4e-4f0a-9b7c-1e2d3c4b5a60' });
  }
  return refuse(res, 404, 'not_found');
}).listen(PORT, 'localhost');
