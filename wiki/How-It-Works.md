# How it works

## Finding each other

A space's secret makes two things: a label and a key. Your app listens for the label on public Nostr relays and, with the program, on the local network (multicast to 239.69.68.88, port 46988). Notes there are sealed and signed. Two apps that hear each other swap WebRTC details and connect directly.

After that, each app passes new messages on to the others it's connected to, so not everyone has to reach everyone. An app keeps up to 24 connections in each space.

## Catching up

A space is a list of signed events: messages, changes, channels, roles. When two apps meet, they compare a checksum for each day and swap only what differs. Roles and channels are worked out from the list in order, and an event its author had no right to make is skipped.

## Files

A file is cut into pieces of 256 kB and named after the fingerprint of all of them. Anyone in the space who has it can send pieces, and each one is checked.

## The two halves

- **`web/`** is the app: plain JavaScript, no frameworks. `mesh.js` connects, `space.js` keeps the list, `files.js`, `call.js` and `irc.js` do what they say, and `scripts.js` runs RBIScript.
- **`cmd/` and `internal/`** are the program, in Go's standard library alone. It serves the page to this device only, keeps the encrypted folder, and carries IRC and the local network, which browsers can't do.

`web/thistle/` holds files shared with Thistle, unchanged.

## The tests

`tests/ui.py` runs two people with two copies of the program, `tests/more.py` runs three in the web version, `tests/extra.py` has a pretend game and music player and removes somebody from a space, and `tests/scripts.mjs` runs every RBIScript file that ships. `tests/fake` is a small IRC server and relay for them.
