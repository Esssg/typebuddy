import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const env = {
  ...process.env,
  ELECTRON_BUILDER_CACHE: process.env.ELECTRON_BUILDER_CACHE || resolve(root, '.cache/electron-builder'),
};
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status}`);
};

if (process.platform === 'darwin') {
  // Official llvm-mingw universal macOS toolchain, pinned with the release SHA-256.
  const name = 'llvm-mingw-20261215-ucrt-macos-universal';
  const checksum = 'b4351e7d29b9b0a706802a29e9006b0c617e06608d8d781d521d463c783bf46c';
  const archive = resolve(root, '.cache', `${name}.tar.xz`);
  const toolchains = resolve(root, '.cache/toolchains');
  const compiler = resolve(toolchains, name, 'bin/x86_64-w64-mingw32-clang++');
  await mkdir(toolchains, { recursive: true });
  if (!existsSync(archive)) {
    console.log('Downloading the Windows cross compiler (first build only)...');
    const response = await fetch(`https://github.com/mstorsjo/llvm-mingw/releases/download/20261215/${name}.tar.xz`, {
      signal: AbortSignal.timeout(240_000),
    });
    if (!response.ok || !response.body) throw new Error(`Toolchain download failed: ${response.status}`);
    const temporary = `${archive}.download`;
    try {
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary));
      await rename(temporary, archive);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  if (hash.digest('hex') !== checksum) {
    await rm(archive, { force: true });
    throw new Error('Windows toolchain checksum mismatch. Run the command again to download a fresh copy.');
  }
  if (!existsSync(compiler)) run('tar', ['-xJf', archive, '-C', toolchains]);
  env.TYPEBUDDY_WIN_CXX = compiler;
} else if (process.platform !== 'win32') {
  throw new Error('Windows packaging is supported on macOS and Windows.');
}

run(process.execPath, ['scripts/build.mjs', '--platform=win32', '--arch=x64']);
run(process.execPath, [
  'node_modules/electron-builder/cli.js', '--win', 'nsis', '--x64', '--publish', 'never',
  '--config.win.signExecutable=false',
  `--config.electronDownload.cache=${resolve(root, '.cache/electron')}`,
]);
console.log('Windows installer is ready in release/. Actual Windows installation and input still need to be checked.');
