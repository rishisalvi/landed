// Just what tests use from Node, so we don't need @types/node.
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array;
  export function readFileSync(path: string, encoding: 'utf8'): string;
  export function writeFileSync(path: string, data: string): void;
  export function mkdirSync(path: string, opts?: { recursive?: boolean }): void;
}
declare const process: { env: Record<string, string | undefined> };
declare const Buffer: { alloc(size: number): Uint8Array & { toString(encoding?: string): string } };
