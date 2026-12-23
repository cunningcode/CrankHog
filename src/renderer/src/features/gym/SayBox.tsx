import { useRef, useState } from 'react'
import { Loader2, Mic, Square } from 'lucide-react'
import { Button } from '../../ui/Button'
import { cn } from '../../ui/cn'
import { canDictate, useDictation } from './dictation'

/**
 * Words, typed or said. `onSay` answers with what's wrong, or null once
 * they're in (and the box empties). The microphone shows where the browser
 * can listen; anywhere else the keyboard's own dictation types here.
 */
export function SayBox({ label, placeholder, action, onSay, max = 1000, testid }: { label: string; placeholder: string; action: string; onSay: (words: string) => Promise<string | null>; max?: number; testid: string }) {
  const [words, setWords] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // what was typed before the microphone went on stays in front of what's said
  const before = useRef('')
  const ear = useDictation((said) => setWords(`${before.current}${said}`.slice(0, max)))
  const say = async () => {
    const text = words.trim()
    if (!text || busy) return
    ear.stop()
    setBusy(true)
    setError(null)
    try {
      const wrong = await onSay(text)
      if (wrong) setError(wrong)
      else setWords('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const listen = () => {
    if (ear.listening) return ear.stop()
    before.current = words.trim() ? `${words.trim()} ` : ''
    ear.start()
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void say()
      }}
      data-testid={testid}
    >
      <div className="flex items-end gap-2">
        <textarea
          value={words}
          rows={2}
          onChange={(e) => setWords(e.target.value.slice(0, max))}
          onKeyDown={(e) => {
            // Enter sends, as a phone's keyboard says it will; Shift+Enter is a new line
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void say()
            }
          }}
          placeholder={ear.listening ? 'Listening…' : placeholder}
          aria-label={label}
          disabled={busy}
          enterKeyHint="send"
          className="no-drag min-h-16 w-full min-w-0 resize-none rounded-lg border border-line bg-panel-2 px-3 py-2 text-base text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none disabled:opacity-50 md:text-sm"
          data-testid={`${testid}-words`}
        />
        <div className="flex shrink-0 flex-col gap-2">
          {canDictate() && (
            <Button size="icon" variant={ear.listening ? 'danger' : 'secondary'} onClick={listen} disabled={busy} aria-pressed={ear.listening} aria-label={ear.listening ? 'Stop listening' : 'Say it'} title={ear.listening ? 'Stop listening' : 'Say it: your browser turns it into words'} className={cn(ear.listening && 'motion-safe:animate-pulse')} data-testid={`${testid}-mic`}>
              {ear.listening ? <Square className="size-4 fill-current" /> : <Mic className="size-4" />}
            </Button>
          )}
          <Button type="submit" variant="primary" disabled={busy || !words.trim()} data-testid={`${testid}-send`}>
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {action}
          </Button>
        </div>
      </div>
      {(error ?? ear.error) && (
        <p role="alert" className="mt-2 text-sm text-bad" data-testid={`${testid}-error`}>
          {error ?? ear.error}
        </p>
      )}
    </form>
  )
}
