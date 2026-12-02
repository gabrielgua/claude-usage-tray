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

# Restart so autostart points at the installed binary.
pkill -x claude-usage-tr 2>/dev/null || true
sleep 1
setsid nohup "$HOME/.local/bin/claude-usage-tray" >/dev/null 2>&1 &
echo "installed to ~/.local/bin/claude-usage-tray and started"
