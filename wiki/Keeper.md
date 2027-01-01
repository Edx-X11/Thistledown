# Keeper

With no server, a message can only reach you from somebody who's online. A keeper is a member of your space that never goes to sleep: it holds the messages and files, and passes them on. Run one on a spare PC, a home server or a NAS with a browser.

```sh
edx-chat --stay "edxchat:join/..." --name "Crew keeper"
```

It needs Chrome, Chromium, Edge or Brave on that computer, and shows no window. After the first time, `edx-chat --stay` is enough. In the list of people it has a **Keeper** badge.

- **It can read the space**, like any member, because it has the invite. Run it somewhere you trust.
- **It keeps every file** shared in the space, so give it room.
- To take it out, remove it like anyone else.

## Starting it with the computer (Linux)

Save this as `~/.config/systemd/user/edx-keeper.service`, then run `systemctl --user enable --now edx-keeper` and `loginctl enable-linger`.

```ini
[Unit]
Description=EDX Chat keeper
[Service]
ExecStart=%h/.local/bin/edx-chat --stay
Restart=always
[Install]
WantedBy=default.target
```

## Your bots, always on

To keep your own bots and IRC connected, run it as yourself: save a backup, open `edx-chat --folder ~/always-on` once, use the backup there, and then run `edx-chat --stay --folder ~/always-on`.
