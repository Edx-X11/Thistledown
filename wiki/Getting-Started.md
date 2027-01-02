# Getting started

1. Open Thistledown and type your name. That makes your account, which is a key on your device.
2. Press **+** to make a space, or to paste an invite or friend code.
3. Save a backup under **Settings, Backup**. Nobody can reset an account that has no server.

## Opening it the first time

- **Mac:** unzip it and open **Thistledown**. If macOS stops it, go to **System Settings, Privacy & Security** and press **Open Anyway**. It isn't signed with a paid Apple certificate.
- **Windows:** unzip it and open **Thistledown.exe**. If you see "Windows protected your PC", press **More info**, then **Run anyway**.
- **Linux and FreeBSD:** unpack it and run `./install.sh`, or just run `./thistledown`.
- **Android:** download the `.apk` and open it. [Step by step](Android)
- **iPhone:** open the web version in Safari, press **Share**, then **Add to Home Screen**.

The program opens a window in Chrome, Edge, Brave or Chromium if you have one, and a tab in your usual browser if not. It stops by itself about a minute and a half after you close that window.

## On two devices

Save a backup on one and use it on the other. Both stay you, and they catch each other up when both are open.

## What has been tried

| What | Tried |
|---|---|
| Linux, Chromium | Everything in the automated tests: two and three people, calls, files, IRC |
| The web version, Chromium | The same, apart from IRC |
| Windows and Mac | The program builds and its own tests pass on both. The window and calls haven't been tried there by the tests |
| Matrix and XMPP | Against small stand-in servers made for the tests, not with a real account |
| FreeBSD | Built, not yet run |
| Firefox | Messages, pictures and calls, with Firefox and with Chrome |
| Safari | Its engine on Linux: messages, pictures, and hearing and seeing others. Talking from it hasn't been tried |
| Android | The app on Android 14 and 16 emulators. Not on a real phone by the tests |
| Real games, Spotify, and music on a Mac or Windows | Not yet: the tests use a pretend game and a pretend player on Linux |
| Public relays and real IRC networks | Not by the tests, which use stand-ins on the same computer |
