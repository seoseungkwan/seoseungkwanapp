import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { BoardCtx, BoardItem, BoardPeriod, BoardTabId, CardModel, GroupPicks, ItemId, RxPick } from '@/types/statsBoard'
import { BoardCard } from '../BoardCard'
import type { BoardData } from '../collect'
import { rxName } from '../format'
import { cardModel } from '../models'
import { fillPeerHow } from '../models/summary'
import { skipTag } from '../doctorSkip'
import { BOARD_ITEMS, BOARD_TABS, itemById, itemsOf } from '../registry'
import { dayText, previewSections, rangeText } from '../report/templates'
import { startAnim, type AnimHandle } from './anim'
import type { ExportPayload } from './html'
import { compareName, filterName, summaryLines, type SummaryLine } from './summaryLines'

// 받은 HTML 화면(spec stats-board AC-10022.3 ~ AC-10022.7 · AC-10024.1, 시안 docs/mockups/stats-board/report.html).
// 머리(병원 · 틀 · 기간 · 비교 · 저장본 기준 · 만든 날) + 핵심 요약 4줄 → 거르기 줄(달 · 비교 · 원장님 · 처방 · 코드 찾기 · [거르기 풀기] · [다시 재생])
// → 보기 줄(관점 칩 · [보이는 카드 n / N ▾]) → 본문(탭 · 묶음 · 카드, 미리 보기와 같은 짝 줄) → 맨 아래 세 줄. 카드는 앱과 같은 BoardCard(report 모드).
// 카드 수는 항목 목록(BOARD_ITEMS · itemsOf)에서 센다. 숨긴 카드는 그리지 않아 인쇄에도 보이는 카드만 나간다. 네트워크 · 저장소를 쓰지 않는다.
// 받은 때 원장님 체크 칸에서 뺀 원장님(payload.skip, REQ-10044 AC-10044.7)은 ctx.skip으로 카드 · 핵심 요약을 그리고, 원장님 단추 줄에서 빼며,
// 머리 줄 끝에 꼬리표 '{뺀 이름들} 빼고 보기'(bv-tag)를 둔다. 빈 목록이면 ctx에 skip 칸을 넣지 않는다(지금 ctx 모양 그대로). 한 분 보기(ctx.doc)는 그대로.
// 받은 때 원장님 탭 묶음 고르기(payload.picks, REQ-10053 AC-10053.15)는 칸이 있으면 ctx.picks로 카드 · 핵심 요약을 그린다(없으면 칸 없음 — skip과 같은 방식).
// 받은 화면에서는 고르지 않는다(카드에 onPick을 넘기지 않아 묶음 고르기 단추가 없음)

export type ReportViewProps = { payload: ExportPayload }

type View = 'tpl' | 'all' | 'custom' | BoardTabId
type CodeChoice = { code: string; name: string }

const ALL_RX: RxPick = { kind: 'all' }
const NO_SKIP: readonly string[] = []
const NO_PICKS: GroupPicks = {}
const EMPTY_BODY = '보일 카드가 없어요 · 위 [카드 고르기]나 관점을 눌러 주세요'
const FOOT_HOW = "숫자 옆 ?를 누르면 어떻게 셌는지 보여요. 내원은 '건'(한 사람이 두 번 오면 2건), 환자·신환은 '명'(사람 수)이에요."
const FOOT_PRINT = '인쇄하거나 PDF로 저장하면 지금 보이는 카드만, 움직임 없이 담겨요.'

const monthLike = (period: BoardPeriod) => period.key === 'this' || period.key === 'last' || period.key.startsWith('m')
const quick = (period: BoardPeriod) => period.key.startsWith('q')
const monthName = (period: BoardPeriod) => `${Number(period.range.from.slice(0, 4))}년 ${Number(period.range.from.slice(5, 7))}월`

/** 달 고르기 이름: 최근 30일 (11/5–12/4) · 2026년 11월 · 아직 세는 중(AC-10037.5) · 올해 누적 (1/1–12/4) */
function periodLabel(period: BoardPeriod): string {
  if (period.span === 'day') return period.name // 이름이 곧 날짜다
  if (monthLike(period)) return `${monthName(period)}${period.partial ? ' · 아직 세는 중' : ''}`
  return `${period.name} (${rangeText(period.range)})`
}
/** 머리 기간 글 */
function periodHead(period: BoardPeriod): string {
  if (period.span === 'day') return period.name
  const name = monthLike(period) ? monthName(period) : period.name
  return `${name} · ${rangeText(period.range)}${period.partial ? ' (아직 세는 중)' : ''}`
}
/** 최근 → 달(새 달부터) → 올해 누적 → 직접 */
function orderPeriods(periods: readonly BoardData[]): BoardData[] {
  const rank = (period: BoardPeriod) => (quick(period) ? 0 : monthLike(period) ? 1 : period.key === 'ytd' ? 2 : 3)
  return periods
    .map((data, at) => ({ data, at }))
    .sort((a, b) => {
      const ra = rank(a.data.period)
      const rb = rank(b.data.period)
      if (ra !== rb) return ra - rb
      if (ra === 1 && a.data.period.range.from !== b.data.period.range.from) return a.data.period.range.from < b.data.period.range.from ? 1 : -1
      return a.at - b.at
    })
    .map(({ data }) => data)
}
/** 저장 때 'M/D HH:MM'(한국 시각) */
function stampOf(iso: string | null): string | null {
  if (iso === null) return null
  const at = Date.parse(iso)
  if (!Number.isFinite(at)) return null
  const kst = new Date(at + 9 * 3600 * 1000)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${kst.getUTCMonth() + 1}/${kst.getUTCDate()} ${two(kst.getUTCHours())}:${two(kst.getUTCMinutes())}`
}
/** '으로' · '로' */
function ro(word: string): string {
  const ch = word.trim().slice(-1)
  const code = ch.charCodeAt(0)
  if (code >= 0xac00 && code <= 0xd7a3) {
    const tail = (code - 0xac00) % 28
    return tail === 0 || tail === 8 ? '로' : '으로'
  }
  if (/[036]/.test(ch)) return '으로'
  return '로'
}
const sameRx = (a: RxPick, b: RxPick) =>
  a.kind === b.kind && (a.kind === 'all' || (a.kind === 'group' && b.kind === 'group' && a.key === b.key) || (a.kind === 'code' && b.kind === 'code' && a.code === b.code))
const rxValue = (rx: RxPick) => (rx.kind === 'all' ? 'all' : rx.kind === 'group' ? `g:${rx.key}` : `c:${rx.code}`)
function rxFrom(value: string): RxPick {
  if (value.startsWith('g:')) return { kind: 'group', key: value.slice(2) }
  if (value.startsWith('c:')) return { kind: 'code', code: value.slice(2) }
  return ALL_RX
}
const follow = (item: BoardItem, ctx: BoardCtx): BoardCtx => ({ ...ctx, rx: item.rx ? ctx.rx : ALL_RX, doc: item.doc ? ctx.doc : null })

function safeModel(item: BoardItem, data: BoardData, ctx: BoardCtx): CardModel {
  try {
    return cardModel(item, data, ctx)
  } catch {
    return { kind: 'empty', note: { title: '', text: '이 카드는 그리지 못했어요' } }
  }
}

/** 대문자 코드 → 이름: 화면이 준 이름 + 그 기간 처방 조각 이름 */
function namesOf(data: BoardData, given: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [code, name] of Object.entries(given)) out[code.toUpperCase()] = name
  for (const [key, name] of Object.entries(data.slices.rx?.names ?? {})) if (key.startsWith('code:') && name) out[key.slice(5).toUpperCase()] ??= name
  return out
}
/** 고를 수 있는 코드: 묶음에 든 코드 → 저장된 코드(건수 차례). 줄인 파일은 남긴 코드만 */
function codesOf(data: BoardData, names: Readonly<Record<string, string>>, keep: readonly string[] | null): CodeChoice[] {
  const kept = keep === null ? null : new Set(keep.map((code) => code.toUpperCase()))
  const seen = new Set<string>()
  const out: CodeChoice[] = []
  const push = (raw: string) => {
    const code = raw.trim().toUpperCase()
    if (code === '' || seen.has(code) || (kept !== null && !kept.has(code))) return
    seen.add(code)
    out.push({ code, name: names[code] ?? '' })
  }
  for (const group of data.clinic.groups) for (const code of group.codes) push(code)
  for (const line of data.slices.rx?.saved?.codes ?? []) push(line.key.replace(/^code:/, ''))
  return out
}

function Chevron() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m4 6 4 4 4-4" />
    </svg>
  )
}

function Line({ line }: { line: SummaryLine }) {
  return (
    <li>
      <span>
        {line.map((part, i) =>
          part.strong ? (
            <b key={i}>{part.text}</b>
          ) : part.tone !== undefined ? (
            <span key={i} className={`bv-${part.tone}`}>
              {part.text}
            </span>
          ) : (
            <span key={i}>{part.text}</span>
          ),
        )}
      </span>
    </li>
  )
}

export function ReportView({ payload }: ReportViewProps) {
  const periods = useMemo(() => orderPeriods(payload.periods), [payload.periods])
  const [per, setPer] = useState<string>(() => (periods.some((one) => one.period.key === payload.start) ? payload.start : periods[0]!.period.key))
  const data = periods.find((one) => one.period.key === per) ?? periods[0]!
  const period = data.period
  const [cmpPick, setCmpPick] = useState<BoardCtx['cmp']>('prev')
  const [doc, setDoc] = useState<string | null>(null)
  const [rx, setRx] = useState<RxPick>(ALL_RX)
  const [view, setView] = useState<View>('tpl')
  const [custom, setCustom] = useState<ReadonlySet<ItemId>>(new Set())
  const [picker, setPicker] = useState(false)
  const [code, setCode] = useState('')
  const [toast, setToast] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const pickRef = useRef<HTMLSpanElement>(null)
  const animRef = useRef<AnimHandle | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 올해 누적 · 최근 12달은 앞 기간이 곧 작년 같은 때다 → 비교는 하나(spec year-compare AC-12901.5)
  const yearOnly = period.key === 'ytd' || period.key === 'q12m'
  // 비교할 쪽을 골라 받은 기간은 그 상대와만 견준 숫자다 → 비교는 그 이름 하나(spec stats-compare AC-12611.4)
  const picked = period.span !== undefined || period.vs !== undefined
  const cmp: BoardCtx['cmp'] = yearOnly || picked ? 'prev' : cmpPick
  // 칸이 없는 자료(옛 파일을 꾸러미 밖에서 넘김)도 빈 목록
  const skip = Array.isArray(payload.skip) ? payload.skip : NO_SKIP
  const picks = payload.picks ?? NO_PICKS
  const ctx: BoardCtx = useMemo(
    () => ({ doc, rx, cmp, ...(skip.length === 0 ? {} : { skip }), ...(Object.keys(picks).length === 0 ? {} : { picks }) }),
    [doc, rx, cmp, skip, picks],
  )
  const tag = skipTag(skip)
  const names = useMemo(() => namesOf(data, payload.codeNames), [data, payload.codeNames])
  const codes = useMemo(() => codesOf(data, names, payload.keep), [data, names, payload.keep])
  const lines = useMemo(() => summaryLines(data, ctx), [data, ctx])
  const filt = filterName(data, ctx, names)

  const tplItems = useMemo(() => payload.template.items.filter((id) => itemById(id) !== undefined), [payload.template.items])
  const visible: ReadonlySet<ItemId> = useMemo(() => {
    if (view === 'tpl') return new Set(tplItems)
    if (view === 'all') return new Set(BOARD_ITEMS.map((item) => item.id))
    if (view === 'custom') return custom
    return new Set(itemsOf(view).map((item) => item.id))
  }, [view, custom, tplItems])
  const sections = useMemo(() => previewSections([...visible]), [visible])

  useEffect(() => {
    const host = rootRef.current
    if (host === null) return
    const handle = startAnim(host)
    animRef.current = handle
    return () => {
      handle.stop()
      animRef.current = null
    }
  }, [])
  useEffect(() => {
    animRef.current?.scan()
  })
  useEffect(() => {
    if (!picker) return
    const away = (event: Event) => {
      if (!(event.target instanceof Node) || !pickRef.current?.contains(event.target)) setPicker(false)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPicker(false)
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', key)
    }
  }, [picker])
  useEffect(
    () => () => {
      if (toastTimer.current !== null) clearTimeout(toastTimer.current)
    },
    [],
  )

  function say(text: string) {
    setToast(text)
    if (toastTimer.current !== null) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3200)
  }
  function pickPeriod(key: string) {
    const next = periods.find((one) => one.period.key === key)
    if (next === undefined) return
    setPer(key)
    if (doc !== null && !next.clinic.doctors.some((one) => one.code === doc)) setDoc(null)
    if (rx.kind === 'group' && !next.clinic.groups.some((one) => one.key === rx.key)) setRx(ALL_RX)
  }
  function pickRx(next: RxPick) {
    setRx(next)
    if (next.kind !== 'code') setCode('')
  }
  function typeCode(value: string) {
    setCode(value)
    const hit = codes.find((one) => one.code === value.trim().toUpperCase())
    if (hit === undefined) return
    setRx({ kind: 'code', code: hit.code })
    const label = hit.name === '' ? hit.code : `${hit.code} ${hit.name}`
    say(`처방 ${label}${ro(label)} 봐요`)
  }
  function clearFilters() {
    setDoc(null)
    setRx(ALL_RX)
    setCode('')
  }
  function onRow(key: string) {
    const next: RxPick = key.startsWith('code:') ? { kind: 'code', code: key.slice(5) } : { kind: 'group', key }
    if (sameRx(next, rx)) {
      pickRx(ALL_RX)
      say('처방 거르기를 풀었어요')
      return
    }
    pickRx(next)
    const label = rxName(next, data.clinic.groups, names)
    say(`처방 ${label}${ro(label)} 봐요 · 나눌 수 없는 카드는 흐리게 보여요`)
  }
  function chooseView(next: View) {
    if (next !== 'custom') setCustom(new Set())
    setView(next)
  }
  function toggleCard(id: ItemId, on: boolean) {
    const base = new Set(view === 'custom' ? custom : visible)
    if (on) base.add(id)
    else base.delete(id)
    setCustom(base)
    setView('custom')
  }

  const cmpButtons: { label: string; value: BoardCtx['cmp'] }[] =
    yearOnly
      ? [{ label: '작년 같은 때', value: 'prev' }]
      : picked
        ? [{ label: period.prevName, value: 'prev' }]
        : monthLike(period)
          ? [
              { label: '지난달', value: 'prev' },
              { label: '작년 같은 달', value: 'yoy' },
            ]
          : [
              { label: period.prevName, value: 'prev' },
              { label: '작년 같은 때', value: 'yoy' },
            ]
  const chips: { key: View; label: string; count: number; tpl?: boolean }[] = [
    { key: 'tpl', label: payload.template.name, count: tplItems.length, tpl: true },
    { key: 'all', label: '전체 보기', count: BOARD_ITEMS.length },
    ...BOARD_TABS.map((tab) => ({ key: tab.id as View, label: tab.name, count: itemsOf(tab.id).length })),
  ]
  if (view === 'custom') chips.push({ key: 'custom', label: '직접 고름', count: custom.size })
  const stamp = stampOf(period.savedAt)
  const filtered = doc !== null || rx.kind !== 'all'

  const body: ReactNode[] = BOARD_TABS.flatMap((tab) => {
    const mine = sections.filter((section) => section.tab === tab.id)
    if (mine.length === 0) return []
    const count = mine.reduce((sum, section) => sum + section.rows.flat().length, 0)
    return [
      <section key={tab.id} className="bv-tab">
        <div className="bv-tab-h">
          <h2>{tab.name}</h2>
          <span>{count}개 카드</span>
        </div>
        {mine.map((section) => (
          <section key={section.group.id} className="bv-grp">
            <h3 className="bv-grp-h">{section.group.name}</h3>
            {section.rows.map((row) => (
              <div key={row.map((item) => item.id).join('+')} className={row.length === 2 ? 'bv-row bv-row2' : 'bv-row'}>
                {row.map((item) => {
                  const model = safeModel(item, data, ctx)
                  const base = model.kind === 'dim' ? safeModel(item, data, follow(item, ctx)) : undefined
                  return (
                    <div key={item.id} data-anim-card="">
                      <BoardCard
                        item={item}
                        model={model}
                        mode="report"
                        ctx={ctx}
                        period={period}
                        groups={data.clinic.groups}
                        codeNames={names}
                        base={base}
                        how={item.id === 'c92' ? fillPeerHow(item.how, data) : undefined}
                        onRow={onRow}
                        onToast={say}
                      />
                    </div>
                  )
                })}
              </div>
            ))}
          </section>
        ))}
      </section>,
    ]
  })

  return (
    <div ref={rootRef} className="bv-root">
      <header className="bv-cover" data-part="cover">
        <div className="bv-cover-in">
          <div>
            <p className="bv-clinic">{data.clinic.name}</p>
            <h1>{payload.template.name}</h1>
            <p className="bv-meta">
              <b>{periodHead(period)}</b>
              <span>비교 {compareName(period, cmp)}</span>
              {stamp !== null ? (
                <span className="bv-saved">
                  <span aria-hidden="true">●</span> 저장본 기준 {stamp}
                </span>
              ) : null}
              <span>{dayText(period.today)} 만듦</span>
              {tag !== null ? <span className="bv-tag">{tag}</span> : null}
            </p>
          </div>
          <section className="bv-key" data-part="summary">
            <h2>
              핵심 요약
              {filt !== '' ? (
                <>
                  {' · '}
                  <span className="bv-filt">{filt}</span>
                </>
              ) : null}
            </h2>
            <ul>
              {lines.map((line, i) => (
                <Line key={i} line={line} />
              ))}
            </ul>
          </section>
        </div>
      </header>

      <div className="bv-ctl">
        <div className="bv-ctl-in">
          <div className="bv-ctl-1" data-part="ctl">
            <span className="bv-lab">달</span>
            <select className="bv-sel" aria-label="달 고르기" value={period.key} onChange={(event) => pickPeriod(event.target.value)}>
              {periods.map((one, i) => (
                <option key={`${i}:${one.period.key}`} value={one.period.key}>
                  {periodLabel(one.period)}
                </option>
              ))}
            </select>
            <span className="bv-lab">비교</span>
            <span className="bv-seg" role="group" aria-label="비교 기준">
              {cmpButtons.map((one) => (
                <button key={one.value} type="button" aria-pressed={cmp === one.value} onClick={() => setCmpPick(one.value)}>
                  {one.label}
                </button>
              ))}
            </span>
            <span className="bv-sep" />
            <span className="bv-lab">원장님</span>
            <span className="bv-seg" role="group" aria-label="원장님">
              <button type="button" aria-pressed={doc === null} onClick={() => setDoc(null)}>
                전체
              </button>
              {data.clinic.doctors
                .filter((one) => !skip.includes(one.name))
                .map((one) => (
                  <button key={one.code} type="button" aria-pressed={doc === one.code} onClick={() => setDoc(one.code)}>
                    {one.name}
                  </button>
                ))}
            </span>
            <span className="bv-lab">처방</span>
            <select className={rx.kind === 'all' ? 'bv-sel' : 'bv-sel bv-on'} aria-label="처방" value={rxValue(rx)} onChange={(event) => pickRx(rxFrom(event.target.value))}>
              <option value="all">처방 전체</option>
              <optgroup label="묶음">
                {data.clinic.groups.map((group) => (
                  <option key={group.key} value={`g:${group.key}`}>
                    {group.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="코드">
                {codes.map((one) => (
                  <option key={one.code} value={`c:${one.code}`}>
                    {one.name === '' ? one.code : `${one.code} ${one.name}`}
                  </option>
                ))}
              </optgroup>
            </select>
            <label className="bv-codeq">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                <circle cx="7" cy="7" r="4.75" />
                <path d="m10.5 10.5 3.25 3.25" />
              </svg>
              <input list="bv-codes" placeholder="코드 찾기" aria-label="처방 코드 찾기" value={code} onChange={(event) => typeCode(event.target.value)} />
            </label>
            <datalist id="bv-codes">
              {codes.map((one) => (
                <option key={one.code} value={one.code}>
                  {one.name}
                </option>
              ))}
            </datalist>
            {filtered ? (
              <button type="button" className="bv-tbtn" onClick={clearFilters}>
                거르기 풀기
              </button>
            ) : null}
            <span className="bv-sp" />
            <button type="button" className="bv-btn" onClick={() => animRef.current?.replay()}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2.75 8a5.25 5.25 0 1 0 1.6-3.8" />
                <path d="M2.5 2.5v3h3" />
              </svg>
              다시 재생
            </button>
          </div>
          <div className="bv-ctl-2" data-part="views">
            <span className="bv-lab">관점</span>
            <span role="group" aria-label="관점" className="bv-ctl-2">
              {chips.map((chip) => (
                <button key={chip.key} type="button" className={chip.tpl ? 'bv-chip bv-tpl' : 'bv-chip'} aria-pressed={view === chip.key} onClick={() => chooseView(chip.key)}>
                  {chip.label}
                  <span>{chip.count}</span>
                </button>
              ))}
            </span>
            <span className="bv-sp" />
            <span className="bv-pop-wrap" ref={pickRef}>
              <button type="button" className="bv-btn bv-counter" aria-expanded={picker} title="보일 카드 고르기" onClick={() => setPicker((now) => !now)}>
                보이는 카드 <b>{visible.size}</b> / {BOARD_ITEMS.length}
                <Chevron />
              </button>
              {picker ? (
                <div className="bv-pop" role="dialog" aria-label="보일 카드 고르기">
                  {BOARD_TABS.map((tab) => (
                    <div key={tab.id}>
                      <h4>{tab.name}</h4>
                      {itemsOf(tab.id).map((item) => (
                        <label key={item.id}>
                          <input type="checkbox" checked={visible.has(item.id)} onChange={(event) => toggleCard(item.id, event.target.checked)} />
                          {item.title}
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
              ) : null}
            </span>
          </div>
        </div>
      </div>

      <main className="bv-body" data-part="body">
        {body.length === 0 ? <div className="bv-empty">{EMPTY_BODY}</div> : body}
      </main>

      <footer className="bv-foot" data-part="foot">
        <p>{`이 파일은 비트 PC 저장본${stamp !== null ? `(${stamp})` : ''}의 합계 숫자만 담아요. 환자 한 명 한 명의 이름·차트번호·내원 줄은 들어 있지 않아요.`}</p>
        <p>{FOOT_HOW}</p>
        <p className="bv-noprint">{FOOT_PRINT}</p>
      </footer>

      {toast !== null ? (
        <div className="bv-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  )
}
