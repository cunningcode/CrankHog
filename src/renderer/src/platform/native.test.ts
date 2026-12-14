import { describe, expect, it } from 'vitest'
import { stopFocusZoom } from './native'

const page = (content: string | null): Document => {
  const doc = document.implementation.createHTMLDocument('t')
  if (content !== null) {
    const meta = doc.createElement('meta')
    meta.setAttribute('name', 'viewport')
    meta.setAttribute('content', content)
    doc.head.append(meta)
  }
  return doc
}

const viewport = (doc: Document) => doc.querySelector('meta[name="viewport"]')?.getAttribute('content')

describe('stopFocusZoom (the iPhone app)', () => {
  it('caps the scale so iOS stops zooming in on a focused text box', () => {
    const doc = page('width=device-width, initial-scale=1.0, viewport-fit=cover')
    stopFocusZoom(doc)
    expect(viewport(doc)).toBe('width=device-width, initial-scale=1.0, viewport-fit=cover, maximum-scale=1')
  })

  it('adds it once, and leaves a scale already set alone', () => {
    const doc = page('width=device-width, initial-scale=1.0')
    stopFocusZoom(doc)
    stopFocusZoom(doc)
    expect(viewport(doc)).toBe('width=device-width, initial-scale=1.0, maximum-scale=1')
    const set = page('width=device-width, maximum-scale=2')
    stopFocusZoom(set)
    expect(viewport(set)).toBe('width=device-width, maximum-scale=2')
  })

  it('does nothing without a viewport tag', () => {
    const doc = page(null)
    expect(() => stopFocusZoom(doc)).not.toThrow()
    expect(viewport(doc)).toBeUndefined()
  })
})
