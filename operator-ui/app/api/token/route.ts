import { NextResponse } from 'next/server';
import path from 'node:path';
import { AccessToken, type VideoGrant } from 'livekit-server-sdk';

// LiveKit keys live in the repo-root .env (shared with agent/ and mcp-server/).
// Values already set (e.g. from operator-ui/.env.local) are not overwritten.
if (!process.env.LIVEKIT_API_SECRET) {
  try {
    process.loadEnvFile(path.join(process.cwd(), '..', '.env'));
  } catch {
    // No repo-root .env: the POST handler reports missing credentials.
  }
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

type ConnectionDetails = {
  serverUrl: string;
  roomName: string;
  participantName: string;
  participantToken: string;
};

/**
 * Issues a participant token for the operator tablet.
 * Percept-1 auto-dispatches onto every new room, so this route never sets
 * RoomConfiguration.agents and never reads an agent name from the client.
 * Served by the Next app on port 5174. A standalone token process, if you run
 * one, belongs on 8790 — not 5173 or 8787.
 */
export async function POST() {
  const serverUrl = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;

  if (!serverUrl || !apiKey || !apiSecret) {
    return NextResponse.json(
      { error: 'LiveKit credentials are missing on the server.' },
      { status: 500 },
    );
  }

  try {
    const roomName = `sterivox-${crypto.randomUUID()}`;
    const identity = `operator-${crypto.randomUUID().slice(0, 8)}`;
    const participantName = 'Operator';
    const grant: VideoGrant = {
      room: roomName,
      roomJoin: true,
      canPublish: true,
      canPublishData: true,
      canSubscribe: true,
    };
    const token = new AccessToken(apiKey, apiSecret, {
      identity,
      name: participantName,
      ttl: '15m',
    });
    token.addGrant(grant);
    const participantToken = await token.toJwt();
    const body: ConnectionDetails = {
      serverUrl,
      roomName,
      participantName,
      participantToken,
    };
    return NextResponse.json(body, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('token route failed', error instanceof Error ? error.name : 'Error');
    return NextResponse.json({ error: 'Could not issue a room token.' }, { status: 500 });
  }
}
