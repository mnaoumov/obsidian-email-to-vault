import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';

// Integration tests run in Node.js, not Obsidian/jsdom.
// Mock the Obsidian globals so plugin code that uses activeWindow/activeDocument works.
// `obsidian.d.ts` declares both as global `let`s, which TypeScript never makes properties of `typeof globalThis`,
// so the rule cannot see that they are Obsidian's own globals rather than ours.
/* eslint-disable typescript-dev-toolkit/no-top-level-global -- `activeDocument` and `activeWindow` are Obsidian's host globals. */
Object.assign(globalThis, {
  activeDocument: strictProxy({}),
  activeWindow: strictProxy({ setTimeout: globalThis.setTimeout.bind(globalThis) })
});
/* eslint-enable typescript-dev-toolkit/no-top-level-global -- End of the host globals. */
