// A crew race's course taken home. The bike course goes into the rider's own
// route library through the GPX importer, so it rides like any route they
// imported (the trainer following its grades, the elevation, the journey map),
// and saving it again finds the one already there (routes are known by their
// geometry), never a second copy. The bike and run courses also come out as
// GPX files, for a watch, a head unit or another app. The run stays out of the
// library: routes are ridden on the trainer, and a run course ridden there
// practises nothing. A race course is a public route the race publishes, so
// keeping a copy is fine; a rider's own rides never go up.
import type { CrewRace } from '@cloud/crew-race'
import { courseFileName, courseGpx, courseTitle, type CourseLeg, type SharedCourse } from '@core/crew-race/course'
import { bridge } from '../platform/bridge'
import { importRouteFile, type ImportResult } from '../routes/routes-repo'

/** The legs whose course downloads as a GPX file (a swim course is no use on a watch or the trainer). */
export type DownloadLeg = Exclude<CourseLeg, 'swim'>

const courseOf = (race: CrewRace, leg: CourseLeg): SharedCourse | null => (leg === 'bike' ? race.bikeCourse : leg === 'run' ? race.runCourse : race.swimCourse)

/** The leg's course as a GPX file: its title, file name and text. Null when the race has no course for it. */
export function raceCourseFile(race: CrewRace, leg: CourseLeg): { title: string; fileName: string; gpx: string } | null {
  const course = courseOf(race, leg)
  if (!course) return null
  const title = courseTitle(race.name, leg)
  return { title, fileName: courseFileName(title), gpx: courseGpx(course, title, leg) }
}

/**
 * Puts the race's bike course in the rider's routes, or finds it there already (`duplicate`). Either way it's marked
 * public (Ray's decision): the race publishes it, so it gets the real map under the default setting, where a rider's
 * own imported route stays offline.
 */
export async function saveRaceCourse(race: CrewRace): Promise<ImportResult> {
  const file = raceCourseFile(race, 'bike')
  if (!file) throw new Error('This race has no bike course yet.')
  return importRouteFile(file.fileName, file.gpx, { public: true })
}

/**
 * Saves the leg's course as a GPX file: where the rider chooses on the Mac, to
 * Downloads in the web app, to Files with the share sheet on the iPhone. The
 * path, or null when the rider cancelled.
 */
export async function downloadRaceCourse(race: CrewRace, leg: DownloadLeg): Promise<string | null> {
  const file = raceCourseFile(race, leg)
  if (!file) throw new Error(`This race has no ${leg} course yet.`)
  const res = await bridge().invoke('files.saveAs', { defaultName: file.fileName, bytes: new TextEncoder().encode(file.gpx), filters: [{ name: 'GPX', extensions: ['gpx'] }] })
  return res.path
}
