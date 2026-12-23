import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => process.argv.find(v => v.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? fallback;
const platform = arg('platform', process.platform);
const arch = arg('arch', platform === 'darwin' ? 'arm64' : process.arch);
const bin = resolve(root, 'native/bin');
mkdirSync(bin, { recursive: true });
const output = resolve(bin, platform === 'win32' ? 'typebuddy-input.exe' : 'typebuddy-input');
const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status}`);
};

if (platform === 'darwin') {
  if (process.platform !== 'darwin') throw new Error('Build the macOS input helper on macOS.');
  if (arch !== 'arm64') throw new Error('The macOS build supports Apple Silicon (arm64) only.');
  const cache = resolve(root, 'native/.swift-module-cache');
  mkdirSync(cache, { recursive: true });
  run('swiftc', ['-O', '-swift-version', '5', '-target', 'arm64-apple-macosx12.0', '-module-cache-path', cache,
    '-framework', 'AppKit', '-framework', 'CoreGraphics', '-framework', 'Carbon',
    resolve(root, 'native/macos/InputMonitor.swift'), '-o', output]);
} else if (platform === 'win32') {
  if (arch !== 'x64') throw new Error('The initial Windows input helper targets x64.');
  const source = resolve(root, 'native/windows/InputMonitor.cpp');
  if (process.platform === 'win32') {
    // Run from an x64 Native Tools shell / an MSVC-configured CI runner.
    run('cl.exe', ['/nologo', '/O2', '/MT', '/EHsc', '/std:c++17', '/utf-8', source, '/link', `/OUT:${output}`, 'user32.lib', 'wtsapi32.lib'], { cwd: bin });
  } else if (process.platform === 'darwin' && process.env.TYPEBUDDY_WIN_CXX) {
    // Statically link the C++ runtime so the installed app needs no compiler DLLs.
    run(process.env.TYPEBUDDY_WIN_CXX, ['-O2', '-std=c++17', '-static', source, '-o', output, '-luser32', '-lwtsapi32']);
  } else {
    throw new Error('Use npm run package:win on macOS, or an x64 MSVC developer environment on Windows.');
  }
} else {
  console.warn(`Native input is not supported on ${platform}; the renderer and tests can still be built.`);
  process.exit(0);
}
if (!existsSync(output)) throw new Error('Native input build did not produce an executable.');
if (process.platform === platform && process.arch === arch) run(output, ['--self-test']);
console.log(`Native input helper: ${output}`);
