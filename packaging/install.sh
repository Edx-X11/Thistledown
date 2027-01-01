#!/bin/sh
# Installs EDX Chat for you alone: no root needed. Run it from the unpacked folder. ./install.sh --remove takes it away again.
set -e; cd "$(dirname "$0")"; b="$HOME/.local/bin" a="$HOME/.local/share/applications" i="$HOME/.local/share/icons/hicolor/scalable/apps"
if [ "$1" = --remove ]; then rm -f "$b/edx-chat" "$a/edx-chat.desktop" "$i/edx-chat.svg"; echo "Removed. Your chats are still in ~/.config/EDX Chat"; exit; fi
mkdir -p "$b" "$a" "$i"; cp edx-chat "$b/"; chmod +x "$b/edx-chat"; sed "s|^Exec=edx-chat|Exec=$b/edx-chat|" edx-chat.desktop > "$a/edx-chat.desktop"; cp icon.svg "$i/edx-chat.svg"
command -v update-desktop-database >/dev/null && update-desktop-database "$a" || true; command -v xdg-mime >/dev/null && xdg-mime default edx-chat.desktop x-scheme-handler/edxchat || true
echo "Installed. Look for EDX IRC & Chat in your menu, or run $b/edx-chat"
