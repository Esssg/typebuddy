import { build as bundle } from 'esbuild';
import { build as viteBuild } from 'vite';
import { spawnSync } from 'node:child_process';

const native = spawnSync(process.execPath, ['scripts/build-native.mjs', ...process.argv.slice(2)], { stdio: 'inherit' });
if (native.status !== 0) process.exit(native.status ?? 1);
await viteBuild();
await bundle({ entryPoints: ['src/main/main.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], outfile: 'dist/main/main.cjs', sourcemap: true });
await bundle({ entryPoints: ['src/main/preload.ts'], bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], outfile: 'dist/main/preload.cjs' });
console.log('TypeBuddy build complete.');
