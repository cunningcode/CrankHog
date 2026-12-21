// How ready the rider is to train today, from last night's sleep, overnight HRV
// and resting heart rate as their Garmin recorded them (Garmin's Health API;
// supabase/migrations/*_garmin_health.sql keeps a few numbers a day). Each is
// read against the rider's own last week, not a population norm: HRV and
// resting heart rate only mean something next to your own baseline. Pure, so
// the rules are tested here; Home's readiness card and the coach read it.
//
// - HRV more than one spread below the 7-day baseline (and at least 5 % down),
//   resting heart rate 5 bpm or more above its baseline, and a short or poor
//   night (under 6 h, or a sleep score under 60) are each a flag.
// - No flags: ready. One: take it steady. Two or more, or HRV far down (two
//   spreads and 15 %): an easy day or rest.
// - From WHOOP (src/cloud/whoop.ts), its own recovery score counts too: red (under 34) is an easy day or rest
//   whatever the rest says. Yellow and green leave it to the numbers above: yellow is an ordinary day for many riders.
// - Until three nights are in there's nothing to read them against: the card shows
//   last night's numbers without a verdict (`learning`, `learningWords`).
// Missing is not zero: a number Garmin didn't send is left out, never counted as low.

export interface HealthDay {
  /** The day Garmin Connect shows it on (a night's sleep on the morning it ended), 'YYYY-MM-DD'. */
  day: string
  sleepS?: number | null
  deepS?: number | null
  remS?: number | null
  /** Garmin's sleep score, 0 to 100. */
  sleepScore?: number | null
  /** Overnight HRV, the night's average (ms). */
  hrv?: number | null
  hrvHigh?: number | null
  restingHr?: number | null
  stressAvg?: number | null
  bbCharged?: number | null
  bbDrained?: number | null
  vo2Max?: number | null
  vo2MaxCycling?: number | null
  lightS?: number | null
  awakeS?: number | null
  steps?: number | null
  activeKcal?: number | null
  /** From a weigh-in (a Garmin Index scale, or typed into Garmin Connect). */
  weightKg?: number | null
  bodyFatPct?: number | null
  bmi?: number | null
  muscleKg?: number | null
  boneKg?: number | null
  waterPct?: number | null
  /** A blood pressure reading. */
  bpSys?: number | null
  bpDia?: number | null
  bpPulse?: number | null
  /** Pulse ox: the day's average and lowest SpO2 (%). */
  spo2Avg?: number | null
  spo2Min?: number | null
  /** Breaths per minute, averaged over the day. */
  breathsAvg?: number | null
  /** Skin temperature's deviation from the rider's usual overnight (°C; negative is cooler). */
  skinTempDev?: number | null
  /** Food and drink logged in Garmin Connect. */
  kcalIn?: number | null
  carbsG?: number | null
  fatG?: number | null
  proteinG?: number | null
  fluidMl?: number | null
  /** From the day's summary: BMR calories, time active, moderate and vigorous minutes (in seconds), floors, distance. */
  bmrKcal?: number | null
  activeS?: number | null
  moderateS?: number | null
  vigorousS?: number | null
  floors?: number | null
  distanceM?: number | null
  /** The day's lowest and highest heart rate. */
  minHr?: number | null
  maxHr?: number | null
  /** The day's highest stress, and the time at rest, low, medium and high stress, and too active to tell (seconds). */
  stressMax?: number | null
  stressRestS?: number | null
  stressLowS?: number | null
  stressMedS?: number | null
  stressHighS?: number | null
  stressActivityS?: number | null
  /** Garmin Connect's word for the day's stress ("balanced", "stressful_awake"…). */
  stressWord?: string | null
  stepsGoal?: number | null
  intensityGoalS?: number | null
  floorsGoal?: number | null
  /** Body Battery's level on waking, the day's highest and lowest, and what the night's sleep charged (from the stress details). */
  bbWake?: number | null
  bbHigh?: number | null
  bbLow?: number | null
  bbSleep?: number | null
  /** Naps, and when the night began and ended on the rider's clock ('HH:MM'). */
  napS?: number | null
  bedtime?: string | null
  wakeTime?: string | null
  /** Pulse ox and breaths per minute over the night. */
  sleepSpo2Avg?: number | null
  sleepBreathsAvg?: number | null
  /** Garmin's breathing variations over the night ("minimal", "few", "occasional", "frequent", "unmeasurable"). */
  breathingVar?: string | null
  /** Fitness age (years), from user metrics. */
  fitnessAge?: number | null
  /** The day's latest Health Snapshot (a two-minute reading): heart rate, HRV (RMSSD), stress, pulse ox, breathing. */
  snapHr?: number | null
  snapHrv?: number | null
  snapStress?: number | null
  snapSpo2?: number | null
  snapBreaths?: number | null
  /** WHOOP's recovery score for the morning, 0 to 100, and the day's strain so far, 0 to 21 (WHOOP's days only). */
  recovery?: number | null
  strain?: number | null
}

/** Where a day's numbers came from. One rider's Garmin and WHOOP read HRV and sleep differently, so days of the two are never mixed. */
export type HealthSource = 'garmin' | 'whoop'

/**
 * Garmin's intensity minutes for a day: moderate minutes, and vigorous ones counting double, as Garmin counts them.
 * Null unless Garmin sent both (one alone isn't the day's count).
 */
export function intensityMinutes(d: HealthDay): number | null {
  const ok = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
  return ok(d.moderateS) && ok(d.vigorousS) ? Math.round((d.moderateS + 2 * d.vigorousS) / 60) : null
}

export type ReadinessLevel = 'ready' | 'steady' | 'rest'

export interface Readiness {
  level: ReadinessLevel
  /** Plain words, one per thing that pulled it down (empty when ready). */
  reasons: string[]
  /**
   * Today's numbers and their baselines, for the card and the coach. Body Battery: `bodyBattery` is what it charged
   * today, `bbWake` its level on waking and `bbSleep` what the night's sleep charged, each null when Garmin didn't say.
   */
  today: { day: string; sleepS: number | null; sleepScore: number | null; hrv: number | null; restingHr: number | null; bodyBattery: number | null; bbWake: number | null; bbSleep: number | null; recovery?: number | null }
  baseline: { hrv: number | null; restingHr: number | null; sleepS: number | null }
  /** How many of the last seven nights had sleep, HRV or resting heart rate for the baselines (they need three). */
  baselineDays: number
  /**
   * Still getting to know the rider's normal (fewer than three nights before today): HRV and resting heart rate have
   * nothing to be read against yet, so "ready" means only that nothing else pulled it down.
   */
  learning: boolean
}

/** Days of baseline before today that count: the week before. */
export const BASELINE_DAYS = 7
/** A baseline needs at least this many of those days. */
const MIN_BASELINE = 3
const SHORT_SLEEP_S = 6 * 3600
const POOR_SCORE = 60
/** Skin temperature this far above the rider's usual overnight often comes before a cold or worse. */
const WARM_SKIN_C = 0.5
/** WHOOP's recovery score under this is red. */
const RED_RECOVERY = 34

const num = (v: number | null | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

function stats(values: readonly number[]): { mean: number; sd: number } | null {
  if (values.length < MIN_BASELINE) return null
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length)
  return { mean, sd }
}

/** "5 h 30": whole minutes first, so 5 h 59 min 40 s is "6 h 00", never "5 h 60". */
export const hm = (s: number) => {
  const m = Math.round(s / 60)
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

/**
 * Readiness for `today` ('YYYY-MM-DD') from the days Garmin sent (any order), or null when there's nothing from last
 * night to go on (no sleep, HRV or resting heart rate for today).
 */
export function readiness(days: readonly HealthDay[], today: string): Readiness | null {
  const t = days.find((d) => d.day === today)
  const sleepS = num(t?.sleepS)
  const sleepScore = num(t?.sleepScore)
  const hrv = num(t?.hrv)
  const restingHr = num(t?.restingHr)
  // 0 is a score WHOOP can give, unlike a night of 0 hours
  const recovery = typeof t?.recovery === 'number' && Number.isFinite(t.recovery) ? t.recovery : null
  if (!t || (sleepS === null && hrv === null && restingHr === null && recovery === null)) return null
  const before = days.filter((d) => d.day < today).sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, BASELINE_DAYS)
  const hrvBase = stats(before.map((d) => num(d.hrv)).filter((v): v is number => v !== null))
  const rhrBase = stats(before.map((d) => num(d.restingHr)).filter((v): v is number => v !== null))
  const sleepBase = stats(before.map((d) => num(d.sleepS)).filter((v): v is number => v !== null))

  const reasons: string[] = []
  let flags = 0
  let farDown = false
  const red = recovery !== null && recovery < RED_RECOVERY
  if (red) reasons.push(`WHOOP recovery ${Math.round(recovery)} %, in the red`)
  if (hrv !== null && hrvBase) {
    const drop = (hrvBase.mean - hrv) / hrvBase.mean
    if (hrv < hrvBase.mean - Math.max(hrvBase.sd, 1) && drop >= 0.05) {
      flags++
      reasons.push(`HRV ${Math.round(hrv)} ms, below your week’s ${Math.round(hrvBase.mean)}`)
      farDown = hrv < hrvBase.mean - 2 * Math.max(hrvBase.sd, 1) && drop >= 0.15
    }
  }
  if (restingHr !== null && rhrBase && restingHr >= rhrBase.mean + 5) {
    flags++
    reasons.push(`resting heart rate ${Math.round(restingHr)}, up from your usual ${Math.round(rhrBase.mean)}`)
  }
  if ((sleepS !== null && sleepS < SHORT_SLEEP_S) || (sleepScore !== null && sleepScore < POOR_SCORE)) {
    flags++
    reasons.push(sleepS !== null && sleepS < SHORT_SLEEP_S ? `only ${hm(sleepS)} of sleep` : `a poor night (sleep score ${Math.round(sleepScore!)})`)
  }
  const skin = typeof t.skinTempDev === 'number' && Number.isFinite(t.skinTempDev) ? t.skinTempDev : null
  if (skin !== null && skin >= WARM_SKIN_C) {
    flags++
    reasons.push(`skin temperature ${skin.toFixed(1)} °C above your usual, which can come before getting ill`)
  }
  const level: ReadinessLevel = flags >= 2 || farDown || red ? 'rest' : flags === 1 ? 'steady' : 'ready'
  const baselineDays = before.filter((d) => num(d.hrv) !== null || num(d.restingHr) !== null || num(d.sleepS) !== null).length
  const bbSleep = typeof t.bbSleep === 'number' && Number.isFinite(t.bbSleep) ? t.bbSleep : null
  return {
    level,
    reasons,
    today: { day: today, sleepS, sleepScore, hrv, restingHr, bodyBattery: num(t.bbCharged), bbWake: num(t.bbWake), bbSleep, ...(recovery !== null ? { recovery } : {}) },
    baseline: { hrv: hrvBase ? Math.round(hrvBase.mean) : null, restingHr: rhrBase ? Math.round(rhrBase.mean) : null, sleepS: sleepBase ? Math.round(sleepBase.mean) : null },
    baselineDays,
    learning: baselineDays < MIN_BASELINE,
  }
}

/**
 * The card's title and words while it's still learning the rider's normal: "Last night" in place of "Ready to train"
 * when nothing pulled it down (there's nothing yet to say HRV or resting heart rate are fine), and how many nights are
 * in. Null once the baselines can be read.
 */
export function learningWords(r: Readiness): { title: string | null; note: string } | null {
  if (!r.learning) return null
  const nights = r.baselineDays + 1
  const note = nights >= MIN_BASELINE ? `Getting to know your normal: ${MIN_BASELINE} of ${MIN_BASELINE} nights, so comparisons start tomorrow.` : `Getting to know your normal: ${nights} of ${MIN_BASELINE} nights.`
  return { title: r.level === 'ready' ? 'Last night' : null, note }
}

/** Body Battery for the card: the level on waking, else what the night charged, else what today charged so far. */
export function bodyBatteryWords(t: Readiness['today']): string | null {
  if (t.bbWake !== null) return `Body Battery ${Math.round(t.bbWake)} this morning`
  if (t.bbSleep !== null && t.bbSleep > 0) return `Body Battery +${Math.round(t.bbSleep)} overnight`
  if (t.bodyBattery !== null) return `Body Battery +${Math.round(t.bodyBattery)} charged today`
  return null
}

/** The card's headline for a level. */
export const READINESS_WORDS: Record<ReadinessLevel, { title: string; advice: string }> = {
  ready: { title: 'Ready to train', advice: 'Recovered: today’s plan stands.' },
  steady: { title: 'Take it steady', advice: 'Something’s down: keep hard efforts short, or swap them for steady riding.' },
  rest: { title: 'Easy day', advice: 'Recovery looks low: an easy spin or a day off will do more than intervals today.' },
}

/** Reads one row of `garmin_health` or `whoop_health` as the server wrote it ({ day, data }); anything malformed is null. */
export function readHealthDay(day: unknown, data: unknown): HealthDay | null {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day.slice(0, 10)) || !data || typeof data !== 'object') return null
  const o = data as Record<string, unknown>
  const n = (k: string) => (typeof o[k] === 'number' && Number.isFinite(o[k]) ? (o[k] as number) : null)
  const w = (k: string) => (typeof o[k] === 'string' && /^[a-z_]{1,30}$/.test(o[k] as string) ? (o[k] as string) : null)
  const clock = (k: string) => (typeof o[k] === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(o[k] as string) ? (o[k] as string) : null)
  return {
    day: day.slice(0, 10),
    sleepS: n('sleepS'),
    deepS: n('deepS'),
    remS: n('remS'),
    sleepScore: n('sleepScore'),
    hrv: n('hrv'),
    hrvHigh: n('hrvHigh'),
    restingHr: n('restingHr'),
    stressAvg: n('stressAvg'),
    bbCharged: n('bbCharged'),
    bbDrained: n('bbDrained'),
    vo2Max: n('vo2Max'),
    vo2MaxCycling: n('vo2MaxCycling'),
    lightS: n('lightS'),
    awakeS: n('awakeS'),
    steps: n('steps'),
    activeKcal: n('activeKcal'),
    weightKg: n('weightKg'),
    bodyFatPct: n('bodyFatPct'),
    bmi: n('bmi'),
    muscleKg: n('muscleKg'),
    boneKg: n('boneKg'),
    waterPct: n('waterPct'),
    bpSys: n('bpSys'),
    bpDia: n('bpDia'),
    bpPulse: n('bpPulse'),
    spo2Avg: n('spo2Avg'),
    spo2Min: n('spo2Min'),
    breathsAvg: n('breathsAvg'),
    skinTempDev: n('skinTempDev'),
    kcalIn: n('kcalIn'),
    carbsG: n('carbsG'),
    fatG: n('fatG'),
    proteinG: n('proteinG'),
    fluidMl: n('fluidMl'),
    bmrKcal: n('bmrKcal'),
    activeS: n('activeS'),
    moderateS: n('moderateS'),
    vigorousS: n('vigorousS'),
    floors: n('floors'),
    distanceM: n('distanceM'),
    minHr: n('minHr'),
    maxHr: n('maxHr'),
    stressMax: n('stressMax'),
    stressRestS: n('stressRestS'),
    stressLowS: n('stressLowS'),
    stressMedS: n('stressMedS'),
    stressHighS: n('stressHighS'),
    stressActivityS: n('stressActivityS'),
    stressWord: w('stressWord'),
    stepsGoal: n('stepsGoal'),
    intensityGoalS: n('intensityGoalS'),
    floorsGoal: n('floorsGoal'),
    bbWake: n('bbWake'),
    bbHigh: n('bbHigh'),
    bbLow: n('bbLow'),
    bbSleep: n('bbSleep'),
    napS: n('napS'),
    bedtime: clock('bedtime'),
    wakeTime: clock('wakeTime'),
    sleepSpo2Avg: n('sleepSpo2Avg'),
    sleepBreathsAvg: n('sleepBreathsAvg'),
    breathingVar: w('breathingVar'),
    fitnessAge: n('fitnessAge'),
    snapHr: n('snapHr'),
    snapHrv: n('snapHrv'),
    snapStress: n('snapStress'),
    snapSpo2: n('snapSpo2'),
    snapBreaths: n('snapBreaths'),
    recovery: n('recovery'),
    strain: n('strain'),
  }
}

/** The newest weigh-in among the days (newest day first), or null. */
export function latestWeight(days: readonly HealthDay[]): { day: string; weightKg: number; bodyFatPct: number | null } | null {
  const d = [...days].filter((x) => typeof x.weightKg === 'number' && x.weightKg > 20 && x.weightKg < 300).sort((a, b) => (a.day < b.day ? 1 : -1))[0]
  return d ? { day: d.day, weightKg: Math.round(d.weightKg! * 10) / 10, bodyFatPct: d.bodyFatPct ?? null } : null
}
