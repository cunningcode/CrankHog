# Sending workouts to CrankHog

For the author of another workout app. A rider makes a link in CrankHog (**Settings → Connections → Other workout apps**), pastes it into your app, and your app sends each workout as it's finished. It lands in their CrankHog as a gym session with its sets, on every device they're signed in on, where their calendar, weekly load and coach have it.

## The link

```
https://<project>.supabase.co/functions/v1/workouts#chw_<64 hex digits>
```

Everything before the `#` is the address and everything after it is the key. Keep the key in secure storage, never in a log. It can add workouts, and change or take back the ones your app sent. It can't read anything.

Every call carries it: `Authorization: Bearer chw_…`. Bodies are JSON.

## Check it: `GET`

`200 { "ok": true, "name": "Pushup Pro" }`, where the name is what the rider called the link. `401` means it was removed or mistyped: ask for a new one.

## Send workouts: `POST`

```json
{
  "app": "Pushup Pro",
  "workouts": [
    {
      "id": "pushup-1766441100000",
      "name": "Push-ups, week 3 day 2",
      "startedAt": "2026-12-22T17:50:00-05:00",
      "durationS": 900,
      "effort": "hard",
      "notes": "Stopped early",
      "exercises": [
        {
          "name": "Push-up",
          "sets": [
            { "reps": 12, "target": { "reps": 12 }, "restS": 60 },
            { "reps": 18, "target": { "reps": 20 }, "restS": 90 },
            { "reps": 27, "target": { "reps": 20 }, "kind": "max", "left": 0 }
          ]
        }
      ]
    }
  ]
}
```

| Field | |
|---|---|
| `app` | Your app's name, the same every time: it's part of each workout's id. At most 40 characters |
| `workouts` | 1 to 100, and at most 500 KB a call |
| `id` | Yours, the same every time you send this workout. 1 to 64 letters, numbers, `.`, `_` or `-` |
| `name` | What the rider sees, at most 80 characters |
| `startedAt` | Milliseconds since 1970, or an ISO time **with its zone** |
| `durationS` | Seconds from start to finish, rests included |
| `effort` | How hard it was, all in all: `easy`, `moderate`, `hard` or `max`. It gives the session its training load. Leave it out if the rider didn't say: the session then counts as time, with no load. CrankHog never guesses one |
| `notes` | Optional, at most 500 characters |
| `exercises` | Optional, at most 40, in the order they were done |
| `exercises[].name` | `Push-up`, `Pull-up`, `Back squat`. CrankHog knows its [exercise list](../src/core/workout/exercises.ts) by any of their names, plural or not; anything else is kept as you wrote it |
| `exercises[].together` | Optional. The same whole number on exercises done in turn, a set of each: a superset or a circuit |
| `exercises[].note` | Optional, at most 200 characters |
| `exercises[].sets` | 1 to 60 |

A set has `reps`, or `durationS` (a hold) or `distanceM` for one not counted in reps, and may have:

| Field | |
|---|---|
| `weightKg` | Always kilos. For a weighted pull-up, the weight added |
| `target` | What was planned: `reps`, `durationS`, `distanceM`, `weightKg` |
| `kind` | `warmup`, `max` (as many as they could) or `drop`. Leave it out for an ordinary set |
| `left` | Reps in reserve, 0 to 10: how many more they had in them. 0 is to failure |
| `restS` | The rest after it |
| `skipped` | `true` for a set planned and not done, with its `target` and no `reps` |

`"reps": 0` is a set that was tried and missed. Leave out what you don't know rather than sending 0.

The answer says what became of each. One bad workout never holds up the rest:

```json
{
  "results": [{ "id": "pushup-1766441100000", "result": "added" }],
  "errors": [{ "id": "pushup-3", "message": "durationS: seconds from start to finish, 1 to 86400" }]
}
```

| `result` | |
|---|---|
| `added` | It's in |
| `updated` | You'd sent it before, and it's changed |
| `same` | You'd sent it before, and nothing's different |
| `kept` | The rider changed it in CrankHog since, so theirs stays |
| `removed` | The rider took it out of CrankHog, so it stays out |

All five mean you're done with that workout: don't send it again until it changes.

## Take workouts back: `DELETE`

```json
{ "app": "Pushup Pro", "ids": ["pushup-1766441100000"] }
```

Up to 200 ids. `200 { "removed": 1 }`. One the rider changed in CrankHog stays.

## When it doesn't work

Errors are `{ "message": "…" }`, in words you can show.

| Status | Do |
|---|---|
| `400` | A field is wrong, and the message says which. Sending the same thing again won't help |
| `401` | The link was removed. Stop sending and ask the rider for a new one |
| `413` | Too much at once: send fewer |
| `429` | More than 120 calls this hour. Send workouts together, and try again later |
| `502`, or no answer | Try again later. Sending twice is safe: the `id` makes it one workout |
