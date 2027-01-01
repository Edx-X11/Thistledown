# Bots in any language

A bot can be written in Python, JavaScript, Go, C#, a shell script or anything else that can open a web address. It runs on your computer next to Thistledown, and talks to it with plain HTTP and JSON. There's nothing to install.

For small bots that should work on a phone too, [RBIScript](Bots-and-Scripts) is simpler.

## Make one

1. Open **Settings, Scripts and bots**, and press **New bot**.
2. Give it a name. You get an address, a key, and a working example in Python, JavaScript or shell.
3. Press **Save the file** and run it, for example `python3 bot.py`.
4. Type `/hello` in your space.

Tick the spaces it should work in. It can't see or write anywhere else, including your private chats. Everyone sees that you run it.

## What it can do

The address looks like `http://127.0.0.1:38415/bot`. Send the key with every request:

```
Authorization: Bearer KEY
```

| Request | What it does |
|---|---|
| `GET /bot` | Its name, and its spaces and channels with their ids |
| `GET /bot/events` | Stays open, and sends a line of JSON for each thing that happens |
| `POST /bot/send` | `{"channel": "general", "text": "Hello"}`, and if you like `"space"` and `"reply_to"`. Gives back the message's `id` |
| `POST /bot/react` | `{"message": "ID", "emoji": "👍"}` |
| `POST /bot/commands` | `{"hello": "Say hello"}`: the commands people are offered when they type `/`. Send it after opening `/bot/events` |

`channel` and `space` can be a name or an id. Mistakes come back as `{"error": "What went wrong"}` with a fitting status code.

## Events

The first line is `{"type": "ready"}`. An empty line now and then only shows that the connection is alive. After that:

```json
{"type": "command", "command": "shout", "args": "och aye", "id": "…", "text": "/shout och aye",
 "from": "Callum", "from_id": "…", "owner": false, "space": "Highland Crew", "space_id": "…",
 "channel": "general", "channel_id": "…", "mention": false, "reply_to": null, "files": [], "time": 1798847280}
```

`type` is `command` for one of the bot's own commands, and `message` for anything else people say. `owner` is true for you, and `mention` when somebody wrote `@` and its name. A bot never hears other bots.

## From a timer or a build

Anything with `curl` can say something, without listening:

```sh
curl http://127.0.0.1:38415/bot/send -H "Authorization: Bearer KEY" -d '{"channel": "general", "text": "The backup is done"}'
```

## Good to know

- It works while Thistledown is open on that computer. To keep a bot on all the time, see [Keeper](Keeper).
- A bot can send 8 messages or reactions in 10 seconds. After that it gets status 429.
- Only programs on the same computer can connect, and websites are turned away. Anyone with the key can speak as the bot, so don't put it in a public repository. **New key** replaces it.
- The address normally stays the same. If another program has taken its port, Thistledown picks a new one, and the settings show it.
- Discord's own bots can't connect: they need Discord's servers.
