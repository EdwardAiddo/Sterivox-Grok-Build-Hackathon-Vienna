import { NextResponse } from 'next/server';
import { corsHeaders, issueConnection } from '@/lib/issue-token.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * Issues a participant token.
 * Operator (no role, or role=operator): new room fill-suite-2-<timestamp>, identity operator-*.
 * QA (role=qa, identity qa-*): joins that room only after the operator has published it.
 * Percept-1 auto-dispatches onto every new room, so this route never sets an agent name.
 * The dashboard calls the standalone token server on port 8790; this route is the tablet.
 */
export async function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request.headers.get('origin') ?? undefined) });
}

export async function POST(request: Request) {
  const headers = corsHeaders(request.headers.get('origin') ?? undefined);
  let input: Record<string, unknown> = {};
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) input = parsed as Record<string, unknown>;
  } catch {
    input = {};
  }

  try {
    const body = await issueConnection(input);
    return NextResponse.json(body, { headers });
  } catch (error) {
    const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 500;
    const message = error instanceof Error ? error.message : 'Could not issue a room token.';
    const code = Number.isInteger(status) && status >= 400 && status < 600 ? status : 500;
    if (code === 500) console.error('token route failed', error instanceof Error ? error.name : 'Error');
    return NextResponse.json({ error: message }, { status: code, headers });
  }
}
