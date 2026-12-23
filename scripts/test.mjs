import { build } from 'esbuild';
import { readdir, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const files = (await readdir('tests')).filter(f => f.endsWith('.test.ts'));
if (!files.length) throw new Error('No tests found');
await mkdir('.cache/tests', { recursive: true });
for (const file of files) await build({ entryPoints: ['tests/' + file], outfile: '.cache/tests/' + file.replace('.ts', '.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node22' });
const run = spawnSync(process.execPath, ['--test', ...files.map(f => resolve('.cache/tests', f.replace('.ts', '.cjs')))], { stdio: 'inherit' });
process.exit(run.status ?? 1);
