import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { TrainingPlan } from '@core/workout/plan'
import { BLOCK_NAME_MAX, MAX_BLOCKS, type PlanBlock } from '@core/workout/plan-blocks'
import { dateKeyToMs } from '@core/workout/schedule'
import { setPlanBlocks } from '../../plan/plans-repo'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Input, Select } from '../../ui/form'
import type { PlanOverviewData } from './use-plan-overview'

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

/** The plan's blocks, to name and to say which week each starts. Each runs until the next one, so there's no end to set. */
export function BlocksDialog({ overview: o, plan, onClose }: { overview: PlanOverviewData; plan: TrainingPlan; onClose: () => void }) {
  const [rows, setRows] = useState<(PlanBlock & { id: number })[]>(() => o.groups.map((g, i) => ({ id: i, name: g.name, start: g.start })))
  const [error, setError] = useState<string | null>(null)
  const taken = new Set(rows.map((r) => r.start))
  const free = o.weeks.findLast((w) => !taken.has(w.start))
  const change = (id: number, patch: Partial<PlanBlock>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const save = async (blocks: PlanBlock[] | null) => {
    try {
      await setPlanBlocks(plan.id, blocks)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const submit = () => {
    if (rows.some((r) => !r.name.trim())) return setError('Give every block a name.')
    if (taken.size < rows.length) return setError('Two blocks start in the same week.')
    void save(rows.map(({ name, start }) => ({ name, start })))
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Training blocks" description={`${plan.name}. Each block runs until the next one starts.`}>
      <div className="space-y-4">
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-2" data-testid="block-row">
              <Input value={r.name} maxLength={BLOCK_NAME_MAX} onChange={(e) => change(r.id, { name: e.target.value })} aria-label="Block name" className="min-w-0 flex-1" />
              <Select value={r.start} onChange={(e) => change(r.id, { start: e.target.value })} aria-label={`${r.name || 'Block'} starts`}>
                {o.weeks.map((w, i) => (
                  <option key={w.start} value={w.start}>
                    Week {i + 1}, {DAY.format(dateKeyToMs(w.start))}
                  </option>
                ))}
              </Select>
              <Button size="iconSm" variant="ghost" onClick={() => setRows(rows.filter((x) => x.id !== r.id))} disabled={rows.length === 1} aria-label={`Remove ${r.name || 'this block'}`}>
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
        <Button size="sm" variant="ghost" disabled={!free || rows.length >= MAX_BLOCKS} onClick={() => free && setRows([...rows, { id: Math.max(-1, ...rows.map((r) => r.id)) + 1, name: '', start: free.start }])}>
          <Plus className="size-3.5" /> Add a block
        </Button>
        {error && (
          <p className="text-sm text-bad" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {!o.derived && (
            <Button variant="ghost" className="mr-auto" onClick={() => void save(null)}>
              Work them out for me
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit}>
            Save blocks
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
