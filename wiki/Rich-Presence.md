# Rich presence

Press your name at the bottom left, then **Set what I'm doing**. Friends see it in lists, on your profile, and under **Active now** on their home page.

## By hand

Choose Playing, Listening, Watching, Working in or Streaming, and say what. You can add details and a link, and have it clear itself after a while.

## By itself

All of these are off until you turn them on, and need the Thistledown program, not the web version.

| | What it does |
|---|---|
| **Games with rich presence** | Listens where Discord would. Games and mods that tell Discord what you're doing tell Thistledown instead |
| **Games and apps I open** | Looks for about 30 it knows, such as VRChat, Minecraft, Unity and Blender, and any you add |
| **Music** | Linux: most players, through `playerctl`. Mac: Spotify and Music. Windows: Spotify, the song and artist only |

With Spotify you get the song, artist, a moving bar and a link. The cover shows too where Spotify gives it.

**If Discord is open**, games talk to it and not to Thistledown. Close Discord first, then start the game.

**If a game has the wrong name**, open **Your own programs and names** while it's running and type the right one. Games only send a number, and looking it up would mean asking Discord.

**In one space only:** turn off **Show people here what I'm doing** in that space's settings.

## From your own game

Anything that can talk to Discord's rich presence works, with no changes. Add `"name"` to the activity and Thistledown uses it as the game's name.

From a script:

```rbis
presence.set(:playing, "Marshintine", details: "Building the loch")
```
