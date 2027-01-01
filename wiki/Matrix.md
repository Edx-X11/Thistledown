# Matrix

[Matrix](https://matrix.org/) is an open network of chat servers. An account on one of them can talk to people on all of them.

## Signing in

Press **+**, then **Sign in to Matrix**. Type your server, such as `matrix.org`, or your whole address, such as `@you:example.org`. Then either:

- **Continue** on the server's own page, so Thistledown never sees your password, or
- type your password here. It's sent to your server once and isn't kept.

You can sign in to several accounts. You can't make a new one from here: [matrix.org explains how](https://matrix.org/try-matrix/).

## Encrypted rooms don't work yet

Private chats made in Element are usually end-to-end encrypted, and so are many private rooms. This version **can't read them**. It shows a padlock and counts the messages. It also refuses to write there, so nothing goes out unencrypted by mistake. Most public rooms aren't encrypted.

Chats you start from Thistledown on Matrix aren't end-to-end encrypted either, and it says so first. For something private, [add the person as a friend](Friends-and-Calls) instead.

## What works

| | |
|---|---|
| Rooms | Join, leave, make, find on any server, accept or refuse invites |
| Messages | Formatting, replies, changes, deleting, reactions, pins, mentions, typing |
| Files | Pictures, video, sound, voice messages and anything else your server allows |
| People | Private chats, pictures, who runs the room, ignoring, removing and banning |
| Commands | `/join` `/leave` `/msg` `/nick` `/topic` `/invite` `/kick` `/ban` `/unban` `/me` |

Not there: encryption, calls, threads as separate conversations (their messages show in the room), and who's online. Calls and files of up to 4 GB work [between friends](Friends-and-Calls).

Matrix's own spaces show as groups in the list. Press the account's name for finding rooms, messaging someone and the account's settings, where you can also stop others seeing what you've read.

## WhatsApp, Signal and others, through a bridge

Programs called bridges carry chats from other apps into Matrix rooms. If you run a Matrix server, the [mautrix bridges](https://docs.mau.fi/bridges/) cover WhatsApp, Signal and several more. Their rooms then show up here like any others. Before you start:

- The bridge links to your account as an extra device, so **whoever runs it can read those chats**. Run your own.
- Leave encryption off in the bridge's settings, or this version can't open its rooms.
- Neither company supports this. Read the bridge's page about the risk to your account first.

Nobody has tried this with Thistledown yet.
