import { describe, expect, it } from 'vitest'
import { shownGrade } from './shown-grade'

const on = { gradePct: 6.3, terrain: 'real', scenery: false } as const

describe('shownGrade', () => {
  it("shows the journey's grade and road while the trainer isn't on a slope", () => {
    expect(shownGrade(on, null)).toEqual({ gradePct: 6.3, road: true })
  })

  it("shows the trainer's slope when it is on one, whatever the journey's road does", () => {
    expect(shownGrade(on, 3)).toEqual({ gradePct: 3, road: false })
    expect(shownGrade(on, -0.7)).toEqual({ gradePct: -0.7, road: false })
    expect(shownGrade({ ...on, scenery: true }, 0)).toEqual({ gradePct: 0, road: false })
  })

  it('shows no grade for scenery, and a flat one for flat terrain, without the road ahead', () => {
    expect(shownGrade({ ...on, scenery: true }, null)).toEqual({ gradePct: null, road: false })
    expect(shownGrade({ gradePct: 0, terrain: 'flat', scenery: false }, null)).toEqual({ gradePct: 0, road: false })
  })

  it("shows a route ride's own grade and road ahead, which is the road the trainer rides, slope or not", () => {
    const route = { ...on, routeRide: true }
    expect(shownGrade(route, 6.1)).toEqual({ gradePct: 6.3, road: true })
    // Level or ERG while the route plays: still that road under the wheels
    expect(shownGrade(route, null)).toEqual({ gradePct: 6.3, road: true })
  })

  it("in Road shows the road's grade and the road ahead, the grade the trainer is given", () => {
    expect(shownGrade({ ...on, trainerOnRoad: true }, 6.3)).toEqual({ gradePct: 6.3, road: true })
    // a tick behind the trainer for a moment is still the road
    expect(shownGrade({ ...on, trainerOnRoad: true }, 6.1)).toEqual({ gradePct: 6.3, road: true })
    expect(shownGrade({ gradePct: 0, terrain: 'flat', scenery: false, trainerOnRoad: true }, 0)).toEqual({ gradePct: 0, road: false })
    // never scenery's
    expect(shownGrade({ ...on, scenery: true, trainerOnRoad: true }, 0)).toEqual({ gradePct: 0, road: false })
  })
})
