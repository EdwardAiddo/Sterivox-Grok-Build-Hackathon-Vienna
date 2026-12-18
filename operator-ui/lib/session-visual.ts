import { parseReadingLine } from '@/lib/reading-result';

export type Guidance = 'guided' | 'expert';

/** What the tablet shows, in the order an operator walks them. */
export type SessionVisual =
  | 'ready'
  | 'connecting'
  | 'listening'
  | 'looking'
  | 'checking'
  | 'ok'
  | 'alert'
  | 'action'
  | 'qa';

export type SpokenLine = {
  id: string;
  mine: boolean;
  text: string;
};

const OPERATOR_LOOK = /particle count|look at (this|the)|read the counter|hold the counter|needle zone/i;
const AGENT_LOOK = /looking|hold the counter|hold it|steadier|closer|I read/i;
const AGENT_CHECK = /log(?:ging|ged)|check(?:ing)? the limits|against the limit/i;
const CONFIRM = /^(yes|yeah|yep|correct|confirmed|that(?:'|’)s right|that is right)\b/i;

/** Map the live session onto one tablet state. Later lines replace earlier ones. */
export function deriveSessionVisual(input: {
  phase: 'idle' | 'starting' | 'live';
  voice: string | undefined;
  lines: readonly SpokenLine[];
  qaPresent: boolean;
  sharing: boolean;
}): SessionVisual {
  if (input.phase === 'idle') return 'ready';
  if (
    input.phase === 'starting'
    || input.voice === 'connecting'
    || input.voice === 'initializing'
  ) {
    return 'connecting';
  }
  if (input.qaPresent) return 'qa';

  let stage: SessionVisual = 'listening';
  let agentRead = false;
  for (const line of input.lines) {
    if (line.mine) {
      if (OPERATOR_LOOK.test(line.text)) {
        stage = 'looking';
        agentRead = false;
        continue;
      }
      if (stage === 'looking' && CONFIRM.test(line.text.trim())) stage = 'checking';
      continue;
    }
    const reading = parseReadingLine(line.text);
    if (reading) {
      stage = reading.verdict;
      agentRead = false;
      continue;
    }
    if (AGENT_CHECK.test(line.text)) {
      stage = 'checking';
      continue;
    }
    if (AGENT_LOOK.test(line.text) && (stage === 'listening' || stage === 'looking')) {
      stage = 'looking';
      if (/\bI read\b/i.test(line.text)) agentRead = true;
    }
  }

  if (input.voice === 'thinking') {
    const operatorSpoke = input.lines.some((line) => line.mine);
    if (stage === 'listening' && operatorSpoke) stage = 'looking';
    else if (stage === 'looking' && agentRead) stage = 'checking';
  }

  if (input.sharing && (stage === 'listening' || stage === 'ok' || stage === 'alert')) {
    stage = 'looking';
  }

  return stage;
}

/** Transcript line that opened the current ALERT, cleared once a new count starts. */
export function alertLineId(lines: readonly SpokenLine[]): string | null {
  let id: string | null = null;
  for (const line of lines) {
    if (line.mine && OPERATOR_LOOK.test(line.text)) {
      id = null;
      continue;
    }
    if (!line.mine && parseReadingLine(line.text)?.verdict === 'alert') id = line.id;
  }
  return id;
}

/** Five minutes, matching the repeat the agent asks for after an alert. */
export const REMEASURE_SECONDS = 5 * 60;

export function formatCountdown(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${rest.toString().padStart(2, '0')}`;
}

export function hintFor(visual: SessionVisual): string {
  switch (visual) {
    case 'ready':
    case 'listening':
      return 'Say: particle count, needle zone, and hold the counter here';
    case 'connecting':
      return 'Stay with the tablet while the session opens';
    case 'looking':
      return 'Hold the counter in the frame and stay quiet';
    case 'checking':
      return 'Stay quiet while the limits are checked';
    case 'ok':
      return 'Say: particle count, and the next zone';
    case 'alert':
      return 'When the timer ends, say: particle count, and hold the counter here';
    case 'action':
      return 'Say any intervention from the last 10 minutes';
    case 'qa':
      return 'QA is on the call. Speak to them';
    default:
      return 'Say: particle count, needle zone, and hold the counter here';
  }
}

export function stateTitle(visual: SessionVisual): string {
  switch (visual) {
    case 'ready':
      return 'Ready';
    case 'connecting':
      return 'Connecting';
    case 'listening':
      return 'Listening';
    case 'looking':
      return 'Looking at the counter';
    case 'checking':
      return 'Checking limits';
    case 'ok':
      return 'OK';
    case 'alert':
      return 'ALERT';
    case 'action':
      return 'ACTION';
    case 'qa':
      return 'Call with QA';
    default:
      return 'Ready';
  }
}
