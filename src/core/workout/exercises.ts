// The exercises a strength, cardio, yoga or pilates session can name, each with
// the exercise Garmin Connect knows it by (its Training API's exerciseCategory
// and exerciseName), so a watch shows the exercise, counts its reps and logs
// its weight. A step's words name its exercise (core/multisport/parse.ts keeps
// them as the step's note): the builder offers these labels, `matchExercise`
// finds one at the start of a step's words, and anything else is just words.
//
// Garmin has two lists: one for strength and cardio (and HIIT), `gym`, and one
// for yoga and pilates, `mat`. A session's exercises come from its sport's list.
// Labels are CrankHog's own and stay as written once shipped (a session file
// names an exercise by its label), so add new ones rather than renaming.

/** What kind of session another sport is: Garmin's sport for it, and the exercises it offers. */
export type SessionKind = 'strength' | 'cardio' | 'yoga' | 'pilates'

export const SESSION_KINDS: readonly SessionKind[] = ['strength', 'cardio', 'yoga', 'pilates']

/** Whether a value is a kind this build knows (a kind synced from a newer build may not be). */
export const isSessionKind = (v: unknown): v is SessionKind => typeof v === 'string' && (SESSION_KINDS as readonly string[]).includes(v)

/** Which of Garmin's exercise lists a kind of session takes its exercises from. */
export type ExerciseFamily = 'gym' | 'mat'

export const KIND_FAMILY: Record<SessionKind, ExerciseFamily> = { strength: 'gym', cardio: 'gym', yoga: 'mat', pilates: 'mat' }

export interface Exercise {
  /** What the rider sees and writes: "Back squat". */
  label: string
  family: ExerciseFamily
  /** Where the builder lists it. */
  group: ExerciseGroup
  /** Garmin's exercise category and name. */
  category: string
  name: string
  /** Other ways a step may name it: "RDL". */
  aliases?: readonly string[]
}

export type ExerciseGroup = 'Legs' | 'Push' | 'Pull' | 'Core' | 'Full body' | 'Cardio' | 'Stretch' | 'Poses' | 'Pilates'

const gym = (group: ExerciseGroup, label: string, category: string, name: string, aliases?: readonly string[]): Exercise => ({ label, family: 'gym', group, category, name, ...(aliases ? { aliases } : {}) })
const mat = (group: ExerciseGroup, label: string, category: string, name: string, aliases?: readonly string[]): Exercise => ({ label, family: 'mat', group, category, name, ...(aliases ? { aliases } : {}) })

export const EXERCISES: readonly Exercise[] = [
  // legs
  gym('Legs', 'Squat', 'SQUAT', 'SQUAT', ['Bodyweight squat']),
  gym('Legs', 'Air squat', 'SQUAT', 'AIR_SQUAT'),
  gym('Legs', 'Back squat', 'SQUAT', 'BARBELL_BACK_SQUAT', ['Barbell squat', 'Barbell back squat']),
  gym('Legs', 'Front squat', 'SQUAT', 'BARBELL_FRONT_SQUAT', ['Barbell front squat']),
  gym('Legs', 'Goblet squat', 'SQUAT', 'GOBLET_SQUAT'),
  gym('Legs', 'Dumbbell squat', 'SQUAT', 'DUMBBELL_SQUAT'),
  gym('Legs', 'Split squat', 'SQUAT', 'DUMBBELL_SPLIT_SQUAT', ['Dumbbell split squat']),
  gym('Legs', 'Bulgarian split squat', 'LUNGE', 'DUMBBELL_BULGARIAN_SPLIT_SQUAT'),
  gym('Legs', 'Pistol squat', 'SQUAT', 'PISTOL_SQUAT'),
  gym('Legs', 'Wall sit', 'SQUAT', 'BODY_WEIGHT_WALL_SQUAT', ['Wall squat']),
  gym('Legs', 'Leg press', 'SQUAT', 'LEG_PRESS'),
  gym('Legs', 'Step-up', 'SQUAT', 'STEP_UP', ['Box step-up']),
  gym('Legs', 'Lunge', 'LUNGE', 'LUNGE', ['Lunges']),
  gym('Legs', 'Walking lunge', 'LUNGE', 'WALKING_LUNGE', ['Walking lunges']),
  gym('Legs', 'Dumbbell lunge', 'LUNGE', 'DUMBBELL_LUNGE'),
  gym('Legs', 'Reverse lunge', 'LUNGE', 'DUMBBELL_REVERSE_LUNGE', ['Dumbbell reverse lunge']),
  gym('Legs', 'Deadlift', 'DEADLIFT', 'BARBELL_DEADLIFT', ['Barbell deadlift']),
  gym('Legs', 'Romanian deadlift', 'DEADLIFT', 'ROMANIAN_DEADLIFT', ['RDL']),
  gym('Legs', 'Single-leg Romanian deadlift', 'DEADLIFT', 'SINGLE_LEG_ROMANIAN_DEADLIFT_WITH_DUMBBELL', ['Single-leg RDL', 'Single leg deadlift']),
  gym('Legs', 'Sumo deadlift', 'DEADLIFT', 'SUMO_DEADLIFT'),
  gym('Legs', 'Trap bar deadlift', 'DEADLIFT', 'TRAP_BAR_DEADLIFT', ['Hex bar deadlift']),
  gym('Legs', 'Dumbbell deadlift', 'DEADLIFT', 'DUMBBELL_DEADLIFT'),
  gym('Legs', 'Kettlebell deadlift', 'DEADLIFT', 'KETTLEBELL_DEADLIFT'),
  gym('Legs', 'Good morning', 'LEG_CURL', 'GOOD_MORNING'),
  gym('Legs', 'Leg curl', 'LEG_CURL', 'LEG_CURL', ['Hamstring curl']),
  gym('Legs', 'Hip thrust', 'HIP_RAISE', 'BARBELL_HIP_THRUST_WITH_BENCH', ['Barbell hip thrust']),
  gym('Legs', 'Glute bridge', 'HIP_RAISE', 'HIP_RAISE', ['Hip raise', 'Bridge']),
  gym('Legs', 'Calf raise', 'CALF_RAISE', 'STANDING_CALF_RAISE', ['Standing calf raise', 'Calf raises']),
  gym('Legs', 'Seated calf raise', 'CALF_RAISE', 'SEATED_CALF_RAISE'),
  gym('Legs', 'Single-leg calf raise', 'CALF_RAISE', 'SINGLE_LEG_STANDING_CALF_RAISE'),
  // push
  gym('Push', 'Bench press', 'BENCH_PRESS', 'BARBELL_BENCH_PRESS', ['Barbell bench press']),
  gym('Push', 'Dumbbell bench press', 'BENCH_PRESS', 'DUMBBELL_BENCH_PRESS', ['Dumbbell press']),
  gym('Push', 'Incline dumbbell press', 'BENCH_PRESS', 'INCLINE_DUMBBELL_BENCH_PRESS', ['Incline dumbbell bench press']),
  gym('Push', 'Push-up', 'PUSH_UP', 'PUSH_UP', ['Pushup', 'Push-ups']),
  gym('Push', 'Kneeling push-up', 'PUSH_UP', 'KNEELING_PUSH_UP'),
  gym('Push', 'Incline push-up', 'PUSH_UP', 'INCLINE_PUSH_UP'),
  gym('Push', 'Diamond push-up', 'PUSH_UP', 'DIAMOND_PUSH_UP'),
  gym('Push', 'Overhead press', 'SHOULDER_PRESS', 'OVERHEAD_BARBELL_PRESS', ['Barbell overhead press', 'Shoulder press']),
  gym('Push', 'Military press', 'SHOULDER_PRESS', 'MILITARY_PRESS'),
  gym('Push', 'Dumbbell shoulder press', 'SHOULDER_PRESS', 'DUMBBELL_SHOULDER_PRESS'),
  gym('Push', 'Push press', 'SHOULDER_PRESS', 'BARBELL_PUSH_PRESS'),
  gym('Push', 'Arnold press', 'SHOULDER_PRESS', 'ARNOLD_PRESS'),
  gym('Push', 'Dip', 'TRICEPS_EXTENSION', 'BODY_WEIGHT_DIP', ['Dips']),
  gym('Push', 'Bench dip', 'TRICEPS_EXTENSION', 'BENCH_DIP'),
  gym('Push', 'Triceps pushdown', 'TRICEPS_EXTENSION', 'TRICEPS_PRESSDOWN', ['Triceps pressdown']),
  gym('Push', 'Overhead triceps extension', 'TRICEPS_EXTENSION', 'OVERHEAD_DUMBBELL_TRICEPS_EXTENSION'),
  gym('Push', 'Lateral raise', 'LATERAL_RAISE', 'DUMBBELL_LATERAL_RAISE', ['Side raise']),
  gym('Push', 'Front raise', 'LATERAL_RAISE', 'FRONT_RAISE'),
  gym('Push', 'Rear delt raise', 'LATERAL_RAISE', 'BENT_OVER_LATERAL_RAISE', ['Rear lateral raise']),
  gym('Push', 'Dumbbell flye', 'FLYE', 'DUMBBELL_FLYE', ['Chest fly']),
  gym('Push', 'Cable crossover', 'FLYE', 'CABLE_CROSSOVER'),
  // pull
  gym('Pull', 'Pull-up', 'PULL_UP', 'PULL_UP', ['Pullup', 'Pull-ups']),
  gym('Pull', 'Chin-up', 'PULL_UP', 'CHIN_UP'),
  gym('Pull', 'Assisted pull-up', 'PULL_UP', 'BAND_ASSISTED_PULL_UP', ['Band-assisted pull-up']),
  gym('Pull', 'Lat pulldown', 'PULL_UP', 'LAT_PULLDOWN', ['Pulldown']),
  gym('Pull', 'Barbell row', 'ROW', 'BARBELL_ROW', ['Bent-over row']),
  gym('Pull', 'Dumbbell row', 'ROW', 'DUMBBELL_ROW', ['One-arm row']),
  gym('Pull', 'Seated cable row', 'ROW', 'SEATED_CABLE_ROW', ['Cable row']),
  gym('Pull', 'Inverted row', 'ROW', 'INVERTED_ROW'),
  gym('Pull', 'Renegade row', 'ROW', 'RENEGADE_ROW'),
  gym('Pull', 'Face pull', 'ROW', 'FACE_PULL'),
  gym('Pull', 'Biceps curl', 'CURL', 'DUMBBELL_BICEPS_CURL', ['Curl', 'Dumbbell curl', 'Bicep curl']),
  gym('Pull', 'Barbell curl', 'CURL', 'BARBELL_BICEPS_CURL'),
  gym('Pull', 'Hammer curl', 'CURL', 'DUMBBELL_HAMMER_CURL'),
  gym('Pull', 'Shrug', 'SHRUG', 'DUMBBELL_SHRUG', ['Shrugs']),
  gym('Pull', 'Upright row', 'SHRUG', 'BARBELL_UPRIGHT_ROW'),
  // core
  gym('Core', 'Plank', 'PLANK', 'PLANK'),
  gym('Core', 'Side plank', 'PLANK', 'SIDE_PLANK'),
  gym('Core', 'Mountain climber', 'PLANK', 'MOUNTAIN_CLIMBER', ['Mountain climbers']),
  gym('Core', 'Bear crawl', 'PLANK', 'BEAR_CRAWL'),
  gym('Core', 'Crunch', 'CRUNCH', 'CRUNCH', ['Crunches']),
  gym('Core', 'Bicycle crunch', 'CRUNCH', 'BICYCLE_CRUNCH'),
  gym('Core', 'Reverse crunch', 'CRUNCH', 'REVERSE_CRUNCH'),
  gym('Core', 'Sit-up', 'SIT_UP', 'SIT_UP', ['Situp', 'Sit-ups']),
  gym('Core', 'V-up', 'SIT_UP', 'V_UP'),
  gym('Core', 'Russian twist', 'CORE', 'RUSSIAN_TWIST'),
  gym('Core', 'Dead bug', 'HIP_STABILITY', 'DEAD_BUG'),
  gym('Core', 'Hanging leg raise', 'LEG_RAISE', 'HANGING_LEG_RAISE'),
  gym('Core', 'Hanging knee raise', 'LEG_RAISE', 'HANGING_KNEE_RAISE'),
  gym('Core', 'Lying leg raise', 'LEG_RAISE', 'LYING_STRAIGHT_LEG_RAISE', ['Leg raise']),
  gym('Core', 'Superman', 'HYPEREXTENSION', 'SUPERMAN_FROM_FLOOR'),
  gym('Core', 'Back extension', 'HYPEREXTENSION', 'STATIC_BACK_EXTENSION'),
  gym('Core', 'Woodchop', 'CHOP', 'CABLE_WOODCHOP', ['Wood chop']),
  gym('Core', 'Turkish get-up', 'CORE', 'TURKISH_GET_UP'),
  // full body
  gym('Full body', 'Kettlebell swing', 'HIP_RAISE', 'KETTLEBELL_SWING', ['KB swing']),
  gym('Full body', 'Thruster', 'SQUAT', 'THRUSTERS', ['Thrusters']),
  gym('Full body', 'Wall ball', 'SQUAT', 'WALL_BALL', ['Wall balls']),
  gym('Full body', 'Power clean', 'OLYMPIC_LIFT', 'BARBELL_POWER_CLEAN'),
  gym('Full body', 'Clean and jerk', 'OLYMPIC_LIFT', 'CLEAN_AND_JERK'),
  gym('Full body', 'Snatch', 'OLYMPIC_LIFT', 'BARBELL_SNATCH'),
  gym('Full body', 'Dumbbell snatch', 'OLYMPIC_LIFT', 'DUMBBELL_SNATCH'),
  gym('Full body', "Farmer's carry", 'CARRY', 'FARMERS_CARRY', ["Farmer's walk"]),
  gym('Full body', 'Burpee', 'TOTAL_BODY', 'BURPEE', ['Burpees']),
  gym('Full body', 'Sled push', 'SLED', 'PUSH'),
  gym('Full body', 'Battle ropes', 'BATTLE_ROPE', 'ALTERNATING_WAVE', ['Battle rope']),
  // cardio
  gym('Cardio', 'Jumping jacks', 'CARDIO', 'JUMPING_JACKS', ['Jumping jack']),
  gym('Cardio', 'Jump rope', 'CARDIO', 'JUMP_ROPE', ['Skipping']),
  gym('Cardio', 'Double unders', 'CARDIO', 'DOUBLE_UNDER', ['Double under']),
  gym('Cardio', 'Box jump', 'PLYO', 'BOX_JUMP', ['Box jumps']),
  gym('Cardio', 'Jump squat', 'PLYO', 'JUMP_SQUAT', ['Squat jump']),
  gym('Cardio', 'Rowing machine', 'ROW', 'INDOOR_ROW', ['Row', 'Rower', 'Indoor row']),
  gym('Cardio', 'Air bike', 'INDOOR_BIKE', 'AIR_BIKE', ['Assault bike']),
  gym('Cardio', 'Stationary bike', 'INDOOR_BIKE', 'STATIONARY_BIKE'),
  gym('Cardio', 'Treadmill', 'RUN_INDOOR', 'TREADMILL'),
  gym('Cardio', 'Run', 'RUN', 'RUN'),
  gym('Cardio', 'Jog', 'RUN', 'JOG'),
  gym('Cardio', 'Walk', 'RUN', 'WALK'),
  gym('Cardio', 'Sprint', 'RUN', 'SPRINT'),
  gym('Cardio', 'Elliptical', 'ELLIPTICAL', 'ELLIPTICAL'),
  gym('Cardio', 'Stair stepper', 'STAIR_STEPPER', 'STAIR_STEPPER', ['Stair climber']),
  // warm-up and stretches
  gym('Stretch', 'Inchworm', 'CORE', 'INCHWORM'),
  gym('Stretch', 'Hamstring stretch', 'WARM_UP', 'STRETCH_HAMSTRING'),
  gym('Stretch', 'Quad stretch', 'WARM_UP', 'STRETCH_QUAD'),
  gym('Stretch', 'Hip flexor stretch', 'WARM_UP', 'STRETCH_HIP_FLEXOR_AND_QUAD'),
  gym('Stretch', 'Calf stretch', 'WARM_UP', 'STRETCH_CALF'),
  gym('Stretch', 'Pigeon stretch', 'WARM_UP', 'STRETCH_PIGEON_POSE'),
  gym('Stretch', 'Cat-cow stretch', 'WARM_UP', 'STRETCH_CAT_COW'),
  gym('Stretch', 'Shoulder stretch', 'WARM_UP', 'STRETCH_SHOULDER'),
  // yoga poses
  mat('Poses', 'Mountain', 'POSE', 'MOUNTAIN', ['Mountain pose']),
  mat('Poses', 'Downward dog', 'POSE', 'DOWNWARD_FACING_DOG', ['Downward-facing dog', 'Down dog']),
  mat('Poses', 'Upward dog', 'POSE', 'UP_DOG', ['Upward-facing dog', 'Up dog']),
  mat('Poses', 'Chaturanga', 'POSE', 'FOUR_LIMBED_STAFF', ['Four-limbed staff']),
  mat('Poses', "Child's pose", 'POSE', 'CHILDS', ['Child pose']),
  mat('Poses', 'Cat', 'POSE', 'CAT', ['Cat pose']),
  mat('Poses', 'Cow', 'POSE', 'COW', ['Cow pose']),
  mat('Poses', 'Cobra', 'HYPEREXTENSION', 'COBRA', ['Cobra pose']),
  mat('Poses', 'Baby cobra', 'POSE', 'BABY_COBRA'),
  mat('Poses', 'Sphinx', 'POSE', 'SPHINX'),
  mat('Poses', 'Plank pose', 'PLANK', 'PLANK', ['Plank']),
  mat('Poses', 'Side plank pose', 'PLANK', 'SIDE_PLANK', ['Side plank']),
  mat('Poses', 'Chair', 'POSE', 'CHAIR', ['Chair pose']),
  mat('Poses', 'Tree', 'POSE', 'TREE', ['Tree pose']),
  mat('Poses', 'Warrior I', 'POSE', 'WARRIOR_ONE', ['Warrior 1', 'Warrior one']),
  mat('Poses', 'Warrior II', 'POSE', 'WARRIOR_TWO', ['Warrior 2', 'Warrior two']),
  mat('Poses', 'Warrior III', 'POSE', 'WARRIOR_THREE', ['Warrior 3', 'Warrior three']),
  mat('Poses', 'Peaceful warrior', 'POSE', 'PEACEFUL_WARRIOR', ['Reverse warrior']),
  mat('Poses', 'Triangle', 'POSE', 'TRIANGLE', ['Triangle pose']),
  mat('Poses', 'Extended side angle', 'POSE', 'EXTENDED_SIDE_ANGLE'),
  mat('Poses', 'Half moon', 'POSE', 'HALF_MOON'),
  mat('Poses', 'Eagle', 'POSE', 'EAGLE', ['Eagle pose']),
  mat('Poses', 'Low lunge', 'POSE', 'LOW_LUNGE'),
  mat('Poses', 'High lunge', 'POSE', 'HIGH_LUNGE'),
  mat('Poses', 'Lizard', 'POSE', 'LIZARD'),
  mat('Poses', 'Pigeon', 'POSE', 'ONE_LEGGED_PIGEON', ['Pigeon pose']),
  mat('Poses', 'Standing forward bend', 'POSE', 'STANDING_FORWARD_BEND', ['Forward fold']),
  mat('Poses', 'Seated forward bend', 'POSE', 'SEATED_LONG_LEG_FORWARD_BEND'),
  mat('Poses', 'Bound angle', 'POSE', 'BOUND_ANGLE', ['Butterfly']),
  mat('Poses', 'Boat', 'POSE', 'BOAT', ['Boat pose']),
  mat('Poses', 'Bridge pose', 'POSE', 'BRIDGE', ['Bridge']),
  mat('Poses', 'Wheel', 'POSE', 'WHEEL'),
  mat('Poses', 'Locust', 'POSE', 'LOCUST'),
  mat('Poses', 'Bow', 'POSE', 'BOW', ['Bow pose']),
  mat('Poses', 'Fish', 'POSE', 'FISH'),
  mat('Poses', 'Plow', 'POSE', 'PLOW'),
  mat('Poses', 'Shoulder stand', 'POSE', 'SHOULDER_STAND'),
  mat('Poses', 'Dolphin', 'POSE', 'DOLPHIN'),
  mat('Poses', 'Thread the needle', 'POSE', 'THREAD_THE_NEEDLE'),
  mat('Poses', 'Supine spinal twist', 'POSE', 'SUPINE_SPINAL_TWIST', ['Supine twist']),
  mat('Poses', 'Easy seat', 'POSE', 'EASY_SEATED', ['Easy pose']),
  mat('Poses', 'Corpse', 'POSE', 'CORPSE', ['Savasana', 'Corpse pose']),
  // pilates moves
  mat('Pilates', 'The hundred', 'CORE', 'THE_HUNDRED', ['Hundred']),
  mat('Pilates', 'Roll-up', 'CORE', 'ROLL_UP'),
  mat('Pilates', 'Roll down', 'MOVE', 'ROLL_DOWN'),
  mat('Pilates', 'Single-leg circles', 'CORE', 'SINGLE_LEG_CIRCLES', ['Leg circles']),
  mat('Pilates', 'Rolling like a ball', 'CORE', 'ROLLING'),
  mat('Pilates', 'Single-leg stretch', 'CORE', 'SINGLE_LEG_STRETCH'),
  mat('Pilates', 'Double-leg stretch', 'CORE', 'DOUBLE_LEG_STRETCH'),
  mat('Pilates', 'Criss-cross', 'CORE', 'CRISS_CROSS'),
  mat('Pilates', 'Scissors', 'CORE', 'SCISSORS'),
  mat('Pilates', 'Bicycle', 'CORE', 'BICYCLE'),
  mat('Pilates', 'Spine stretch forward', 'MOVE', 'SPINE_STRETCH_FORWARD'),
  mat('Pilates', 'Saw', 'MOVE', 'SAW'),
  mat('Pilates', 'Swan', 'CORE', 'SWAN'),
  mat('Pilates', 'Swimming', 'CORE', 'SWIMMING'),
  mat('Pilates', 'Teaser', 'CORE', 'TEASER'),
  mat('Pilates', 'Corkscrew', 'CORE', 'CORKSCREW'),
  mat('Pilates', 'Roll-over', 'CORE', 'ROLL_OVER'),
  mat('Pilates', 'Neck pull', 'CORE', 'NECK_PULL'),
  mat('Pilates', 'Pelvic clocks', 'CORE', 'PELVIC_CLOCKS'),
  mat('Pilates', 'Tailbone curl', 'MOVE', 'TAILBONE_CURL'),
  mat('Pilates', 'Cat-cow', 'CORE', 'CAT_COW'),
  mat('Pilates', 'Mermaid', 'MOVE', 'MERMAID_STRETCH', ['Mermaid stretch']),
  mat('Pilates', 'Plank up-downs', 'MOVE', 'PLANK_UP_DOWNS'),
  mat('Pilates', 'Plank with leg lift', 'PLANK', 'PLANK_WITH_LEG_LIFT'),
  mat('Pilates', 'Side-lying leg lift', 'HIP_RAISE', 'LEG_LIFT', ['Leg lift']),
  mat('Pilates', 'Clams', 'HIP_RAISE', 'CLAMS', ['Clamshell']),
  mat('Pilates', 'Pilates push-up', 'PUSH_UP', 'PILATES_PUSHUP'),
  mat('Pilates', 'Arm circles', 'LATERAL_RAISE', 'ARM_CIRCLES'),
  mat('Pilates', 'Footwork', 'MOVE', 'FOOTWORK'),
  mat('Pilates', 'V-sit', 'MOVE', 'V_SIT'),
]

/** Words compared without case, hyphens, apostrophes or extra spaces: "push-up" is "Push up", "farmers carry" is "Farmer's carry". */
const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Every name of every exercise in a family, longest first, so "Single-leg Romanian deadlift" wins over "Romanian deadlift". */
const NAMES: Record<ExerciseFamily, { key: string; exercise: Exercise }[]> = { gym: [], mat: [] }
for (const e of EXERCISES) for (const n of [e.label, ...(e.aliases ?? [])]) NAMES[e.family].push({ key: fold(n), exercise: e })
for (const f of ['gym', 'mat'] as const) NAMES[f].sort((a, b) => b.key.length - a.key.length)

/** The exercises a kind of session offers, the kind's own groups first. */
export function exercisesFor(kind: SessionKind): Exercise[] {
  const family = KIND_FAMILY[kind]
  const first: readonly ExerciseGroup[] = kind === 'cardio' ? ['Cardio', 'Full body'] : kind === 'pilates' ? ['Pilates'] : kind === 'yoga' ? ['Poses'] : []
  const list = EXERCISES.filter((e) => e.family === family)
  return [...first.flatMap((g) => list.filter((e) => e.group === g)), ...list.filter((e) => !first.includes(e.group))]
}

/**
 * The exercise a step's words start with (its label or one of its other names, as a whole word), and the words left
 * after it: "Back squat slow down" is Back squat, "slow down". Null when they name none of the family's exercises.
 */
export function matchExercise(words: string | undefined, family: ExerciseFamily): { exercise: Exercise; rest: string } | null {
  if (!words?.trim()) return null
  const folded = fold(words)
  for (const { key, exercise } of NAMES[family]) {
    if (folded !== key && !folded.startsWith(`${key} `)) continue
    // what's left, in the words as written: after as many of them as the name took
    const parts = words.trim().split(/\s+/)
    for (let n = 1; n <= parts.length; n++) if (fold(parts.slice(0, n).join(' ')) === key) return { exercise, rest: parts.slice(n).join(' ') }
  }
  return null
}
