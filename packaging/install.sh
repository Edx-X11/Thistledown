#!/bin/sh
# Installs Thistledown for you alone: no root needed. Run it from the unpacked folder. ./install.sh --remove takes it away again.
set -e; cd "$(dirname "$0")"; b="$HOME/.local/bin" a="$HOME/.local/share/applications" i="$HOME/.local/share/icons/hicolor/scalable/apps"
if [ "$1" = --remove ]; then rm -f "$b/thistledown" "$a/thistledown.desktop" "$i/thistledown.svg"; echo "Removed. Your chats are still in ~/.config/Thistledown"; exit; fi
mkdir -p "$b" "$a" "$i"; cp thistledown "$b/"; chmod +x "$b/thistledown"; sed "s|^Exec=thistledown|Exec=$b/thistledown|" thistledown.desktop > "$a/thistledown.desktop"; cp icon.svg "$i/thistledown.svg"
command -v update-desktop-database >/dev/null && update-desktop-database "$a" || true; command -v xdg-mime >/dev/null && xdg-mime default thistledown.desktop x-scheme-handler/thistledown || true
echo "Installed. Look for Thistledown in your menu, or run $b/thistledown"
