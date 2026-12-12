// Where Strava's route cards come from (its route embed): the crew race's course card shows one for a course that's a
// Strava route (renderer crew/StravaRouteCard.tsx). The Mac app's content security policy lets this origin in as a
// frame and nothing else (app-protocol.ts); no script of Strava's runs in CrankHog's own page.
export const STRAVA_EMBEDS_ORIGIN = 'https://strava-embeds.com'
