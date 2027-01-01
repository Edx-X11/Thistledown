# XMPP

[XMPP](https://xmpp.org/), also called Jabber, is an open network like email. People on different servers can talk to each other.

Press **+**, then **Sign in to XMPP**, and type your address and password. Thistledown asks your server where web apps connect. Some servers don't offer that, or don't say so. If yours has a WebSocket address, type it under **Server**.

## Encryption

The line to your server is always encrypted. The chats themselves **aren't end-to-end encrypted** here, so the servers can read them. Messages other apps encrypt with OMEMO are shown as a line saying so. Turn OMEMO off for that chat in the other app, or [talk as friends in Thistledown](Friends-and-Calls) instead.

Your password is kept so it can connect again: in the program's encrypted folder, or in your browser's storage on the web version. **Sign out** forgets it.

## What works

| | |
|---|---|
| People | Contacts, who's around, adding each other, private chats |
| Rooms | Finding, joining, making (join a name nobody has), passwords, invites, topics |
| Messages | The server's archive, copies from your other devices, replies, changes, taking back, reactions, typing, receipts |
| Files | Uploads to your server's file store. Pictures from others stay as links until you press **Show**, so their server doesn't see your address |
| Commands | `/join` `/leave` `/msg` `/nick` `/topic` `/invite` `/kick` `/ban` `/me` |

Not there: OMEMO, calls, profile pictures, and making an account.
