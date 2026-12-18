export function corsHeaders(origin: string | undefined): Record<string, string>;

export function issueConnection(input: {
  role?: string;
  identity?: string;
  participantIdentity?: string;
  participant_identity?: string;
  name?: string;
  participantName?: string;
  participant_name?: string;
  roomName?: string;
  room_name?: string;
}): Promise<{
  serverUrl: string;
  roomName: string;
  participantName: string;
  participantToken: string;
}>;
