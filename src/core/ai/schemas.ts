// Output schemas for structured AI calls. Providers enforce them natively
// (JSON schema / structured outputs) and we ALWAYS re-validate with zod,
// because providers may drop constraints such as min/max.
import { z } from 'zod'
import { GymEntrySchema } from '../gym/ai-entry'
import { MAX_AI_WEEKS, PHASES, SESSION_TYPES, type Phase, type SessionType } from '../workout/plan-builder'

const power = z.number().min(0.2).max(3).describe('Fraction of FTP, e.g. 0.88 for 88 %')
const duration = z.number().int().min(5).max(4 * 3600).describe('Seconds')
const cadence = z.number().int().min(50).max(130).optional().describe('Target rpm, optional')

export const GeneratedSegmentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('steady'), durationS: duration, power, cadence, label: z.string().max(60).optional() }),
  z.object({
    kind: z.literal('ramp'),
    role: z.enum(['warmup', 'cooldown', 'ramp']),
    durationS: duration,
    from: power,
    to: power,
    label: z.string().max(60).optional(),
  }),
  z.object({
    kind: z.literal('intervals'),
    repeat: z.number().int().min(1).max(50),
    onS: duration,
    onPower: power,
    offS: duration,
    offPower: power,
    onCadence: cadence,
    label: z.string().max(60).optional(),
  }),
  z.object({ kind: z.literal('freeride'), durationS: duration, label: z.string().max(60).optional() }),
  z.object({ kind: z.literal('maxeffort'), durationS: z.number().int().min(5).max(600), label: z.string().max(60).optional() }),
])

export const GeneratedWorkoutSchema = z.object({
  name: z.string().min(3).max(80),
  description: z.string().max(600),
  tags: z.array(z.string().max(30)).max(8),
  segments: z.array(GeneratedSegmentSchema).min(1).max(120),
  cues: z
    .array(z.object({ atS: z.number().int().min(0), message: z.string().max(140) }))
    .max(40)
    .describe('Optional on-screen coaching cues at absolute seconds'),
})
export type GeneratedWorkout = z.infer<typeof GeneratedWorkoutSchema>

/** A run or swim from "Describe a workout": its steps are session steps, which CrankHog reads with the session parser (src/core/multisport/ai-draft.ts). */
export const GeneratedSessionSchema = z.object({
  name: z.string().min(3).max(80),
  notes: z.string().max(600).describe('How to do it and how it should feel, in one or two sentences'),
  steps: z.string().min(5).max(6000).describe('The session steps, one a line, with section titles and repeats; no header lines'),
})
export type GeneratedSession = z.infer<typeof GeneratedSessionSchema>

export const QuipPackSchema = z.object({
  lines: z
    .array(
      z.object({
        trigger: z.string().max(40),
        text: z.string().min(3).max(220),
      }),
    )
    .min(5)
    .max(80),
})
export type QuipPack = z.infer<typeof QuipPackSchema>

export const RideTitleSchema = z.object({
  title: z.string().min(3).max(60),
  description: z.string().max(600),
})
export type RideTitle = z.infer<typeof RideTitleSchema>

/** A training plan outline: weeks of typed sessions. CrankHog fills each session with a workout (src/core/workout/plan-builder.ts). */
export const PlanSkeletonSchema = z.object({
  weeks: z
    .array(
      z.object({
        phase: z.enum(PHASES as [Phase, ...Phase[]]).describe('base, build, specialty, taper, or recovery'),
        sessions: z
          .array(
            z.object({
              day: z.number().int().min(0).max(6).describe('Weekday, 0 = Monday … 6 = Sunday'),
              type: z.enum(SESSION_TYPES as [SessionType, ...SessionType[]]),
              minutes: z.number().int().min(20).max(360),
              intent: z.string().max(160).describe('One line: what the session is for'),
            }),
          )
          .max(7),
      }),
    )
    .min(1)
    .max(MAX_AI_WEEKS),
})
export type PlanSkeletonOutput = z.infer<typeof PlanSkeletonSchema>

/**
 * A plan document read into sessions (src/core/plan-import). The schema only
 * fixes the shape: no enums, ranges or lengths, which would fail a whole part
 * over one odd session. CrankHog checks each session's sport, day, weekday
 * and steps itself (fromAiOutput, then its importers), and reports or drops
 * the one that's wrong. Optional values are null, not left out, which every
 * provider's strict mode accepts.
 */
export const PlanImportSchema = z.object({
  planName: z.string().nullable().describe("The plan's name, as the document gives it"),
  raceName: z.string().nullable().describe('The race or event the plan builds to'),
  raceDate: z.string().nullable().describe('The race day, YYYY-MM-DD'),
  startDate: z.string().nullable().describe("The plan's first day, YYYY-MM-DD, when the document gives it"),
  countdown: z.boolean().nullable().describe('True when the document numbers its weeks down to the race (16 weeks out … 1 week out), false when up from its first, null when it has no week numbers'),
  items: z.array(
    z.object({
      date: z.string().nullable().describe('YYYY-MM-DD, when the document dates the session'),
      week: z.number().nullable().describe("The document's own week number for the session"),
      weekday: z.number().nullable().describe('0 = Monday … 6 = Sunday'),
      sport: z.string().describe('bike, run, swim or other'),
      name: z.string(),
      steps: z.string().describe('Bike: intervals.icu workout text. Run, swim, other: CrankHog session steps. Empty for a session given only by its length'),
      minutes: z.number().nullable().describe('A session with no steps: how long it lasts'),
      effort: z.string().nullable().describe('A session with no steps: how hard, easy, moderate, hard or max'),
      notes: z.string().nullable(),
    }),
  ),
  skipped: z.array(z.object({ text: z.string(), reason: z.string() })).describe('What in the document could not be read as a session, and why'),
})
export type PlanImportOutput = z.infer<typeof PlanImportSchema>

/**
 * A coach-drafted plan's outline (src/core/coach-plan/draft.ts): each week's
 * phase, focus, hours per sport and key sessions. Shape only, as for the plan
 * import; fromOutline checks the values.
 */
export const PlanOutlineSchema = z.object({
  notes: z.string().describe("The plan's approach in two or three sentences: how it builds, where the recovery weeks fall, the taper"),
  weeks: z.array(
    z.object({
      week: z.number().describe('The plan week, 1 = the first'),
      phase: z.string().describe('base, build, peak, taper or recovery'),
      focus: z.string().describe('What the week is for, in a line'),
      hours: z.object({ swim: z.number(), bike: z.number(), run: z.number(), other: z.number() }).describe('Hours of each sport that week; other is strength and mobility'),
      keySessions: z.array(z.string()).describe("The week's two or three key sessions, a few words each"),
    }),
  ),
})
export type PlanOutlineOutput = z.infer<typeof PlanOutlineSchema>

/** Some weeks of a coach-drafted plan's sessions, in the plan import's item shape without dates. */
export const PlanWeeksSchema = z.object({
  items: z.array(
    z.object({
      week: z.number().describe('The plan week'),
      weekday: z.number().describe('0 = Monday … 6 = Sunday'),
      sport: z.string().describe('bike, run, swim or other'),
      name: z.string(),
      steps: z.string().describe('Bike: intervals.icu workout text. Run, swim, other: CrankHog session steps. Empty for a session given only by its length and effort'),
      minutes: z.number().nullable().describe('A session with no steps: how long it lasts'),
      effort: z.string().nullable().describe('A session with no steps: easy, moderate, hard or max'),
      notes: z.string().nullable(),
    }),
  ),
})
export type PlanWeeksOutput = z.infer<typeof PlanWeeksSchema>

/** A race's facts read from its page or athlete guide (core/crew-race/info.ts reads it again). */
export const RaceInfoAiSchema = z.object({
  name: z.string().nullable(),
  date: z.string().nullable().describe('YYYY-MM-DD'),
  startTime: z.string().nullable().describe('HH:MM, 24-hour, local to the race'),
  kind: z.string().nullable().describe('road, gran-fondo, gravel, time-trial, tri-sprint, tri-olympic, tri-70.3, tri-full or other'),
  location: z.string().nullable(),
  website: z.string().nullable().describe('the race’s own web page, https://…, only when the text gives its address'),
  swim: z.object({ distanceM: z.number().nullable(), venue: z.string().nullable(), wetsuit: z.string().nullable() }).nullable(),
  bike: z
    .object({
      distanceM: z.number().nullable(),
      terrain: z.string().nullable(),
      aidStationsKm: z.array(z.number()),
      cutoff: z.string().nullable(),
      startElevM: z.number().nullable().describe('metres'),
      finishElevM: z.number().nullable().describe('metres'),
      gainM: z.number().nullable().describe('metres of climbing'),
    })
    .nullable(),
  run: z
    .object({
      distanceM: z.number().nullable(),
      terrain: z.string().nullable(),
      cutoff: z.string().nullable(),
      startElevM: z.number().nullable().describe('metres'),
      finishElevM: z.number().nullable().describe('metres'),
      gainM: z.number().nullable().describe('metres of climbing'),
    })
    .nullable(),
  weather: z.object({ highC: z.number().nullable(), lowC: z.number().nullable(), waterC: z.number().nullable(), wind: z.string().nullable() }).nullable(),
  notes: z.array(z.string()),
  schedule: z.array(z.object({ date: z.string().describe('YYYY-MM-DD'), text: z.string() })),
})
export type RaceInfoAiOutput = z.infer<typeof RaceInfoAiSchema>

/** The coach's take on a rider's predicted bike split, for the crew's book (core/crew-race/card.ts bounds it). */
export const RaceOddsSchema = z.object({
  shiftPct: z.number().describe('-5 (faster) to +5 (slower)'),
  spread: z.number().describe('0.8 (sure) to 1.5 (unsure)'),
  note: z.string(),
})
export type RaceOddsOutput = z.infer<typeof RaceOddsSchema>

export const AI_SCHEMAS = {
  workout: GeneratedWorkoutSchema,
  'session-workout': GeneratedSessionSchema,
  'training-plan': PlanSkeletonSchema,
  'plan-import': PlanImportSchema,
  'plan-outline': PlanOutlineSchema,
  'plan-weeks': PlanWeeksSchema,
  'quip-pack': QuipPackSchema,
  'ride-title': RideTitleSchema,
  'race-info': RaceInfoAiSchema,
  'race-odds': RaceOddsSchema,
  'gym-entry': GymEntrySchema,
} as const
export type AiSchemaId = keyof typeof AI_SCHEMAS
