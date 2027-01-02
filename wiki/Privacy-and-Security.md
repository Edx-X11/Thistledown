# Privacy and security

Nobody outside the project has reviewed this yet. If someone could be hurt by a leak, use Signal.

## What's protected

- **Between devices:** everything goes over WebRTC, which is always encrypted (DTLS and SRTP). Each side signs its half of the introduction, so nobody can step in between.
- **Through a relay:** the text is sealed with AES-256-GCM first, with a key from the space or from you and your friend.
- **Who said it:** every message is signed (ECDSA P-256) and every app checks.
- **On your disk:** with the program, everything is under AES-256-GCM and the key is in your system's keyring, or in a file beside it where there isn't one. On Android it's in the phone's Keystore. The web version keeps things in the browser without that.

## Who can see what

| Who | Sees |
|---|---|
| People you connect to | Your IP address, profile and what you send |
| Relays (public Nostr ones) | Your IP address, when you're active, and sealed data |
| Cloudflare and Google's STUN servers | Your IP address, when you connect to someone |
| Your Matrix server, if you sign in to one | Your IP address, when you're active, and everything in rooms that aren't end-to-end encrypted. So can the servers of others in the room |
| Your XMPP server, if you sign in to one | Your IP address, when you're active, and your chats there. So can the servers of the people you talk to |
| Twitch, if you open a channel | Your IP address and which channels you read |
| Your local network | That Thistledown is running, and sealed data |
| GitHub, Bluesky, Cloudflare's DNS | Only if you press **Check** on someone's connections: your IP address and the name you looked up |
| Spotify's picture server | Only if you show your music: a request for the cover, from the device that's playing it |
| GitHub | Your IP address, once a day, when the program or the Android app asks for the newest version. Turn it off under **Settings, About** |
| RBIndustries | Nothing. There's no server, account or counting |

## What it can't do

- **It can't take back what somebody already has.** When the owner or an admin removes someone, the space gets a new key, sealed for each person who stays. The old invite stops working and the one who left can't read anything new. Their copy of what came before stays with them. A moderator can remove someone, but not change the key.
- **People who were away** get the new key from anyone who has it, for a month. After that they need a new invite.
- **Keys don't change by themselves.** If a space's invite or your account key is stolen, somebody who recorded sealed relay traffic could read it. Signal and Matrix protect against that; this doesn't.
- **Deleting asks everyone's app to hide a message.** It can't make them forget it.
- **Times and years are what each person's device says.**

## Hiding your IP address

Save a TURN server under **Settings, Privacy and network**, then turn on **Hide my IP address from people**. They see the server's address instead. Relays and the server itself still see yours.

## What you're doing

Nothing is noticed or shared until you turn it on, and each space can be left out. The list of running programs stays on your device: only the name of a match is shared.

## Themes from other people

A theme can change how things look, and nothing else. Its CSS can't load anything from the web, because a stylesheet that could would be able to send out what's on your screen. **Ctrl or ⌘, Shift and 0** takes every theme off.

## Blocking

Blocked people can't connect to you, and you don't see what they say in shared spaces.

## Reporting a problem

Use **Security, Report a vulnerability** on the GitHub repository.
