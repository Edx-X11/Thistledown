# IRC

Press **+**, **Connect to IRC**, and choose a network or type your own.

- **Signing in:** put your account and password under **Signing in**. They go by SASL, or to NickServ where SASL isn't offered.
- **Finding channels:** **Browse channels** lists the network's own.
- **Commands:** `/join` `/part` `/nick` `/msg` `/me` `/topic` `/whois` `/away` `/op` `/voice` `/kick` `/ban` `/mode` `/invite` `/ns` `/cs` `/quote`. Anything else goes to the server as it is.

## What it supports

TLS with checked certificates, SASL PLAIN, and these from IRCv3 where a server has them: message tags, server time, echo, batches, chat history, typing, replies, reactions, away and account notices. It reconnects and rejoins by itself.

IRC only carries text. Files and calls work in spaces and with friends. Links to pictures stay closed until you press **Show**, so nobody can learn your address by posting one.

There's no bouncer: you're on IRC while Thistledown is open. A bouncer such as soju or ZNC works as the server.

**The web version can't reach Libera.Chat or most other networks**, because browsers don't let a web page open an ordinary IRC connection. Use Thistledown for Windows, Mac or Linux. On a phone, [Libera's own web chat](https://web.libera.chat/gamja/) works. Servers with a WebSocket address, which starts with `wss://`, work in the web version too.

EFnet's servers sign their own certificates, so the connection is encrypted but nobody can prove which server you reached. Don't send a password there that you use elsewhere.

## The Patch

Thistle's open rooms. Nobody runs them and nothing is kept once you leave.
