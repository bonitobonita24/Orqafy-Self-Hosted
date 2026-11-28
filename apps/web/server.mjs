// ORQ-69 T1 (D-41): custom Next.js server.
// Its only job is to stamp the TCP peer address into `x-orqafy-peer-ip` on EVERY
// request, overwriting any client-sent copy, so the login throttle can resolve
// the client IP from a source the client cannot forge (see
// src/server/login-throttle/client-ip.ts). Follows the Next 15 custom-server
// guide: next({ dev, hostname, port, httpServer }) + getRequestHandler().
// NOTE: incompatible with `output: 'standalone'` (not used here).
import { createServer } from 'node:http';
import next from 'next';

const PEER_HEADER = 'x-orqafy-peer-ip';
const dev = !process.argv.includes('--prod');
const port = Number.parseInt(process.env.PORT ?? '56483', 10);
// No default hostname: Next's own `dev`/`start` listen on all interfaces, keep that.
const hostname = process.env.HOSTNAME_BIND || undefined;

const server = createServer((req, res) => {
  // Overwrite unconditionally: a client-supplied copy must never survive.
  req.headers[PEER_HEADER] = req.socket.remoteAddress ?? '';
  handle(req, res).catch((err) => {
    console.error('request handler failed', err);
    if (!res.headersSent) res.statusCode = 500;
    res.end('Internal Server Error');
  });
});

const app = next({ dev, hostname, port, httpServer: server });
const handle = app.getRequestHandler();

await app.prepare();
server.listen(port, hostname, () => {
  console.log(`> Ready on port ${port} (${dev ? 'development' : 'production'}, custom server)`);
});
