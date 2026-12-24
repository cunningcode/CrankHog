// Rewrites the app's labels in place while the mode is on, and puts every one back on the way out. Only a text node
// that is a whole label in the dictionary changes (`@core/rot/lexicon`), so numbers, names, rides and messages never
// do; what's typed is never touched (inputs hold their text in `value`, not text nodes).
import { rotLabel, rotPlaceholder } from '@core/rot/lexicon'

const SKIP = 'textarea, script, style, code, pre, [contenteditable], [data-rot-skip], #rot-host'

const texts = new Map<Text, { from: string; to: string }>()
const holders = new Map<HTMLInputElement | HTMLTextAreaElement, { from: string; to: string }>()
let observer: MutationObserver | null = null
let sweep: ReturnType<typeof setInterval> | null = null
let title: string | null = null

function skipped(el: Element | null): boolean {
  return !el || el.closest(SKIP) !== null
}

/** Part of a longer word or line the page wrote in pieces: the "ride" of "2 rides", with its "s" in the next node. */
function partial(n: Text): boolean {
  const next = n.nextSibling
  return next instanceof Text && /^\p{L}/u.test(next.nodeValue ?? '') && !/\s$/.test(n.nodeValue ?? '')
}

function text(n: Text): void {
  const v = n.nodeValue ?? ''
  const seen = texts.get(n)
  if (seen && v === seen.to) return
  const r = rotLabel(v)
  if (r === null || partial(n) || skipped(n.parentElement)) {
    if (seen) texts.delete(n)
    return
  }
  texts.set(n, { from: v, to: r })
  n.nodeValue = r
}

function placeholder(el: HTMLInputElement | HTMLTextAreaElement): void {
  const v = el.getAttribute('placeholder') ?? ''
  const seen = holders.get(el)
  if (seen && v === seen.to) return
  const r = rotPlaceholder(v)
  if (r === null || el.type === 'password' || el.closest('[data-rot-skip], #rot-host')) return
  holders.set(el, { from: v, to: r })
  el.setAttribute('placeholder', r)
}

function walk(root: Node): void {
  if (root instanceof Text) return text(root)
  if (!(root instanceof Element) || root.closest('#rot-host')) return
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) text(n as Text)
  if (root instanceof HTMLInputElement || root instanceof HTMLTextAreaElement) placeholder(root)
  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[placeholder], textarea[placeholder]').forEach(placeholder)
}

export function startRelabel(): void {
  if (observer) return
  walk(document.body)
  title = document.title
  document.title = 'CrankHog 💀 (mogged)'
  observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData' && r.target instanceof Text) text(r.target)
      else if (r.type === 'attributes' && (r.target instanceof HTMLInputElement || r.target instanceof HTMLTextAreaElement)) placeholder(r.target)
      else r.addedNodes.forEach(walk)
    }
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder'] })
  // forget nodes the page has thrown away, so a long session doesn't hold on to them
  sweep = setInterval(() => {
    for (const n of texts.keys()) if (!n.isConnected) texts.delete(n)
    for (const n of holders.keys()) if (!n.isConnected) holders.delete(n)
  }, 30_000)
}

export function stopRelabel(): void {
  observer?.disconnect()
  observer = null
  if (sweep) clearInterval(sweep)
  sweep = null
  for (const [n, { from, to }] of texts) if (n.isConnected && n.nodeValue === to) n.nodeValue = from
  for (const [el, { from, to }] of holders) if (el.isConnected && el.getAttribute('placeholder') === to) el.setAttribute('placeholder', from)
  texts.clear()
  holders.clear()
  if (title !== null) document.title = title
  title = null
}
