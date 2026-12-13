# Cloud sync

A rider signs in under **Settings → Account** with their email and a 6-digit code. From then on everything CrankHog keeps on that device goes to their account, and comes down on every other device they sign in on:

- rides and their second-by-second recordings;
- workouts, plans, the calendar, other sports, events and days off;
- FTP and profile history, routes, journeys;
- the coach chat, custom coaches, and the rider's name and photo;
- settings;
- on a Mac, also every key and token (Strava, Google, intervals.icu, AI providers) and the files in `~/Documents/CrankHog` (FIT files, ride pictures).

Nothing local changes. The app still reads and writes its own database, works signed out and offline, and a device that signs out keeps everything.

## How it works

| Piece | Where |
|---|---|
| Schema, row-level security, Vault functions, the new-rider and report emails | `supabase/migrations/` |
| The only Supabase client | `src/cloud/api.ts` |
| What to push and pull, conflicts, held deletes (pure) | `src/core/cloud/` |
| The page's database and settings | `src/renderer/src/cloud/` |
| Keys, tokens and files (Mac) | `src/main/cloud/` |
| Sign-in on the web and iPhone, the iPhone's files | `src/renderer/src/platform/web-cloud.ts`, `src/renderer/src/cloud/phone-files.ts` |
| Rider settings vs device settings | `src/shared/settings-sync.ts` |

- **Records.** Everything is a row in one `records` table: a kind (`db:rides`, `settings`, `secret`, `file`…), a key, and either JSON, a pointer to a gzipped blob in the private `crankhog` Storage bucket, or (for secrets) nothing.
- **Revs and pulls.** Each write gets the next number from the rider's own counter, in commit order, so a device pulls `rev > cursor` and never misses one.
- **Conflicts.** The later change wins: the server refuses an older one, and the device takes the newer one when it pulls.
- **Settings on sign-in.** The first time a device meets the account's settings, they're merged setting by setting (`joinRiderSettings` in `src/shared/settings-sync.ts`): a choice beats a default, and where both sides chose differently, the account's copy wins. Taking the account's copy whole let a fresh device's defaults switch off what a Mac had on, such as bringing in intervals.icu activities.
- **Settings an older version drops.** The rider's settings are one record, and an older CrankHog drops the settings it doesn't know before it pushes: a 1.8 phone that changes its units sends a copy without the wardrobe. A newer device that pulls such a copy keeps its own value through the merge and pushes the merge back, stamped just after the older copy, so new devices still get the setting and a later edit on the older device still wins. The copy says the shape of the settings it holds (`RIDER_SETTINGS_VERSION`), and only a device on a newer shape pushes back, so two versions never push to each other. The limit: what goes back is the pushing device's own value, which can be stale. Say a Mac picks a jersey, then the 1.8 phone changes its units, and then a laptop that slept through the Mac's change pulls the phone's copy: the laptop puts its older jersey back, and the Mac takes it. Only an older version's push sets this up, and it only takes a setting back to an earlier choice, so it's accepted. A setting whose loss would matter gets its own settings record instead.
- **Finding changes.** A device spots its own changes by comparing each row's hash with the one it had when it last synced, so no save code knows about sync.
- **Safety.** A device that has never synced can't delete anything. If more than a quarter of something disappears at once, sync stops and asks the rider in Settings → Account.
- **Secrets.** Keys and tokens are stored in Supabase Vault, encrypted in their own column. They don't show in the dashboard's table view or in a database dump, and only the rider's own session can read them back. The project owner could still decrypt them with SQL, the same as TrainerRoad or Zwift can with your Strava token.
- **On the Mac,** main holds the session (in the Keychain-encrypted secret store), so the page never sees a token.

## Community

Signed-in riders get a **Community** page:
- **Friends.** Search for riders by name, or add someone by their email or their 8-character friend code; they accept. A search finds riders who let others find them (Settings → Community, "Let riders find you by name", on by default in the app from the version that brought it; profiles from before start off until the rider's newer app puts it up) and anyone the rider already knows: friends, requests either way and crew-mates. It shows their name and photo only (what a friend request already shows), where they stand with the rider, friends in common and whether they share a crew; never anyone kept apart, banned, held back by a report or still called "Rider". Twenty results at most, 300 searches a day, and asks count with crew-mate asks, fifty new requests a day (`search_riders`, `ask_rider`, migration `*_rider_search.sql`).
- **Feed.** Friends' rides from the last five weeks: name, time, distance, watts, W/kg and TSS, a small power chart, kudos and comments. Opening one shows the friend's ride the way they see it in History: every number, the charts, laps, zones, notes and the debrief.
- **Profiles.** Click a friend (in the feed, the Friends list or a board) for their profile: a trophy case of pixel-art medals (awards worked out from their whole History, `src/core/awards/`), lifetime totals, a year of training, their power curve beside yours, form, training levels, the journeys they've ridden (the passport), the climbs they hold, their next race with a countdown, their year in review in December (every ride, or CrankHog's only), and their recent rides. Each rider's own device works the card out and puts it up with the profile (`src/core/community/profile-card.ts`; rides only go up for five weeks, so the cloud never has the whole History). Riders also set a status line, and friends see a dot while they're riding.
- **Leaderboards.** Time, distance, work and training load this week or month, and FTP W/kg. Below them, **Hog of the hill**: the fastest friend up each climb on CrankHog's journeys, timed foot to top from rides since December 2026.
- **Challenges.** Three a month: 500 km, 20 hours and Everest's 8,849 m. Riders also set their own (any goal, up to three months) and ask friends.
- **Crews.** Small groups a member asks their friends into, with their own board and a journey the crew rides together. Crew-mates who aren't friends see each other's name, photo and totals, never their rides. The database adds a board up only over this week, this month or the crew's journey (which starts by the database's clock, and runs to now), and counts crew-mates who aren't friends over the whole UTC week or month, so nobody can go back and narrow a window down to one of their rides; near the start of a week those totals can be a few hours out from the local week. A crew-mate who keeps the board open does see each total go up as a ride comes in, so they can tell what that ride added. Riders asked in and not joined yet count nothing.
- **With a friend.** A weekly duel (one metric, Monday to Monday; the loser owes a coffee, and their profile says so until the next duel), a cheer for their race (it waits on their Home screen), a workout sent to them (it goes into their library and calendar once they take it), and racing the ghost of one of their rides. Duel, crew and challenge totals are summed in the database from shared rides (`ride_total`), so nobody's rides are shown to anyone who isn't their friend.
- **On the feed.** Reactions beside kudos, a still of the Pixel Road where the ride ended (drawn on each device from the ride's id, nothing uploaded), Sir Loin's race, bridges and climbs from the ride, and, if the rider turns it on, their coach's shout-out for a best.
- **Avatar and waves.** Every profile has the rider's avatar: them standing in their wardrobe beside their bike, in pixels or 3D, on the bike while they're riding now. While a friend is riding, a **Wave** button pops a note up on their screen with a wave back (in the Mac app also a macOS notification when CrankHog isn't in front; the web and iPhone apps show only the note). Their app asks for waves every 15 seconds while they ride, every minute otherwise while it's on screen.
- **Home.** Cheers for your next race, a recap of last week with your friends on Mondays to Wednesdays, and CrankHog Wrapped (your year in review, `/community/wrapped`) from 1 December to 14 January.

What friends get is each rider's choice in **Settings → Community**. All of these start on:
- the whole ride;
- the charts;
- heart rate;
- FTP and weight;
- notes and debrief;
- the profile card ("Show my awards and totals");

and these start off:
- my next race;
- coach shout-outs (they need AI set up).

Always shared with friends, whatever the switches: the avatar (`profiles.avatar`: the items worn and the body chosen on the Wardrobe page, as ids, never words (a pet's name stays on the rider's own devices): sex, skin tone and hair colour; with sex left to the athlete profile, the profile's sex goes up as the avatar's). **Waves** (on) only decides whether friends' waves show on your devices.

Turning off **Share my rides with friends** hides your rides altogether. Nobody sees anything before accepting a friend request. Simulated rides, file paths and positions never go up, and nothing about an imported route (its id or where on it a ride went). The schema is `supabase/migrations/*_community.sql`, `*_community_rides.sql`, `*_community_profiles.sql`, `*_community_profiles_fixes.sql`, `*_avatars_and_waves.sql` (the avatar friends see, and waves) and `*_waves_fixes.sql`; crews' races, the book and the smack board are `*_crew_races.sql`, `*_crew_race_lists.sql` and `*_crew_race_fixes.sql`; shared workouts and group rides are planned in #92.

Deleting an account takes the rider's part in crew races with it, by the database's cascades: their entries and last lines, every bet they placed or took (so a crew-mate's side of it goes too, and leaves their book's ledger), and their row in a race's field. A race they set stays with the crew.

A rider who leaves a crew before its race starts but is named on a bet someone took is still written into that race's field at the start (their id, last line and result, the field's usual three), and the crew sees that row through `crew_race_field`, so the bets on them are graded like any other.

### Watching a ride live

Friends can watch a ride as it happens (`src/core/community/watch.ts`, `src/cloud/watch.ts`, migration `*_watch_along.sql`), unless the rider turns off **Let friends watch me ride** in Settings → Community (it starts on, and needs Share my rides). Its own switches leave out power and cadence, heart rate, the workout and the place on a journey, and turn cheers off. Heart rate goes only while the rider's rides share it too, and the FTP (targets in watts) only with FTP and weight shared and power on; otherwise the workout goes as its shape alone.

- Each ride gets a room: a private Realtime Broadcast channel named `watch:<rider>:<key>`, the key new each ride (`watch_set`), and its stands, `watch:<rider>:<key>:stands`. Only the rider sends into the room (`watch_send` on `realtime.messages`), nobody's app into the stands; only friends who joined (`watch_join`, written down in `watch_guests`) can read either (`watch_read`).
- The rider's app sends the ride every two seconds, and only while someone is watching. Watchers never send into a channel themselves: `watch_here` (still here, every 30 s, passed on at most every 10 s) and `watch_cheer` go through the database, which stamps who said it and passes it on in the stands with `realtime.send`. Cheers are kept two days in `watch_cheers` so they can be reported (kind `watch_cheer`), then go. One a second, 600 a day; 200 rides watched a day.
- The corner button closes the room to anyone new (`watch_open` off); whoever's in stays and can come back. Blocking a watcher gives the room a new key at once, so they're left in a room nobody uses. A ride's end closes the door, and a room left open by an app that never got to close it shuts at its next launch (`watch_reset`), unless the account is riding on another device or someone was watching in the last two minutes (a long pause lets "Riding now" lapse). Someone watching the same ride can be reported from their cloud, friends or not (`*_watch_along_fixes.sql`).
- **Free tier:** Realtime counts a broadcast once sent and once per watcher who gets it. A watched hour is about 3,600 messages with one watcher, 5,400 with two, so the free 2 million a month cover about 550 watched hours. Over the quota on Free, Supabase emails and gives a grace period; nothing is billed. 200 connections at once: each rider being watched and each watcher is one.
- **Realtime settings:** in the dashboard, **Realtime → Settings → Allow public access** should be off, so every channel goes through the policies above. The room names are unguessable, so rooms stay private even while it's on, but nothing in CrankHog uses a public channel.

### Keeping it safe

What App Review asks of an app where riders post for each other (guideline 1.2), and where each piece lives. Schema: `*_community_safety.sql`.

- **Terms.** Riders agree to the Community terms (`src/core/community/safety.ts`, the full text at [crankhog.app/terms](https://crankhog.app/terms/)): zero tolerance for objectionable content and abusive riders, and reports acted on within 24 hours.
  - **New riders** agree as they sign up: Settings → Account won't send a code until they tick "By signing up you agree to the Community terms". Their rides go to friends from the start.
  - **Riders already signed in** are asked once, the next time the app opens: after the first sync, never during a ride or over What's new. Their rides keep going to friends until they answer. "Not now" turns off Share my rides with friends, and Community shows the terms until they agree, which turns sharing back on.
  - The agreement is a rider setting (`community.termsAgreed`), and the cloud records it in `community_terms`. Changing the terms means bumping `COMMUNITY_TERMS_VERSION`, which asks everyone again.
- **Filter.** Comments with a listed word aren't posted. Ride titles, workout names, notes, debriefs and display names have listed words masked (`****`) as they go up, and again on every device as they come down (`src/core/community/filter.ts`).
- **Report.** A ride, a comment or a rider (name, photo, status line and race), from the menu by it; a cheer or a sent workout, by the flag on it; a crew's or custom challenge's name, from the crew page or the challenge card; a smack board post, a crew race's name and facts, or a line someone added to a race's race week or packing list, by the flag on it. The report is stored, and the content disappears at once: from the reporter, and from everyone else except its owner, until the moderator decides. The moderator is emailed.
- **Block.** From the same menu. It ends the friendship, takes the blocked rider's comments, kudos and reactions off the blocker's rides, deletes cheers, sent workouts and duels between them, and hides each rider's things from the other everywhere, on a friend they share too. The blocked rider can't find or add the blocker again. Row-level security and the friend functions enforce it, not only the app. Riders see and undo blocks in Settings → Community.
- **Contact.** `crankhogapp@gmail.com`, in Settings → About, Settings → Community, the report form, and on the site.
- **Limits.** A duel is for this week or next and runs a whole week, one waiting for an answer between two riders at a time, ten a day; ten crews and ten challenges started a day (deleting them doesn't give the allowance back), sixty invitations a day to each, thirty cheers and twenty sent workouts a day, two hundred waves a day and one to the same friend every 20 seconds (all by the database's clock, and deleting a cheer or workout doesn't give the allowance back; nobody deletes a wave), thirty reports a day. A custom challenge ends today or later. Waves are kept two days.
- **Profiles.** A rider reads only their own row of `profiles`. Friends' names, photos, status lines and profile cards come through `my_friends`, `rider_profile` and `friends_now`, which hide what a report holds back; their avatars through `rider_avatar`, and waves (with the waver's name, held back the same way, and avatar) through `waves_since`. A block keeps both apart.

**Size.** A shared ride's page is 5–20 KB in the database. Its chart copy is about 40 KB per hour of riding in Storage, roughly 80 MB a year for 10 riders.

## Moderation

Every report emails `crankhogapp@gmail.com` (or the address in the Vault entry `notify.reports_to`): who reported what, the reason, a copy of the content, and the SQL to act on it. The terms promise action **within 24 hours**. Until then, the content is held back from everyone but its owner.

Act on a report in the [SQL editor](https://supabase.com/dashboard/project/_/sql/new), with the report's id from the email:

```sql
select public.moderate('<report id>', 'remove');   -- take it down
select public.moderate('<report id>', 'dismiss');  -- nothing wrong: friends see it again
select public.moderate('<report id>', 'ban');      -- take it down, and the rider out of Community
```

- **remove:** a comment, cheer, sent workout, smack board post or line on a race's lists is deleted (a post's picture, at the path in the email, can't be read once its post is gone; delete it in Storage if you like). A ride stays in its rider's own feed and stays hidden from everyone else, even when their app sends it again. A rider's name and photo go back to "Rider" and none, for everyone, and their status line, race, coach and year in review go. A crew race's name goes back to "Race" and its facts go, and the owner can't rename it after that. A rider taken down also loses their coach's notes on their race lines. A crew's or challenge's name goes back to "Crew" or "Challenge", and it shows again (while a report waits, its members see the plain name); the crew's owner can't rename it after that, unless you dismiss the report.
- **ban:** as remove, and the rider is out of Community: their friendships, comments, kudos, reactions, cheers, sent workouts, duels and challenge places go, their crews pass to another member (or end), nobody sees their rides, and nobody can add them. Their own data and cloud sync carry on. To let them back: `select public.ban_rider('<user id>', null, false);`. To shut an account out altogether, ban it in **Authentication → Users**.
- Each action applies to every report of the same thing.
- Once you've decided, a rider can report the same thing again if it has changed since (a new status line or photo, say); the same thing as you found it fine does nothing. Something taken down needs no new report.
- **remove** after **dismiss** takes it down: every report of the thing becomes "removed".

Reports waiting, oldest first:

```sql
select id, kind, reason, content, note, created_at from public.reports where status = 'open' order by created_at;
```

A rider's user id, from their email: `select id from auth.users where email = '<email>';`.

The functions only run in the SQL editor (as `postgres`); no rider can call them. The report email needs `notify.resend_key` in Vault, like the new-rider email; without it, reports are still stored and hidden, but no email goes out, so check the query above.

## Free tier: what fits

Measured on Ray's Mac: about 30 KB in the database per ride, and about 0.6 MB in Storage per ride (recording ~100–150 KB per hour, FIT ~100 KB, two ride pictures ~380 KB).

| | Free limit | 10 riders × 4 rides a week |
|---|---|---|
| Database | 500 MB | ~60 MB a year |
| Storage | 1 GB | **~1.2 GB a year: full in about 10 months** |
| Egress | 5 GB a month | a few MB a month |

When Storage fills, uploads fail and the Account tab shows the error. Nothing on any device is lost. Pro ($25 a month) gives 100 GB.

A free project pauses after a week with no requests. Riders see "Couldn't reach the cloud… the Supabase project may be paused" until it's restored from the dashboard. Free projects have no backups, but every device keeps a full copy.

## Setting it up (Ray, once)

1. **Supabase project.** Create a free project at supabase.com.
   - **Authentication → Sign In / Providers → Email:** turn on email sign-up and **Confirm email**.
   - **Authentication → Emails → SMTP Settings:** see step 3. Supabase's own sender only reaches the project's team, two emails an hour.
2. **Resend.** Make an account at resend.com and verify `crankhog.app` under Domains (it gives you DNS records to add). Make an API key.
3. **Custom SMTP** in Supabase:
   - host `smtp.resend.com`, port `465`, user `resend`, password: the Resend API key;
   - sender `riders@crankhog.app`, name `CrankHog`.
4. **Email templates.** In Authentication → Emails, paste `supabase/templates/otp.html` into both **Confirm signup** and **Magic Link**, with the subject `Your CrankHog code`. The app signs in with the code; there are no links.
5. **The schema.** Paste each file in `supabase/migrations/` into the SQL editor and run them in order (`*_cloud_sync.sql`, `*_community.sql`, `*_community_rides.sql`, `*_community_safety.sql`, `*_community_profiles.sql`, `*_community_profiles_fixes.sql`, `*_avatars_and_waves.sql`, `*_waves_fixes.sql`, `*_crew_races.sql`, `*_crew_race_lists.sql`, `*_crew_race_fixes.sql`, then `*_crew_captains.sql`), or:

   ```bash
   npx supabase@3.4.0 link --project-ref <project-ref>
   ```

   ```bash
   npx supabase@3.4.0 db push
   ```

   The hosted project already has an early draft of `*_crew_races.sql` (crews, part two), so for it `20261212010000_crew_race_lists.sql` brought that draft up to date (run 2026-12-10), and `*_crew_races.sql` stays as that draft was. Then run `20261212020000_crew_race_fixes.sql` (run 2026-12-10), and `20261213000000_crew_captains.sql` (crews' captains and invite links); each can run again safely. A migration hosted has run is never edited: a change goes in a new one.

6. **Your new-rider email.** In the SQL editor, put your Resend key and your own address into Vault (never into the repo):

   ```sql
   select vault.create_secret('<Resend API key>', 'notify.resend_key');
   select vault.create_secret('<your email>', 'notify.to');
   ```

   Each rider's first code sends you "New CrankHog rider: <email>", with the running total. Reports go to `crankhogapp@gmail.com` with the same key; to send them somewhere else, add `select vault.create_secret('<address>', 'notify.reports_to');`.
7. **The project in builds.** From **Project Settings → API**, take the project URL and the publishable key. The key is public by design: row-level security and Vault do the guarding.
   - Signed releases read them from the keychain:

     ```bash
     security add-generic-password -U -s crankhog-supabase -a url -w
     ```

     ```bash
     security add-generic-password -U -s crankhog-supabase -a key -w
     ```

   - CI (the Mac build and the GitHub Pages web app): add repository secrets `CRANKHOG_SUPABASE_URL` and `CRANKHOG_SUPABASE_KEY`.
   - The iPhone build: export both variables before `npm run ios:release`.

   A build without them has no Account tab and works exactly as before.

8. **CrankHog's Strava app.** Riders connect Strava to one app of CrankHog's (Client ID `283634`, on Ray's Strava account, strava.com/settings/api), so they need neither an API app nor a Strava subscription of their own. Its secret must never ship in the app (Strava's API Policy §5.16), so the `strava-oauth` Edge Function holds it (`supabase/functions/strava-oauth/`). For the Mac app it does the code swap, refreshes and revokes, keeping and logging nothing. The web and iPhone apps can't keep a token, so there a rider signed in to CrankHog connects through their account: the function does the sign-in (`start`, then Strava sends the browser to its `/callback`, which parks the tokens in Vault under the sign-in and sends the browser on to crankhog.app/strava/ with a one-time claim; the app finishes with it, `finish`, only for the account that started it), keeps the tokens in Vault as `strava/<user_id>/access` and `/refresh` (out of `get_my_secrets`' reach), uploads each ride's FIT file (`upload`, `uploadStatus`; 40 uploads and 400 looks a rider a day, `strava_usage`), and disconnects (`supabase/migrations/*_strava_account.sql`).
   - Give the function the secret: **Edge Functions → Secrets** in the dashboard, `STRAVA_CLIENT_SECRET` (and `STRAVA_CLIENT_ID` only if the app ever changes), or:

     ```bash
     npx supabase@3.4.0 secrets set STRAVA_CLIENT_SECRET=<the app's Client Secret>
     ```

   - On strava.com/settings/api (the app's owner account), set **Authorization Callback Domain** to the project's host, `<project ref>.supabase.co`, so Strava sends the web and iPhone apps' sign-ins back to the function's `/callback`. The Mac's `127.0.0.1` loopback keeps working: Strava always allows `localhost` and `127.0.0.1`. Run the migration `*_strava_account.sql` in the SQL editor too.
   - Deploy it with JWT checks off, since riders without a CrankHog account connect Strava too, and Strava's redirect carries no session:

     ```bash
     npx supabase@3.4.0 functions deploy strava-oauth --no-verify-jwt
     ```

   - Check it answers (a refused code, 400, means it reached Strava with the secret; 503 means the secret isn't set):

     ```bash
     curl -s -o /dev/null -w '%{http_code}\n' -X POST "$CRANKHOG_SUPABASE_URL/functions/v1/strava-oauth" -H "apikey: $CRANKHOG_SUPABASE_KEY" -H 'content-type: application/json' -d '{"op":"exchange","code":"nope"}'
     ```

   - Check the account side answers too (401 without a CrankHog session means it's set up; 503 means the database or the callback isn't):

     ```bash
     curl -s -o /dev/null -w '%{http_code}\n' -X POST "$CRANKHOG_SUPABASE_URL/functions/v1/strava-oauth" -H "apikey: $CRANKHOG_SUPABASE_KEY" -H 'content-type: application/json' -d '{"op":"start","client":"web"}'
     ```

   Strava lets the app connect 10 riders until it reviews it (the count is on strava.com/settings/api; Disconnect in CrankHog revokes, which should free a place, and so does deleting an account). For more, fill in Strava's Developer Program form (share.hsforms.com/1VXSwPUYqSH6IxK0y51FjHwcnkd8) with screenshots of the Connect with Strava button. Riders on their own API app carry on as they were; the Mac only offers that setup to riders who have one already, or when Strava turns CrankHog's app away. A build without a cloud project offers only that.

9. **Garmin Connect.** CrankHog is in Garmin's Connect Developer Program (Starter access, December 2026: up to 1,000 riders, push only, no history; the app is **CrankHog** in developerportal.garmin.com, account crankhogapp@gmail.com, with the Activity, Training and Courses APIs). Garmin only talks to a server: the `garmin-oauth` Edge Function does the sign-in (PKCE, the verifier kept in `garmin_pending`), keeps the tokens in Vault as `garmin/<user_id>/access` and `/refresh` (out of `get_my_secrets`' reach, so no app holds them), takes Garmin's pushes, and disconnects (`supabase/functions/garmin-oauth/`, `supabase/migrations/*_garmin.sql`). Activities land in `garmin_activities` as summaries only (core/sport/garmin-activity.ts `GarminSummary`: never GPS or samples), and each device reads the new ones (`src/renderer/src/plan/garmin-activities.ts`). Garmin's documents and credentials are confidential: keep them out of this public repo, and add anyone who works on it under Manage Company → Members in the portal first.
   - Run the migrations on hosted first, in order: `*_garmin.sql`, `*_garmin_health.sql`, `*_garmin_files.sql`, `*_garmin_fixes.sql` (the review's fixes: sign-ins finished with a claim, the refresh lock, workouts kept one per session, ride files listed for the sweep, and the hourly sweep in pg_cron), `*_garmin_health_since.sql` (health from the day the rider connected in their own time zone, not UTC's).
   - Secrets (**Edge Functions → Secrets**): `GARMIN_CLIENT_ID` and `GARMIN_CLIENT_SECRET`, from the portal's app page (Show key), `GARMIN_WEBHOOK_SECRET`, 32 or more random characters (`openssl rand -hex 24`): the last part of the webhook's URL, so only Garmin, which holds that URL, can push (the client id in Garmin's header is in every consent link, so it proves nothing); and `GARMIN_SWEEP_SECRET`, another 32 or more, the last part of the hourly sweep's URL (never the webhook's, which Garmin holds). Optional: `GARMIN_REDIRECT_URI` (default `<project>/functions/v1/garmin-oauth/callback`, which must be the portal's OAuth redirect URL exactly) and `GARMIN_DONE_URL` (default `https://crankhog.app/garmin/`, the page the browser lands on).
   - Deploy it with JWT checks off (Garmin's redirect and pushes carry no CrankHog session; the rider's own calls are checked in the function):

     ```bash
     npx supabase@3.4.0 functions deploy garmin-oauth --no-verify-jwt
     ```

   - In Garmin's API Tools (apis.garmin.com/tools/endpoints, signed in with the client ID and secret), point every push CrankHog takes at `<project>/functions/v1/garmin-oauth/webhook/<GARMIN_WEBHOOK_SECRET>`, enabled, push: **Activities**, **Activity Details**, **Manually Updated Activities**, **Activity Files**, **Deregistrations** and **User Permissions** (and the Health ones below). Leave Move IQ off. A new domain gets a security review there of 24 to 48 hours.
   - The hourly sweep (pg_cron, from `*_garmin_fixes.sql`) deletes ride files past their 30 days, or a rider's no longer connected, wherever no push came to do it. It also asks Garmin again about deregistrations and permission changes it couldn't be asked about at the time (`check_due_at`), and tells Garmin to stop sending for sign-ins left unfinished. It calls the function with the URL in Vault as `garmin.sweep_url`: `<project>/functions/v1/garmin-oauth/sweep/<GARMIN_SWEEP_SECRET>`. Add it in the dashboard's Vault (Project Settings → Vault → Add new secret, named `garmin.sweep_url`), not the SQL editor, whose history would keep the secret. Nothing runs until it's set.
   - A sign-in no longer links the account in the callback: Garmin's redirect parks the tokens under the sign-in and sends the browser to crankhog.app/garmin/ with a one-time claim in the URL's fragment. The landing page hands it to the Mac app's loopback (the port came with Start), offers the web app a link with it, or shows it to type in Settings → Connections (the iPhone app). The app's `finish` links the account only for the CrankHog account that started the sign-in, so a consent link sent to someone else never links their Garmin to the sender.
   - Check it answers: a push to a wrong secret gets 404, a push for another client 401, and a start without a session asks for one (401); 503 means the secrets aren't set:

     ```bash
     curl -s -o /dev/null -w '%{http_code}\n' -X POST "$CRANKHOG_SUPABASE_URL/functions/v1/garmin-oauth/webhook/nope" -H 'garmin-client-id: nope' -d '{}'
     curl -s -o /dev/null -w '%{http_code}\n' -X POST "$CRANKHOG_SUPABASE_URL/functions/v1/garmin-oauth" -H 'content-type: application/json' -d '{"op":"start"}'
     ```

   Sleep and recovery (Health API) needs Health ticked on the app (the portal's API Configuration Tool) and, in API Tools, **Dailies**, **Sleeps**, **HRV**, **User Metrics**, **Body Composition**, **Pulse Ox**, **Respiration**, **Skin Temperature**, **Blood Pressure**, **Nutrition**, **Hydration**, **Stress** (Body Battery's level comes only in it), **Health Snapshot** and **Breathing Variations** pointed at the same webhook URL (with its secret). **Epochs** can stay off: nothing is kept from them, and they come every 15 minutes. Riders then allow Health on Garmin's consent page (or later in Garmin Connect, under Connected apps).

   Ride files for race pace come with **Activity Files** (above). The function keeps an outdoor ride's or multisport's FIT file in the rider's storage folder (`<uid>/garmin/<id>.fit`) for 30 days; at roughly 0.3 MB a ride, ten riders' month is well inside the free tier's 1 GB.

   Sending workouts (Training API) needs nothing in API Tools: the app's `sendWorkout` and `removeWorkout` ops go through the same function with the rider's token, and Garmin answers 412 when the rider didn't allow workouts. Each names what it's for (`key`), and the function keeps one Garmin workout per key (`garmin_workouts`), deleting a workout Garmin wouldn't schedule.

   Deregistrations and permission changes aren't taken on their word: the function asks Garmin for the rider's permissions with their own token, and only Garmin's answer (or its refusal of the token) changes anything. Token refreshes take turns per rider (`garmin_lock_refresh`): Garmin's refresh tokens rotate, so two calls refreshing at once would lock one, or the rider, out.

   Garmin reviews a Starter app as it grows and may hold new connections until then; it needs the public site and privacy policy (crankhog.app/privacy/#garmin), which bind the build: the coach sees Garmin data only with Settings → Coach → Let my coach see Garmin data on, Claude over MCP never does, friends see Garmin rides credited to Garmin and the device, and disconnecting deletes everything.

## Developing and testing

Tests never touch the hosted project. The regular suite uses fakes; the live checks need a local stack in Docker:

```bash
npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,realtime,postgres-meta
```

```bash
CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/live.test.ts
```

Watching a ride live needs Realtime, so its check (`src/cloud/watch.live.test.ts`) wants a stack started without `realtime` in the `-x` list:

```bash
npx supabase@3.4.0 start -x studio,edge-runtime,logflare,vector,supavisor,imgproxy,postgres-meta
```

```bash
CRANKHOG_LIVE_SUPABASE=1 npx vitest run src/cloud/watch.live.test.ts
```

A local stack that ran an early draft of `*_watch_along.sql` can't take the final one over it (`watch_room_of` gained an out column): `npx supabase@3.4.0 db reset` it. Hosted never had the draft.

```bash
npm run build && CRANKHOG_LIVE_SUPABASE=1 npx playwright test tests/e2e/cloud-live.spec.ts
```

The page engine's live check (`src/renderer/src/cloud/live.test.ts`) takes `VITE_CRANKHOG_LIVE_SUPABASE=1`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY` and `VITE_MAILPIT_URL`.

To run the app against the local stack, use `CRANKHOG_CLOUD_URL` and `CRANKHOG_CLOUD_KEY` for `npm run dev`, or `CRANKHOG_SUPABASE_URL` and `CRANKHOG_SUPABASE_KEY` for `npm run dev:web`. Codes land in the local mail catcher at http://127.0.0.1:54324.
