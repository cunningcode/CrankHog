import { useEffect, useMemo, useState } from 'react'
import type uPlot from 'uplot'
import { intensityMinutes, type HealthDay } from '@core/health/readiness'
import { axis, line } from '../../charts/style'
import { SLOT } from '../../charts/slots'
import { UPlot } from '../../charts/UPlot'
import { garminHealthDays } from '../../health/garmin-health'
import { useSettings } from '../../stores/settings'
import { trendPoints } from './garmin-trends'
import { Card, CardBody, CardHeader } from '../../ui/Card'

// Fitness → Recovery and body: the last twelve weeks of what the rider's Garmin measures (Health API: sleep, HRV,
// resting heart rate, VO2 max, fitness age, weight, Body Battery, pulse ox, breathing, stress and time at rest, steps,
// intensity minutes), one small chart each, only the ones it has two days of. Credited to Garmin under the title, as
// Garmin's brand rules ask.

const WEEKS = 12

interface Metric {
  key: string
  label: string
  unit: string
  value: (d: HealthDay, kg: boolean) => number | null | undefined
}

const METRICS: Metric[] = [
  { key: 'hrv', label: 'Overnight HRV', unit: 'ms', value: (d) => d.hrv },
  { key: 'rhr', label: 'Resting heart rate', unit: 'bpm', value: (d) => d.restingHr },
  { key: 'sleep', label: 'Sleep', unit: 'h', value: (d) => (d.sleepS ? Math.round((d.sleepS / 3600) * 10) / 10 : null) },
  { key: 'score', label: 'Sleep score', unit: '', value: (d) => d.sleepScore },
  { key: 'vo2', label: 'VO2 max', unit: 'ml/kg/min', value: (d) => d.vo2MaxCycling ?? d.vo2Max },
  { key: 'fitage', label: 'Fitness age', unit: 'years', value: (d) => d.fitnessAge },
  { key: 'weight', label: 'Weight', unit: 'kg', value: (d, kg) => (d.weightKg ? (kg ? d.weightKg : Math.round(d.weightKg * 2.20462 * 10) / 10) : null) },
  { key: 'fat', label: 'Body fat', unit: '%', value: (d) => d.bodyFatPct },
  { key: 'bbwake', label: 'Body Battery on waking', unit: '', value: (d) => d.bbWake },
  { key: 'bb', label: 'Body Battery charged', unit: '', value: (d) => d.bbCharged },
  { key: 'stress', label: 'Average stress', unit: '', value: (d) => d.stressAvg },
  { key: 'rest', label: 'Time at rest', unit: 'h', value: (d) => (d.stressRestS ? Math.round((d.stressRestS / 3600) * 10) / 10 : null) },
  { key: 'spo2', label: 'Pulse ox', unit: '%', value: (d) => d.spo2Avg },
  { key: 'breaths', label: 'Breathing', unit: 'brpm', value: (d) => d.breathsAvg },
  { key: 'steps', label: 'Steps', unit: '', value: (d) => d.steps },
  { key: 'intensity', label: 'Intensity minutes', unit: 'min', value: intensityMinutes },
]

export function GarminTrendsCard() {
  const [days, setDays] = useState<HealthDay[] | null>(null)
  const kg = useSettings((s) => s.weightUnit) !== 'lb'
  useEffect(() => {
    let live = true
    void garminHealthDays(Date.now(), WEEKS * 7).then((d) => live && setDays(d))
    return () => {
      live = false
    }
  }, [])
  const shown = useMemo(() => {
    if (!days) return []
    return METRICS.map((m) => {
      const pts = trendPoints(days, (d) => m.value(d, kg))
      return { m, pts }
    }).filter((x) => x.pts.length >= 2)
  }, [days, kg])
  if (shown.length === 0) return null
  return (
    <Card>
      <CardHeader title="Recovery and body" subtitle="The last twelve weeks from your Garmin." />
      <CardBody>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="garmin-trends">
          {shown.map(({ m, pts }, i) => (
            <Trend key={m.key} label={m.label} unit={m.key === 'weight' && !kg ? 'lb' : m.unit} pts={pts} color={SLOT[i % SLOT.length]!} />
          ))}
        </div>
      </CardBody>
    </Card>
  )
}

function Trend({ label, unit, pts, color }: { label: string; unit: string; pts: readonly (readonly [number, number])[]; color: string }) {
  const data = useMemo<uPlot.AlignedData>(() => [pts.map((p) => p[0]), pts.map((p) => p[1])], [pts])
  const last = pts.at(-1)![1]
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-ink-dim">{label}</span>
        <span className="font-display tabular">
          {last}
          {unit ? ` ${unit}` : ''}
        </span>
      </div>
      <UPlot
        ariaLabel={`${label} over twelve weeks`}
        optsKey={`trend-${label}`}
        data={data}
        height={110}
        options={() => ({
          scales: { x: { time: true } },
          axes: [axis({ show: false }), axis({ size: 40 })],
          series: [{}, line(label, color, { points: { show: pts.length < 15, size: 4 } })],
          legend: { show: false },
          cursor: { show: false },
        })}
      />
    </div>
  )
}
