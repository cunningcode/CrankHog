import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button } from './Button'

/** Copies text, and says so for a moment. `text` is read when it's pressed, so a reply still coming copies as it is. */
export function CopyButton({ text, label, className }: { text: () => string; label: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async () => {
    const ok = await Promise.resolve()
      .then(() => navigator.clipboard.writeText(text()))
      .then(() => true)
      .catch(() => false)
    setState(ok ? 'copied' : 'failed')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), 2000)
  }
  const said = state === 'copied' ? 'Copied' : state === 'failed' ? 'Couldn’t copy' : label
  return (
    <Button size="iconSm" variant="ghost" onClick={() => void copy()} aria-label={said} title={said} className={className} data-testid="copy">
      {state === 'copied' ? <Check className="size-3.5 text-good" /> : <Copy className="size-3.5" />}
    </Button>
  )
}
