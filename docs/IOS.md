# The iPhone app

CrankHog on the App Store is the phone web app inside a native iOS shell
([Capacitor](https://capacitorjs.com), MIT). It's the same code as the Mac
app's renderer, with one big difference from the web app: **it has native
Bluetooth** (CoreBluetooth, through `@capacitor-community/bluetooth-le`), so
an iPhone can drive a KICKR and read a heart-rate strap. Safari and the other iPhone browsers can't; [Bluefy](https://apps.apple.com/app/id1492822055), a browser that adds Web Bluetooth to WebKit, can run the web app with the trainer (beta, not yet tried on a real iPhone; see "The web app in Bluefy" below).

| | Mac app | iPhone app | Web app (Pages) |
|---|---|---|---|
| Trainer and sensors | Web Bluetooth | **CoreBluetooth** | Chrome or Edge on a computer, Chrome on Android, Bluefy on an iPhone or iPad (no Safari, Firefox or other iPhone browser) |
| Rides, workouts, journeys, history | yes | yes | yes |
| FIT files | `~/Documents/CrankHog/Rides` | Files → On My iPhone → CrankHog → CrankHog → Rides (the app's folder, then the profile's) | downloads; in an iPhone browser, kept in the browser for 30 days and saved from the ride (FIT file) |
| Strava, Garmin Connect | yes | through the rider's CrankHog account | through the rider's CrankHog account |
| intervals.icu, Google Calendar | yes | not yet (keys need a safe store) | no |
| AI | yes | through the rider's CrankHog account (not Ollama) | through the rider's CrankHog account (not Ollama) |
| A CrankHog account (Settings → Account) | optional; syncs everything, keys and files included | **required** (the sign-in stands in place of the app); syncs rides, plans, settings, and its own FIT files go up | optional; syncs rides, plans, settings |
| Ride moments (pictures) | yes | no (no window capture) | no |
| The Donald and Bibi | yes | hidden for now | yes |
| Demo mode (simulated trainer) | `CRANKHOG_SIM=1` | Devices → Try demo mode | Devices → Try demo mode |
| Devices | Mac | iPhone only (no iPad build yet) | any |

## How it fits together

- `capacitor.config.ts`: the app id (`io.github.raytfitzgerald.freegaz`), name, and the web build it wraps (`out/ios-web`).
- `src/renderer/src/platform/native.ts`: `isNative()` and the native helpers: saving files to the app's Documents folder (with the share sheet), opening links, and keeping the screen awake.
- `src/renderer/src/ble/native-bluetooth.ts`: the `BleTransport` on CoreBluetooth. `composition.ts` picks it when `isNative()`.
- `src/renderer/src/platform/web-shim.ts`: the browser bridge. In the iPhone app it saves files and opens links natively.
- `ios/`: the Xcode project, using Swift Package Manager (no CocoaPods). `ios/App/App/public` is the copied web build and is git-ignored.
- `scripts/make-icon.mjs` also writes the iOS icon (full bleed, no alpha). `scripts/ios-version.mjs` keeps the version in step with `package.json`.

## The web app in Bluefy

Bluefy adds `navigator.bluetooth` on top of CoreBluetooth, so the web app takes its usual Web Bluetooth path there; nothing keys on the browser's name. What such a browser may leave out has a fallback, each checked for:

- `src/renderer/src/ble/web-bluetooth.ts`: `writeValue` where the response-specific writes are missing; services and characteristics asked for one by one (`KNOWN_CHARACTERISTICS` in `src/core/ble/uuids.ts`) only where the no-argument lists are missing (a list that fails fails the call, as on Chrome, so a hiccup never hides FTMS); a probe takes only not-found and not-allowed as absent, stops with a disconnect when the link drops, runs once a session, and, timed from the call, starts no new lookup within 5 s of the GATT queue's timeout (a lookup already in flight can still outlive it, as any timed-out operation can); the chooser asked again by service alone if it rejects the name-prefix filter. The Mac app uses the same transport. `describeWebBluetooth()` puts what the browser has, and the fallbacks it needed, in bug reports.
- `src/renderer/src/platform/web-io.ts`: links open in this tab where the browser won't open a new one, but never while a ride records (the link isn't opened and a toast says so); saves use the share sheet; the wake lock is asked for again each time the page comes back.
- A ride's FIT file isn't downloaded in an iPhone browser (it may do nothing there, or replace the app mid-save). It stays in the browser's FIT stash (`fit-stash.ts`) for 30 days, and **FIT file** on the ride saves it; a browser that won't keep it (private mode, storage full) holds it in memory until the page reloads, as nothing is shared or downloaded while the ride saves. Past 30 days the ride's page drops FIT file and Garmin Connect import.
- The Devices page sends riders in other iPhone browsers to Bluefy (`NoBluetoothNotice`, `src/core/support/bluefy.ts`).

None of this can be checked here without an iPhone, a trainer and Bluefy: before a release that touches it, pair a trainer and a strap in Bluefy and ride a few minutes of ERG.

## One-time setup (Ray)

1. **Install Xcode** from the Mac App Store, open it once, accept the licence, and install the iOS platform when it offers.
2. Run `sudo xcode-select -s /Applications/Xcode.app` so the command-line tools use it.
3. In **Xcode → Settings → Accounts**, sign in with the Apple ID on the developer account (team QD65LLT76Z). Xcode makes the iOS signing certificate and profiles itself, because the project uses automatic signing.

## Run it on your iPhone

```bash
npm run ios:sync
```

```bash
npm run ios:open
```

In Xcode, plug in the iPhone (or pick it over Wi-Fi), choose it as the run destination, and press ▶. The first time:
- iOS asks you to enable **Developer Mode**: Settings → Privacy & Security → Developer Mode.
- iOS asks you to trust the developer.
- CrankHog asks for Bluetooth on the first Pair.

The iOS Simulator runs the app but has no Bluetooth. Use the trainer on a real phone.

No trainer nearby? Go to **Devices → Try demo mode**, or tap **Try demo mode** on the ride screen. A simulated trainer and heart-rate strap stand in, and those rides are marked simulated, so they never upload or count. Leave it from the same card.

## Ship a build to the App Store

1. In [App Store Connect](https://appstoreconnect.apple.com), go to **Apps → +** and create the app:
   - **Name:** CrankHog
   - **Bundle ID:** `io.github.raytfitzgerald.freegaz`
   - **SKU:** `crankhog-ios`
   - **Primary language:** English (U.S.)
2. Build and upload:

```bash
npm run ios:release
```

   The build must carry CrankHog's cloud project: the iPhone app needs an account, and its sign-in (`features/account/hosted-gate.ts`) fails open in a build without one, which would ship with no account at all. So `ios:release` (`scripts/ios-release.mjs`) takes it from `CRANKHOG_SUPABASE_URL` and `CRANKHOG_SUPABASE_KEY` when both are set, otherwise from the login keychain's `crankhog-supabase` service, accounts `url` and `key` (stored once per Mac as `scripts/cloud-config.mjs` and docs/CLOUD.md say, the same items `npm run dist:signed` reads), and stops with neither, or with a URL that isn't a Supabase project. It prints where the project came from and its URL, never the key, checks the build carries it, then syncs and bumps the build number to one past the highest in the project. Then, in Xcode:
   - choose **Product → Archive**;
   - in the Organizer, click **Distribute App → App Store Connect → Upload**.

   After every upload, **commit the bumped `ios/App/App.xcodeproj/project.pbxproj`** (its `CURRENT_PROJECT_VERSION`), so the next `--bump` goes past it: App Store Connect refuses a build number it already has. Builds 1 to 5 are uploaded already, so the next one is 6.
3. **TestFlight:** the build appears after processing (about 15 minutes). Install it on your phone with TestFlight and do a real ride before submitting.
4. Fill in the listing (below), choose the build, then **Submit for Review**.

### Screenshots

`docs/app-store/` holds five 1320 × 2868 PNGs, the 6.9" iPhone size Apple asks for: Home, the ride picker, Workouts, a workout mid-ride, and the big tiles. `docs/app-store/6.5-inch/` holds the same five at 1284 × 2778. Drag them in under **iPhone 6.9" Display** and **6.5" Display**. The app is iPhone-only, so no iPad screenshots are needed.

`npm run screenshots` retakes them, from the production web build in demo mode at 440 × 956 and 428 × 926 points × 3 (`tests/screenshots/app-store.spec.ts`). It also retakes the README tour from the Mac app. Run it whenever the interface moves on; the store will reject stale screenshots that no longer match the build.

### Notes for the reviewer

Paste this into **App Review Information → Notes**:

> CrankHog controls Bluetooth smart bike trainers (FTMS, e.g. Wahoo KICKR) and reads heart-rate straps. It needs a free CrankHog account, which keeps the rider's rides and settings and syncs them between their devices. Riders sign up and sign in with a 6-digit code emailed to them; for review, on the first screen tap **Have a password?** and sign in with the account under Sign-In Information. To try it without a trainer, open the Devices tab (More → Devices) and tap **Try demo mode**: a simulated trainer and heart-rate strap connect. Then tap **Ride → Workout**, pick any workout and tap **Ride it**. The workout plays, the coach rides alongside, and the journey map moves. Settings → Account → Delete my account deletes the account and everything in it.

**The review account** (Ray's to make and keep; the app has no way to set a password, and "Have a password?" works only for accounts given one this way):

1. In the Supabase dashboard, **Authentication → Users → Add user → Create new user**: a mailbox Ray controls, a random password of 20 characters or more, and **Auto Confirm User** on.
2. Sign in once on the TestFlight build through **Have a password?**, and agree to the Community terms when asked.
3. Put the email and password in **App Store Connect → App Review Information → Sign-In Information**.
4. Keep the account for every update: App Review signs in with it each time.

### Listing

- **Subtitle:** The trainer app with no subscription
- **Category:** Health & Fitness (secondary: Sports)
- **Promotional text:** ERG workouts, FTP tests, real routes and journeys around the world, with coaches who will absolutely roast you. Free, with no subscription.
- **Description:**
  > CrankHog is a free indoor-cycling app for smart trainers. Pair your trainer and heart-rate strap over Bluetooth and ride:
  >
  > • ERG workouts that hold your watts, with a library of structured sessions and FTP tests that save your FTP
  > • Free rides in ERG, level or slope mode
  > • Journeys: ride from the Eiffel Tower, up the Stelvio, or across America, a few kilometres at a time, with a live map
  > • Real routes from your own GPX files
  > • Sixteen coaches, from calm to merciless, who ride beside you and say exactly what they think, and any you make yourself
  > • Every second recorded as a FIT file you own
  >
  > A free CrankHog account keeps your rides and settings and syncs them with every device you sign in on. No subscription, no ads.
- **Keywords:** cycling,trainer,ERG,FTP,indoor,KICKR,workout,bike,smart trainer
- **Support URL:** https://crankhog.app
- **Privacy policy URL:** https://crankhog.app/privacy (it covers the account, usage stats and Garmin Connect; keep it in step with the app).
- **Age rating:** 17+, for frequent or intense profanity and crude humour (the Unhinged coach setting and the rude workouts).
- **App Privacy:** every rider has an account, so not "Data Not Collected". Nine types, every one **linked to the user** and **not used for tracking**; `ios/App/App/PrivacyInfo.xcprivacy` declares the same nine (a test checks it), so change both together:
  - Contact Info → Email Address, **App Functionality** (the sign-in);
  - Contact Info → Name, **App Functionality** (the rider's name, synced and shown to friends);
  - Health & Fitness → Fitness, **App Functionality** (rides, workouts, power and heart rate);
  - Health & Fitness → Health, **App Functionality** (Garmin Connect's sleep, recovery and body numbers, and weight);
  - Location → Precise Location, **App Functionality** (the GPS tracks of Garmin Connect activities, and routes);
  - User Content → Photos or Videos, **App Functionality** (the rider's and custom coaches' pictures, and pictures posted to a crew);
  - User Content → Other User Content, **App Functionality** (plans, notes, comments and posts);
  - Identifiers → User ID, **App Functionality**;
  - Usage Data → Product Interaction, **Analytics** (the usage stats: Settings → Account → Share how you use CrankHog; `src/core/usage/usage-events.ts`).

  No Device ID. Bug reports open a GitHub issue that the rider fills in and sends themselves. **Recheck this when AI comes to the iPhone (#285):** the rider's ride data then goes to the AI provider they choose, through CrankHog's server.
- **Account deletion (5.1.1(v)):** Settings → Account → Delete my account deletes the account and its cloud copy from inside the app.
- **Export compliance:** the app uses only standard HTTPS, already declared in Info.plist (`ITSAppUsesNonExemptEncryption = NO`).

### Privacy policy

The policy is the live page, https://crankhog.app/privacy (the CrankHog-site repo), not a draft here: it covers the account, the usage stats and Garmin Connect. Change it there whenever the app collects something new.

### Review risks to decide before submitting

- **The parody personas:** hidden in the iPhone build for now (`src/renderer/src/coach/available.ts`). The Donald and Bibi are caricatures of real politicians, built from real photos, and guidelines 1.1.1 and 5.2 make that a review risk. A rider whose saved coach is one of them, from an old setting or a restored Mac backup, gets the Drill Sergeant. The Mac and web apps keep both.
- **Tips (3.1.1):** the bike fund's Venmo and Buy Me a Coffee links are left out of the iPhone build (`src/renderer/src/features/support/bike-fund.ts`); the Mac and web apps keep them.
- **AI set up for you (3.1.1, 3.1.3(b)):** bought only on the web or the Mac (Paddle). The iPhone build shows no price, no button and no link for it (`HostedCard` in `features/settings/AiSection.tsx`, `billing.*` refused when native); a rider who bought it elsewhere sees it on and can use it. Strictly, 3.1.3(b) wants it offered as an in-app purchase too: if App Review asks, add StoreKit rather than a link out. Review notes: the app works with the rider's own AI key, and AI set up by CrankHog is bought outside the app.
- **Dares, boar chases and the hype train:** left out of the iPhone build (`daresShown` in `src/renderer/src/hogbucks/dares-shown.ts`), as the crew book is (`bookShown`). An iPhone rider takes gifts and pranks only, whatever the synced setting says, and the database is told so for the ride's room. The Mac and web apps keep them all.
- **Operation Hoarfrost (2.3.1):** the hidden mission is left out too (`missionsShown` in `src/renderer/src/missions/hoarfrost.ts`): App Review takes no hidden features.
- **Profanity** is fine at 17+.
- **Minimum functionality (4.2):** native Bluetooth trainer control and local FIT files make this more than a wrapped website, which is the usual reason web-shell apps get rejected.
- **Bluetooth usage text** is set in Info.plist (`NSBluetoothAlwaysUsageDescription`). Review checks that it explains why.
