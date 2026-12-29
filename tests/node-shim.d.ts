// Just what tests use from Node, so we don't need @types/node.
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array;
}
