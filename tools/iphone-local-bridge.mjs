import { timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { request as requestHttp } from 'node:http';
import { createServer } from 'node:https';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const firebasePaths = new Set([
  '/identitytoolkit.googleapis.com/v1/accounts:signUp',
  '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword',
  '/identitytoolkit.googleapis.com/v1/accounts:update',
  '/identitytoolkit.googleapis.com/v1/accounts:resetPassword',
  '/securetoken.googleapis.com/v1/token',
]);
const requestHeaders = [
  'accept', 'authorization', 'content-length', 'content-type', 'idempotency-key',
  'if-match', 'if-none-match', 'if-range', 'range', 'x-app-session',
];
const responseHeaders = [
  'accept-ranges', 'cache-control', 'content-length', 'content-range',
  'content-type', 'etag', 'retry-after', 'x-media-version', 'x-request-id',
];

const select = (source, names) => Object.fromEntries(names.flatMap(name =>
  source[name] === undefined ? [] : [[name, source[name]]],
));
const validKey = key => typeof key === 'string' && /^[0-9a-f]{64}$/.test(key);
const validPeer = address => {
  if (!isIPv4(address)) return false;
  const [first, second] = address.split('.').map(Number);
  return first === 10 || first === 172 && second >= 16 && second <= 31 ||
    first === 192 && second === 168;
};

export function bridgeDestination(method, target) {
  if (!target?.startsWith('/') || target.startsWith('//') || target.includes('\\')) return null;
  const url = new URL(target, 'http://127.0.0.1');
  const path = url.pathname;
  if (path !== target.split('?')[0]) return null;
  if (firebasePaths.has(path)) {
    return method === 'POST' && url.search === '?key=demo-local-key' ? 9099 : null;
  }
  if (!/^\/v1\/[a-z0-9/-]+$/i.test(path) ||
      /^\/v1\/(staff|public|internal|admin)(?:\/|$)/i.test(path)) return null;
  return ['GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method) ? 8787 : null;
}

function createBridge(key, tls) {
  const expected = globalThis.Buffer.from(key, 'hex');
  return createServer({ ...tls, minVersion: 'TLSv1.2', requestTimeout: 180_000 }, (request, reply) => {
    const provided = request.headers['x-soramaru-device-key'];
    if (!validPeer(request.socket.remoteAddress) || !validKey(provided) ||
        !timingSafeEqual(expected, globalThis.Buffer.from(provided, 'hex'))) {
      reply.writeHead(403, { Connection: 'close' }).end();
      return;
    }
    const port = bridgeDestination(request.method, request.url);
    if (port === null) {
      reply.writeHead(404, { Connection: 'close' }).end();
      return;
    }
    const upstream = requestHttp({ hostname: '127.0.0.1', port,
      path: request.url, method: request.method, headers: select(request.headers, requestHeaders),
    }, response => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.statusCode !== 304) {
        response.destroy();
        reply.writeHead(502).end();
        return;
      }
      reply.writeHead(response.statusCode, select(response.headers, responseHeaders));
      response.on('error', () => reply.destroy());
      response.pipe(reply);
    });
    upstream.on('error', () => {
      if (reply.headersSent) reply.destroy();
      else reply.writeHead(502).end();
    });
    upstream.setTimeout(20_000, () => upstream.destroy());
    reply.on('close', () => upstream.destroy());
    request.on('error', () => upstream.destroy());
    request.pipe(upstream);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = new URL('../.local/dev-17-preview/iphone-bridge/', import.meta.url);
  const [host, expectedKey, key, cert] = await Promise.all([
    readFile(new URL('host.txt', folder), 'utf8').then(value => value.trim()),
    readFile(new URL('access-key.txt', folder), 'utf8').then(value => value.trim()),
    readFile(new URL('server-key.pem', folder)),
    readFile(new URL('server-cert.pem', folder)),
  ]);
  const attached = Object.values(networkInterfaces()).flat().some(entry =>
    !entry.internal && entry.address === host,
  );
  if (!validPeer(host) || !attached || !validKey(expectedKey)) {
    throw new Error('An attached private IPv4 interface and a project key are required');
  }
  const server = createBridge(expectedKey, { key, cert });
  server.listen(9443, host, () => globalThis.console.log('iPhone test relay ready on the configured private interface'));
}
