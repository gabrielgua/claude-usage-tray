#!/usr/bin/env bash
# Per-user install (no sudo): binary in ~/.local/bin, icon and launcher in
# ~/.local/share. Run scripts/build.sh first.
set -euo pipefail
cd "$(dirname "$0")/.."

BIN=src-tauri/target/release/claude-usage-tray
[ -x "$BIN" ] || { echo "build first: scripts/build.sh" >&2; exit 1; }

install -Dm755 "$BIN" "$HOME/.local/bin/claude-usage-tray"
install -Dm644 src-tauri/icons/128x128.png "$HOME/.local/share/icons/hicolor/128x128/apps/claude-usage-tray.png"
install -Dm644 src-tauri/icons/icon.png "$HOME/.local/share/icons/hicolor/512x512/apps/claude-usage-tray.png"
mkdir -p "$HOME/.local/share/applications"
cat > "$HOME/.local/share/applications/claude-usage-tray.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Claude usage
Comment=Claude Code plan usage in the top bar
Exec=$HOME/.local/bin/claude-usage-tray
Icon=claude-usage-tray
Terminal=false
Categories=Utility;
DESKTOP

# Companion GNOME Shell extension: single-click top-bar button.
EXT_UUID=claude-usage-tray@gabrielgua.github.io
EXT_DIR="$HOME/.local/share/gnome-shell/extensions/$EXT_UUID"
mkdir -p "$EXT_DIR"
cp gnome-extension/$EXT_UUID/* "$EXT_DIR/"
if command -v gsettings >/dev/null && gsettings list-schemas | grep -qx org.gnome.shell; then
	enabled=$(gsettings get org.gnome.shell enabled-extensions)
	if [[ "$enabled" != *"'$EXT_UUID'"* ]]; then
		if [[ "$enabled" == "@as []" || "$enabled" == "[]" ]]; then
			gsettings set org.gnome.shell enabled-extensions "['$EXT_UUID']"
		else
			gsettings set org.gnome.shell enabled-extensions "${enabled%]*}, '$EXT_UUID']"
		fi
		echo "enabled the GNOME extension; log out and back in once to load it"
	fi
fi

# Restart so autostart points at the installed binary.
pkill -x claude-usage-tr 2>/dev/null || true
sleep 1
# Start it in its own systemd scope (like apps launched from GNOME), so it
# outlives this shell and whatever terminal or tool ran the installer.
if command -v systemd-run >/dev/null && systemd-run --user --scope --quiet --collect \
	--unit="app-claude-usage-tray-$(date +%s)" -- true 2>/dev/null; then
	systemd-run --user --scope --quiet --collect --unit="app-claude-usage-tray-$(date +%s%N)" \
		-- "$HOME/.local/bin/claude-usage-tray" >/dev/null 2>&1 &
else
	setsid nohup "$HOME/.local/bin/claude-usage-tray" >/dev/null 2>&1 &
fi
echo "installed to ~/.local/bin/claude-usage-tray and started"
