# Themes

Under **Settings, Look**. Press **Make a theme**, or start from one that's there. The window shows your theme as you type.

```rbis
// @name  Loch at Night

theme.base(:rose)
theme.colors(bg: "#0c141c", panel: "#13202b", accent: "#8fd3e8")
theme.corners(8)
theme.rail(:circle)
theme.picture(:glen, sky: "#0a1420", low: "#21384a", land: "#050a0f", seed: 4)

if theme.in_call {
    theme.colors(accent: "#ff9d7a")
}
```

Give as many colours as you like. The rest are worked out from them so that text stays readable.

## What a theme can do

| | |
|---|---|
| `theme.base(:rose)` or `:dawn` | Dark or light to begin with |
| `theme.colors(...)` | `bg deep panel raised line fog ink bright accent fill onfill good bad` |
| `theme.font(:mono, size: 14)` | `:source :system :mono :serif :rounded` |
| `theme.corners(0)` | 0 to 24 |
| `theme.rail(:circle)` | `:rounded :circle :square` |
| `theme.messages(:bubbles)` | `:cosy :compact :bubbles` |
| `theme.gradient("#0a1220", "#1d5a4c", angle: 165)` | 2 to 6 colours behind everything |
| `theme.picture(:city, seed: 11)` `theme.effect(:rain, 0.5)` | As in Thistle's moods |
| `theme.glow(:screens, strength: 0.8, size: 1.2, blur: 60)` | The light around pictures: `:all :screens :videos :calls :none`, with `tint:` if you like |
| `theme.glass(clear: 0.4, blur: 14)` `theme.wallpaper` | See-through panels; whether you've chosen your own background |
| `theme.rule("#head", "border: 0")` | One CSS rule |
| `theme.mix(a, b, 0.5)` `theme.pick(a, b, c)` | A colour between two; one that depends on the space |
| `theme.hour` `theme.night` `theme.weekday` `theme.month` | The time |
| `theme.space` `theme.channel` `theme.in_call` `theme.phone` | Where you are. The theme runs again when they change |

Thistle's `mood.` commands work too, apart from sounds.

## The glow

While something is being shared, `var(--glow)` is its average colour. This gives the top of the window a line that follows the picture:

```rbis
theme.rule("#head", "box-shadow: 0 2px 0 var(--glow, transparent)")
```

## Your own CSS

**Settings, Look, Your own CSS** goes on top of any theme. Nothing can be loaded from the web; pictures inside the CSS as `data:` work.

If a theme hides everything, press **Ctrl or ⌘, Shift and 0**.

## Sharing

**Share** posts it in the channel you're in, and people there can press **Try this theme**. It goes back by itself after 15 seconds unless they keep it. **Save as a file** gives you an `.rbis` file.
