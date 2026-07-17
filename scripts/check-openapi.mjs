import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const tsNodeBin = require.resolve('ts-node/dist/bin.js');
const generatedPath = join(tmpdir(), `openwa-openapi-${process.pid}.json`);

try {
  const exportResult = spawnSync(process.execPath, [tsNodeBin, 'scripts/export-openapi.ts', generatedPath], {
    cwd: resolve('.'),
    stdio: 'inherit',
  });
  if (exportResult.status !== 0) {
    process.exitCode = exportResult.status ?? 1;
  } else {
    const normalizeNewlines = value => value.replace(/\r\n/g, '\n');
    const committed = normalizeNewlines(readFileSync(resolve('openapi.json'), 'utf8'));
    const generated = normalizeNewlines(readFileSync(generatedPath, 'utf8'));
    if (committed !== generated) {
      console.error('OpenAPI snapshot drift detected. Run npm run openapi:export and commit openapi.json.');
      process.exitCode = 1;
    } else {
      console.log('OpenAPI snapshot is current.');
    }
  }
} finally {
  rmSync(generatedPath, { force: true });
}
