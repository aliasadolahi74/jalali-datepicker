import { renameSync, writeFileSync } from 'node:fs';
import { URL } from 'node:url';

const output = new URL('../dist/cjs/', import.meta.url);

// The entry describes index.cjs. The package scope also marks the .d.ts files
// reached through its relative re-exports as CommonJS.
renameSync(new URL('index.d.ts', output), new URL('index.d.cts', output));
writeFileSync(new URL('package.json', output), '{"type":"commonjs"}\n');
