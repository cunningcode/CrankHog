import { useState } from 'react'
import { undoChange, useClaudeChanges } from '../../mcp/changes'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/form'

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** What Claude changed, from wherever it did, each with Undo. Nothing until it has changed something. */
export function ClaudeChanges() {
  const changes = useClaudeChanges()
  const [msg, setMsg] = useState<string | null>(null)
  if (changes.length === 0) return null

  const undo = async (id: string) => {
    setMsg(null)
    try {
      await undoChange(id)
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <Field label="Changes from Claude" hint="Newest first. Undo takes a change back off your calendar and library.">
      <ul className="space-y-2 pt-1" data-testid="claude-changes">
        {changes.slice(0, 10).map((c) => (
          <li key={c.id} className="flex items-start justify-between gap-3 text-sm">
            <div className="min-w-0">
              <div className={c.undone ? 'text-ink-faint line-through' : ''}>{c.summary}</div>
              <div className="text-xs text-ink-faint">{when(c.at)}</div>
            </div>
            {c.undone ? (
              <span className="shrink-0 pt-0.5 text-xs text-ink-faint">Undone</span>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => void undo(c.id)}>
                Undo
              </Button>
            )}
          </li>
        ))}
      </ul>
      {msg && <p className="pt-2 text-sm text-ink-dim">{msg}</p>}
    </Field>
  )
}
