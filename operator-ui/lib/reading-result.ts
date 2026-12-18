export type ReadingVerdict = 'ok' | 'alert' | 'action';

export type ReadingResult = {
  verdict: ReadingVerdict;
  deviationId: string | null;
};

const DEVIATION_ID = /\b(DEV-\d{2}-\d+)\b/i;

/** Pull OK / ALERT / ACTION from one agent sentence. Null when the line is not a result. */
export function parseReadingLine(text: string): ReadingResult | null {
  const deviationId = text.match(DEVIATION_ID)?.[1]?.toUpperCase() ?? null;
  if (deviationId || /\bACTION\b/.test(text) || /action[-\s]?limit/i.test(text)) {
    return { verdict: 'action', deviationId };
  }
  if (/\bALERT\b/.test(text) || /alert limit/i.test(text)) {
    return { verdict: 'alert', deviationId: null };
  }
  if (/\bOK\b/.test(text) || /within limits/i.test(text)) {
    return { verdict: 'ok', deviationId: null };
  }
  return null;
}

/** Last result in the agent's transcript. Later lines replace earlier ones. */
export function latestReading(lines: readonly string[]): ReadingResult | null {
  let found: ReadingResult | null = null;
  for (const line of lines) {
    const next = parseReadingLine(line);
    if (next) found = next;
  }
  return found;
}
