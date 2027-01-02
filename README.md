<p align="center"><img src="docs/icon.png" alt="Thistledown icon" width="96"></p>

<h1 align="center">Thistledown</h1>

<p align="center"><b>Straight to your friends.</b><br>
Spaces, calls and files that go straight between friends. IRC, Matrix, XMPP and Twitch chat live here too.<br>
Themed with <a href="https://github.com/Edx-X11/E_DX-Rose">E_DX Rose</a>, scripted in <a href="https://script.etworks.xyz/">RBIScript</a>, with the Patch from <a href="https://github.com/Edx-X11/Thistle">Thistle</a>.</p>

<p align="center"><a href="https://edx-x11.github.io/Thistledown/app/">Open it in your browser</a> · <a href="https://github.com/Edx-X11/Thistledown/releases/latest">Downloads</a> · <a href="https://github.com/Edx-X11/Thistledown/wiki">Guide</a></p>

Thistledown is the fluff that carries a thistle's seeds from place to place on the wind. Your messages travel the same way, straight from your device to your friends' whenever the two can connect.

<p align="center"><img src="docs/space.png" alt="A space with channels, a picture, a shared file and a dice bot" width="820"></p>

## What's in it

- **Spaces.** Send a link and people are in, with nothing to install. Channels, roles, pins, replies, reactions and invites, laid out the way you're used to. A space lives on its members' devices, so there's no server to rent.
- **Calls.** Voice channels, video and screen sharing with sound, up to 4K at 60 a second if your connection can take it, sent only to people who watch. Whisper to one person, turn someone up to 200%, or keep a video on top of your game.
- **Media.** Pictures, GIFs, video, music, voice messages and any file up to 4 GB. Big ones come from several people at once.
- **Friends.** Private chats and calls, encrypted with a key only the two of you can work out.
- **IRC.** TLS, SASL, server history, typing, replies and reactions where the network has them, channel browsing, straight from the Android app, nick colours and mIRC formatting.
- **Matrix.** Sign in to matrix.org or any other server. Rooms, private chats, files, replies and reactions. Encrypted rooms can't be read yet. [How](wiki/Matrix.md)
- **XMPP.** Private chats and rooms on any Jabber server that lets web apps in. [How](wiki/XMPP.md)
- **Twitch chat.** Read any channel, emotes and all, without an account. [How](wiki/Twitch.md)
- **Extras**, built in, that people add to other apps with mods: music controls, clean links, saved messages and reminders, word swaps, coloured code, zooming, and who joined a call read aloud.
- **Rich presence.** What you're playing, hearing or making: by hand, from a script, or noticed by itself if you turn that on. Games that support Discord's rich presence work while Discord is closed. Spotify shows the song, a moving bar and a link. [How](wiki/Rich-Presence.md)
- **Profile styles.** Design your own card in RBIScript and CSS. Others see it; it can't touch anything else. [How](wiki/Profile-Styles.md)
- **Game servers.** Put yours on your profile, or a space's in its list, with who's playing right now. Minecraft, Bedrock and Steam games. [How](wiki/Game-Servers.md)
- **Connections.** Your domain, GitHub, Steam, VRChat, Minecraft and more on your profile. Domains, GitHub and Bluesky can be proved.
- **Threads**, so a side topic doesn't bury the channel.
- **The Patch.** The same open rooms as people in Thistle and Thistle Mail.
- **Profiles.** GIF pictures, two-colour themes, bios, badges you make yourself or are given, one for your years here, and a nickname for each space.
- **Emoji.** Make your own for a space, moving ones too, and use them anywhere.
- **Bots and commands** in RBIScript. Six are ready to switch on. [Write one](wiki/Bots-and-Scripts.md), or use [Python, JavaScript or any other language](wiki/Bots-in-Any-Language.md).
- **Themes.** Thistle's moods, eight full themes, your own in RBIScript that can react to the time, the space and calls, your own background behind frosted glass, and your own CSS on top. Shared screens and videos light up what's around them. [Make one](wiki/Themes.md)

| | |
|---|---|
| <img src="docs/call.png" alt="A video call in a voice channel"> | <img src="docs/irc.png" alt="An IRC channel"> |
| **Calls** in a voice channel | **IRC** in the same window |
| <img src="docs/profile-full.png" alt="A profile with a game, connections and badges"> | <img src="docs/glow.png" alt="A shared screen lighting up the window around it"> |
| **Profiles** with rich presence and connections | **Glow** around a shared screen |
| <img src="docs/theme-aurora.png" alt="The Aurora theme"> | <img src="docs/theme-terminal.png" alt="The Terminal theme"> |
| **Aurora** | **Terminal** |

## Good to know

Having no server is the point, and it has a price:

- **Messages need somebody to be online to receive them.** They pass through anyone in the space. Leave [a keeper](wiki/Keeper.md) running on a spare computer and it's always somebody.
- **Files and calls need a direct connection.** Most home networks allow one. Where they don't, text still arrives through a relay, and a TURN server of your own fixes the rest.
- **People you connect to can see your IP address**, which shows roughly where you are.
- **Calls suit small groups**, since everyone sends to everyone. Video has been tested with three.
- **Nobody can reset your account.** Save a backup.
- **Removing someone changes the space's key**, so their invite stops working. What they already have stays with them. [More](wiki/Privacy-and-Security.md)
- **It isn't Discord's network.** Discord accounts, servers and bots don't connect to it.

The encryption uses standard parts, but nobody outside the project has reviewed how they're put together.

## Where it runs

| System | How |
|---|---|
| Windows 10 and 11, macOS 13+, Linux, FreeBSD | The program. It opens as its own window in Chrome, Edge, Brave or Chromium, or as a tab in your usual browser |
| Android 8 and newer | [The app](wiki/Android.md). IRC straight from the phone, and it stays connected with the app closed |
| iPhone and everything else | The web version, which has everything except finding people on a local network. Ordinary IRC servers come through Thistledown on your computer |

The tests run on Linux with Chromium, on Android emulators, and with Firefox and Safari's engine. [What has been tried where](wiki/Getting-Started.md#what-has-been-tried)

## Build it

You need [Go](https://go.dev/) 1.24 or newer. There are no other dependencies.

```sh
go build ./cmd/thistledown && ./thistledown
```

`tools/build.sh` makes every download and `tools/site.sh` the web version. To try it with yourself, open a second person with `./thistledown --folder /tmp/someone-else`.

## How it's put together

```mermaid
flowchart LR
  subgraph You["Your device"]
    W["Window: chat, calls, RBIScript"] <--> E["Program, in Go"]
    E <--> D[("Encrypted folder")]
  end
  W <-->|"WebRTC: messages, files, voice, video"| F["Friends"]
  W -.->|"sealed introductions"| R["Public Nostr relays"]
  E -.->|"sealed introductions"| L["Your local network"]
  E <-->|"TLS"| I["IRC networks"]
  W <-->|"HTTPS"| M["Your Matrix or XMPP server, Twitch"]
```

[How it works](wiki/How-It-Works.md), step by step.

## The guide

[Getting started](wiki/Getting-Started.md) · [Spaces](wiki/Spaces.md) · [Friends and calls](wiki/Friends-and-Calls.md) · [IRC](wiki/IRC.md) · [Matrix](wiki/Matrix.md) · [XMPP](wiki/XMPP.md) · [Twitch](wiki/Twitch.md) · [Rich presence](wiki/Rich-Presence.md) · [Game servers](wiki/Game-Servers.md) · [Bots and scripts](wiki/Bots-and-Scripts.md) · [Bots in any language](wiki/Bots-in-Any-Language.md) · [Themes](wiki/Themes.md) · [Keeper](wiki/Keeper.md) · [Privacy and security](wiki/Privacy-and-Security.md) · [How it works](wiki/How-It-Works.md) · [When something goes wrong](wiki/Troubleshooting.md)

## Licence

[MPL 2.0](LICENSE), like Thistle. Files marked MIT may also be used under MIT. The fonts are under the OFL. Made by [Maddie/Matta (E_DX)](https://maddie.etworks.xyz/) for RBIndustries.
