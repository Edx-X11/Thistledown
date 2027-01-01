#!/bin/sh
# Makes the key that signs the Android app, once, and can hand it to GitHub.   sh android/key.sh
# Every update has to be signed with the same key, so keep the two files it makes somewhere safe and private.
set -eu
to="${1:-$HOME/thistledown-key}"; repo=Edx-X11/Thistledown; name=thistledown
command -v keytool >/dev/null && keytool -help >/dev/null 2>&1 || { echo "This needs Java. Get it from https://adoptium.net and run this again."; exit 1; }
if [ -e "$to/key.jks" ]; then echo "There's a key in $to already, so that one is used."; else
  mkdir -p "$to"; chmod 700 "$to"; umask 077
  pass=$(head -c 300 /dev/urandom | base64 | LC_ALL=C tr -dc 'A-Za-z0-9' | cut -c1-40) # a set amount: a Mac's tr doesn't always stop by itself
  [ ${#pass} = 40 ] || { echo "The password couldn't be made."; exit 1; }
  printf %s "$pass" > "$to/password.txt"
  keytool -genkeypair -storetype PKCS12 -keystore "$to/key.jks" -alias $name -keyalg RSA -keysize 4096 -validity 14600 -dname "CN=Thistledown, O=RBIndustries" -storepass:file "$to/password.txt" 2>/dev/null
fi
keytool -list -keystore "$to/key.jks" -alias $name -storepass:file "$to/password.txt" >/dev/null
echo; echo "The key is in $to"; echo "Back up that folder now. If it's lost, nobody can update the Android app any more, and never put it in the repository."; echo
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  printf 'Give it to GitHub now, for %s? [y/N] ' "$repo"; read -r a || a=n
  case "$a" in [yY]*)
    base64 < "$to/key.jks" | tr -d '\n' | gh secret set ANDROID_KEYSTORE_BASE64 -R $repo
    gh secret set ANDROID_KEYSTORE_PASSWORD -R $repo < "$to/password.txt"; printf %s $name | gh secret set ANDROID_KEY_ALIAS -R $repo
    echo "Done. Releases are signed with it from now on."; exit 0 ;;
  esac
fi
base64 < "$to/key.jks" | tr -d '\n' > "$to/for-github.txt"
echo "On https://github.com/$repo/settings/secrets/actions make these three, with New repository secret:"
echo "  ANDROID_KEYSTORE_BASE64    everything in $to/for-github.txt"; echo "  ANDROID_KEYSTORE_PASSWORD  what's in $to/password.txt"; echo "  ANDROID_KEY_ALIAS          $name"
