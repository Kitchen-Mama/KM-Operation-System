// SKU-DEV-MVP-READ-1 — typecheck aid only (Node never loads it). Adds the one built-in the candidate's types/node-min.d.ts
// does not declare and that test/mvp-read.pages.test.ts uses to load the candidate's CommonJS browser files.
declare module 'node:module' {
  export function createRequire(from: string | URL): (id: string) => any;
}
