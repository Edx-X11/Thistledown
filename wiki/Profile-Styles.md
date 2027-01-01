# Profile styles

**Settings, You, Style your card.** This changes your card for everyone who looks at it. [Themes](Themes) change your own window.

```rbis
profile.colors(bg: "#0d1a24", ink: "#dbe9f1", accent: "#8fd3e8")
profile.picture(:glen, sky: "#1c3b52", land: "#0b1720", seed: 4)
profile.banner(120)
profile.font(:serif)
profile.rule("h3", "letter-spacing: .03em")
```

| | |
|---|---|
| `profile.colors(...)` | `bg ink bright fog accent panel line fill onfill` |
| `profile.gradient("#1a0b2e", "#7a1f6b", angle: 200)` | Behind the whole card, 2 to 6 colours |
| `profile.picture(:city, seed: 11)` | Drawn in the banner |
| `profile.banner(120)` | How tall it is, 40 to 200 |
| `profile.font(:mono)` | `:source :system :mono :serif :rounded` |
| `profile.avatar(:square)` `profile.corners(0)` | Shapes |
| `profile.rule("h3", "color: gold")` `profile.css("...")` | CSS, animations too. Up to 4,000 characters |

Parts to style: `.look` (the card), `.banner`, `.face`, `h3`, `.saying`, `.bio`, `.act-box`.

## What it can't do

- **Change anything outside its box,** or load anything from the web.
- **Touch what people rely on.** Badges, connections and their ticks, the fingerprint and the Block button are underneath, always drawn by the viewer's own app.
- **Run on anyone else's device.** The script runs once on yours, when you press **Use it**. Others get only the result, so `if` and the time of day count at that moment.

Anyone can press **Show it plain** on a card, or turn styles off under **Settings, Look**.
