import { AccessToken } from 'livekit-server-sdk';
import { assertActiveRoom } from './call-room.mjs';
import { loadSecrets } from './secrets.mjs';

const ALLOWED_ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);

export function corsHeaders(origin) {
  /** @type {Record<string, string>} */
  const headers = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

/**
 * Force a QA identity so Percept-1 can treat this participant as secondary.
 * @param {string | undefined} raw
 */
export function qaIdentity(raw) {
  const base = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^qa-/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!base) return null;
  return `qa-${base}`.slice(0, 48);
}

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * @param {Record<string, unknown>} input
 */
export async function issueConnection(input) {
  loadSecrets();
  const serverUrl = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!serverUrl || !apiKey || !apiSecret) {
    throw fail(500, 'LiveKit credentials are missing on the server.');
  }

  const role = text(input.role) || 'operator';
  if (role !== 'operator' && role !== 'qa') {
    throw fail(400, 'Role must be operator or qa.');
  }

  let identity;
  let participantName;
  let roomName;

  if (role === 'qa') {
    const requested = text(input.identity) || text(input.participantIdentity) || text(input.participant_identity);
    const fromName = text(input.name) || text(input.participantName) || text(input.participant_name);
    identity = qaIdentity(requested || fromName);
    if (!identity) throw fail(400, 'QA identity must start with qa- and include a name.');
    participantName = fromName && !fromName.toLowerCase().startsWith('qa-') ? fromName : 'QA';
    roomName = text(input.roomName) || text(input.room_name);
    await assertActiveRoom(roomName);
  } else {
    // The operator is always the first user in a new room. Ignore any client identity
    // so a qa- name can never take the operator grant.
    roomName = `fill-suite-2-${Date.now()}`;
    identity = `operator-${crypto.randomUUID().slice(0, 8)}`;
    participantName = 'Operator';
  }

  const token = new AccessToken(apiKey, apiSecret, {
    identity,
    name: participantName,
    ttl: '15m',
    attributes: { role },
  });
  token.addGrant({
    room: roomName,
    roomJoin: true,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
  });

  return {
    serverUrl,
    roomName,
    participantName,
    participantToken: await token.toJwt(),
  };
}
