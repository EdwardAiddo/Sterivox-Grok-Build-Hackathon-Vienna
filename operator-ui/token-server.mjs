import { createServer } from 'node:http';
import { corsHeaders, issueConnection } from './lib/issue-token.mjs';
import { loadSecrets } from './lib/secrets.mjs';

loadSecrets();

const port = 8790;

const server = createServer(async (req, res) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const headers = {
    ...corsHeaders(origin),
    'Content-Type': 'application/json',
  };
  const path = (req.url || '').split('?')[0];

  if (req.method === 'OPTIONS' && (path === '/token' || path === '/api/token')) {
    res.writeHead(204, headers);
    res.end();
    return;
  }

  if (req.method !== 'POST' || (path !== '/token' && path !== '/api/token')) {
    res.writeHead(404, headers);
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    /** @type {Record<string, unknown>} */
    let input = {};
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) input = parsed;
    }
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (!input.role && url.searchParams.get('role')) input.role = url.searchParams.get('role');
    if (!input.identity && url.searchParams.get('identity')) input.identity = url.searchParams.get('identity');
    if (!input.roomName && url.searchParams.get('roomName')) input.roomName = url.searchParams.get('roomName');
    const body = await issueConnection(input);
    res.writeHead(200, headers);
    res.end(JSON.stringify(body));
  } catch (error) {
    const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 500;
    const message = error instanceof SyntaxError
      ? 'Token request body must be JSON.'
      : error instanceof Error
        ? error.message
        : 'Could not issue a room token.';
    const code = Number.isInteger(status) && status >= 400 && status < 600 ? status : 500;
    res.writeHead(code, headers);
    res.end(JSON.stringify({ error: message }));
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`token server listening on ${port}`);
});
