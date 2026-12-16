// The word filter for what riders write for each other in Community: comments,
// display names, and ride titles, workout names, notes and debriefs as shared.
// A comment with a listed word isn't posted; everywhere else the word is
// masked ("****"), when it goes up and again when it's shown, so text from an
// older app or straight from the API is masked too. The coaches' own lines
// never go through here: they're CrankHog's, not a rider's.
//
// The list is slurs, sexual terms, the strongest swearing, and "kill
// yourself". Words with an innocent everyday meaning on a ride (place names
// like Offa's Dyke, birds, "cockpit", "retarder" brakes) are left off;
// reports cover the rest. Matching ignores case and accents, reads common
// letter swaps (sh1t, @), stretched letters (fuuuck) and word endings
// (-s, -ed, -ing, -er, -y), and only whole words, so "Scunthorpe",
// "therapist" and "class" pass.
//
// The entries are ROT13 so the source doesn't spell them out. To read them:
//   node -e "console.log(require('fs').readFileSync('src/core/community/filter.ts','utf8').replace(/[a-z]/g,c=>String.fromCharCode((c.charCodeAt(0)-84)%26+97)))"
// A trailing * takes the word endings too; a space matches any gap.
const ENTRIES =
  'shpx* | zbgureshpx* | shpxjvg* | fuvg* | fuvgr | fuvgurnq* | ohyyfuvg* | phag* | ovgpu* | nffubyr* | nefrubyr* | onfgneq* | qvpxurnq* | ' +
  'pbpxfhpx* | chffl | chffvrf | gjng* | jnax* | fyhg* | juber* | cbea* | cbeab* | oybjwbo* | unaqwbo* | qvyqb* | wvmm* | phzfubg* | gvggvrf | ' +
  'encr* | encvat | encvfg* | avttre* | avttn* | fnaqavttre* | puvax* | fcvp | fcvpf | xvxr* | jrgonpx* | tbbx* | enturnq* | gbjryurnq* | ' +
  'cnxv | cnxvf | snttbg* | snt | sntf | genaal | genaavrf | ergneq | ergneqf | ergneqrq | ornare* | ' +
  'xlf | xvyy lbhefrys | xvyy hefrys | xvyy lbhe frys | arpx lbhefrys'

const rot13 = (s: string) => s.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97))

const ENDINGS = '(?:s|es|d|ed|er|ers|ing|in|y|ies|t(?:y|ies|ing|ed|er|ers))?'

function pattern(entry: string): string {
  const stem = entry.endsWith('*')
  const words = (stem ? entry.slice(0, -1) : entry).split(' ')
  // each letter may repeat (fuuuck); words in a phrase may have any gap between them
  const body = words.map((w) => [...w].map((c) => `${c}+`).join('')).join('[^a-z]+')
  return body + (stem ? ENDINGS : '')
}

const WORDS = new RegExp(
  `(?<![a-z])(?:${ENTRIES.split('|')
    .map((e) => pattern(rot13(e.trim())))
    .join('|')})(?![a-z])`,
  'g',
)

const SWAPS: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's' }

/**
 * One character per code point, lower case, without accents, swaps read as
 * the letters they stand for. Anything that isn't one plain character becomes
 * a space, so positions line up with the original's code points.
 */
function fold(points: readonly string[]): string {
  return points
    .map((ch) => {
      const lower = ch.toLowerCase()
      const swap = SWAPS[lower]
      if (swap) return swap
      const base = lower.normalize('NFKD').replace(/\p{M}/gu, '')
      return base.length === 1 ? base : ' '
    })
    .join('')
}

/** Where the listed words are, as [start, end) in code points. */
function spans(text: string): { points: string[]; found: [number, number][] } {
  const points = Array.from(text)
  const found: [number, number][] = []
  for (const m of fold(points).matchAll(WORDS)) found.push([m.index, m.index + m[0].length])
  return { points, found }
}

/** Whether the text has a word Community doesn't allow. */
export function hasBlockedWords(text: string): boolean {
  return spans(text).found.length > 0
}

/** The text with each listed word masked, letter by letter ("****"); spaces in a phrase stay. */
export function cleanText(text: string): string {
  const { points, found } = spans(text)
  if (found.length === 0) return text
  for (const [from, to] of found) {
    for (let i = from; i < to; i++) if (!/\s/u.test(points[i]!)) points[i] = '*'
  }
  return points.join('')
}

/** cleanText for an optional field: undefined and null pass through. */
export function cleanOptional<T extends string | null | undefined>(text: T): T {
  return (typeof text === 'string' ? cleanText(text) : text) as T
}
