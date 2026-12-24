import { describe, expect, it } from 'vitest'
import { onIos, stopFocusZoom } from './native'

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

describe('stopFocusZoom (iPhones)', () => {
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

describe('onIos', () => {
  const ios = (userAgent: string, maxTouchPoints = 0) => onIos({ userAgent, maxTouchPoints })

  it('knows an iPhone or iPad in the app and in any browser there', () => {
    expect(ios('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1', 5)).toBe(true)
    expect(ios('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1', 5)).toBe(true)
    expect(ios('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15', 5)).toBe(true)
  })

  it('leaves a Mac and an Android phone alone, where the cap would take pinch-zoom away', () => {
    expect(ios('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36')).toBe(false)
    expect(ios('Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36', 5)).toBe(false)
  })
})
