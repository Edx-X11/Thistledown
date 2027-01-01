# Bots and scripts

Scripts are written in [RBIScript](https://script.etworks.xyz/), under **Settings, Scripts and bots**. For Python, JavaScript or anything else, see [Bots in any language](Bots-in-Any-Language).

## A bot

```rbis
// @name         Greeter
// @description  Says hello back

bot.name("Greeter")

bot.command("hello", "Say hello") { |m|
    m.reply("Hello, {m.from}!")
}
```

Tick the spaces it should work in. Everyone there sees `/hello` in their list, and the bot answers while your device is online. Its messages say that you run it.

Discord's own bots can't connect: they need Discord's servers.

## A command of your own

```rbis
chat.command("brb", "Back soon") { |args|
    "Back in a bit ☕"
}
```

What it gives back is sent as you.

## What scripts can use

| | |
|---|---|
| `bot.name(n)` | The bot's name. Its picture is set beside the script |
| `bot.command(name, help) { \|m\| }` | A command for everyone in the space. What they typed after it is `m.args` |
| `bot.on(:message) { \|m\| }` | Every message in its spaces, but never another bot's. `:mention` for `@BotName` |
| `chat.command(name, help) { \|args\| }` | A command for you, anywhere |
| `chat.on(:message) { \|m\| }` | Messages to you, IRC included. `:mention` for mentions |
| `chat.send(text)` `chat.notify(title, text)` `chat.toast(text)` | Say or show something |
| `chat.me` `chat.now` | Your name, and the time in seconds |
| `m.text` `m.from` `m.channel` `m.space` `m.files` `m.mention` `m.irc` | About a message |
| `m.reply(text)` `m.send(text)` `m.react("👍")` | Answer it |
| `presence.set(:playing, "Marshintine", details: "Building the loch")` `presence.clear()` | Show what you're doing. Also `:listening` `:watching` `:building` `:streaming`, and `state:` and `since:` |
| `store.get(key, or)` `store.set(key, value)` | Remember something |
| `server.status("play.example.org", :minecraft)` | A game server: `.up .players .max .version .words .map .ping`. Also `:bedrock` and `:steam` |
| `weather.now("Glasgow")` | The weather, from Open-Meteo |

Scripts can't read files, see your keys or use the network. One that sends more than 8 messages in 10 seconds is held back.

## Themes

They have [a page of their own](Themes).
