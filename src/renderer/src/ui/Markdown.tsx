import { Fragment, type ReactNode } from 'react'
import { bridge } from '../platform/bridge'
import { cn } from './cn'
import { CopyButton } from './CopyButton'

/**
 * A safe Markdown subset for AI output: headings, nested bullet and numbered
 * lists, tables, quotes, code blocks (with a copy button), rules, links to
 * https pages, **bold**, *italic*, ~~struck~~ and `code`. Everything is
 * rendered as React text nodes; no HTML from the model ever reaches the DOM.
 * `breaks` keeps a single line break as one, as a chat is written (elsewhere
 * a paragraph's lines run together, as Markdown has it).
 */
export function Markdown({ text, breaks = false, className }: { text: string; breaks?: boolean; className?: string }) {
  return <div className={cn('space-y-2 text-sm text-ink-dim', className)}>{blocks(text.replace(/\r/g, '').split('\n'), breaks)}</div>
}

const ITEM = /^(\s*)(?:([-*•+])|(\d+)[.)])\s+(.*)$/
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/
const FENCE = /^\s*(`{3,}|~{3,})\s*([\w-]*)\s*$/
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'))
/** The line under a table's head: "|---|:--:|". */
const isDivider = (line: string | undefined) => line !== undefined && line.includes('-') && line.includes('|') && cells(line).every((c) => /^:?-+:?$/.test(c))
const indent = (s: string) => s.replace(/\t/g, '    ').length

function blocks(lines: readonly string[], breaks: boolean): ReactNode[] {
  const out: ReactNode[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length > 0)
      out.push(
        <p key={out.length} className="leading-relaxed">
          {breaks ? para.map((l, i) => <Fragment key={i}>{i > 0 && <br />}{inline(l)}</Fragment>) : inline(para.join(' '))}
        </p>,
      )
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trimEnd()
    const fence = FENCE.exec(line)
    if (fence) {
      flush()
      const code: string[] = []
      // a reply still coming has no end to its block yet: what's there is shown
      while (++i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) code.push(lines[i]!)
      out.push(<Code key={out.length} code={code.join('\n')} />)
      continue
    }
    if (line.trim() === '') {
      flush()
      continue
    }
    const h = /^\s*(#{1,6})\s+(.*?)\s*#*$/.exec(line)
    if (h) {
      flush()
      out.push(
        <div key={out.length} role="heading" aria-level={Math.min(6, h[1]!.length + 2)} className={cn('pt-1 font-display font-semibold text-ink', h[1]!.length <= 2 && 'text-base')}>
          {inline(h[2]!)}
        </div>,
      )
      continue
    }
    if (RULE.test(line)) {
      flush()
      out.push(<hr key={out.length} className="border-line" />)
      continue
    }
    if (line.includes('|') && isDivider(lines[i + 1])) {
      flush()
      const head = cells(line)
      const align = cells(lines[i + 1]!).map((c) => (/^:-+:$/.test(c) ? 'text-center' : /-:$/.test(c) ? 'text-right' : 'text-left'))
      const rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim() !== '') rows.push(cells(lines[i++]!))
      i--
      out.push(<Table key={out.length} head={head} align={align} rows={rows} />)
      continue
    }
    if (/^\s*>/.test(line)) {
      flush()
      const quoted: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i]!)) quoted.push(lines[i++]!.replace(/^\s*>\s?/, ''))
      i--
      out.push(
        <blockquote key={out.length} className="space-y-2 border-l-2 border-line-strong pl-3">
          {blocks(quoted, breaks)}
        </blockquote>,
      )
      continue
    }
    if (ITEM.test(line)) {
      flush()
      const [list, next] = readList(lines, i, breaks)
      out.push(<Fragment key={out.length}>{list}</Fragment>)
      i = next - 1
      continue
    }
    para.push(line.trim())
  }
  flush()
  return out
}

/** The list that starts at `at`, with what's indented under each item, and the line after it. */
function readList(lines: readonly string[], at: number, breaks: boolean): [ReactNode, number] {
  const first = ITEM.exec(lines[at]!)!
  const level = indent(first[1]!)
  const ordered = first[3] !== undefined
  const items: { text: string; under: string[] }[] = []
  let i = at
  for (; i < lines.length; i++) {
    const line = lines[i]!
    if (line.trim() === '') {
      // a blank line ends the list unless it goes on after: numbered steps often have one between them
      let k = i + 1
      while (k < lines.length && lines[k]!.trim() === '') k++
      const next = k < lines.length ? ITEM.exec(lines[k]!) : null
      const goesOn = next && indent(next[1]!) >= level && (indent(next[1]!) > level || (next[3] !== undefined) === ordered)
      if (!goesOn && !(k < lines.length && indent(/^\s*/.exec(lines[k]!)![0]) > level)) break
      items.at(-1)!.under.push('')
      continue
    }
    const m = ITEM.exec(line)
    const depth = m ? indent(m[1]!) : indent(/^\s*/.exec(line)![0])
    if (m && depth <= level) {
      if (depth < level || (m[3] !== undefined) !== ordered) break
      items.push({ text: m[4]!, under: [] })
    } else if (depth > level) items.at(-1)!.under.push(line)
    else break
  }
  const body = items.map((it, k) => (
    <li key={k}>
      {inline(it.text)}
      {it.under.some((u) => u.trim()) && <div className="mt-1 space-y-1">{blocks(dedent(it.under), breaks)}</div>}
    </li>
  ))
  const start = ordered ? Number(first[3]) : undefined
  return [ordered ? <ol start={start} className="list-decimal space-y-1 pl-5 marker:text-ink-faint">{body}</ol> : <ul className="list-disc space-y-1 pl-5 marker:text-ink-faint">{body}</ul>, i]
}

function dedent(lines: readonly string[]): string[] {
  const by = Math.min(...lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length))
  return lines.map((l) => l.slice(by))
}

function Table({ head, align, rows }: { head: string[]; align: string[]; rows: string[][] }) {
  return (
    <div className="max-w-full overflow-x-auto rounded-xl border border-line">
      <table className="w-full border-collapse text-sm tabular">
        <thead className="bg-panel-2 text-ink">
          <tr>
            {head.map((c, i) => (
              <th key={i} className={cn('whitespace-nowrap px-3 py-2 font-semibold', align[i])}>
                {inline(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) => (
            <tr key={k} className="border-t border-line">
              {head.map((_, i) => (
                <td key={i} className={cn('px-3 py-2 align-top', align[i])}>
                  {inline(r[i] ?? '')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Code({ code }: { code: string }) {
  return (
    <div className="group/code relative rounded-xl border border-line bg-panel-2">
      <pre className="overflow-x-auto p-3 pr-11 font-mono text-xs leading-relaxed text-ink">{code}</pre>
      <CopyButton text={() => code} label="Copy this" className="absolute right-1 top-1" />
    </div>
  )
}

function inline(s: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*(?=\S)(?:[^*]|\*(?!\*))+?\*\*|`[^`]+`|~~[^~]+~~|\[[^\]]+\]\(https:\/\/[^\s)]+\)|(?<![\w*])\*(?=\S)[^*]+?(?<=\S)\*(?![\w*]))/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index))
    const tok = m[0]
    const key = out.length
    if (tok.startsWith('**')) out.push(<strong key={key} className="font-semibold text-ink">{inline(tok.slice(2, -2))}</strong>)
    else if (tok.startsWith('`')) out.push(<code key={key} className="rounded bg-panel-3 px-1 text-xs">{tok.slice(1, -1)}</code>)
    else if (tok.startsWith('~~')) out.push(<s key={key}>{tok.slice(2, -2)}</s>)
    else if (tok.startsWith('[')) {
      const [, words, url] = /^\[([^\]]+)\]\((.+)\)$/.exec(tok)!
      // opened in the browser by the app, never navigated to here; the address shows on hover
      out.push(
        <button key={key} type="button" title={url} onClick={() => void bridge().invoke('files.openUrl', { url: url! })} className="text-accent underline underline-offset-2">
          {words}
        </button>,
      )
    } else out.push(<em key={key}>{tok.slice(1, -1)}</em>)
    last = m.index + tok.length
  }
  if (last < s.length) out.push(s.slice(last))
  return out
}
