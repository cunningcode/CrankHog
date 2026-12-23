import { useLayoutEffect, useState, type Ref, type RefObject } from 'react'
import { ArrowUp, Square } from 'lucide-react'
import { Button } from '../../ui/Button'

/** A phone's Enter key makes a new line and its thumb presses Send; a keyboard's Enter sends, with Shift for a new line. */
const touch = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/** Where the rider writes: it grows with what's in it, to about eight lines, then scrolls. */
export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  onEditLast,
  running,
  placeholder,
  ref,
}: {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  onStop: () => void
  /** ↑ in an empty box: the last message comes back to change. */
  onEditLast?: () => void
  running: boolean
  placeholder: string
  ref: RefObject<HTMLTextAreaElement | null>
}) {
  const [thumbs] = useState(touch)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value, ref])
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSend()
      }}
      className="flex items-end gap-2 rounded-3xl border border-line-strong bg-panel p-2 pl-4 shadow-lg transition-colors focus-within:border-accent"
    >
      <textarea
        ref={ref as Ref<HTMLTextAreaElement>}
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // a word still being put together (Japanese, say) takes its own Enter
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter' && !e.shiftKey && (!thumbs || e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            onSend()
          } else if (e.key === 'Escape' && running) onStop()
          else if (e.key === 'ArrowUp' && value === '' && onEditLast) {
            e.preventDefault()
            onEditLast()
          }
        }}
        placeholder={placeholder}
        aria-label="Message the coach"
        enterKeyHint={thumbs ? 'enter' : 'send'}
        className="no-drag max-h-48 min-w-0 flex-1 resize-none self-center bg-transparent py-1.5 text-base leading-6 text-ink placeholder:text-ink-faint focus:outline-none md:text-sm md:leading-6"
      />
      {running ? (
        <Button size="icon" onClick={onStop} aria-label="Stop" title="Stop (Esc)" className="shrink-0 rounded-full">
          <Square className="size-3.5 fill-current" />
        </Button>
      ) : (
        <Button type="submit" size="icon" variant="primary" disabled={!value.trim()} aria-label="Send" title={thumbs ? 'Send' : 'Send (Enter; Shift+Enter for a new line)'} className="shrink-0 rounded-full">
          <ArrowUp className="size-5" />
        </Button>
      )}
    </form>
  )
}
