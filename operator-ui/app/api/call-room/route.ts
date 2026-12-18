import { NextResponse } from 'next/server';
import { publishCallRoom } from '@/lib/call-room.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** Publishes the operator's room once they are connected, and closes it when they leave. */
export async function POST(request: Request) {
  let roomName: string | undefined;
  let status: string | undefined;
  try {
    const body = await request.json();
    if (body && typeof body === 'object') {
      roomName = typeof body.roomName === 'string' ? body.roomName : undefined;
      status = typeof body.status === 'string' ? body.status : undefined;
    }
  } catch {
    return NextResponse.json({ error: 'Call room body must be JSON.' }, { status: 400 });
  }

  try {
    await publishCallRoom(roomName, status);
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const statusCode = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 500;
    const message = error instanceof Error ? error.message : 'Could not update the call room.';
    const code = Number.isInteger(statusCode) && statusCode >= 400 && statusCode < 600 ? statusCode : 500;
    return NextResponse.json({ error: message }, { status: code });
  }
}
