#define UNICODE
#define _UNICODE
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <wtsapi32.h>
#include <cstdio>
#include <cstring>
#include <set>
#include <string>
#include <thread>
#include <vector>

// Raw Input is observed without suppressing the target application's normal input.
// No characters are composed, recorded or written to disk.
static std::set<unsigned int> pressed;

static void reset() { pressed.clear(); std::puts("{\"type\":\"reset\"}"); }
static void status(const char* state, const char* message) {
    std::printf("{\"type\":\"status\",\"state\":\"%s\",\"message\":\"%s\"}\n", state, message);
}

static std::string physicalCode(USHORT scan, USHORT flags, USHORT vkey) {
    const bool ext = (flags & RI_KEY_E0) != 0;
    if (flags & RI_KEY_E1) return vkey == VK_PAUSE ? "Pause" : "";
    if (ext) {
        switch (scan) {
            case 0x1c: return "NumpadEnter"; case 0x1d: return "ControlRight";
            case 0x35: return "NumpadDivide"; case 0x37: return "PrintScreen";
            case 0x38: return "AltRight"; case 0x47: return "Home";
            case 0x48: return "ArrowUp"; case 0x49: return "PageUp";
            case 0x4b: return "ArrowLeft"; case 0x4d: return "ArrowRight";
            case 0x4f: return "End"; case 0x50: return "ArrowDown";
            case 0x51: return "PageDown"; case 0x52: return "Insert";
            case 0x53: return "Delete"; case 0x5b: return "MetaLeft";
            case 0x5c: return "MetaRight"; case 0x5d: return "ContextMenu";
            // Fake E0 Shift packets accompany PrintScreen; do not report them.
            default: return "";
        }
    }
    switch (scan) {
        case 0x01: return "Escape";
        case 0x02: return "Digit1"; case 0x03: return "Digit2"; case 0x04: return "Digit3";
        case 0x05: return "Digit4"; case 0x06: return "Digit5"; case 0x07: return "Digit6";
        case 0x08: return "Digit7"; case 0x09: return "Digit8"; case 0x0a: return "Digit9";
        case 0x0b: return "Digit0"; case 0x0c: return "Minus"; case 0x0d: return "Equal";
        case 0x0e: return "Backspace"; case 0x0f: return "Tab";
        case 0x10: return "KeyQ"; case 0x11: return "KeyW"; case 0x12: return "KeyE";
        case 0x13: return "KeyR"; case 0x14: return "KeyT"; case 0x15: return "KeyY";
        case 0x16: return "KeyU"; case 0x17: return "KeyI"; case 0x18: return "KeyO";
        case 0x19: return "KeyP"; case 0x1a: return "BracketLeft"; case 0x1b: return "BracketRight";
        case 0x1c: return "Enter"; case 0x1d: return "ControlLeft";
        case 0x1e: return "KeyA"; case 0x1f: return "KeyS"; case 0x20: return "KeyD";
        case 0x21: return "KeyF"; case 0x22: return "KeyG"; case 0x23: return "KeyH";
        case 0x24: return "KeyJ"; case 0x25: return "KeyK"; case 0x26: return "KeyL";
        case 0x27: return "Semicolon"; case 0x28: return "Quote"; case 0x29: return "Backquote";
        case 0x2a: return "ShiftLeft"; case 0x2b: return "Backslash";
        case 0x2c: return "KeyZ"; case 0x2d: return "KeyX"; case 0x2e: return "KeyC";
        case 0x2f: return "KeyV"; case 0x30: return "KeyB"; case 0x31: return "KeyN";
        case 0x32: return "KeyM"; case 0x33: return "Comma"; case 0x34: return "Period";
        case 0x35: return "Slash"; case 0x36: return "ShiftRight"; case 0x37: return "NumpadMultiply";
        case 0x38: return "AltLeft"; case 0x39: return "Space"; case 0x3a: return "CapsLock";
        case 0x45: return "NumLock"; case 0x46: return "ScrollLock";
        case 0x47: return "Numpad7"; case 0x48: return "Numpad8"; case 0x49: return "Numpad9";
        case 0x4a: return "NumpadSubtract"; case 0x4b: return "Numpad4"; case 0x4c: return "Numpad5";
        case 0x4d: return "Numpad6"; case 0x4e: return "NumpadAdd"; case 0x4f: return "Numpad1";
        case 0x50: return "Numpad2"; case 0x51: return "Numpad3"; case 0x52: return "Numpad0";
        case 0x53: return "NumpadDecimal"; case 0x56: return "IntlBackslash";
        default:
            if (scan >= 0x3b && scan <= 0x44) return "F" + std::to_string(scan - 0x3a);
            if (scan == 0x57) return "F11";
            if (scan == 0x58) return "F12";
            if (vkey >= VK_F13 && vkey <= VK_F24) return "F" + std::to_string(vkey - VK_F1 + 1);
            return "";
    }
}

static void button(const char* name, bool down) {
    std::printf("{\"type\":\"button\",\"phase\":\"%s\",\"button\":\"%s\"}\n", down ? "down" : "up", name);
}

static LRESULT CALLBACK windowProc(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
    if (message == WM_INPUT) {
        UINT size = 0;
        if (GetRawInputData(reinterpret_cast<HRAWINPUT>(lparam), RID_INPUT, nullptr, &size, sizeof(RAWINPUTHEADER)) != 0 || size == 0 || size > 65536) return DefWindowProc(window, message, wparam, lparam);
        std::vector<BYTE> buffer(size);
        if (GetRawInputData(reinterpret_cast<HRAWINPUT>(lparam), RID_INPUT, buffer.data(), &size, sizeof(RAWINPUTHEADER)) != size) return DefWindowProc(window, message, wparam, lparam);
        const RAWINPUT* input = reinterpret_cast<const RAWINPUT*>(buffer.data());
        if (input->header.dwType == RIM_TYPEKEYBOARD) {
            const RAWKEYBOARD& key = input->data.keyboard;
            if (key.VKey != 255 && key.MakeCode != 0xff) {
                const std::string code = physicalCode(key.MakeCode, key.Flags, key.VKey);
                if (!code.empty()) {
                    const unsigned int id = key.MakeCode | ((key.Flags & (RI_KEY_E0 | RI_KEY_E1)) << 16);
                    const bool up = (key.Flags & RI_KEY_BREAK) != 0;
                    const bool repeat = !up && pressed.find(id) != pressed.end();
                    if (up) pressed.erase(id); else pressed.insert(id);
                    std::printf("{\"type\":\"key\",\"phase\":\"%s\",\"code\":\"%s\",\"repeat\":%s}\n", up ? "up" : "down", code.c_str(), repeat ? "true" : "false");
                }
            }
        } else if (input->header.dwType == RIM_TYPEMOUSE) {
            const USHORT flags = input->data.mouse.usButtonFlags;
            if (flags & RI_MOUSE_LEFT_BUTTON_DOWN) button("left", true);
            if (flags & RI_MOUSE_LEFT_BUTTON_UP) button("left", false);
            if (flags & RI_MOUSE_RIGHT_BUTTON_DOWN) button("right", true);
            if (flags & RI_MOUSE_RIGHT_BUTTON_UP) button("right", false);
            if (flags & RI_MOUSE_MIDDLE_BUTTON_DOWN) button("middle", true);
            if (flags & RI_MOUSE_MIDDLE_BUTTON_UP) button("middle", false);
            if (flags & RI_MOUSE_WHEEL) {
                const SHORT delta = static_cast<SHORT>(input->data.mouse.usButtonData);
                if (delta != 0) std::printf("{\"type\":\"wheel\",\"direction\":\"%s\"}\n", delta > 0 ? "up" : "down");
            }
        }
        return DefWindowProc(window, message, wparam, lparam);
    }
    if (message == WM_INPUT_DEVICE_CHANGE || message == WM_POWERBROADCAST || message == WM_WTSSESSION_CHANGE) reset();
    if (message == WM_DESTROY) { PostQuitMessage(0); return 0; }
    return DefWindowProc(window, message, wparam, lparam);
}

int main(int argc, char** argv) {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    if (argc > 1 && std::strcmp(argv[1], "--self-test") == 0) {
        const bool valid = physicalCode(0x10, 0, 0) == "KeyQ" && physicalCode(0x1c, RI_KEY_E0, 0) == "NumpadEnter" && physicalCode(0x1d, RI_KEY_E0, 0) == "ControlRight" && physicalCode(0x48, 0, 0) == "Numpad8" && physicalCode(0x48, RI_KEY_E0, 0) == "ArrowUp";
        std::printf("{\"type\":\"self-test\",\"ok\":%s}\n", valid ? "true" : "false");
        return valid ? 0 : 1;
    }
    const HINSTANCE instance = GetModuleHandle(nullptr);
    const wchar_t* className = L"TypeBuddyPassiveInput";
    WNDCLASS windowClass{};
    windowClass.lpfnWndProc = windowProc;
    windowClass.hInstance = instance;
    windowClass.lpszClassName = className;
    if (!RegisterClass(&windowClass)) { status("error", "Cannot register the input observer window."); return 2; }
    // An invisible normal window also receives power/session broadcast messages.
    const HWND window = CreateWindowEx(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, className, L"", WS_POPUP, 0, 0, 0, 0, nullptr, nullptr, instance, nullptr);
    if (!window) { status("error", "Cannot create the input observer window."); return 3; }
    WTSRegisterSessionNotification(window, NOTIFY_FOR_THIS_SESSION);
    RAWINPUTDEVICE devices[2] = {{0x01, 0x06, RIDEV_INPUTSINK | RIDEV_DEVNOTIFY, window}, {0x01, 0x02, RIDEV_INPUTSINK | RIDEV_DEVNOTIFY, window}};
    if (!RegisterRawInputDevices(devices, 2, sizeof(RAWINPUTDEVICE))) { status("error", "Cannot register background keyboard and mouse observation."); DestroyWindow(window); return 4; }
    status("ready", "Keyboard and mouse input monitoring is ready.");
    // Parent owns stdin; EOF shuts down the hidden observer after a parent crash.
    std::thread([window] { while (std::getchar() != EOF) {} PostMessage(window, WM_CLOSE, 0, 0); }).detach();
    MSG message{};
    int result;
    while ((result = GetMessage(&message, nullptr, 0, 0)) > 0) { TranslateMessage(&message); DispatchMessage(&message); }
    WTSUnRegisterSessionNotification(window);
    reset();
    return result < 0 ? 5 : 0;
}
