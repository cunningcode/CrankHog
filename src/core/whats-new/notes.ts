// What's new: the short version of each release, shown once after an update.
// The full notes live in docs/releases/v<version>.md and on the GitHub release;
// this is the part a rider reads before getting on the bike.
//
// Every release adds an entry here (tests/unit/whats-new.test.ts fails a
// version bump without one). Newest first. Keep it brief: one line that says
// what changed for the rider, then up to four short points, in the app's voice
// (docs/BRAND.md: plain, specific, no exclamation marks or hype).

export interface WhatsNewEntry {
  /** The app version, as in package.json. */
  version: string
  /** The release in one sentence. */
  title: string
  /** One to four short points. */
  points: string[]
}

export const WHATS_NEW: readonly WhatsNewEntry[] = [
  {
    version: '2.27.0',
    title: 'Start the phone remote without leaving the ride.',
    points: [
      'A Phone button on the ride screen and in the full window starts the phone remote and shows its QR code over the ride.',
      'A remote that’s already running shows as it is, so your phone stays connected.',
      'Settings now says whether a running remote is view-only.',
    ],
  },
  {
    version: '2.26.0',
    title: 'A livelier 3D view: real roads and towns, and every ride-along pet remodelled.',
    points: [
      'In 3D the road is worn asphalt with gravel edges, kerbs and pavements, and towns have side streets, gardens and proper roofs.',
      'What grows and lies beside the road fits the country, from heather in the Highlands to Joshua trees in the Mojave.',
      'All 16 ride-along pets are remodelled in 3D, with their hats, crown and tricks fitted.',
      'CrankHog uses much less energy when nobody is looking, and the mini-HUD no longer hides the app.',
    ],
  },
  {
    version: '2.25.0',
    title: '3D on every ride, even with Real map off.',
    points: [
      'Flat rides, demo routes, shared tracks and your own routes now have the 3D view.',
      'Where the real map isn’t allowed, 3D rides over countryside made on your device from the road, with nothing downloaded.',
      'Those rides still start on the Pixel Road. Pick 3D once and they start in 3D after that.',
    ],
  },
  {
    version: '2.24.0',
    title: 'A new calendar: an open week, a week drawn day by day, and your whole plan at a glance.',
    points: [
      'In Month, this week opens into full cards and every week shows its hours and load against the plan.',
      'Week puts a column on each day, with every session as tall as it is long.',
      'Plan shows your hours a week by sport under the plan’s training blocks, which you can rename and move.',
      'Missed sessions are grey now, and import and Google Calendar share one Sync and import button.',
    ],
  },
  {
    version: '2.23.0',
    title: 'Your finish time on the ride screen, and pedaling picks a pause back up.',
    points: [
      'Workouts and route rides show when you’ll be done, under the ride’s time.',
      'After you press Pause, stop and then pedal for a second and the ride carries on, even with auto-pause off.',
    ],
  },
  {
    version: '2.22.0',
    title: 'Every sport in Community, if you want it, and a bottom row on the phone you choose.',
    points: [
      'Turn on Every sport in Community in Settings and friends see your runs, swims and gym sessions, with kudos and comments.',
      'On the phone, More → Edit bottom row picks the three tabs around Ride.',
      'Once you’ve trained today, Home suggests an easy spin or calling it done, not another hard workout.',
      'A swim written in yards goes to Garmin as a 25 yd pool, at the distances it says.',
    ],
  },
  {
    version: '2.21.6',
    title: 'Each Hogbucks rank has a badge you can tell apart.',
    points: ['The two ranks of each metal no longer look alike: one is a dark boar on a bright coin, the other a bright boar on a dark one, and the top ranks have colours of their own.'],
  },
  {
    version: '2.21.5',
    title: 'Strength sessions from Garmin Connect count their minutes.',
    points: [
      'Strength, yoga, racket sports and other sessions done on the spot now count by their timer, on the calendar and for Hogbucks.',
      'A friend with no photo shows their avatar’s face, and the Friends page shows each friend’s Hogbucks rank.',
    ],
  },
  {
    version: '2.21.4',
    title: 'Boar chases in ERG are fair again.',
    points: [
      'In ERG a boar chase raises the trainer to the boar’s watts, so if you keep pedalling you stay ahead, whatever gear you’re in.',
      'If the trainer drops out during a dare, the dare is called off and everyone’s Hogbucks go back.',
    ],
  },
  {
    version: '2.21.3',
    title: 'Garmin Connect import, right by the FIT file.',
    points: ['After a ride, the link to import it on Garmin Connect sits beside the FIT file button, where it’s easy to find.'],
  },
  {
    version: '2.21.2',
    title: 'Proper roofs in the mountains.',
    points: [
      'Big blocks high up, like a ski village’s hotels, get shallow pitched roofs in the 3D view, and flat roofs get a low wall round the edge.',
      'A carb target changed on an older version is now what the eat reminders and the coach follow.',
    ],
  },
  {
    version: '2.21.1',
    title: 'Off your cadence is no longer on target.',
    points: ['When a step has a cadence range and you ride outside it, the coach and the ride screen ask you to spin faster or slower instead of saying you’re on target.'],
  },
  {
    version: '2.21.0',
    title: 'Time to eat or drink, said with the whole window.',
    points: [
      'Turn on Flash the screen under Settings, Coach, and the window pulses for three seconds when a reminder is due.',
      'Set how often to eat and drink, and how much each time.',
      'In the full-window ride, the ride time is large and the title clears the window buttons.',
    ],
  },
  {
    version: '2.20.2',
    title: 'The 3D view gets back on its feet.',
    points: ['If the 3D view loses its picture on a busy Mac, it rebuilds itself, or switches to the Pixel Road and says so.'],
  },
  {
    version: '2.20.1',
    title: 'Friends’ names stay readable when you watch a ride.',
    points: ['On the Watch page in 3D, watchers’ clouds no longer cover the names of friends riding beside the rider.'],
  },
  {
    version: '2.20.0',
    title: 'Watch a friend ride and see who’s riding with them.',
    points: [
      'When the friend you’re watching rides with others, the ones who are your friends too ride beside them.',
      'Each shows in their own look with their first name, on the Pixel Road and in 3D.',
      'Names only: their watts stay with the friends riding alongside.',
    ],
  },
  {
    version: '2.19.0',
    title: 'A KICKR CLIMB that follows the hills, in ERG too, and Home advice that fits your plan.',
    points: [
      'Have a CLIMB? Turn it on in Devices, then pick Follow the hills or Stay level for each route ride.',
      'Home talks about the session on your calendar, never a spin over a planned run.',
      'Form shows Still learning for your first six weeks, so it doesn’t call you very tired.',
      'Your coach rides smoothly in the 3D view, and PokéHog is now Hoggeymon.',
    ],
  },
  {
    version: '2.18.0',
    title: 'A richer 3D ride: sunlight and shadows, new kit, and a countryside around the road.',
    points: [
      'A real sun casts shadows from riders, trees and houses, under a deeper sky with clouds.',
      'Riders wear properly cut kit and new helmets, on a better-built bike.',
      'Trees, grass, flowers, herds, walls and bend boards fill in beside the road, and shaded ground is no longer near black.',
    ],
  },
  {
    version: '2.17.1',
    title: 'Your devices stay in step, even when one’s clock is wrong.',
    points: [
      'A device whose clock was off could hold back your changes from your other devices. Syncing now goes by CrankHog’s own clock.',
    ],
  },
  {
    version: '2.17.0',
    title: 'Mark a planned session done, and see what was planned beside what you did.',
    points: [
      'Did a session without recording it? Mark it done on the calendar, with your notes and, for the gym, your sets. When your watch’s recording comes in later, it takes over and keeps what you typed.',
      'A finished activity shows the session that was planned for it.',
      'The Garmin Connect card says what Garmin isn’t sharing, and a session that won’t go to your watch says why.',
      'Send my week also runs when you sign in, after you change your plan, and when you come back.',
    ],
  },
  {
    version: '2.16.1',
    title: 'CrankHog always opens, and friends’ tags stay under their faces.',
    points: [
      'If the first page fails to load, CrankHog keeps trying and shows its window anyway.',
      'On Home’s track, each Hogbucks tag rides just under its rider. Point at or tap a rider to bring theirs to the front.',
    ],
  },
  {
    version: '2.16.0',
    title: 'Your coach can see your sleep and recovery, once you say yes.',
    points: [
      'With a Garmin or WHOOP connected, the coach chat asks once whether your coach may see your sleep, HRV and other daily numbers. Nothing goes until you press Allow.',
      'Ask how you have been sleeping or recovering, and the coach answers from those numbers, with dates and the trend.',
      'Without them, the coach says what is missing and where to turn it on.',
    ],
  },
  {
    version: '2.15.1',
    title: 'Changes on one device show up on the others sooner.',
    points: [
      'Switching back to CrankHog brings in what your other devices did meanwhile, on a phone too.',
      'A change made just before you leave the app is sent at once.',
    ],
  },
  {
    version: '2.15.0',
    title: 'Friends’ Hogbucks on Home’s track, and Home that listens to last night.',
    points: [
      'Home’s track shows the Hogbucks each friend earned this week, with a crown for the week’s leader.',
      'After a poor night from Garmin or WHOOP, Home’s headline and suggested workout say go easy, and FTP tests wait for a better day.',
      'Planned sessions show their shape and steps on the calendar, and a training plan’s workouts open to them.',
      'A coach chat message sent the moment the page opened is no longer lost.',
    ],
  },
  {
    version: '2.14.1',
    title: 'Fixes, and usage stats that keep up.',
    points: [
      'The web app on an iPhone or iPad no longer stays zoomed in after you tap a text box.',
      'Usage stats now count the flat courses and the services you connect, as totals only. You can still turn them off in Settings, Account.',
    ],
  },
  {
    version: '2.14.0',
    title: 'The gym, set by set, and Claude anywhere.',
    points: [
      'Log a strength session set by set: tick it off, or say or type what you lifted. Your coach sees every set.',
      'Send the coach a screenshot or photo of a workout or plan, and it puts the sessions on your calendar for you to apply.',
      'Use Claude with CrankHog from claude.ai or your phone, and let other workout apps send their workouts in with a link.',
    ],
  },
  {
    version: '2.13.0',
    title: 'The coach chat, rebuilt.',
    points: [
      'The box grows as you write and keeps your line breaks. Copy any message, ask again, or change your last one.',
      'Stop keeps what the coach had written. Replies can have tables, lists and links.',
      'With Garmin Connect, activities intervals.icu got from elsewhere, like a file you uploaded, now reach your coach and Claude too.',
    ],
  },
  {
    version: '2.12.1',
    title: 'Change your name and photo on your profile.',
    points: [
      'On your profile, tap your photo to add or change it, and the pencil beside your name to edit it. Friends see the change right away.',
      'On a phone, the coach badge now sits under your name instead of squeezing it.',
    ],
  },
  {
    version: '2.12.0',
    title: 'Heart-rate zones from your Garmin and your WHOOP.',
    points: [
      'With Garmin Connect, the zones set on your watch become yours by themselves, and Use my heart rate from Garmin Connect now starts on. Turn it off in Settings, Athlete and FTP.',
      'Riders with a WHOOP get zones from its max heart rate. Already connected? Press Connect again on the WHOOP card and leave body measurements allowed.',
      'Pick where your zones come from under Get my zones from, in Settings, Athlete and FTP.',
    ],
  },
  {
    version: '2.11.3',
    title: 'Heart-rate zones you can trust, and a steadier workout chart.',
    points: [
      'Your heart-rate zones no longer come from the highest heart rate seen on your rides. They come from your Garmin, a max you type, intervals.icu or your age (220 minus your age).',
      'If your zones look wrong, type your max in Settings, Athlete and FTP. It goes ahead of everything else.',
      'The workout chart stays lined up with your interval when heart rate comes in mid-ride.',
    ],
  },
  {
    version: '2.11.2',
    title: 'Flat courses on the Routes page.',
    points: [
      'The Routes page lists the Flat courses. Open one to go straight to a free ride, a ride for time or a workout round it.',
      'The ride picker names the Flat course you will ride when no journey is picked.',
    ],
  },
  {
    version: '2.11.1',
    title: 'One more Flat course.',
    points: [
      'The Flat group in the route chooser has an eighth course in CrankHogLandia, on the Mac and in the web app.',
    ],
  },
  {
    version: '2.11.0',
    title: 'Your shield for dares, a map on Strava for Flat rides, and the KICKR CLIMB.',
    points: [
      'Friends can send boars and dares without waiting for a wave. Put your shield up before or during a ride to stop anything that changes your resistance.',
      'Flat rides go round a flat course in CrankHogLandia, so Strava draws a map. Pick one of seven under Flat, or Flat road for none.',
      'The KICKR CLIMB pairs with your KICKR, so it is no longer offered as a trainer, and the Devices page says how to set it up.',
    ],
  },
  {
    version: '2.10.0',
    title: 'WHOOP on the readiness card, warnings about your load, and a fuel log.',
    points: [
      'Connect WHOOP in Settings → Connections: recovery, sleep and strain on Home, with a morning note once your recovery is in.',
      'Home warns you when a long run, a week of running or your load jumps well past what you have done lately.',
      'Plan around my calendar: Google says when you are busy, so the Calendar and your coach know which days have room.',
      'Log what you ate and drank on a session over 75 minutes, and see how much an hour has sat well.',
    ],
  },
  {
    version: '2.9.2',
    title: 'PokéHog moves to a Play corner of its own.',
    points: [
      'PokéHog is now a small card near the foot of the sidebar, apart from your training, in the Mac and web apps.',
      'It opens on a choice: the Hogfather campaign or Hoggeymon battles against other riders. Both are coming soon.',
    ],
  },
  {
    version: '2.9.1',
    title: 'PokéHog: a first look at the Hogfather campaign.',
    points: [
      'A new PokéHog tab under Home, in the Mac and web apps, shows the title screen of Sir Loin’s coming campaign.',
    ],
  },
  {
    version: '2.9.0',
    title: 'A secret mission, for riders who look closely.',
    points: [
      'Something new is hidden off the bike. Find it, and ride it as a workout with its own footage.',
      'How hard you pedal sets the pace of the story. Finish it on a real ride for a new kit in your Locker.',
    ],
  },
  {
    version: '2.8.0',
    title: 'Shift from your phone, and lay out the phone remote your way.',
    points: [
      'The phone remote has Shift − and + that work like a Zwift Click: a virtual gear on Slope or Level, the target in ERG.',
      'The phone page has a new look, with a big first number, bars for the interval and the target, and a two-column view sideways.',
      'Choose which numbers and buttons the phone shows, and in what order, in Settings → Remote & mini-HUD.',
      'Home’s headline and Sir Loin’s label now count rides synced from elsewhere, so an outdoor week counts.',
    ],
  },
  {
    version: '2.7.0',
    title: 'See your friends’ week on Home, and who’s riding now.',
    points: [
      'Home’s velodrome has one head for everyone who rode this week, you and your friends, each tagged with how far they’ve gone.',
      'Friends on the bike right now are listed under the countdown, with Watch where they let you.',
      'Watchers lounge on their clouds with their hands down, so you can see their faces.',
      'A new ride in the Trough’s Your cloud shelf: watch friends from a leather wingback chair by a floor lamp.',
    ],
  },
  {
    version: '2.6.3',
    title: 'Your saved workout rides show heart rate and power over the workout.',
    points: [
      'A saved workout ride’s page now has the ride screen’s chart: the workout’s blocks with your power and heart rate over them.',
    ],
  },
  {
    version: '2.6.2',
    title: 'Alerts when friends ride are on from the start.',
    points: [
      'Your Mac tells you when a friend starts riding without you turning anything on. Turn it off in Settings → Community → Alerts when friends ride.',
    ],
  },
  {
    version: '2.6.1',
    title: 'Ride moments from every view, a flat road, and the countries you’ve ridden.',
    points: [
      'Ride moments now come from the map and 3D too, in the panel or the full window. Anything of your own, like road packs, friends alongside or your own route, stays out of the picture.',
      'The route card has a Road or Flat switch, for a ride with no hills where speed is just what your power gives.',
      'Your Passport lists the countries, states and regions your journeys have taken you through, and a stamp opens that journey.',
      'On an iPhone Home Screen app added before the top bar fix, the note to add it again waits until everything is in your account, and says FIT files from the last 30 days don’t come back.',
    ],
  },
  {
    version: '2.6.0',
    title: 'Know when friends start riding.',
    points: [
      'While CrankHog is open on your Mac, it tells you when a friend starts riding, so you can ride along or watch. Turn it off in Settings → Community → Alerts when friends ride.',
      'Watchers’ heads sit whole over their clouds, whatever they wear on them.',
    ],
  },
  {
    version: '2.5.1',
    title: 'Zwift Click gears keep to your Grade limit, and choose your route in the workout dialog.',
    points: [
      'With a Zwift Click, the trainer keeps to your Grade limit in every gear, a dare’s extra included, and several clicks at once ease in together.',
      'A workout’s dialog has a route card: carry on your journey, go somewhere random, or pick one of your routes, a famous start or a grand journey.',
      'History has a Journeys tab, and each journey has a page with its totals, its rides day by day and its highlights.',
      'An iPhone Home Screen icon added before an earlier fix shows a note on how to add it again, so the top bar isn’t blurred.',
    ],
  },
  {
    version: '2.5.0',
    title: 'Shift virtual gears with a Zwift Click, and AI set up for you.',
    points: [
      'Pair a Zwift Click in Devices → Shifter. With ERG off, + and − shift through 24 virtual gears, gear 12 feeling like your bike’s own. In ERG they do what ↑ and ↓ do.',
      'Riders without an AI account or key can have CrankHog run the coach’s AI for them, from Settings → AI.',
      'The packet capture card on Devices no longer looks cut off when it’s empty.',
    ],
  },
  {
    version: '2.3.13',
    title: 'CrankHog updates itself wherever you keep it.',
    points: [
      'Kept on the Desktop or in a folder of yours, CrankHog updates where it is again.',
      'Opened from the disk image, Restart to update moves CrankHog into your Applications folder first, then installs the update.',
      'If an update hasn’t installed two minutes after you press Restart to update, the button comes back and rides aren’t held up.',
    ],
  },
  {
    version: '2.3.12',
    title: 'Ride beside friends who are out riding now, and an Activities tab on every profile.',
    points: [
      'Friends riding at the same time ride beside you as their avatars, with name and watts, on the Pixel Road and in 3D. Press Ride solo, or turn it off in Settings → Community.',
      'A rider’s profile has an Activities tab with everything they’ve shared. Settings → Community chooses whether your rides from elsewhere and your older rides are listed.',
      'Heart rate shows in Garmin’s zone colours on the ride screen and everywhere zones appear, and rides along on the workout chart.',
      'Macs where CrankHog couldn’t replace itself update again. Restart to update asks for your Mac password once, then never again.',
    ],
  },
  {
    version: '2.3.11',
    title: 'A smoother Pixel Road, and friends’ words you can read.',
    points: [
      'The Pixel Road scrolls smoothly now, up to 60 frames a second, without the surge and stall it had every second.',
      'A friend’s cheer while they watch you ride shows under their cloud when the interval card would cover it.',
      'Dares open after your first ride in CrankHog.',
      'A route’s card shows it on the same photo map as a crew race’s course, where Real map allows it.',
    ],
  },
  {
    version: '2.3.10',
    title: 'Ride from an iPhone in Bluefy (beta), and import rides into Garmin Connect.',
    points: [
      'In Bluefy, a browser on the App Store, the web app now pairs your trainer and heart-rate strap on an iPhone or iPad. It’s new: if pairing fails, report a bug from Settings → About.',
      'A ride’s page has Garmin Connect import: save the ride’s FIT file, then choose it there.',
      'In a browser that won’t open a new tab, a link pressed mid-ride no longer leaves the page and ends the ride.',
    ],
  },
  {
    version: '2.3.9',
    title: 'AI coaching on the web and iPhone, and try on what you own in the Trough.',
    points: [
      'With a CrankHog account, the coach chat and the other AI features now work in the web and iPhone apps too: add your own AI key once in Settings → AI.',
      'In the Trough, tap something you own to try it on, with Equip in its corner. The 3D rider under your avatar now pedals.',
      'Journey lines no longer go in your Strava descriptions. Tick Include the journey in Settings → Connections to keep them.',
      'Your profile’s “Riding with CrankHog since” now shows the day you made your account.',
    ],
  },
  {
    version: '2.3.8',
    title: 'Pets grow with every treat.',
    points: [
      'Every treat from the Trough makes your pet a little bigger. At 50 it’s four times its size, full, and wears a crown.',
      'Locker → Pet shows how many treats it’s had. Put on a diet takes it down a size, free.',
      'Friends watching you ride can toss your pet a treat, and your crew-mates’ pets now play behind the crew banner.',
      'Create a workout now works with OpenAI and Grok.',
    ],
  },
  {
    version: '2.3.7',
    title: 'Strava auto-upload is on for every connection.',
    points: [
      'If you’re connected to Strava, your rides now upload to it when you finish, on the Mac, the web and the iPhone.',
      'Connecting Strava from the web or iPhone app now turns auto-upload on too, as the Mac already did.',
      'Turn it off in Settings → Connections → Strava → Auto-upload.',
    ],
  },
  {
    version: '2.3.6',
    title: 'Updates before riding, and how you use CrankHog.',
    points: [
      'On the Mac, a new version now has to be installed before you start a ride or open Community. A ride already under way is never stopped.',
      'With an account, CrankHog now counts how you use the app (screens and a few actions, never your rides’ power, heart rate or where you rode), so updates go where riders are.',
      'Turn that off in Settings → Account → Share how you use CrankHog: what was counted is deleted.',
    ],
  },
  {
    version: '2.3.5',
    title: 'The Trough, your Locker, and your piggy bank in the top bar.',
    points: [
      'The shop is now the Trough, a tab of its own: every item for a part, cheapest to get first, with yours tagged and the ones you earn by riding greyed.',
      'The wardrobe is now your Locker, on the You page: one equipment screen with zoom on each part, and a picture of you riding.',
      'Your piggy bank sits in the top bar, with “+N” as Hogbucks come in. Point at it for this week’s total.',
      'Type your 200 and 400 swim time trial times in Settings → Athlete & FTP and your CSS is worked out for you.',
    ],
  },
  {
    version: '2.3.4',
    title: 'Garmin activities in full, for you and your friends.',
    points: [
      'Every Garmin activity has its own page in History: charts, route, laps, pool lengths and time in each heart-rate zone to the second.',
      'Hogbucks for Garmin activities pay by the exact time spent in each heart-rate zone.',
      'Friends see your Garmin rides in the feed and your other sports on your profile, each with its page, as Settings → Community allows.',
      'Show my routes to friends and Hide where I start and finish, in Settings → Community, decide what of your routes friends see.',
    ],
  },
  {
    version: '2.3.3',
    title: 'Your own max heart rate can overrule your Garmin’s zones.',
    points: [
      'Your Garmin’s heart-rate zones still come first, but a max heart rate you type in Settings → Athlete & FTP now takes their place.',
      'Under the zones table you can go back to your Garmin’s zones, or put first a max you typed before they arrived.',
      'The piggy bank’s zones card links there with Use your own.',
    ],
  },
  {
    version: '2.3.2',
    title: 'Heart-rate zones are Garmin’s five, everywhere.',
    points: [
      'Heart-rate zones are now five, by share of your max heart rate as Garmin sets them, or your Garmin’s own. Settings → Athlete & FTP shows them.',
      'Hogbucks pay 1, 2, 3, 5 and 7 a minute by those zones, and Hog of the week puts everyone on the same scale.',
      'A ride’s page shows its time in each heart-rate zone, and so does a friend’s ride when they share heart rate.',
      'The shop’s Dares shelf lists what friends can send while watching you ride, priced and greyed out.',
    ],
  },
  {
    version: '2.3.1',
    title: 'Garmin activities earn Hogbucks, and Send to Garmin from the builder.',
    points: [
      'Garmin Connect activities pay Hogbucks now, credited to Garmin and your device. The same workout from Garmin, intervals.icu or a ride here pays once.',
      'Hogbucks count from the day you made your account, so workouts since then pay on your next sync.',
      'Send to Garmin is in the builder and the library, and the Other tab builds strength, cardio, yoga and pilates by exercise, with reps and weights.',
      'An imported workout shows what it earned in its top corner, and shop prices you can’t pay yet are greyed out.',
    ],
  },
  {
    version: '2.3.0',
    title: 'Hogbucks: earn them by training, spend them on silly things.',
    points: [
      'Every minute of every workout pays Hogbucks by heart-rate zone. You need an account, and they’re earned only by training, never bought. See You → Piggy bank.',
      'The shop sells only silly things, never anything that makes you faster: 17 bikes, costumes, road packs, coach and pet extras, and the Big Hog.',
      'Friends watching you ride can wave, send gifts and pranks, and dare you if you allow it. Shields and safety stops always come first.',
      'Hog of the week, Hogbucks boards on Community, and a Hogbucks page in your year in review. Everyone is asked to agree to the Community terms again.',
    ],
  },
  {
    version: '2.2.26',
    title: 'Body Battery on waking, and more of each day from Garmin Connect.',
    points: [
      'The card on Home shows your Body Battery when you woke, and Fitness charts it beside fitness age, time at rest and intensity minutes.',
      'Until Garmin has sent three nights, the card shows last night’s numbers and how many nights it has learned from, rather than a verdict.',
      'Your coach gets the new numbers only with Let my coach see Garmin data on.',
      'They’re kept from now on, so the new charts fill in over the coming weeks.',
    ],
  },
  {
    version: '2.2.25',
    title: 'Your heart rate from Garmin Connect, if you want it.',
    points: [
      'Settings → Athlete & FTP → Use my heart rate from Garmin Connect keeps your resting HR in step with Garmin Connect, and raises your max HR when a Garmin activity sees a higher one.',
      'It starts off, never fills an empty field, and never changes a number you typed later than Garmin’s.',
    ],
  },
  {
    version: '2.2.24',
    title: 'Garmin readings from the evening you connect now count, wherever you live.',
    points: [
      'A weigh-in or health reading from later on the day you connected Garmin is no longer dropped in time zones west of UTC.',
      'Signed out, CrankHog no longer asks the server whether Garmin is connected.',
    ],
  },
  {
    version: '2.2.23',
    title: 'Strava in the web and iPhone apps, and Settings that fit any window.',
    points: [
      'The web and iPhone apps now connect Strava through your CrankHog account, and rides upload when you finish, as on the Mac.',
      'Settings → Connections → Strava is one Connect with Strava button. Your own Strava API app stays available on the Mac.',
      'Settings rows no longer spill out of their cards in a mid-size window: they stack when the card is narrow.',
    ],
  },
  {
    version: '2.2.22',
    title: 'Garmin Connect comes to CrankHog: your activities, sleep and recovery in, workouts out.',
    points: [
      'Settings → Connections (Integrations, renamed) connects Garmin Connect. What you record on a Garmin device lands on your calendar and counts in fitness.',
      'With Health on, a readiness card on Home reads your sleep, HRV and resting heart rate, and one tap makes today’s hard session easier.',
      'Send a planned ride, run, swim, gym session or a whole brick day to Garmin, or a route as a course. Send my week does the coming week by itself.',
      'Your coach sees Garmin data only if you allow it in Settings → Coach. Profiles now live in Athlete & FTP.',
    ],
  },
  {
    version: '2.2.21',
    title: 'Watching a ride live holds up better.',
    points: [
      'Watching a friend ride, you can now report or block someone else watching it from their cloud, friends or not.',
      'A long pause no longer lets another of your devices close your ride to watchers when it opens.',
      'Blocking someone watching your ride now always leaves them behind, however quiet they’ve gone.',
    ],
  },
  {
    version: '2.2.20',
    title: 'Friends can now watch your ride live, from clouds in your sky.',
    points: [
      'While you ride, friends can watch from your profile: your Pixel Road, or 3D on a journey, with your numbers and workout.',
      'Each watcher sits on a cloud over your road. Their cheers pop up above it and their emotes fall out of it.',
      'Point at a cloud for a high five, or hold Boot to send someone off. The eye in the corner closes your ride to anyone new.',
      'On by default. Settings → Community → Watching you ride turns it off or chooses what friends see. The Community terms ask once more.',
    ],
  },
  {
    version: '2.2.19',
    title: 'Crew race lines now move with your training, not just on Mondays.',
    points: [
      'Your line moves after every ride you sync: CrankHog’s, outdoors, or another trainer’s through intervals.icu.',
      'It moves when your FTP or weight changes too. A change worth less than 10 seconds leaves it where it is.',
      'Your coach still weighs in once a week, on Monday, and their take rides on every move that week.',
    ],
  },
  {
    version: '2.2.18',
    title: 'Connect with Strava in one click, with no Strava subscription or API app of your own.',
    points: [
      'Settings → Integrations → Connect with Strava links your account to CrankHog’s own Strava app. Rides upload as before, straight from your Mac.',
      'Already using your own Strava API app? It keeps working, under Use your own Strava API app instead.',
      'Disconnect now cancels the connection on Strava’s side too.',
    ],
  },
  {
    version: '2.2.17',
    title: 'No more hump on a bridge where a steep climb levels off before it.',
    points: [
      'An imported course whose road levels off just before a bridge no longer gets a bump on the deck. Courses already prepared are read again once.',
    ],
  },
  {
    version: '2.2.16',
    title: 'Your coach now stands in the infield on Home.',
    points: [
      'They wander about and shout every line at you with a hand signal. Click them, or press Enter, for another.',
      'Every coach stands there: the pixel coaches as themselves, the famous faces and your own coaches as bobbleheads.',
      'Under Reduce Motion they stand still.',
    ],
  },
  {
    version: '2.2.15',
    title: 'Road mode: the trainer feels a journey’s hills. Route rides get the map and 3D.',
    points: [
      'Road mode puts a journey’s real grade on your trainer, and a free ride on a journey starts in it. ↑/↓ drops to Slope for that ride; ERG steps keep their watts.',
      'Coast down a descent in Road and the ride keeps going until the road levels out. In ERG, Level or Slope, stopping pauses as before.',
      'Route rides of a real road get the Map and 3D views. A crew race course saved with Ride this course shows on the real map.',
      'An imported course gets its bridges, towns and missing heights from the map, so the trainer no longer feels a fake dip under a bridge.',
    ],
  },
  {
    version: '2.2.14',
    title: 'Find friends by name, as on Strava.',
    points: [
      'Search by name under Community → Friends and ask to be friends. Friends, crew-mates and people you have a request with come first.',
      'Other riders can find you the same way, by your name and photo. To turn that off, go to Settings → Community → Let riders find you by name.',
    ],
  },
  {
    version: '2.2.13',
    title: 'Crew race courses on Strava’s own card, and a course you can ride at home.',
    points: [
      'A crew race course that’s a Strava route shows on Strava’s own card. The eye in its corner switches to CrankHog’s map, remembered on this device.',
      'A course file exported from Strava brings its card with it, or whoever runs the crew can paste the route’s Strava link.',
      'Ride this course puts the bike course in your routes, so the trainer gives you its real climbs. Download GPX takes the bike or run course to a watch.',
    ],
  },
  {
    version: '2.2.12',
    title: 'A Community Inbox, friends’ dots on every face, calories on the ride screen and steadier ERG.',
    points: [
      'Community has an Inbox: friend requests, workouts sent, duels and invites waiting on you, then kudos, comments, cheers and mentions from friends.',
      'A friend’s face shows their dot wherever it appears: green while they ride, blue while they’re on CrankHog.',
      'The ride screen shows calories, with the kJ they come from under them. Saved rides and History show them too.',
      'ERG holds steady above 100 rpm on trainers that sometimes misreport a moment of 0 W or 0 rpm.',
    ],
  },
  {
    version: '2.2.11',
    title: 'Profiles: everyone who rides on one Mac, iPad or browser can have a CrankHog of their own.',
    points: [
      'Add a profile in Settings → Profiles. Each one has its own rides, FTP, calendar, coach, settings and CrankHog account.',
      "With more than one profile, CrankHog asks who's riding when it opens. Switch any time with the button beside your name.",
      'Signing in to a different account on a profile that already synced with one now asks first, and offers a profile of their own.',
    ],
  },
  {
    version: '2.2.10',
    title: 'Race predictions now live in Settings, under Community.',
    points: [
      "Your prediction for each crew race, how it's worked out and what goes into it moved from the top of the Community page to Settings → Community.",
      "Adjust your prediction, on a crew race's pacing plan, opens it there.",
    ],
  },
  {
    version: '2.2.9',
    title: 'Race predictions at the top of Community, from your own race pace on every gradient.',
    points: [
      'Your crew race prediction rides the coming course at the pace you rode each gradient in your past races, read from your race rides.',
      "See how it's worked out, and change what goes into it: your FTP for racing, weight, bike, pacing, how much faster you'll be and more.",
      "The coach chat no longer hangs on an empty reply: it says what happened, and a reply cut short tells you so.",
      "The coach knows which race on your calendar is your crew's, and leaves its day and name to the crew.",
    ],
  },
  {
    version: '2.2.8',
    title: 'CrankHog fits the iPhone better, and the web app picks up a new version on its own.',
    points: [
      "Added to an iPhone's Home Screen, the web app now fills the screen, with no blur over the top bar.",
      'Added it before this version? Sign in to your account first, then remove the icon and add it again: removing it deletes what it keeps on the phone.',
      'Held sideways, the sidebar stays clear of the Dynamic Island and the home bar.',
      'When a new version goes up while the web app is open, it reloads once by itself, never during a ride or before you keep an FTP test result.',
    ],
  },
  {
    version: '2.2.7',
    title: "Add your crew-mates as friends in one tap, and see when friends are on CrankHog.",
    points: [
      "On a crew's board, or under In your crews on Community → Friends, ask anyone in your crews to be friends, no email or code needed.",
      'Friends show On CrankHog while they use the app, then how long ago they last were, for up to a week.',
      'Settings → Community → Show when you\'re on CrankHog turns it off, and signing out takes yours down.',
    ],
  },
  {
    version: '2.2.6',
    title: "Rides done outside CrankHog now count in your year in review, friends' boards and your crew's race.",
    points: [
      "Outdoor rides, and rides in other apps that intervals.icu brings in, add their time, distance and climbing to your year in review. A switch shows CrankHog's rides only.",
      "Friends see them as totals only, never the ride's name, route, power or heart rate. Settings → Community → Rides from intervals.icu turns that off.",
      'New to Community? Rides from up to 13 weeks before you made your account count in your crew race hours, as totals only.',
      "The crew banner can stand your crew in 3D (the tag in its corner flips it), and your race prediction checks intervals.icu's FTP estimate too.",
    ],
  },
  {
    version: '2.2.5',
    title: 'Your crew race prediction is more realistic, and tunes itself to how you really race.',
    points: [
      "It checks your FTP against what your recent rides say, and paces a triathlon's bike the way it's really ridden.",
      'Past triathlons tune it: found in your intervals.icu activities or ride files, or added by you under the pacing plan.',
      "Road to race day goes back to the chart's first week, even for riders who joined the race late.",
    ],
  },
  {
    version: '2.2.4',
    title: "The race poster keeps you in view, and names who's still out.",
    points: [
      "If you haven't joined your crew's race yet, your faded head comes first on the poster, so a big crew never pushes you off it.",
      'With two others out besides you, the line names them: "Sam, Lee and you aren\'t in yet".',
      "Accepting a crew invite no longer says it failed when only the crew list was slow to refresh.",
    ],
  },
  {
    version: '2.2.3',
    title: "Your crew's race poster says who hasn't joined the race yet, and there's a way in from every tab.",
    points: [
      'Until the start, crew-mates not yet in the race show as faded heads on the poster, and the line under it names them.',
      'In a crew but not its race? A call-out under the crew banner, on every tab, takes you straight to the join box.',
      'The join box now sits right under the poster.',
      'Accepting a crew invite on the Crews tab opens the crew straight away.',
    ],
  },
  {
    version: '2.2.2',
    title: 'In 3D, trails follow the road behind you, and the glows are calmer.',
    points: [
      'Trails and afterimages follow the road you have just ridden, over its dips and round its bends, instead of running straight back.',
      "The greatsword's light and the laser eyes pulse gently now, slower than once a second.",
      'The mullet, the beards, the dragons and the lightning ask less of your Mac in 3D.',
    ],
  },
  {
    version: '2.2.1',
    title: '68 new things to wear as your minutes add up, pets to name, and your crew out on the course.',
    points: [
      'The Wardrobe opens 68 new items as your riding minutes add up, from 30 to 200,000: hats, faces, backs, wheels, trails, auras, costumes and pets.',
      'Some grow as you ride: the duck family, the wizard beard, and a mysterious egg that hatches on a big ride. Name any pet; only you see the name.',
      'Point at a crew-mate on the crew banner to see them wave, with their name over them.',
      'Your crew swims, rides and runs the course on the race poster.',
    ],
  },
  {
    version: '2.2.0',
    title: 'Crews get a captain and an invite link, and the race clock counts the seconds.',
    points: [
      'Add people to a crew with its link or code. Anyone signed in who has it can join, no friendship needed, and Crews → Join with a code takes either.',
      'Each crew has a captain, who can hand the role on, take someone out, or make a new link so the old one stops working.',
      "The race poster's countdown now shows the seconds.",
    ],
  },
  {
    version: '2.1.1',
    title: 'A triathlon poster with the whole course on it, and course heights you can check.',
    points: [
      "A triathlon's race poster shows the course as one pixel landscape: the lake and its buoys, the bike hills, the run path, and the arches between them.",
      "The course card shows each leg's start and finish height and its climbing, from the race's guide or the course file, and says which.",
      "The race poster links to the race's own homepage, and the race info folds away.",
      'Your line-up always has its road under it now.',
    ],
  },
  {
    version: '2.1.0',
    title: "Train for a race together: your crew's countdown, predicted splits and a smack board.",
    points: [
      'A crew can set one race to train for. Its Home shows a countdown, the course and weather, race-week and packing lists, and everyone in it with a predicted bike split.',
      "Road to race day shows the crew's hours week by week, and each rider's line moves on Mondays as their training does.",
      'The smack board: posts, stickers, @mentions and reactions for the whole crew, and from the Mac, a ride moment to post.',
      "On a phone held sideways, the Pixel Road's full window keeps your interval and the coach's lines clear of the riders.",
    ],
  },
  {
    version: '2.0.0',
    title: 'Wave at a friend out riding, meet your rider on your profile, and coaches with new faces.',
    points: [
      'Wave at a friend who is riding now, from their profile or the Friends list. They see your rider wave, and can wave back.',
      'Your rider stands on your profile in 2D or 3D. Your name at the foot of the sidebar opens it, with the Wardrobe: shades, a body to choose and 39 more things to earn.',
      'The cartoon coaches are drawn in the same style, in 2D and 3D, and ride in their own kit. Change coach in Settings → Coach opens a list you can search.',
      "Journeys are on: a ride you don't pick a road for goes somewhere famous, with a map on Strava. The Pixel Road can fill the whole window too.",
    ],
  },
  {
    version: '1.8.2',
    title: 'Dress your rider: helmets, jerseys, bibs and bikes that open as you ride.',
    points: [
      'Wardrobe, in the sidebar (under More on the iPhone): pick a helmet, jersey, pants and bike, and your rider wears them on the Pixel Road and in 3D.',
      'Plain colours open over your first rides. The rest come with hours, distance, 4 W/kg, a finished journey, seven days in a row and the monthly challenges.',
      'A locked item says how to earn it and how far along you are. A saved ride lists what it opened, and Wardrobe shows how many are new.',
      'Signed in, your outfit goes to every device.',
    ],
  },
  {
    version: '1.8.1',
    title: 'Friend profiles show "Riding now" only while a friend is riding, and say which days were rides.',
    points: [
      '"Riding now" shows while a friend pedals and goes when they stop, pause for a few minutes, or close CrankHog mid-ride. It used to stay on for hours.',
      'A year of training counts every sport. Days with a ride are orange, days with only runs, swims or other sports are blue, and each square says what was done.',
    ],
  },
  {
    version: '1.8.0',
    title: 'Friends get profiles, duels and crews, and Claude moves to Integrations.',
    points: [
      "Click a friend in Community for their profile: pixel-art medals, lifetime totals, a year of training, their power curve beside yours, and the journeys they've ridden.",
      'Duel a friend for the week, cheer their next race, send them a workout, or race the ghost of one of their rides on your next free ride or workout.',
      'Start a crew with its own board and a journey to ride together, or set your own challenge. Settings → Community → Your profile chooses what friends see.',
      'Claude moved to Settings → Integrations, next to Strava, intervals.icu and Google Calendar.',
    ],
  },
  {
    version: '1.7.3',
    title: 'Send rides to Strava that you finished before connecting it.',
    points: [
      'A ride in History that never went to Strava now has Send to Strava, and shows when it is queued, sent, or needs another try.',
      'Right after you connect Strava, CrankHog offers to send your rides from the last 30 days. Untick any you want to keep off Strava.',
      'Simulated and imported rides are left out, and so is any ride already sent to Strava from CrankHog, here or on another Mac.',
    ],
  },
  {
    version: '1.7.2',
    title: 'An FTP test for a trainer you can\'t shift, and ride views that show what you ride.',
    points: [
      'New: FTP Test: 20 Minutes (Slope). ERG stays off for all 40 minutes: a flat warm-up, the 20 minutes on a 3 % climb, a flat cool-down. Made for one cog, like a Zwift Cog.',
      'In FTP test efforts with ERG off, the full-window view shows your average so far and projected FTP, not a target to hold.',
      'On a journey, the grade shown is the one your trainer is set to. A workout or test on a slope no longer shows the climb of the road on screen.',
      'The Pixel Road scrolls at your speed. It used to surge and nearly stop once a second.',
    ],
  },
  {
    version: '1.7.1',
    title: 'Change a virtual slope in finer steps.',
    points: [
      'In Slope mode, ↑/↓ and the − / + buttons now move the slope 0.2 % at a time, and Shift 0.5 %. They were 0.5 % and 2 %.',
      'That includes FTP test efforts with ERG off. On a trainer with one cog, like a Zwift Cog, the slope does the job of gears, and 0.2 % is roughly 10 W.',
    ],
  },
  {
    version: '1.7.0',
    title: 'Ride the Pixel Road, see your calendar a week at a time, and keep Community friendly.',
    points: [
      'The 2D view is the Pixel Road: you, your coach and Sir Loin on a 16-bit road, by day or night. On routes, journeys and SIM rides it follows the real grade.',
      'Calendar → Week shows one week with every card in full: names, time, distance and TSS, and no "+ more".',
      "Community: report or block from the ⋯ menu by a ride, comment or rider. If you're signed in, you'll be asked once to agree to the Community terms.",
      'With an intervals.icu key, Completed activities is now on, and turning it on brings in the last 90 days.',
    ],
  },
  {
    version: '1.6.3',
    title: 'Rides go to intervals.icu on their own once your key is saved.',
    points: [
      'Auto-upload to intervals.icu is now on. If you had a key saved, this update switched it on; to upload by hand, turn it off in Settings → Integrations → intervals.icu.',
      'Saving an intervals.icu key turns it on, the way connecting Strava does. Completed activities is left as you set it.',
    ],
  },
  {
    version: '1.6.2',
    title: 'Signing in on another device keeps your settings, and Home counts down to every race.',
    points: [
      "Signing in could switch off intervals.icu activities and uploads on a Mac. Now the settings you chose are kept. If yours went off, turn them back on in Settings → Integrations.",
      'Home counts down to every race ahead, nearest first, and always shows your next A race.',
      'The coach chat no longer says "Making the card…" under a reply that only mentions an earlier card.',
    ],
  },
  {
    version: '1.6.1',
    title: 'The 3D view gives its memory back when a ride ends.',
    points: [
      'In 1.6.0, every ride in 3D, and every switch between the 3D and Map tabs, kept the old view in memory until you quit CrankHog. Now it is freed when the view closes, so long days of riding stay light.',
    ],
  },
  {
    version: '1.6.0',
    title: 'Ride in 3D behind your own rider, hear your coach in a natural voice, and see your training levels.',
    points: [
      'The ride panel opens on a 3D road: you and your coach on the real road, with bridges and photos from above. Press F to fill the window.',
      'With Journeys off, a ride goes along a famous road just for the view and keeps nothing of it. Settings → Journeys → Unless I pick → No map keeps the map off.',
      'Settings → Coach → Voices: download the natural voices once (179 MB) and every coach line sounds like a person, made on your Mac.',
      'Fitness: training levels from endurance to sprint, and power skills on the Allen and Coggan standards. Workout cards say how hard each one is for you.',
    ],
  },
  {
    version: '1.5.0',
    title: 'Sign in to have everything on every device, and ride with your friends.',
    points: [
      'Settings → Account: sign in with your email and a code. Rides, plans and settings sync to every device you sign in on, and CrankHog works the same signed out.',
      'Community: add friends by email or friend code, give kudos and comment on their rides, and open any ride to see it the way they do in History.',
      'Leaderboards for the week and month, and three challenges every month: 500 km, 20 hours and Everest. Settings → Community chooses what friends see.',
      'Strava & sync is now Integrations, and the Strava card has the Map on Strava switch from Journeys.',
    ],
  },
  {
    version: '1.4.2',
    title: 'Describe a run or a swim and your AI coach drafts it. ERG settles on your exact target.',
    points: [
      'The run and swim builder has Describe a workout too: type "10 x 100 at CSS, drills in the warm-up" and your AI provider drafts it in your pool\'s lengths and your paces.',
      'The draft isn\'t saved until you save it. Put back what you had brings back what was open, including changes you made while it was drafting.',
      'After the soft start eases you into an ERG target, the trainer now ends on the target itself, not 1 W under it.',
    ],
  },
  {
    version: '1.4.1',
    title: "When the coach says it's proposing a change, the card now shows up.",
    points: [
      "If the coach mentions a card it didn't make, CrankHog asks for it again and puts it under that reply.",
      "If the card still doesn't come, your next message tells the coach, so it stops asking you to apply a card that isn't there.",
      'With a local model, a change that was cut off shows a card saying so instead of disappearing.',
    ],
  },
  {
    version: '1.4.0',
    title: 'Claude can use CrankHog, journeys ride on a real map, and you can ride with others.',
    points: [
      'Settings → AI → Claude: add CrankHog to Claude Desktop or Claude Code. Claude reads your training, changes your calendar and builds plans with you, and every change has Undo.',
      'On a journey, the ride panel has Ride-along, Map and 3D tabs: the real roads and hills, and the terrain in 3D. Settings → Journeys chooses which journeys use the real map.',
      'Ride with others (beta): turn it on in Settings, then ride Routes → Shared tracks with riders of other apps over OpenBikeNet.',
      'Strava titles name the journey only on a free ride. Swims written in yards stay in yards, and 1,500 yd totals 1,500.',
    ],
  },
  {
    version: '1.3.0',
    title: 'The coach chat does things now: changes you apply, and a training plan built in the conversation.',
    points: [
      'Ask the coach to move, change or drop a session, add rest or sick days, move a race or set your FTP. It shows a card of the changes, and nothing happens until you press Apply. Undo puts it back.',
      'Ask for a plan, answer its questions, and the coach drafts every week for you to review. Tell it what to change, then accept and it goes on your calendar, counted back from race day.',
      'Custom coaches take a master prompt, and Settings → Coach has notes for every coach: your goals, injuries and how you like to be coached.',
      "Google Calendar shows each ride's steps.",
    ],
  },
  {
    version: '1.2.0',
    title: "Import a coach's plan from a document, and a coach chat that knows your plan.",
    points: [
      'Training plan, Add a training plan, Import a plan document: a spreadsheet, Word file, PDF or text. Your AI provider reads it into sessions, and you check them before they go on the calendar.',
      "No AI? Download CrankHog's plan template, write a session a row, and it's read without AI.",
      'The coach chat sees your plans, calendar, races, days off, runs and swims. Activities synced from intervals.icu now go to your AI provider too; Strava data never does.',
      'Squash and gym sessions from a FIT file keep their full time: import an old one again to fix it. Google Calendar events show a session’s whole file.',
    ],
  },
  {
    version: '1.1.0',
    title: 'Build your runs and swims, pick a workout from any day, and count a plan back from race day.',
    points: [
      'Workouts and the builder have Bike, Run and Swim tabs. Build a run or swim step by step, with targets in heart rate, pace, or a percent of threshold pace or CSS.',
      'Click a day on the calendar to pick a bike workout, run or swim for it, with the same tabs and filters as the Workouts page.',
      'Under Dates in a training plan, choose Race date and the plan counts back from it, so its last workout is the ride day before the race.',
      "The Training plan tab's Browse workouts view lists a plan's workouts in order, to search, filter and ride.",
    ],
  },
  {
    version: '1.0.3',
    title: 'Your planned training, in Google Calendar.',
    points: [
      'Click Connect Google Calendar at the top of the calendar, or find it in Settings → Integrations. Every planned session then shows as an all-day event in a calendar named CrankHog.',
      'Add, move, rename or remove a session here and Google follows within seconds. Changes made offline go across later.',
      'CrankHog can only reach the calendar it made. Your other calendars and events stay out of its hands.',
      "Google may say it hasn't verified CrankHog yet. Choose Advanced, then Go to CrankHog.",
    ],
  },
  {
    version: '1.0.2',
    title: 'Swims count by distance in each week, in metres or yards.',
    points: [
      "The Swim line beside each week shows the distance you swam against the distance planned, in your units, with the time beside it.",
      'A swim planned by time alone keeps its time there: "1,800 m + 45 min".',
    ],
  },
  {
    version: '1.0.1',
    title: 'Runs, swims and squash on the calendar, next to your rides.',
    points: [
      "Click a day's number to plan a session of any sport, or log one you've done. Each week splits into Ride, Run, Swim and Other.",
      'Fitness, fatigue and form now count every sport. The power curve and FTP stay rides only.',
      "Turn on Completed activities in Settings → Integrations to bring in your Garmin's runs and swims from intervals.icu.",
      'Import planned runs and swims as text files, or paste one on the Run & swim tab of Workouts. The Format guide shows how.',
    ],
  },
  {
    version: '1.0.0',
    title: 'CrankHog 1.0: a training calendar and plans, and a ride clock that waits for you.',
    points: [
      'Calendar in the sidebar: put workouts on days, mark events and days off, and build a training plan for an event, with or without AI.',
      'The ride clock starts at your first pedal stroke, and Strava shows the same time as CrankHog. Write your own ride description in Settings → Integrations.',
      'Countdown beeps before each workout step ends, and spin-down calibration for trainers that support it (Devices, then Calibrate).',
      'Coasting downhill keeps you rolling instead of pausing, and free rides and ERG workouts measure distance from your power, not your gear.',
    ],
  },
  {
    version: '0.6.4',
    title: 'Heart-rate straps that are slow to connect get the time they need.',
    points: [
      'Some straps, like the Garmin HRM 200, showed up in Devices and then failed to connect. Connecting now waits up to 30 seconds for them.',
      "Reading from and writing to a device still gives up after 4 seconds, so a trainer that stops answering can't hold up a ride.",
    ],
  },
]

/** The GitHub release page with the full notes for a version. */
export function releaseNotesUrl(version: string): string {
  return `https://github.com/raytfitzgerald/CrankHog/releases/tag/v${encodeURIComponent(version)}`
}
