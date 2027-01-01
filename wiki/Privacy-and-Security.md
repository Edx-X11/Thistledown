# Privacy and security

Nobody outside the project has reviewed this yet. If someone could be hurt by a leak, use Signal.

## What's protected

- **Between devices:** everything goes over WebRTC, which is always encrypted (DTLS and SRTP). Each side signs its half of the introduction, so nobody can step in between.
- **Through a relay:** the text is sealed with AES-256-GCM first, with a key from the space or from you and your friend.
- **Who said it:** every message is signed (ECDSA P-256) and every app checks.
- **On your disk:** with the program, everything is under AES-256-GCM and the key is in your system's keyring, or in a file beside it where there isn't one. The web version keeps things in the browser without that.

## Who can see what

| Who | Sees |
|---|---|
| People you connect to | Your IP address, profile and what you send |
| Relays (public Nostr ones) | Your IP address, when you're active, and sealed data |
| Cloudflare and Google's STUN servers | Your IP address, when you connect to someone |
| Your local network | That EDX Chat is running, and sealed data |
| RBIndustries | Nothing. There's no server, account or counting |

## What it can't do

- **A space has one key, and everyone with the invite has it.** Someone you remove is ignored and cut off by everyone's app, but with a changed app they could still read text that goes through relays. For a real fresh start, make a new space.
- **Keys don't change over time.** If a space's invite or your account key is stolen, somebody who recorded sealed relay traffic could read it. Signal and Matrix protect against that; this doesn't.
- **Deleting asks everyone's app to hide a message.** It can't make them forget it.
- **Times and years are what each person's device says.**

## Blocking

Blocked people can't connect to you, and you don't see what they say in shared spaces.

## Reporting a problem

Use **Security, Report a vulnerability** on the GitHub repository.
