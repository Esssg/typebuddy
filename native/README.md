# Passive input helpers

The helper emits only physical key IDs, button transitions, wheel direction and connection status as JSON Lines on stdout. It does not compose text, inject input, persist events or send network requests. Electron samples the cursor position separately.

## Build

```sh
node scripts/build-native.mjs
```

macOS requires the Apple Command Line Tools and builds an Apple Silicon binary targeting macOS 12+. Module caches stay under `native/.swift-module-cache`. Windows requires an x64 MSVC developer environment; the build calls `cl.exe` and links `user32.lib` and `wtsapi32.lib`, with a static C runtime. Use an MSVC environment setup action in Windows CI.

`npm run package:win` can also run on macOS. It downloads the official pinned llvm-mingw universal macOS toolchain into `.cache/`, verifies the release SHA-256, and cross-compiles the x64 Windows helper with a statically linked C++ runtime. It then packages the helper, renderer and bundled skin into the unsigned Windows installer. Only the target platform's helper is included in each packaged app. The cross-compiled helper's `--self-test` cannot run natively on macOS; Windows runtime behavior still needs target-OS validation.

The output is `native/bin/typebuddy-input` on macOS or `native/bin/typebuddy-input.exe` on Windows. Running the helper with `--self-test` checks representative physical mappings without monitoring input or requesting permissions.

## Permission behavior

On macOS the normal helper first checks `CGPreflightListenEventAccess()`. Without permission it emits `permission-required` and exits, without presenting a prompt. Only the app's explicit permission action launches it with `--request-permission` and calls `CGRequestListenEventAccess()`. The actual signed app/helper identity must be verified during release testing. No Accessibility permission is requested for event mutation because the tap is listen-only.

During development, macOS may associate permission with Electron, the launching terminal, or the helper's executable identity. Use the identity actually shown in System Settings; moving or rebuilding an unsigned development helper can require granting permission again. Release testing must use the installed, signed app and included helper. The helper's `macOS 12.0` compile target does not establish the minimum supported OS for the Electron app.

The macOS helper resets held state on sleep/session transitions, revoked permissions, disabled taps and Secure Event Input transitions. Secure input is respected, not bypassed. Windows observes keyboard and mouse via Raw Input with `RIDEV_INPUTSINK`; normal target-app input is left intact. Device/power/session changes reset held state. Login/UAC secure desktops and protected game input are not promised. Both helpers shut down when their parent-owned stdin pipe closes, preventing orphaned monitors after an app crash.

## Protocol

```json
{"type":"status","state":"ready","message":"..."}
{"type":"key","phase":"down","code":"KeyQ","repeat":false}
{"type":"key","phase":"up","code":"KeyQ"}
{"type":"button","phase":"down","button":"left"}
{"type":"wheel","direction":"up"}
{"type":"reset"}
```

InputService validates this protocol and handles missing binaries, malformed messages, startup delays and exited helpers. It never logs raw events.

## Release validation status

The Mac helper was compiled locally and its `--self-test` mapping checks passed. That self-test does not start monitoring or request permissions. The Windows helper was cross-compiled on macOS into an x64 PE executable. Running its self-test, physical input behavior on Windows, and installed-app permission/auto-start behavior must be checked on the target OS before public release. The repository's build workflow prepares unsigned CI artifacts and publishes preview release assets on matching version tags; it does not complete signing, notarization, or target-OS runtime validation.

## References

- [Apple listen-only event taps](https://developer.apple.com/documentation/coregraphics/cgeventtapoptions/listenonly)
- [Apple input permission preflight](https://developer.apple.com/documentation/coregraphics/cgpreflightlisteneventaccess())
- [Microsoft Raw Input](https://learn.microsoft.com/en-us/windows/win32/inputdev/about-raw-input)
- [Microsoft RAWKEYBOARD](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-rawkeyboard)
