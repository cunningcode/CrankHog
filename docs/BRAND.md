# CrankHog brand guidelines

CrankHog looks like a velodrome.
- **The boards:** pale boards in daylight, midnight blue under the lights.
- **The lines:** four painted lines round the track.
- **The numbers:** big, square numbers, like a timing board.

Everything here is in the code: the theme tokens in [`src/renderer/src/styles.css`](../src/renderer/src/styles.css), the brand constants and the wordmark in [`src/shared/brand.ts`](../src/shared/brand.ts), and the logo files in [`docs/brand/`](brand/). Change a value in both places at once.

## Principles

1. **Numbers first.** The ride screen is the product, and the numbers are the hero. Nothing decorative competes with a power figure.
2. **The track is the brand.** Blue, the four lanes, and a banked oval. Leave out gradients, glows, glass and neon.
3. **Straight talk; the jokes are the coaches'.** The app says plainly what's happening. The personas are allowed to be rude. The interface isn't.

## Logo

**The wordmark** is "CrankHog" in Saira ExtraBold Italic at 72 % width, outlined, over the **track lines**. These are the velodrome's four markings, top to bottom:

| Line | Colour | On the track |
|---|---|---|
| Stayers' line | Stayer Blue `#1e59cd` | the blue line high on the banking |
| Sprinters' line | Sprinter Red `#e0383b` | the red line |
| Measurement line | the wordmark's ink | the black line, 20 cm up, where the lap is measured |
| Côte d'Azur | Côte d'Azur `#77c3ff` | the pale blue band at the bottom of the track |

The stripes lean 12° to match the italics.

**Files** in `docs/brand/`:
- `crankhog-wordmark.svg`: navy, for light grounds.
- `crankhog-wordmark-night.svg`: chalk, for dark grounds.
- `crankhog-wordmark-white.svg`: all white, on Stayer Blue or a photo.
- `crankhog-icon.svg`: the app icon.
- `crankhog-mark.svg`: the track alone.

In the app, use the `Wordmark` and `TrackLines` components (`src/renderer/src/brand/Wordmark.tsx`). Their letters and measurement line follow the text colour.

**The icon** is the velodrome from above, on a Stayer Blue tile:
- white boards, with the lanes in order from the inside out: côte d'azur, measurement, sprinters', stayers';
- a darker blue infield;
- **nobody on it.** Sir Loin rode the top straight until 0.6.1. An empty track reads at 16 px and he did not, and the icon is the brand rather than the mascot. He keeps the velodrome on Home, where there is room for him.

`npm run icon` (`scripts/make-icon.mjs`) draws it, and writes the Mac icon, the
iOS app icon and the phone web app's icons from the one drawing.

**The wordmark is redrawn, never retyped.** `python3 scripts/make-wordmark.py`
sets "CrankHog" in Saira ExtraBold Italic at 72 % width from the bundled font,
writes the three SVGs and prints the `WORDMARK` block for `src/shared/brand.ts`.
It needs `pip install fonttools brotli`.

**Use:**
- Keep clear space equal to the height of the wordmark's "e" on every side.
- The smallest wordmark is 88 px wide (the sidebar uses 36 px of height); the smallest icon is 16 px.
- Don't recolour, stretch, outline, shadow or animate the wordmark.
- Don't set "CrankHog" in another typeface as a logo, and don't put the track lines under other words.

## Colour

### Brand constants

These are the same in both themes. The logo, the track lines, the icon and the brand's own moments use them. **UI states never do.**

| Name | Hex | Role |
|---|---|---|
| Stayer Blue | `#1e59cd` | The brand colour. The icon tile, the stayers' line, and the accent by day. |
| Côte d'Azur | `#77c3ff` | Its light partner. The track band, and the accent at night. |
| Sprinter Red | `#e0383b` | The sprinters' line only. Never an error, never a button. |
| Night | `#111d36` | The night theme's ground. The ink on Côte d'Azur. |
| Board | `#ebf1f7` | The light theme's ground. |
| Hog | `#e9a2ab` | Sir Loin's hide. With Hog Shade `#c8818d` and Tusk `#f4f1e6`, his only colours. |

### Theme tokens

There are two themes: **Night** (the default) and **Track day** (light). Every text token holds at least 4.5:1 against `bg`, `panel`, `panel-2` and `panel-3` in its theme.

| Token | Night | Track day | Use |
|---|---|---|---|
| `bg` | `#111d36` | `#ebf1f7` | The page. |
| `panel` | `#182740` | `#fcfeff` | Cards, the sidebar, tiles. |
| `panel-2` | `#1f2f49` | `#f2f6fb` | Inputs, secondary buttons, hovers. |
| `panel-3` | `#293a54` | `#e3eaf2` | The selected item, a pressed hover. |
| `line` | `#32425a` | `#d8e1e9` | Borders between surfaces. |
| `line-strong` | `#4c5d75` | `#aeb9c5` | Input borders, axes. |
| `ink` | `#eff4fa` | `#13213c` | Text and numbers. |
| `ink-dim` | `#bdccde` | `#44536c` | Secondary text, units. |
| `ink-faint` | `#9aadc4` | `#5a6a80` | Labels, hints, captions (lowest pair 5.0:1 at night, 4.55:1 by day). |
| `accent` | `#77c3ff` | `#1e59cd` | Anything you can press or that is selected; links; the focus ring. |
| `accent-dim` | `#4790d8` | `#1543a8` | The pressed primary button. |
| `on-accent` | `#111d36` | `#fcfeff` | Text on an `accent` fill (8.8:1 and 6.2:1). |
| `good` | `#6add88` | `#067132` | Success, a completed interval. |
| `warn` | `#fdc357` | `#9e5200` | Caution: a stale sensor, an unfinished ride. |
| `bad` | `#ff8a88` | `#be222a` | Errors and destructive actions. |
| `scrim` | 64 % night | 50 % navy | Behind a dialog. |

**Rules:**
- **The accent means "you can act here".** Never use it for decoration or emphasis in running text.
- **Status colours always come with an icon and a word.** Green and red are never the only difference.
- **Text wears text tokens.** A value, label or legend is `ink`, `ink-dim` or `ink-faint`, never a series or zone colour. The colour goes on a mark beside it, like the short tick before a HUD label.
- **The paused sign is yellow** (`--color-pause`, `#ffd94a`) with Night text, in both themes, always with the pause icon and the word. Nothing else uses it: gold is Hogbucks, and the zone yellow is power Z4.
- **The mini-HUD always uses Night,** whatever the app's theme, because it floats over video.

### Data colours

Each theme has its own steps, checked with the dataviz validator: colour-blind separation, normal-vision separation, and contrast against both chart panels.

- **Power zones (Coggan Z1–Z7):** grey, blue, green, yellow, orange, red, purple.
  - Night: `#7f8a99 #2997fe #37b858 #ead33f #e88826 #f23c4f #a26ad5`.
  - Track day: `#848d98 #1f6fca #399d57 #cbae31 #bb7234 #c01323 #8652b9`.
  - Z1 is neutral by design. Z4 is a bright true yellow, so colour-blind riders can tell it from Z5.
  - Zones are always labelled and drawn at their height.
- **Heart-rate zones (Garmin's Z1–Z5):** Garmin's own colours, grey, blue, green, orange, red (December 2026, Ray's call), so a zone looks as it does on the rider's watch. They are zone tokens the app already has, `--color-z1`, `z2`, `z3`, `z5` and `z6` (`hrZoneVar` in `ui/zones.ts`), used everywhere a heart-rate zone is drawn: Settings, History, a Garmin activity, Hogbucks. The seven were validated together, so any five of them stay apart in both themes, and all five hold 3:1 as large numbers on both panels in both themes.
  - Always named beside the colour: Z1 Warm up, Z2 Easy, Z3 Aerobic, Z4 Threshold, Z5 Maximum (Garmin's names, in sentence case).
  - On the ride screen the live heart rate's number wears its zone's colour, the zone named under or beside it. It's the one number that takes a colour; power's zone tints the watts box instead.
  - Orange is heart-rate Z4 and power Z5, red heart-rate Z5 and power Z6. The names, and the workout chart's separate heart-rate scale, keep them apart.
- **Series (power, HR, cadence, speed, W′bal):**
  - Night: `#cf8020 #dc374f #348dd7 #2f9e71 #8c69c5`.
  - Track day: `#c3760a #c23246 #1274bd #0c8a5e #7347af`.
  - One metric per chart, except the workout chart while riding: your power, and over it your heart rate on a scale of its own, in its zones' colours, with a key.
- **Sport colours (the Calendar, and the plan overview's stacked bars):** the series steps again: ride in cadence's blue, run in power's orange, swim in speed's green, strength in W′bal's purple, anything else in the Z1 grey (`DISCIPLINE_COLOR` in `features/calendar/discipline-color.ts`). Always beside the sport's icon or its name.
  - Filled means done, a wash of the same colour means planned. A missed session loses its colour: grey, struck through, with a dash. Never red, as a missed session is no emergency.
  - Workout shapes keep their zone colours; they're drawn in a box of their own on the card.
- **Route grade:** a single-hue ramp in six classes, always with a legend and the grade as a number. Steeper is brighter at night and darker by day.

## Typography

| Face | Use | Setting |
|---|---|---|
| **Saira** (variable) | Headings, labels, and every number on the HUD | Width 80 % (`font-display`), tabular figures on. Weights 600–700; 800 italic is reserved for the wordmark. |
| **Atkinson Hyperlegible Next** (variable) | Everything you read: settings, hints, notes, coach lines | 400 body, 600 buttons, 700 emphasis. |
| System mono | Workout text mode, file paths | `font-mono`. |

Why these two:
- **Saira's square counters read like race numbers.** They stay legible from a label up to 6 rem on the ride screen.
- **Atkinson Hyperlegible was drawn for low vision.** Its letters stay distinct (Il1, O0, rn/m) when you're reading at 180 bpm.

Both are under the SIL Open Font License 1.1. They're bundled, so the app looks the same offline, and they're credited in Settings → About.

**Scale:**

| Role | Face | Size | Notes |
|---|---|---|---|
| HUD hero | Saira 600 | 4.5–6 rem (`text-7xl`, `text-8xl`) | Tabular; the unit in `ink-dim` at about a third of the size. |
| HUD value | Saira 600 | 1.875–3.75 rem | Tabular. |
| Page title | Saira 600–700 | 1.5 rem; 1.875 rem on Home | `font-display text-2xl font-semibold`. |
| Section title | Saira 600 | 1.125 rem | `font-display text-lg font-semibold`. |
| Label | Saira 600 | 0.6875 rem | The `eyebrow` utility: 88 % width, uppercase, +0.09em tracking. |
| Body | Atkinson 400 | 0.875 rem | Line height 1.5. |
| Small / caption | Atkinson 400 | 0.75–0.8125 rem | `ink-dim` or `ink-faint`. |
| Button | Atkinson 600 | 0.75–1 rem | |

**Numbers:**
- Always digits.
- Tabular wherever they update or line up.
- A space before the unit: `250 W`, `92 rpm`, `142 bpm`, `12 %`, `3.2 W/kg`.
- Durations as `m:ss` or `h:mm:ss`.
- Sets with ×: `5 × 4:00`. Ranges with an en dash: `Z2–Z3`.

## Shape, space and depth

- **Radii are tight** (an instrument panel, not a phone game):
  - 3 px `rounded-sm` for small tags, 4 px `rounded` for chips;
  - 5 px `rounded-md` for small controls;
  - 6 px `rounded-lg` for buttons, inputs and nav items;
  - 8 px `rounded-xl` for inner cards and toasts;
  - 10 px `rounded-2xl` for cards, tiles, banners and dialogs;
  - full round only for pills, dots and switches.
- **Spacing** is on a 4 px grid (Tailwind's scale). A card's padding is 16–20 px.
- **Surfaces separate by tone and a 1 px `line`,** not by shadow. Shadows (Tailwind's own `shadow`, `shadow-xl`, `shadow-2xl`) are only for things that float: tooltips, toasts, dialogs.
- **The focus ring** is 2 px of `accent` with a 2 px offset. It's at least 5:1 on every surface in both themes.

## Iconography

- **Icons are Lucide,** at 16 px in dense UI and 20 px in banners, with the default 2 px stroke, in the text colour.
- **Colour an icon** with `accent` when it's an active or pressable state, or with a status colour when it sits beside its word.
- **No emoji** in the interface. The coaches don't use them either.

## Motion

- **Short and purposeful:**
  - 120–150 ms for hover and press;
  - 200 ms for things arriving;
  - ease-out.
- **Only characters move.**
  - The photo caricatures (Bibi, The Donald and the other real people and animals) ride in, wiggle while talking and ride off.
  - The avatars (yours, your friends', and the coaches drawn as avatars) breathe, blink and fidget like a Mii, and do a trick when asked.
- **Reduce Motion stops all of it.** With macOS's Reduce Motion on, the caricatures and avatars stand still and nothing slides.

- **One thing flashes: the eat and drink alarm** (`features/fuel/FuelAlarm.tsx`), and only for a rider who turns it on.
  The window pulses in `warn` once a second, eased in and out. Never faster than three flashes a second, for
  photosensitive epilepsy (WCAG 2.3.1), never red, and under Reduce Motion a still frame.

## Voice and writing

The app talks like a good mechanic: specific, calm and brief. The coaches are the ones with personalities.

- **Sentence case everywhere:** titles, buttons, menus, labels. Proper nouns keep their own case: CrankHog, KICKR, Strava, W′bal.
- **"You" for the rider.** The app never says "I" or "we"; only the coaches do.
- **Buttons start with a verb and name the thing:** "Start ride", "Save workout", "Connect trainer", "Delete ride".
- **Errors say what happened and what to do next,** without apologising: "The trainer didn't answer. Check it's awake and not held by Zwift or the Wahoo app, then try again."
- **Empty states say what will appear and how to add the first one.**
- **No exclamation marks or emoji in the interface,** and no hype words (amazing, seamless, powerful). A little dry wit is fine in headings, like "Ready to suffer?". Keep it out of instructions and errors.

## Sir Loin

The hog. He is the mascot, and the only character the *app* owns — the coaches
belong to themselves.

**Who he is.** Faster than you, and not smug about it, because being smug would
mean he had noticed. He has no FTP and has never been tested.

**Where he appears:**
- **The Home velodrome,** up on the stayers' line, every week. On a week with no
  rides of your own he has the whole track to himself and your coach shouts
  about it (`src/core/home/rival.ts`).
- **The road ahead on a route,** every minute or two of moving time, doing one
  of eleven stunts (`HogFlyby`). When it happens is `src/core/mascot/hog.ts`;
  what he does is `src/core/mascot/stunts.ts`.
- **Racing you, the whole ride.** `src/core/mascot/race.ts` gives him a pace
  that wanders either side of your FTP, so the lead changes hands. He can't get
  more than 450 m clear (past that he stops and waits, visibly) and he can't be
  dropped for good (he chases, and he's quicker when he's cross). The gap reads
  out over the road ahead, and he rides into the Pixel Road whenever the race
  comes back within 70 m.
- **Cranked, on Home.** His secret: click him on the velodrome and he laps
  faster, keep clicking and he winds up into a blur, and then the two wolves
  come out (`src/core/mascot/crank.ts`, `TwoWolves`). Stop and he winds back
  down. Not in the iPhone build, because the picture is a photo of a real
  person. Don't put it in What's new or the README; it's meant to be found.
  Its sister on the Pixel Road, smoking a billboard's boar until the pulled
  pork comes out, is never about him (see "The Pixel Road").
- **In the cab of your rickshaw,** when you wear the Hogbucks shop's Rickshaw
  with Sir Loin (`bike.rickshaw`; Ray's call, December 2026): on the Pixel
  Road, in 3D and on the avatar he rides in the back, waving at the crowds
  while it rolls and resting at a stop. He is never cooked: no fire comes near
  him, so trails start behind the cab and the extras that are only fire
  (flaming wheels, the flame trail, a dragon's breath) are left off the bike
  (`fireFree`, `src/core/wardrobe/bike-kinds.ts`). And there's only ever one of
  him on screen: while it's worn his racing and stunting self stays away
  (`hogOnTheRoad`, `src/core/mascot/hog.ts`). The race holds where it was, its
  readout and the route's passes go, and he isn't drawn on the Pixel Road.
  Take the rickshaw off and he's straight back, the race carrying on from
  where it held; on a route he comes past at his next pass.

He is **not** on the app icon. He was until 0.6.1, on the top straight; at 16 px
he turned to mush and the track reads better on its own.

**The stunts** read the road and the rider, and one rule wins (`stuntWeights`):
being a long way up the road beats a steep gradient, because him having a nap
while he waits is the better joke.

| He does | When |
|---|---|
| `grind` | a wall |
| `tuck` | a descent |
| `cheer`, `draft` | you're over FTP |
| `nap`, `sign`, `picnic` | you're soft pedalling, or he's miles clear |
| `sprint` | he's been dropped, or it's a descent |
| `cruise`, `wheelie`, `tumble` | nothing in particular |

Stunts come in two kinds. **Passing** ones put him on a bike and move him left to
right, past you; they reuse the little `Cyclist` under a transform, so a
wheelie is the whole bike rotated about its rear hub and there is still only one
bike in the codebase. **Roadside** ones are things you ride past, so they drift
the other way, and they're drawn in `HogRider`.

**Drawing him.** `src/renderer/src/brand/hog/`: `HogHead` is a head round
(0, 0) at radius 12, so it drops into anything that takes a head — including the
stunts' `Cyclist`, which is how he gets a bike and pedalling legs for free. On
the Pixel Road he is a sprite instead, drawn in core (see below).

**Rules:**
- **His colours are fixed in both themes,** like the logo: Hog `#e9a2ab`, its
  shade `#c8818d`, Tusk `#f4f1e6`. His outline is **Night**, never `ink` — an
  outline that flipped with the theme would vanish into the tusks at night.
- **The tusks are the silhouette.** Keep them clear of the snout, or at small
  sizes they read as one white smear.
- **He is never the subject of a joke about a body, a weight or what he's made
  of.** He is an athlete who happens to be a pig. No bacon, no ham, no dinner.
  There's a test.
- **He moves only when motion is welcome.** Reduce Motion stops the stunt
  animations (the line still arrives, as a status message), and the Pixel Road
  holds him still with the rest of the scene.
- **He never competes with a number.** The race reads out as a line of text over
  the elevation strip, not as a tile in the metrics grid. The ride screen is
  still the product.

## The Pixel Road

The ride screen's 2D view, the one place in the app that draws a world rather
than measuring one: the ride as a 16-bit side-scroller (`src/core/pixel-road/`).
It replaced the quiet, token-drawn ride-along in December 2026. It is the one
place the app is allowed to play, and it says so by looking like a game, not
like CrankHog's instrument panel. These are its rules.

- **Full colour, on purpose.** Each of the five biomes (meadow, mountains,
  canyon, coast, city) has its own hand-picked palette of about 32 colours, by
  day and by night, kept in `palettes.ts`. Nothing outside the scene borrows
  them: the panel, its tabs and its type are ordinary theme tokens.
- **Sir Loin is still the only pink thing.** No scenery colour sits in his rose
  (a test checks every palette, by day, by night and under cloud). His pixel
  self keeps his marks: the cap in the accent with the track's red and white
  stripes, the flat lid, a monocle glint, a tusk up in clear air that never
  touches the snout, and a Night outline.
- **No people but the cast.** The tram is empty; the city has lit windows, not
  passers-by. The one exception is what a rider buys for their own road in the
  Hogbucks shop (Your road): fans on the steep bits holding up their friends'
  first names, and a mariachi band at the summits, all behind the riders. A friend's ghost, when you race one, is the rider's sprite in
  colourless greys, see-through, never a face or a name in the scene. Friends riding at the same time ride beside you in their own
  looks, solid, as on their profile; their first name and watts ("Will · 250 W") go in a chip over their head, laid over the
  picture like the 3D coach's name tag, never drawn into it. A coach rides in a jersey in their own hue, or, for the
  coaches drawn as avatars, in their own look. Either way it's kept clear of his rose and
  magenta and of the rider's Stayer Blue (`colour-rules.ts`; a test checks every coach).
  On the road the coach is a sprite the size of the rider's. Their pixel faces, with
  hats and all, are for their icon and for standing in Settings → Coach.
- **Billboards are the one place a picture of anyone else goes,** besides a
  friend's ghost, which is only the rider's own sprite in faceless grey (December
  2026, Ray's idea: the hog riders, as a city screensaver hides posters in its
  skyline). Now and then a board stands back in the tree line
  (`billboards.ts`, pictures in `billboard-art.ts`): mostly a biker on a wild
  boar at a gas station, in the limelight, and a few boards that are only
  words and only turn up in their own place or time. They are original pixel
  art, never the meme photos or anyone's sticker or shirt design, and the
  boars are wild, so brown and black, never his rose (a test checks every
  board). Their lamps after dark are steady; only the smoke from the pipes
  moves, and it stops under Reduce Motion. **Smoke a hog** (Ray's call,
  December 2026): click the boar on a hog rider's board and its pipes pour
  more smoke, and a quick run of clicks fills the board and the pulled pork
  meme comes out: the whole app ripples away like water and the picture comes
  up through it (`smoker.ts`, `PulledPork`; nothing ripples under Reduce
  Motion). It is the one pork joke in the app (with the Hogbucks bacon decoy,
  see "Hogbucks"), so it is
  only ever the boards' wild boars, never Sir Loin, and it only happens where
  the joke boards are. Riders rarely have a hand free mid-ride, so there are
  two ways in off the bike: before recording, the ride screen's road is lined
  with hog riders' boards (one at the start, then one every 120 m, nothing
  else), and asking its own question,
  "pulled pork?", in the coach chat or a workout or route search plays it
  instead (it never goes to the coach). The joke boards are left off the
  iPhone build, and they and where they turn up stay out of What's new and
  the README: they're meant to be found.
- **Nothing flashes.** No lightning, no blinking lamps or antenna lights; the
  lighthouse sweeps a slow beam. Weather fades over 20 seconds and a sunset over
  four minutes.
- **Day or night is the rider's own.** After sunset where they are (the main city
  of their time zone), every biome is under the moon.
- **Scenery that lies about the ride would be worse than no scenery.** On a
  ride with a real grade (a route, a journey on real terrain, SIM mode) the
  road is the ride's own: it follows the grade, squeezed to fit the scene,
  and never draws a climb where the grade box says descent, or a descent on a
  climb (`relief.ts`; a test checks a whole rolling profile). Only a ride with
  no grade at all gets the made-up hills, which tilt and stand the riders and
  never touch the trainer. Distance boards count the ride's real distance, in
  the rider's units.
- **The metrics float in boxes** in the sky, clear of the riders (a layout test
  proves it at every size). They are solid `panel` boxes in theme tokens, like
  the rest of the ride screen: no glass, no drop shadow. The watts box takes its
  power zone's colour as a solid tint and an edge; the number stays in ink and
  the zone is named beside it.
- **Filling the window** (the full-window view, during a ride), the art stays
  pixel-perfect and stands on the window's bottom edge, so the riders and the
  road are never cut off: at most the top of the sky goes over the top, and
  where the art can't be any bigger, the room above it is the sky's own
  colour. The numbers there are the full-window view's cockpit, on a bar of
  its own under the picture rather than over the riders; the cue banner sits
  in the sky under the title and the interval, beside the road ahead, on a
  solid box (its tint mixed into `panel`, never see-through over the art), and
  the coach's bubble stays under the controls and the banner while there's sky
  over the coach. It never comes down onto the coach: in a window too short for
  both, it stays over their head and goes in front of what's above. Nothing
  over the picture ever covers the riders, or the bar's numbers and buttons:
  where the sky is short (a phone held sideways), the coach says their lines in
  the banner, with no bubble, and a banner that would reach the riders goes up
  over the title and the interval card instead, carrying the interval's time
  left at its right; the coach's lines wait through an interval's last seconds
  there. The bubble, when it has to overlap anything, is in front of it all.
  The gap to the coach and the place and weather go in solid `panel` boxes
  in the picture's bottom corners, over the ground in front of the road.
- **The coach talks in a speech bubble** over their sprite, drawn like a
  16-bit game's: a square `panel` box, a notched two-pixel `ink` outline and a
  stepped tail. Workout cues, notices and safety prompts
  stay in the cue banner, and so do a caricature coach's lines, which they say
  there with their own talking head.
- **Reduce Motion holds the scene still.** The camera stops where it is: the
  road, scenery and clouds don't scroll, the distance boards go (a board
  standing still would soon say the wrong distance), and a real grade's road
  lies flat rather than move. The riders, the numbers, the sky, daylight and
  weather still update, once a second. It draws nothing at all while nobody can
  see the window.

## The rider's wardrobe

What the rider wears on the road, chosen on the Wardrobe page: a helmet, a
jersey, pants and a bike (`src/core/wardrobe/`). One look, drawn by both
riders, so a choice is the same on the Pixel Road (`sprites-wardrobe.ts`) and
in 3D (`rider/wardrobe/`).

- **The default is the rider the Pixel Road always drew:** Stayer Blue jersey,
  navy bibs, a white helmet with a côte d'azur stripe, the pale road bike. In
  it, the sprite is pixel for pixel what it was (a test checks).
- **Kit colours are the riders', not the interface's.** Items carry their own
  colours in both themes, like the Pixel Road's palettes. Everything around them
  on the page (tiles, tabs, the lock, the progress line) is theme tokens.
- **No pink.** Sir Loin is still the only pink thing on the road; a test checks
  every item. No national flags, and not the world champion's rainbow bands.
- **Earned by riding, never bought.** Items open from the rider's own real
  rides (time, distance, achievements, the monthly goals, a few challenges);
  simulated rides never count. A locked tile says how to earn it, and how far
  along the rider is, in their units. The ride that opens something says so on
  its saved card, and the nav counts what the rider hasn't looked at.
- **A secret in the wardrobe.** Type SPQR on the Wardrobe page (or, on the
  iPhone, long press the rider and inscribe it) and the Roman set comes out: a
  full-face crested helm, a bronze cuirass and cape, a red skirt over bronze
  greaves, a round shield for the back, and a road bike in disguise as a war
  chariot. It isn't listed until
  it's found. Like Crank, keep it out of What's new and the README.

## The trophy case

The medals riders earn are the Pixel Road's second exception: drawn 16-bit
pixel art, not theme tokens (`src/core/awards/medal-art.ts`, checked by
`medal-art.test.ts`). Each is a ribbon over a round disc with a milled rim, in
its tier's metal, with a 12-pixel motif in the middle. The motifs are a few
rows of ASCII each, so a change to one is easy to review.

- **Their own metal palette.** Bronze, silver and gold, one blue ribbon and a
  small set of motif inks, kept in `medal-art.ts`. Everything around a medal
  (the card, the award's name, its tier, the progress to the next one) is
  ordinary theme tokens.
- **Nothing in Sir Loin's rose but Sir Loin.** No medal colour sits in his
  rose or the coach's magenta (the same rules the Pixel Road's palettes pass).
  His own colours, Hog, Hog Shade, Tusk and his Night outline, appear only on
  the hog medal and on the hog tier, which is gold with his head on its
  shoulder: heavy lids, and a tusk each side clear of the snout.
- **Locked is grey.** An award not yet earned is a flat grey silhouette of its
  medal. A secret one shows a question mark until it's earned.
- **A journey's medal is its route.** The route motif draws the journey's own
  outline, green at the start and red at the end; without one it shows a
  winding road.
- **Whole pixels.** The art is 24 × 28; `Medal` draws it as one crisp-edged
  SVG, 48 px wide (2×) unless asked for another size.

## Hogbucks

The currency is a gold coin with a snout (`features/hogbucks/HogCoin.tsx`), in
two brand constants of its own, Gold `#f2c23a` and Gold Edge `#a8770f`, the
same in both themes, like Sir Loin's. They're for the coin and nothing else:
amounts are ordinary ink (good and bad only for gains and losses in the
piggy bank's list), and never a UI state.

- **Ranks are coins too.** Each rank's badge is a 16 × 16 pixel coin in the
  trophy case's metals (`core/hogbucks/rank-art.ts`): two ranks each in bronze,
  silver and gold, the first a dark boar on a bright coin and the second a
  bright boar on a dark one, then gold on brick red with tusks and gold on night
  blue with a crown. Each has to be told from the rest at 18 px, beside a name.
  The boar is the metal's own shade, never pink: Sir Loin is still the only pink
  thing.
- **Boards and the year in review in pixels.** The just-for-fun boards wear
  16 × 16 badges (a boar, a bolt, the burn pile's fire, a gift) and the year
  in review a gold piggy bank with a coin going in (`core/hogbucks/board-art.ts`),
  in palettes of their own: golds that aren't the coin's two constants, a
  brown and grey boar, never pink. Everything round them is theme tokens.
- **Zones keep their colours.** Minutes in each zone use the zone tokens, with
  the zone's name beside them, as everywhere else.
- **Low key on the bike.** The ride screen's counter is a small chip that fades
  with the controls; nothing about Hogbucks covers the riders or the numbers.
- **Flair is the coin's too.** A gold name (the shop's, for 30 days) is the coin's gold, its edge on the light
  theme where the gold washes out (the `gold-name` utility): the one place the gold dresses words, because it's
  bought with it. Frames are pixel art round a face or the avatar, in the coin's gold, wood, or the stickers' warm
  reds and ambers for fire, whose tongues change shape once a second and hold still under Reduce Motion; never pink.
  The coach's outfits keep the coach's rule (never pink, never Stayer Blue: Santa's red is deep).
- **Your road is scenery.** The road packs (weather, golden hour, fans, a band,
  fireworks, the moon) are drawn on the rider's own screen only, behind the
  riders, in the Pixel Road's own colours (never pink); fireworks open soft and
  never faster than about once a second, and under Reduce Motion nothing moves.
- **The Big Hog** (the shop's Silly shelf, `core/hogbucks/big-hog-art.ts`,
  `features/hogbucks/big-hog-3d.ts`) is a stout brown hog with a gold collar and
  a coin under its chin, side on, in pixels or low-poly 3D as the avatar's
  choice says. It's the community's hog, never Sir Loin: brown, no rider, no
  pink. It grows through six sizes with what everyone has fed it, breathes and
  flicks an ear slowly (nothing faster than about once a second) and chews once
  a second after a feed; under Reduce Motion it's a still picture.
- **The golden hog statue** (the Big Hog's first size, for everyone:
  `core/pixel-road/statue.ts`, `journeys/rider/golden-statue-3d.ts`) is a
  stout gold hog on a stone plinth with a gold plaque, standing back in the
  tree line on the Pixel Road (one just after the start, then one every 2 km,
  between billboards' stretches) and well off the road in 3D. A statue, so it
  never moves; never on the road or over the riders; gold, never pink, never
  Sir Loin.
- **The hype train** (a friend's watch tray, `moments.ts` kind `hype`) is a
  little engine pulling coin wagons that rolls from the sender's cloud down to
  the rider and pulls up over their head, never on them; the coins hop into
  their back pocket. Gold and the road's own colours, never pink; under Reduce
  Motion it's one still picture of the train pulled up.
- **Bets never show where the book is left out** (the iPhone build): the piggy
  bank's list says "Held", "Back", "Won" and "To the Big Hog" there, never a
  bet's words.
- **The bacon decoy is the other pork** (the shop's Dares shelf,
  `counter-decoy`; Ray's call, 13 December 2026: "bacon is fine"). A strip of
  pixel bacon thrown down for a chasing boar, which goes for it instead of the
  rider. It's bait for the wild boars only, so the joke is on the boar: Sir
  Loin is never in its scene, never looks at it or reacts to it, and it's
  never about what he's made of.

## Crews

A crew's page is the Pixel Road's third exception: its scenes are the road's
own 16-bit world and palette (`src/core/crew-race/scenes.ts`), and a few
pieces of its chrome wear the road's Night and Board colours rather than the
theme. Everything else on the page (cards, buttons, text, the lists, the
smack board's bubbles) is ordinary theme tokens.

- **The scenes.** The crew's banner (everyone in their kit under a start arch,
  the crew's name on the beam), the race poster's skyline (the bike course's
  hills along its foot, with the crew out on it as little racers in their own
  kit, swimming, riding and running) and the line-up (everyone on the road to
  the finish arch) are pixel art, day or night by the rider's local time, drawn at whole
  pixels and scaled up crisp. The riders are the avatars themselves, alive as
  they are on a profile; under Reduce Motion they stand still and are drawn
  once. The banner can also be 3D, as the avatar can (the same choice,
  flipped by a small Night-and-Board "3D" / "2D" tag in its top right
  corner, clear of every rider: in the sky beside the arch on a wide
  window, over the end of the beam and its checkered flag on a phone, and
  under a rider's name when the rightmost one is named): the 3D riders stand
  under a real arch lined up with the pixel one, so the name, the clock and
  the wave targets sit where they do in pixels, on
  the pixel backdrop's sky, hills and grass colours.
- **What the crew pot and hog of the week put on the banner.** Hog of the
  week wears a small gold crown with two jewels on the helmet (a 9 × 6 pixel
  crown, or a gold band with five points on the 3D rig's head bone; the same
  crown, `features/hogbucks/PixelCrown.tsx`, on Home's Hog of the week card).
  The captain's upgrades from the pot are the crew's own colour (`crewColour`:
  five colours, none pink and none near the rider's Stayer Blue), gold and
  white: bunting strung under the beam that flutters slowly, a brown boar with a
  tusk standing by the left post and snorting a small puff now and then, and a
  sash over each rider's kit. All of it stands behind or beside the riders,
  never over a face, the name on the beam, the clock or the wave targets, and
  under Reduce Motion it all holds still.
- **Night and Board, the race-day colours.** Where the page shows something a
  race official would put up, it uses the Pixel Road's Night (`bg-night`)
  with Board text (`text-board`), the same in both themes: the wire running
  across the top, the flip-clock tiles of the countdown, the clock hanging
  from the banner's beam, the name tags (the line-up's, and the one over a
  crew-mate pointed at on the banner or the course), and the bookie's board with
  its odds buttons and its "Most money" tag (Board on Night, never the accent,
  which stays for what you can press). They are flat: no gradient, no glass,
  no shadow.
- **The stickers.** The smack board's 22 stickers (`stickers.ts`) are pixel
  art in the road's palette, drawn from layered shapes, never photos. Their
  ids are persisted keys. The book's own stickers (the money bag, the IOU,
  settled up) stay out of the picker where the book is left out (the iPhone
  build), though one a crew-mate sent still shows.
- **Charts are data colours.** Road to race day gives each rider the series
  colours (power, HR, cadence, speed, W′bal, in that checked order) in the
  order they joined, a sixth rider on in plain ink, with every rider named at
  the end of their line and in a legend.
- **A crew race finish** on the smack board is its own card: a chequered tape
  in ink and panel over the race's name and the bike split the rider gave, in
  the display face, and nothing of the race-day ride itself.
- **No floating, no decoration.** The crew tabs, the bet slip and the lists sit
  on the page and separate by tone and a line, not shadow; the selected tab is
  `panel-3` with a `line-strong` ring and its icon on the accent.

## Imagery

- **No stock photos, no illustrations of people, no generated art.** The interface is type, numbers and charts. The Pixel Road is drawn, not photographic, and has no people in it — the only figures are the coaches, the rider and the hog, a friend's ghost when you race one (the rider's own sprite in faceless grey), and the drawn bikers on its billboards.
- **The exceptions:**
  - **Sir Loin**, who is drawn.
  - **The avatars**: the rider's, friends', and the coaches drawn as avatars (`src/core/avatar/`), in the Pixel Road's pixels and in 3D on the road's own rider.
  - **The photo caricatures**: Bibi, The Donald and the other real people and animals, photo heads on a cartoon bike.
  - Only public-domain or openly licensed photos, approved file by file.
  - Cut to the head, never distorted.
  - Credited in `src/renderer/src/coach/toon/heads/ATTRIBUTION.md`.
  - **Operation Hoarfrost** (`features/missions/`): the hidden mission's photoreal, AI-generated footage, over the whole window while it's ridden and nowhere else. The words and the ride's numbers over it wear the app's tokens. Under Reduce Motion it shows as stills. Not in the iPhone app.
  - **The Hoggeymon title screen** (`features/pokehog/`): Ray's own generated art for the Hogfather's Debt campaign, kept on its night page, with a live layer drawn over it in the art's own colours (`title-motion.ts`) and Sir Loin's line under it glowing in sprinter red, the art's red. Not in the iPhone app.

## Accessibility checklist

- **Contrast:** text at least 4.5:1 on its ground in both themes; borders, focus rings and meaningful icons at least 3:1.
- **Colour is never the only signal:** zones have labels, statuses have words, series have names.
- **Numbers don't jitter:** tabular figures.
- **Motion respects Reduce Motion.**
