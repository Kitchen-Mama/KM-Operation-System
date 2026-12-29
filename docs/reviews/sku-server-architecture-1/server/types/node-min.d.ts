// Minimal hand-written ambient declarations for the Node built-ins this server uses.
// @types/node is NOT installed (only the approved `typescript` package is). Typecheck aid only; Node never loads it.
// Fetch / Request / Response / Headers / URL / AbortController come from TypeScript's own lib.dom.d.ts.

declare module 'node:http' {
  interface IncomingMessage {
    method?: string;
    url?: string;
    headers: Record<string, string | string[] | undefined>;
    on(ev: 'data', cb: (chunk: Uint8Array) => void): this;
    on(ev: 'end', cb: () => void): this;
    on(ev: 'error', cb: (e: unknown) => void): this;
    destroy(): void;
  }
  interface ServerResponse {
    statusCode: number;
    setHeader(name: string, value: string): void;
    end(body?: string | Uint8Array): void;
  }
  interface Server {
    listen(port: number, host: string, cb: () => void): Server;
    once(ev: 'error', cb: (e: { code?: string }) => void): Server;
    removeAllListeners(ev: string): Server;
    close(cb?: (e?: unknown) => void): void;
  }
  export function createServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Server;
}

declare module 'node:test' {
  type TestFn = (t?: unknown) => void | Promise<void>;
  function test(name: string, fn: TestFn): Promise<void>;
  export default test;
}

declare module 'node:assert/strict' {
  interface Assert {
    (value: unknown, message?: string): asserts value;
    ok(value: unknown, message?: string): asserts value;
    equal(actual: unknown, expected: unknown, message?: string): void;
    notEqual(actual: unknown, expected: unknown, message?: string): void;
    deepEqual(actual: unknown, expected: unknown, message?: string): void;
    match(value: string, re: RegExp, message?: string): void;
    doesNotMatch(value: string, re: RegExp, message?: string): void;
  }
  const assert: Assert;
  export default assert;
}

declare module 'node:fs' {
  export function readFileSync(p: string, enc: 'utf8'): string;
  export function readFileSync(p: string): Uint8Array;
  export function writeFileSync(p: string, data: string): void;
  export function existsSync(p: string): boolean;
  export function unlinkSync(p: string): void;
  export function mkdirSync(p: string, o: { recursive: true }): void;
}
declare module 'node:url' {
  export function fileURLToPath(u: URL | string): string;
}

declare const process: {
  env: Record<string, string | undefined>;
  argv: string[];
  pid: number;
  exitCode: number | undefined;
  kill(pid: number, signal?: string | number): boolean;
  on(ev: 'SIGINT' | 'SIGTERM', cb: () => void): void;
};

declare module 'node:path' {
  export function join(...p: string[]): string;
  export function dirname(p: string): string;
  export function resolve(...p: string[]): string;
}
declare module 'node:crypto' {
  interface Hash { update(d: Uint8Array | string): Hash; digest(enc: 'hex'): string }
  export function createHash(alg: 'sha256'): Hash;
}
