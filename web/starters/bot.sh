#!/bin/sh
# Says one thing in Thistledown, for a timer, a build or a backup script. Needs curl.
#   sh bot.sh general "The backup is done"
ADDR="ADDRESS"
KEY="KEY_HERE"

esc() { printf %s "$1" | sed 's/\\/\\\\/g; s/"/\\"/g' | tr '\n' ' '; }
curl -sS "$ADDR/send" -H "Authorization: Bearer $KEY" -d "{\"channel\": \"$(esc "${1:-general}")\", \"text\": \"$(esc "${2:-Hello from the shell}")\"}"
