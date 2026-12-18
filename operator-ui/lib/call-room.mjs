import { loadSecrets } from './secrets.mjs';

export const ROOM_NAME = /^fill-suite-2-\d{10,16}$/;

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function supabase() {
  loadSecrets();
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) {
    throw fail(500, 'Supabase is not configured on the operator server.');
  }
  return { url, key };
}

function headers(key, prefer) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: prefer,
  };
}

async function readError(response) {
  const text = await response.text();
  if (response.status === 404 || /PGRST205|call_rooms/i.test(text)) {
    return 'call_rooms is missing. Run supabase/call_rooms.sql in the Supabase SQL editor.';
  }
  return 'Could not update the call room.';
}

/**
 * @param {string | undefined} roomName
 * @param {string | undefined} status
 */
export async function publishCallRoom(roomName, status) {
  if (status !== 'active' && status !== 'ended') {
    throw fail(400, 'Status must be active or ended.');
  }
  if (!roomName || !ROOM_NAME.test(roomName)) {
    throw fail(400, 'Room name must look like fill-suite-2-<timestamp>.');
  }

  const { url, key } = supabase();
  const now = new Date().toISOString();

  if (status === 'ended') {
    const response = await fetch(
      `${url}/rest/v1/call_rooms?room_name=eq.${encodeURIComponent(roomName)}`,
      {
        method: 'PATCH',
        headers: headers(key, 'return=minimal'),
        body: JSON.stringify({ status: 'ended', updated_at: now }),
      },
    );
    if (!response.ok) throw fail(response.status === 404 ? 503 : 502, await readError(response));
    return;
  }

  const endOthers = await fetch(
    `${url}/rest/v1/call_rooms?status=eq.active&room_name=neq.${encodeURIComponent(roomName)}`,
    {
      method: 'PATCH',
      headers: headers(key, 'return=minimal'),
      body: JSON.stringify({ status: 'ended', updated_at: now }),
    },
  );
  if (!endOthers.ok) throw fail(endOthers.status === 404 ? 503 : 502, await readError(endOthers));

  const insert = await fetch(`${url}/rest/v1/call_rooms?on_conflict=room_name`, {
    method: 'POST',
    headers: headers(key, 'resolution=merge-duplicates,return=minimal'),
    body: JSON.stringify({ room_name: roomName, status: 'active', updated_at: now }),
  });
  if (!insert.ok) throw fail(insert.status === 404 ? 503 : 502, await readError(insert));
}

/** QA may join only a room the operator has already published as active. */
export async function assertActiveRoom(roomName) {
  if (!roomName || !ROOM_NAME.test(roomName)) {
    throw fail(400, 'Room name must look like fill-suite-2-<timestamp>.');
  }
  const { url, key } = supabase();
  const response = await fetch(
    `${url}/rest/v1/call_rooms?room_name=eq.${encodeURIComponent(roomName)}&status=eq.active&select=room_name`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` } },
  );
  if (!response.ok) throw fail(response.status === 404 ? 503 : 502, await readError(response));
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length === 0) {
    throw fail(409, 'The operator joins first. This room is not active yet.');
  }
}
