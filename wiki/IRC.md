# IRC

Press **+**, **Connect to IRC**, and choose a network or type your own.

- **Signing in:** put your account and password under **Signing in**. They go by SASL, or to NickServ where SASL isn't offered.
- **Finding channels:** **Browse channels** lists the network's own.
- **Commands:** `/join` `/part` `/nick` `/msg` `/me` `/topic` `/whois` `/away` `/op` `/voice` `/kick` `/ban` `/mode` `/invite` `/ns` `/cs` `/quote`. Anything else goes to the server as it is.

## What it supports

TLS with checked certificates, SASL PLAIN, and these from IRCv3 where a server has them: message tags, server time, echo, batches, chat history, typing, replies, reactions, away and account notices. It reconnects and rejoins by itself.

IRC only carries text. Files and calls work in spaces and with friends. Links to pictures stay closed until you press **Show**, so nobody can learn your address by posting one.

You're on IRC while Thistledown is open on your computer. A bouncer such as soju or ZNC works as the server too.

## On your phone

The [Android app](Android) connects to IRC by itself. The rest of this is for an iPhone, or the web version.

Browsers don't let a web page open an ordinary IRC connection, so a phone gets Libera.Chat and the other networks through Thistledown on your computer:

1. On your computer, set up your networks as usual, and save a backup under **Settings, Backup**.
2. On your phone, open the [web version](https://edx-x11.github.io/Thistledown/app/) and choose **I have a backup** on the first screen.
3. Keep Thistledown open on the computer.

Your networks appear on the phone by themselves. Both devices are one person on IRC: one nickname and the same channels. What you missed is filled in when you open the phone, from what your computer heard. You can add networks, join and leave from the phone too.

The two find each other with a secret that only devices with your account can work out, and what goes between them is encrypted. To stop it, turn off **Let my other devices use IRC through this one** under **Settings, Privacy and network** on the computer. For a computer that's always on, see [Keeper](Keeper).

Without a computer or the Android app, [Libera's own web chat](https://web.libera.chat/gamja/) works on a phone, and servers with a WebSocket address, which starts with `wss://`, work in the web version directly.

EFnet's servers sign their own certificates, so the connection is encrypted but nobody can prove which server you reached. Don't send a password there that you use elsewhere.

## The Patch

Thistle's open rooms. Nobody runs them and nothing is kept once you leave.
