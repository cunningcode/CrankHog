// A friend's coach on the Watch page (the tick's `coach`, core/community/watch.ts): which coach this build draws for
// them. A coach their app names and this build ships and shows, else a coach in no one's colours: one their app left
// unnamed (a custom or secret coach of theirs), one this build doesn't know, or a parody of a real person on the
// iPhone, which never shows one (coach/available.ts).
import { packById } from '@core/persona'
import { personaHidden } from '../../coach/available'

/** The coach drawn when the friend's can't be: no pack has this id, so no caricature and no avatar of anyone's. */
export const UNNAMED_COACH = 'coach'

export function drawnCoachId(id: string | null | undefined): string {
  return id && packById(id) && !personaHidden(id) ? id : UNNAMED_COACH
}
