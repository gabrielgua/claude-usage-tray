#!/usr/bin/env bash
# Tests the GNOME extension against a real (headless) GNOME Shell without
# logging out: a private session bus and private XDG dirs, so the user's
# settings and running session are never touched. Starts the shell with the
# extension, runs the release app with fake cached usage (no network), then
# shows the hover card, clicks the button, and saves screenshots to .tmp/ext-test/.
#   scripts/build.sh && scripts/test-extension.sh
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
[ -x "$REPO/src-tauri/target/release/claude-usage-tray" ] || { echo "build first: scripts/build.sh" >&2; exit 1; }
OUT="$REPO/.tmp/ext-test"
T="$(mktemp -d)"
trap 'rm -rf -- "$T"' EXIT
mkdir -p "$OUT" "$T/run" "$T/claude" "$T/cache/claude-usage-tray" "$T/config/glib-2.0/settings" "$T/data/gnome-shell/extensions/unsafe@test.local"
chmod 700 "$T/run"

UUID=claude-usage-tray@gabrielgua.github.io
cp -r "$REPO/gnome-extension/$UUID" "$T/data/gnome-shell/extensions/"
# Test-only helper: unsafe mode lets us use Shell.Eval and Screenshot.
cat > "$T/data/gnome-shell/extensions/unsafe@test.local/metadata.json" <<'EOF'
{"uuid": "unsafe@test.local", "name": "unsafe (test only)", "description": "test", "shell-version": ["48", "49", "50"]}
EOF
cat > "$T/data/gnome-shell/extensions/unsafe@test.local/extension.js" <<'EOF'
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
export default class Unsafe extends Extension {
	enable() { global.context.unsafe_mode = true; }
	disable() { global.context.unsafe_mode = false; }
}
EOF
cat > "$T/config/glib-2.0/settings/keyfile" <<EOF
[org/gnome/shell]
enabled-extensions=['$UUID', 'unsafe@test.local']
disable-user-extensions=false
welcome-dialog-last-shown-version='999'
EOF
now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
cat > "$T/cache/claude-usage-tray/last-usage.json" <<EOF
{"plan":"Team · Max 5x","session":{"utilization":62.0,"resetsAt":"$(date -u -d '+108 min' +%Y-%m-%dT%H:%M:%SZ)"},"week":{"utilization":31.0,"resetsAt":"$(date -u -d '+5 days' +%Y-%m-%dT%H:%M:%SZ)"},"extraUsage":null,"updatedAt":"$now"}
EOF
echo "{\"claudeAiOauth\":{\"accessToken\":\"test\",\"expiresAt\":$(( ($(date +%s) + 86400) * 1000 )),\"subscriptionType\":\"team\",\"rateLimitTier\":\"default_claude_max_5x\"}}" > "$T/claude/.credentials.json"

# Isolation is set BEFORE the private bus starts, so services it activates inherit it.
export XDG_CONFIG_HOME="$T/config" XDG_DATA_HOME="$T/data" XDG_CACHE_HOME="$T/cache" XDG_RUNTIME_DIR="$T/run"
export CLAUDE_CONFIG_DIR="$T/claude" GSETTINGS_BACKEND=keyfile
unset DISPLAY WAYLAND_DISPLAY

dbus-run-session -- bash -s "$REPO" "$T" "$OUT" "$UUID" <<'INNER'
REPO="$1"; T="$2"; OUT="$3"; UUID="$4"
gnome-shell --headless --virtual-monitor 1280x720 --wayland --wayland-display ext-test > "$T/shell.log" 2>&1 &
shell=$!
for _ in $(seq 1 40); do
	gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.freedesktop.DBus.Properties.Get org.gnome.Shell ShellVersion >/dev/null 2>&1 && break
	sleep 0.5
done
sleep 3
WAYLAND_DISPLAY=ext-test GDK_BACKEND=wayland RUST_LOG=claude_usage_tray=debug "$REPO/src-tauri/target/release/claude-usage-tray" > "$T/app.log" 2>&1 &
app=$!
sleep 6
ev() { gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "const b = Main.panel.statusArea['$UUID']; $1"; }
# Just the value: gdbus prints (true, '"value"').
val() { ev "$1" | sed -E "s/^\(true, '\"?//; s/\"?'\)\$//"; }
shot() { gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell/Screenshot --method org.gnome.Shell.Screenshot.ScreenshotArea 880 0 400 200 false "$OUT/$1" >/dev/null; }
state=$(gdbus call --session --dest org.gnome.Shell.Extensions --object-path /org/gnome/Shell/Extensions --method org.gnome.Shell.Extensions.GetExtensionInfo "$UUID" | grep -o "'state': <[^>]*>")
echo "extension      $state (1 = active)"
echo "button         $(ev 'b ? [b.visible, b._label.text].join(" | ") : "missing"')"
shot bar.png
# A virtual pointer gives real hover events.
ev 'const {Clutter} = imports.gi; globalThis.testPointer = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE); "ok"' >/dev/null
point() { ev "testPointer.notify_absolute_motion(imports.gi.GLib.get_monotonic_time(), $1); 'ok'" >/dev/null; }
over='...b.get_transformed_position().map((v, i) => v + b.get_transformed_size()[i] / 2)'
point "$over"
sleep 0.8
echo "hover card     $(ev '[b._peek.visible, b._peek.opacity].join(" | ")') (expect true | 255)"
shot hover.png
point "640, 400"
sleep 0.5
click() {
	point "$1"
	ev "const {Clutter} = imports.gi; const t = imports.gi.GLib.get_monotonic_time(); testPointer.notify_button(t, Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED); testPointer.notify_button(t + 50000, Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED); 'ok'" >/dev/null
}
is_open() { val 'String(!!b._popoverOpen)'; }
focused='(global.display.focus_window?.get_wm_class() ?? global.display.focus_window?.get_gtk_application_id() ?? "none")'
click "$over"
sleep 1.5
echo "click button   open: $(is_open), focus: $(val "$focused") (expect true, claude-usage-tray)"
echo "hover, open    $(val 'String(b._peek.visible)') (expect false)"
shot hover-open.png
click "$(val 'const r = b._popoverWindow().get_frame_rect(); [r.x + r.width / 2, r.y + 60].join(", ")')"
sleep 0.8
echo "click inside   open: $(is_open) (expect true)"
click "40, 690"
sleep 0.8
echo "click desktop  open: $(is_open) (expect false)"
click "$over"
sleep 1.5
click "300, $(val 'String(Math.round(Main.panel.height / 2))')"
sleep 0.8
echo "click top bar  open: $(is_open) (expect false)"
grep -q "companion extension registered" "$T/app.log" && echo "app            extension registered" || echo "app            extension NOT registered"
grep -q "popover height" "$T/app.log" && echo "click          popover opened" || echo "click          popover did NOT open"
kill $app $shell 2>/dev/null
sleep 1
errors=$(grep -E "JS ERROR|Gjs-CRITICAL|$UUID.*(Error|error)" "$T/shell.log" || true)
[ -n "$errors" ] && { echo "--- shell errors ---"; echo "$errors"; } || echo "shell log      no extension errors"
INNER
echo "screenshots in $OUT"
