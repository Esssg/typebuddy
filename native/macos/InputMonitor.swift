import Foundation
import AppKit
import CoreGraphics
import Carbon

// Passive input observation only. No text conversion, key injection or disk logging.
private func emit(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]) else { return }
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([0x0a]))
}

private let keyCodes: [CGKeyCode: String] = [
    0: "KeyA", 1: "KeyS", 2: "KeyD", 3: "KeyF", 4: "KeyH", 5: "KeyG", 6: "KeyZ", 7: "KeyX",
    8: "KeyC", 9: "KeyV", 11: "KeyB", 12: "KeyQ", 13: "KeyW", 14: "KeyE", 15: "KeyR", 16: "KeyY",
    17: "KeyT", 18: "Digit1", 19: "Digit2", 20: "Digit3", 21: "Digit4", 22: "Digit6", 23: "Digit5",
    24: "Equal", 25: "Digit9", 26: "Digit7", 27: "Minus", 28: "Digit8", 29: "Digit0", 30: "BracketRight",
    31: "KeyO", 32: "KeyU", 33: "BracketLeft", 34: "KeyI", 35: "KeyP", 36: "Enter", 37: "KeyL",
    38: "KeyJ", 39: "Quote", 40: "KeyK", 41: "Semicolon", 42: "Backslash", 43: "Comma", 44: "Slash",
    45: "KeyN", 46: "KeyM", 47: "Period", 48: "Tab", 49: "Space", 50: "Backquote", 51: "Backspace",
    53: "Escape", 54: "MetaRight", 55: "MetaLeft", 56: "ShiftLeft", 57: "CapsLock", 58: "AltLeft",
    59: "ControlLeft", 60: "ShiftRight", 61: "AltRight", 62: "ControlRight", 63: "Fn",
    64: "F17", 65: "NumpadDecimal", 67: "NumpadMultiply", 69: "NumpadAdd", 71: "NumLock",
    75: "NumpadDivide", 76: "NumpadEnter", 78: "NumpadSubtract", 79: "F18", 80: "F19", 81: "NumpadEqual",
    82: "Numpad0", 83: "Numpad1", 84: "Numpad2", 85: "Numpad3", 86: "Numpad4", 87: "Numpad5",
    88: "Numpad6", 89: "Numpad7", 90: "F20", 91: "Numpad8", 92: "Numpad9",
    96: "F5", 97: "F6", 98: "F7", 99: "F3", 100: "F8", 101: "F9", 103: "F11", 105: "F13",
    106: "F16", 107: "F14", 109: "F10", 111: "F12", 113: "F15", 114: "Insert", 115: "Home",
    116: "PageUp", 117: "Delete", 118: "F4", 119: "End", 120: "F2", 121: "PageDown", 122: "F1",
    123: "ArrowLeft", 124: "ArrowRight", 125: "ArrowDown", 126: "ArrowUp",
    10: "IntlBackslash", 93: "IntlYen", 94: "IntlRo", 102: "Lang2", 104: "Lang1"
]

private final class InputObserver {
    private var tap: CFMachPort?
    private var pressed = Set<CGKeyCode>()
    private var secureInput = false
    private var timer: Timer?
    private var notifications: [NSObjectProtocol] = []

    func reset() {
        pressed.removeAll()
        emit(["type": "reset"])
    }

    func handle(type: CGEventType, event: CGEvent) {
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            reset()
            if let tap = tap { CGEvent.tapEnable(tap: tap, enable: true) }
            return
        }
        switch type {
        case .keyDown, .keyUp:
            let key = CGKeyCode(event.getIntegerValueField(.keyboardEventKeycode))
            guard let code = keyCodes[key] else { return }
            let down = type == .keyDown
            let repeated = down && (pressed.contains(key) || event.getIntegerValueField(.keyboardEventAutorepeat) != 0)
            if down { pressed.insert(key) } else { pressed.remove(key) }
            emit(["type": "key", "phase": down ? "down" : "up", "code": code, "repeat": repeated])
        case .flagsChanged:
            let key = CGKeyCode(event.getIntegerValueField(.keyboardEventKeycode))
            guard let code = keyCodes[key] else { return }
            // Caps Lock reports a toggled flag rather than a physical release.
            if key == 57 {
                emit(["type": "key", "phase": "down", "code": code, "repeat": false])
                Timer.scheduledTimer(withTimeInterval: 0.09, repeats: false) { _ in
                    emit(["type": "key", "phase": "up", "code": code])
                }
                return
            }
            // Query the physical side, not the aggregate modifier flag. This handles
            // holding the left and right Shift/Control/Option/Command together.
            let down = CGEventSource.keyState(.combinedSessionState, key: key)
            if down == pressed.contains(key) { return }
            if down { pressed.insert(key) } else { pressed.remove(key) }
            emit(["type": "key", "phase": down ? "down" : "up", "code": code, "repeat": false])
        case .leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp, .otherMouseDown, .otherMouseUp:
            let isDown = type == .leftMouseDown || type == .rightMouseDown || type == .otherMouseDown
            let button: String
            if type == .leftMouseDown || type == .leftMouseUp { button = "left" }
            else if type == .rightMouseDown || type == .rightMouseUp { button = "right" }
            else {
                guard event.getIntegerValueField(.mouseEventButtonNumber) == 2 else { return }
                button = "middle"
            }
            emit(["type": "button", "phase": isDown ? "down" : "up", "button": button])
        case .scrollWheel:
            let delta = event.getIntegerValueField(.scrollWheelEventDeltaAxis1)
            if delta != 0 { emit(["type": "wheel", "direction": delta > 0 ? "up" : "down"]) }
        default: break
        }
    }

    func run() -> Int32 {
        let types: [CGEventType] = [.keyDown, .keyUp, .flagsChanged, .leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp, .otherMouseDown, .otherMouseUp, .scrollWheel]
        let mask = types.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << $1.rawValue) }
        let ref = Unmanaged.passUnretained(self).toOpaque()
        guard let eventTap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask, callback: { _, type, event, info in
            if let info = info { Unmanaged<InputObserver>.fromOpaque(info).takeUnretainedValue().handle(type: type, event: event) }
            return Unmanaged.passUnretained(event)
        }, userInfo: ref) else {
            emit(["type": "status", "state": CGPreflightListenEventAccess() ? "error" : "permission-required", "message": "입력 모니터링을 시작하지 못했습니다. 시스템 설정에서 TypeBuddy 입력 모니터링 권한을 확인해주세요."])
            return 2
        }
        tap = eventTap
        guard let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, eventTap, 0) else {
            emit(["type": "status", "state": "error", "message": "입력 이벤트 루프를 만들지 못했습니다."])
            return 3
        }
        CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
        CGEvent.tapEnable(tap: eventTap, enable: true)
        let center = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.willSleepNotification, NSWorkspace.sessionDidResignActiveNotification, NSWorkspace.didWakeNotification, NSWorkspace.sessionDidBecomeActiveNotification] {
            notifications.append(center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in self?.reset() })
        }
        timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            guard let self = self else { return }
            if !CGPreflightListenEventAccess() {
                self.reset()
                emit(["type": "status", "state": "permission-required", "message": "입력 모니터링 권한이 필요합니다. 권한을 허용한 뒤 다시 연결해주세요."])
                CFRunLoopStop(CFRunLoopGetCurrent())
                return
            }
            let secure = IsSecureEventInputEnabled()
            if secure != self.secureInput {
                self.secureInput = secure
                self.reset()
                emit(["type": "status", "state": "ready", "message": secure ? "보안 입력 중에는 키보드 반응이 잠시 멈춥니다." : "키보드와 마우스 입력을 감지하고 있어요."])
            }
        }
        emit(["type": "status", "state": "ready", "message": "키보드와 마우스 입력을 감지하고 있어요."])
        // Electron owns stdin. Its EOF means the parent exited (including a crash),
        // so do not leave a background input observer orphaned.
        DispatchQueue.global(qos: .utility).async {
            _ = FileHandle.standardInput.readDataToEndOfFile()
            exit(0)
        }
        CFRunLoopRun()
        timer?.invalidate()
        for observer in notifications { center.removeObserver(observer) }
        CGEvent.tapEnable(tap: eventTap, enable: false)
        return 0
    }
}

signal(SIGPIPE, SIG_IGN)
if CommandLine.arguments.contains("--self-test") {
    let valid = keyCodes[12] == "KeyQ" && keyCodes[13] == "KeyW" && keyCodes[76] == "NumpadEnter" && keyCodes[36] == "Enter" && keyCodes[54] == "MetaRight"
    emit(["type": "self-test", "ok": valid, "mappedKeys": keyCodes.count])
    exit(valid ? 0 : 1)
}
if CommandLine.arguments.contains("--request-permission") { _ = CGRequestListenEventAccess() }
guard CGPreflightListenEventAccess() else {
    emit(["type": "status", "state": "permission-required", "message": "시스템 설정 → 개인정보 보호 및 보안 → 입력 모니터링에서 TypeBuddy를 허용해주세요."])
    exit(1)
}
exit(InputObserver().run())
