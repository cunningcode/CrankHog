// Speaking instead of typing, where the browser itself can turn speech into
// words: Chrome, Edge and Safari on the web. Not in the iPhone app (its web
// view offers the API but never answers) or the Mac app (Electron has no
// speech service), where the keyboard's own dictation does the same job.
// The audio goes to the browser's maker, as with any dictation there; CrankHog
// only ever has the words.
import { useCallback, useEffect, useRef, useState } from 'react'
import { isNative } from '../../platform/native'

interface Result {
  isFinal: boolean
  0: { transcript: string }
}
interface Recognizer {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<Result> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

function recognizer(): (new () => Recognizer) | null {
  if (typeof window === 'undefined' || !__CRANKHOG_WEB__ || isNative()) return null
  const w = window as unknown as { SpeechRecognition?: new () => Recognizer; webkitSpeechRecognition?: new () => Recognizer }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export const canDictate = (): boolean => recognizer() !== null

const WHY: Record<string, string> = {
  'not-allowed': 'Your browser isn’t letting CrankHog hear the microphone. Allow it in the address bar, or use your keyboard’s microphone key.',
  'service-not-allowed': 'This browser can’t turn speech into words here. Use your keyboard’s microphone key instead.',
  'audio-capture': 'No microphone was found.',
  network: 'Your browser needs to be online to hear you.',
  'no-speech': 'Nothing was heard. Try again, a little closer.',
}

/** Listens until stopped, handing over all the words so far each time they grow. */
export function useDictation(onWords: (words: string) => void): { listening: boolean; error: string | null; start: () => void; stop: () => void } {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const now = useRef<Recognizer | null>(null)
  const latest = useRef(onWords)
  useEffect(() => {
    latest.current = onWords
  })
  useEffect(() => () => now.current?.abort(), [])

  const stop = useCallback(() => now.current?.stop(), [])
  const start = useCallback(() => {
    const R = recognizer()
    if (!R || now.current) return
    const r = new R()
    r.lang = navigator.language || 'en-US'
    r.continuous = true
    r.interimResults = true
    r.onresult = (e) => latest.current(Array.from(e.results, (x) => x[0].transcript.trim()).filter(Boolean).join(' '))
    r.onerror = (e) => {
      if (e.error !== 'aborted') setError(WHY[e.error] ?? 'The browser couldn’t hear that. Type it instead.')
    }
    r.onend = () => {
      now.current = null
      setListening(false)
    }
    now.current = r
    setError(null)
    setListening(true)
    try {
      r.start()
    } catch {
      now.current = null
      setListening(false)
      setError('The browser couldn’t start listening. Type it instead.')
    }
  }, [])
  return { listening, error, start, stop }
}
