'use client'

import { Fragment, useEffect, useId, useRef } from 'react'
import { look } from '@/components/library/look'
import { cellsOf, listedOf } from '@/lib/mediai/units'
import type { Cite, Section } from '@/types/mediai'
import { AGAIN, ASK, READ_FAILED } from './texts'

// 메뉴얼 원문 칸(specs/mediai AC-13005.2, design.md 7절). 글자로만 그린다.
// 500자로 잘려 이어진 같은 메뉴얼 · 같은 제목 꼭지는 한 글로 잇고, 근거 문장이 본문에 그대로 있는 자리만 칠한다

/** 원문 하나 = 이어진 같은 제목 꼭지들 */
export type Paper = { key: string; title: string; docName: string; parts: { id: string; body: string; quotes: string[] }[] }
/** before 아직 묻지 않음 · blank 기다리는 중 · failed 못 불러옴 */
export type PaperState = 'before' | 'blank' | 'failed' | Paper[]

/** 근거 차례대로. 목록에 없는 꼭지는 뺀다 */
export function papersOf(sections: readonly Section[], cites: readonly Cite[]): Paper[] {
  const papers = new Map<string, Paper>()
  for (const { id, quotes } of cites) {
    const at = sections.findIndex((s) => s.id === id)
    if (at < 0) continue
    const same = (i: number) => sections[i]?.docId === sections[at].docId && sections[i].title === sections[at].title
    let from = at
    while (same(from - 1)) from -= 1
    let to = at + 1
    while (same(to)) to += 1
    const key = sections[from].id
    const paper = papers.get(key) ?? {
      key,
      title: sections[at].title,
      docName: sections[at].docName,
      parts: sections.slice(from, to).map((s) => ({ id: s.id, body: s.body, quotes: [] })),
    }
    paper.parts[at - from].quotes.push(...quotes)
    papers.set(key, paper)
  }
  return [...papers.values()].map(onlyRow)
}

/** 근거가 표의 줄이면 같은 꼭지의 다른 표 줄은 뺀다(독감 값 옆에 폐렴 값이 보이지 않게) */
function onlyRow(paper: Paper): Paper {
  const rowsOf = (body: string) => body.split('\n').filter((line) => (cellsOf(line) ?? listedOf(line)) !== null)
  const cited = ({ body, quotes }: Paper['parts'][number]) => rowsOf(body).filter((row) => quotes.some((q) => q !== '' && (row.includes(q) || q.includes(row))))
  if (paper.parts.every((part) => cited(part).length === 0)) return paper
  const parts = paper.parts.flatMap((part) => {
    const rows = rowsOf(part.body)
    const keep = cited(part)
    if (rows.length > 0 && keep.length === 0 && part.quotes.length === 0) return []
    return [{ ...part, body: part.body.split('\n').filter((line) => !rows.includes(line) || keep.includes(line)).join('\n') }]
  })
  return { ...paper, parts }
}

/** 본문을 칠할 글과 아닌 글로 차례대로 나눈다. 겹치는 자리는 하나로 잇는다 */
function pieces(body: string, quotes: readonly string[]): { text: string; on: boolean }[] {
  const spans: [number, number][] = []
  for (const quote of quotes) {
    if (quote === '') continue
    for (let at = body.indexOf(quote); at >= 0; at = body.indexOf(quote, at + quote.length)) spans.push([at, at + quote.length])
  }
  spans.sort((a, b) => a[0] - b[0])
  const out: { text: string; on: boolean }[] = []
  let done = 0
  for (const [from, to] of spans) {
    if (to <= done) continue
    const start = Math.max(from, done)
    if (start > done || out.length === 0) out.push({ text: body.slice(done, start), on: false })
    out.push({ text: body.slice(start, to), on: true })
    done = to
  }
  out.push({ text: body.slice(done), on: false })
  return out
}

export function PaperPane({ state, onAgain }: { state: PaperState; onAgain(): void }) {
  const id = useId()
  const pane = useRef<HTMLElement>(null)
  const failed = useRef(false)

  // 새 원문이 오면 처음부터 보이고, 칠한 문장이 아래에 가려 있으면 보이는 데까지 내린다
  useEffect(() => {
    const box = pane.current
    if (!box) return
    box.scrollTop = 0
    const hidden = (box.querySelector('mark')?.getBoundingClientRect().bottom ?? 0) - box.getBoundingClientRect().bottom
    if (hidden > 0) box.scrollTop = hidden + 32
    // [다시 불러오기]가 사라지며 잃은 초점은 원문 칸으로
    if (failed.current && document.activeElement === document.body) box.focus()
    failed.current = state === 'failed'
  }, [state])

  return (
    <aside
      ref={pane}
      tabIndex={0}
      aria-labelledby={id}
      className="min-h-0 overflow-y-auto border-l border-line bg-canvas px-8 py-6 not-print:max-lg:border-t not-print:max-lg:border-l-0 not-print:max-lg:px-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      <h2 id={id} className="text-body font-semibold text-ink">
        메뉴얼 원문
      </h2>
      {state === 'before' && <p className="mt-5 text-muted">{ASK.paperBefore}</p>}
      {state === 'failed' && (
        <div className="mt-5 grid justify-items-start gap-3">
          <p className="text-negative">{READ_FAILED}</p>
          <button type="button" onClick={onAgain} className={look.buttonSmall}>
            {AGAIN}
          </button>
        </div>
      )}
      {Array.isArray(state) && state.length === 0 && <p className="mt-5 text-muted">{ASK.paperNone}</p>}
      {Array.isArray(state) &&
        state.map(({ key, title, docName, parts }) => (
          <div key={key} className="mt-5 not-first-of-type:mt-8">
            <h3 className="text-subtitle font-semibold wrap-anywhere text-ink">{title}</h3>
            <p className="mt-0.5 text-small wrap-anywhere text-muted">{docName}</p>
            <p data-body className="mt-3 text-st-15 leading-7 break-keep wrap-anywhere whitespace-pre-line text-ink-2">
              {parts.map((part, i) => (
                <Fragment key={part.id}>
                  {i > 0 && '\n'}
                  {pieces(part.body, part.quotes).map(({ text, on }, j) =>
                    on ? (
                      <mark key={j} className="bg-chart-1 py-0.5 text-ink">
                        {text}
                      </mark>
                    ) : (
                      text
                    ),
                  )}
                </Fragment>
              ))}
            </p>
          </div>
        ))}
    </aside>
  )
}
