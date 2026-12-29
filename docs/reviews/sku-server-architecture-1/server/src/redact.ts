// Secret hygiene. Access / refresh tokens, Authorization values and GS km_access_token bodies must never appear in a
// log line, an error body, a URL or evidence. The logger never receives headers or bodies; redact() is a second wall
// for any free text (e.g. an upstream error message) that might carry one.

const JWT_LIKE = /eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g;
const BEARER = /Bearer\s+[^\s"',;]+/gi;
const TOKEN_FIELD = /("?(?:access_token|refresh_token|km_access_token|provider_token|provider_refresh_token)"?\s*[:=]\s*)("[^"]*"|[^\s&,}]+)/gi;

export function redact(text: string): string {
  return text.replace(BEARER, 'Bearer [REDACTED]').replace(TOKEN_FIELD, '$1"[REDACTED]"').replace(JWT_LIKE, '[REDACTED_JWT]');
}

export interface LogEntry { requestId: string; method: string; route: string; status: number; code: string; ms: number }
export type LogSink = (line: string) => void;

/** Structured access log: method, route PATTERN (no query string, no ids), status, code. Nothing else. */
export function createLogger(sink: LogSink) {
  return {
    access(e: LogEntry): void { sink(redact(JSON.stringify(e))); },
    event(name: string, detail: Readonly<Record<string, string | number | boolean>>): void { sink(redact(JSON.stringify({ event: name, ...detail }))); },
  };
}
export type Logger = ReturnType<typeof createLogger>;
