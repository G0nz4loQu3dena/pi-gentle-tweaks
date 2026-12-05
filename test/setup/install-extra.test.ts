// Structural contract: root npm test includes the installer, and both entry
// points remain shell-parseable. Behavioral coverage lives in install.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
test('whole-environment entry point is executable and documented',()=>{
 fs.accessSync(path.join(root,'install.sh'),fs.constants.X_OK);
 const readme=fs.readFileSync(path.join(root,'README.md'),'utf8');
 assert.match(readme,/## Install\n/);
 assert.match(readme,/## Instructions for an AI agent\n/);
 assert.match(readme,/https:\/\/raw\.githubusercontent\.com\/G0nz4loQu3dena\/pi-gentle-tweaks\/main\/install\.sh \| bash/);
});
