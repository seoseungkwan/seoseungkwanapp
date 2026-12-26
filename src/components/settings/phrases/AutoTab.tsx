'use client'

import { useId, useState, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { diffDays } from '@/lib/analytics/dates'
import { josa } from '@/lib/calendar/josa'
import { askAnswered, askButtons, askQuestion, fixedText, floorPct, num, resetRow, whyText } from '@/lib/precheck/memo/autoText'
import type { Ask, Change, FirstEval, LastEval, MemoAutoState, MemoWarn } from '@/types/memoAuto'

// 설정 › 병원 문구 › [저절로 바뀐 것](specs/memo-auto REQ-10713, design.md 11-4 · 13절, 시안 docs/mockups/memo-auto ?s=settings).
// 그리기 부품이다: 읽기 · 쓰기(켜고 끄기 · 되돌리기 · 물음 답)는 부르는 쪽(HospitalPhrases)이 저장소로 하고, 받은 기록을 load로 다시 준다.
// 단추는 누르면 바로 저장된다([저장]을 기다리지 않는다). 글은 lib/precheck/memo/autoText 순수 함수로 만든다(청구 탭 띠 AutoBand와 같은 글).
// 칸 차례: 켜고 끄기 → 마지막으로 잰 것 → 살펴볼 것(물음 · 청구 기준 경고, 없으면 없음) → 바뀐 것(골라 보기 · 표). PC 화면만 그린다

/** 이 묶음의 기록 읽기 상태: 읽는 중 · 실패(오류 카드 + [다시 불러오기]) · 읽음(줄이 없는 의원은 빈 기록) */
export type AutoLoad = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; state: MemoAutoState }
/** 되돌리기 결과(revertMemoAuto): 됨 · 그 뒤 사람이 고침 · 이미 되돌림 · 값이 커서 못 되돌림. 저장 실패는 던진다 */
export type AutoRevertOutcome = 'ok' | 'changed' | 'done' | 'fixed'
/** 물음 답 결과(answerMemoAsk): 됨 · 이미 답함. 저장 실패는 던진다 */
export type AutoAnswerOutcome = 'ok' | 'done'

type Filter = 'all' | 'auto' | 'hand' | 'undone'
const FILTERS: readonly [Filter, string][] = [
  ['all', '모두'],
  ['auto', '저절로'],
  ['hand', '사람'],
  ['undone', '되돌린 것'],
]
const HEADS = ['날짜', '무엇', '전', '뒤', '근거', '누가', '되돌리기'] as const

const TITLE = '메모 설정 저절로 맞추기'
const INTRO =
  '청구 탭 [자료 불러오기] 때 비트에 들어간 메모와 우리 메모를 견줘, 직원이 여러 번 똑같이 고친 것을 병원 문구에 넣어요. 넣어서 그대로 나오는 메모가 줄어들면 넣지 않아요. 원장님이 직접 정한 칸은 바꾸지 않고 청구 탭에서 물어봐요.'
const NOW_SAVE = '이 탭의 켜고 끄기와 [되돌리기]는 누르면 바로 저장돼요.'
const OFF_MORE = ' 꺼 두면 지금 설정은 그대로 두고, 더 바꾸지 않아요. 고친 자리 [앞으로도 이렇게] 단추도 숨어요.'
const SAME_MEANS = '비트에 들어간 메모가 우리 메모와 같은 진료예요(줄 끝 빈칸·빈 줄은 안 봐요).'
const NO_EVAL = '아직 잰 것이 없어요. 청구 탭에서 [자료 불러오기]를 하면 재요.'
const NO_ROWS = '이 조건에 맞는 바뀐 것이 없어요.'
const FOOT =
  '저절로 = 직원 고침을 보고 프로그램이 바꿈 · 사람 = 고친 자리 [앞으로도 이렇게]·물음 답·설정 [저장]으로 바꿈. 사람이 바꾼 칸은 프로그램이 다시 바꾸지 않아요. 되돌린 것은 다시 배우지 않아요.'
const NOT_REVERTED = '그 뒤에 이 칸을 고쳐서 되돌리지 않았어요.'

// 모양(시안 .sec · .swrow · .switch · .meas · .bar · .kv · .look · .row3 · .segf · .dt를 토큰으로)
const SECTION = 'flex flex-col gap-2.5 border-t border-line pt-4'
const H3 = 'flex items-center gap-2 text-body font-semibold text-ink'
const SMALL = 'text-caption text-muted'
const SUB = 'block text-caption text-muted'
// 살펴볼 것 한 줄(시안 .row3): 무엇 210 · 글 · 단추 260. 줄 사이 선은 목록 줄(LI)이 긋는다
const ROW3 = 'grid grid-cols-[210px_minmax(0,1fr)_260px] not-print:max-lg:grid-cols-1 items-start gap-x-4 gap-y-1 px-4 py-3 text-small'
const LI = 'list-none border-b border-line last:border-b-0'
const TH = ds.table.th.replace(' text-left', '')
const TD = 'border-b border-line px-2.5 py-2 align-top wrap-anywhere'
const DONE = 'text-caption text-ink-2'
const SWITCH = `inline-flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-control border border-line-strong bg-surface pr-2.5 pl-1.5 text-small font-semibold text-ink ${ds.focusRing}`

/** 'YYYY-MM-DD' → 'MM/DD' */
const monthDay = (day: string) => `${day.slice(5, 7)}/${day.slice(8, 10)}`

/** 틀 글의 {…} 칸은 파란 글자(AutoBand와 같다) */
function Template({ text }: { text: string }) {
  return text.split(/(\{[^{}]+\})/).map((part, index) =>
    /^\{[^{}]+\}$/.test(part) ? (
      <span key={index} className="font-semibold text-accent">
        {part}
      </span>
    ) : (
      part
    ),
  )
}

/** 경고 기호(시안 I.warn, AutoBand와 같은 그림). 꾸밈 */
function WarnGlyph() {
  return (
    <svg aria-hidden="true" className="shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3.5 2.5 20h19L12 3.5z" />
      <path d="M12 10v4.5M12 17.2h.01" />
    </svg>
  )
}

/** '이 병원 {target} 메모엔 {need}이/가 없어요. …'(AC-10711.8 — 띠와 같은 글) */
const warnLine = (warn: MemoWarn) => `이 병원 ${warn.target} 메모엔 ${warn.need}${josa(warn.need, '이/가')} 없어요. 심사 때 물을 수 있어요. 메모는 병원에서 써 온 대로 둬요.`
const warnWhy = (warn: MemoWarn) => `근거: 점검 규칙 ‘${warn.title}’ · 지난 ${warn.code} 메모 ${num(warn.n)}건 중 ${num(warn.k)}건에 있어요.`

// ── 켜고 끄기(AC-10713.2) ─────────────

function SwitchSection({ on, onToggle }: { on: boolean; onToggle(on: boolean): Promise<void> }) {
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const toggle = async () => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await onToggle(!on)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <div className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b id={titleId} className="font-semibold text-ink">
            {TITLE}
          </b>
          <p className="text-small text-ink-2">{INTRO}</p>
          <p className={SMALL}>{NOW_SAVE + (on ? '' : OFF_MORE)}</p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-labelledby={titleId} aria-busy={busy || undefined} onClick={() => void toggle()} className={SWITCH}>
          <span aria-hidden="true" className={`relative inline-flex h-4.5 w-8 shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-line-strong'}`}>
            <span className={`absolute top-0.5 size-3.5 rounded-full bg-surface ${on ? 'left-4' : 'left-0.5'}`} />
          </span>
          {on ? '켜짐' : '꺼짐'}
        </button>
      </div>
      {failed && <ErrorCard code="E-MEMO-AUTO-FAILED" />}
    </section>
  )
}

// ── 마지막으로 잰 것(AC-10713.3) ─────────────

function Measure({ last, months, today }: { last: LastEval | null; months: MemoAutoState['months']; today: string }) {
  const titleId = useId()
  let body: ReactNode = <p className="text-small text-ink-2">{NO_EVAL}</p>
  if (last) {
    const [, month, day] = last.at.split('-').map(Number)
    const pct = floorPct(last.same, last.visits)
    const first: FirstEval | null = last.first
    const was = first ? floorPct(first.before, first.visits) : null
    const stat = months[today.slice(0, 7)]
    const monthText = stat && stat.v > 0 ? `${floorPct(stat.e, stat.v)}% · 진료 ${num(stat.v)}번 중 ${num(stat.e)}번` : '—'
    const range = `최근 ${num(diffDays(last.from, last.to) + 1)}일 (${monthDay(last.from)} ~ ${monthDay(last.to)})`
    body = (
      <div className="grid grid-cols-[minmax(0,520px)_minmax(0,1fr)] not-print:max-lg:grid-cols-1 items-start gap-x-8 gap-y-2">
        <div className="flex flex-col gap-1.5">
          <p className="text-small text-ink-2">
            <b className="font-semibold text-ink">{`${month}월 ${day}일 불러오기:`}</b>
            {' 진료 '}
            <b className="font-semibold text-ink tabular-nums">{num(last.visits)}</b>
            {'번 중 '}
            <b className="font-semibold text-ink tabular-nums">{num(last.same)}</b>
            {'번('}
            <b className="font-semibold text-ink tabular-nums">{`${pct}%`}</b>
            {') 그대로 나옴'}
          </p>
          <div role="img" aria-label={`그대로 나온 메모 ${pct}%${was === null ? '' : `, 처음 만들기 전 ${was}%`}`} className="relative h-2 rounded-control bg-line">
            <span className="absolute inset-y-0 left-0 rounded-control bg-accent" style={{ width: `${pct}%` }} />
            {was !== null && <span className="absolute -top-1 -bottom-1 w-0.5 bg-ink-2" style={{ left: `${was}%` }} />}
          </div>
          <div className="flex justify-between text-caption text-muted tabular-nums">
            <span>0%</span>
            {was !== null && <span>{`세로 줄 = 처음 만들기 전 ${was}%`}</span>}
            <span>100%</span>
          </div>
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-small">
          <dt className="text-muted">이번 달 고친 메모</dt>
          <dd className="text-ink tabular-nums">{monthText}</dd>
          <dt className="text-muted">잰 진료</dt>
          <dd className="text-ink tabular-nums">{range}</dd>
          <dt className="text-muted">그대로 나옴이란</dt>
          <dd className="text-ink-2">{SAME_MEANS}</dd>
        </dl>
      </div>
    )
  }
  return (
    <section aria-labelledby={titleId} className={SECTION}>
      <h3 id={titleId} className={H3}>
        마지막으로 잰 것
      </h3>
      {body}
    </section>
  )
}

// ── 살펴볼 것(AC-10713.4) ─────────────

type AskState = { busy: true } | { pick: 'a' | 'b' } | { failed: true }

/** 물음 한 줄(청구 탭 띠 AskRow와 같은 글 · 단추): hand는 [고친 대로 바꾸기] = 'b' · [그대로] = 'a' */
function AskRow({ ask, state, onAnswer }: { ask: Ask; state: AskState | undefined; onAnswer(pick: 'a' | 'b'): void }) {
  const picked = ask.answer ?? (state && 'pick' in state ? state.pick : undefined)
  const answered = picked ? askAnswered({ ...ask, answer: picked }) : null
  const question = askQuestion(ask)
  const [a, b] = askButtons(ask)
  const busy = state !== undefined && 'busy' in state
  const picks: ['a' | 'b', string][] = ask.kind === 'hand' ? [['b', a], ['a', b]] : [['a', a], ['b', b]]
  return (
    <li className={LI}>
      <div className={ROW3}>
        <div className="min-w-0">
          <span className={SUB}>{ask.label}</span>
          <b className="font-semibold wrap-anywhere text-ink">{ask.what}</b>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="wrap-anywhere text-ink">{question.text}</p>
          <p className={SMALL}>{question.note}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">
          {answered ? (
            <p role="status" className="text-right text-caption text-positive">
              <b className="block font-semibold">{answered.head}</b>
              {answered.text}
            </p>
          ) : (
            picks.map(([pick, label]) => (
              <button key={pick} type="button" className={ds.button.secondarySmall} aria-busy={busy || undefined} onClick={() => !busy && onAnswer(pick)}>
                {label}
              </button>
            ))
          )}
        </div>
      </div>
      {state !== undefined && 'failed' in state && (
        <div className="px-4 pb-3">
          <ErrorCard code="E-MEMO-AUTO-FAILED" />
        </div>
      )}
    </li>
  )
}

function Look({
  asks,
  warns,
  onAnswer,
  onOpenProc,
}: {
  asks: readonly Ask[]
  warns: readonly MemoWarn[]
  onAnswer(id: string, pick: 'a' | 'b'): Promise<AutoAnswerOutcome>
  onOpenProc(): void
}) {
  const titleId = useId()
  const [states, setStates] = useState<Readonly<Record<string, AskState>>>({})
  // 이 화면에서 답한 물음은 '정했어요' 글로 남긴다(다른 곳에서 전에 답한 물음은 보이지 않는다)
  const [here, setHere] = useState<ReadonlySet<string>>(new Set())
  const answer = async (id: string, pick: 'a' | 'b') => {
    const now = states[id]
    if (now && 'busy' in now) return
    setStates((all) => ({ ...all, [id]: { busy: true } }))
    try {
      await onAnswer(id, pick)
      setHere((all) => new Set(all).add(id))
      setStates((all) => ({ ...all, [id]: { pick } }))
    } catch {
      setStates((all) => ({ ...all, [id]: { failed: true } }))
    }
  }
  const pickedHere = (id: string) => {
    const state = states[id]
    return state !== undefined && 'pick' in state
  }
  const shown = asks.filter((ask) => !ask.answer || here.has(ask.id))
  if (shown.length === 0 && warns.length === 0) return null
  const open = asks.filter((ask) => !ask.answer && !pickedHere(ask.id)).length + warns.length
  return (
    <section aria-labelledby={titleId} className={SECTION}>
      <h3 className={H3}>
        <span id={titleId}>살펴볼 것</span>
        {open > 0 && <span className={ds.chip.warning}>{num(open)}</span>}
      </h3>
      <ul className="rounded-control border border-line">
        {shown.map((ask) => (
          <AskRow key={ask.id} ask={ask} state={states[ask.id]} onAnswer={(pick) => void answer(ask.id, pick)} />
        ))}
        {warns.map((warn, index) => (
          <li key={`warn-${index}`} className={`${LI} ${ROW3}`}>
            <div className="min-w-0">
              <span className={SUB}>청구 기준 경고</span>
              <b className="inline-flex items-center gap-1 font-semibold wrap-anywhere text-warning">
                <WarnGlyph />
                {`${warn.need} 없음`}
              </b>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="wrap-anywhere text-ink">{warnLine(warn)}</p>
              <p className={SMALL}>{warnWhy(warn)}</p>
            </div>
            <div className="flex justify-end">
              <button type="button" className={ds.button.secondarySmall} onClick={onOpenProc}>
                시술별 문구와 약에서 고치기
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

// ── 바뀐 것(AC-10713.5 · .6) ─────────────

type RowState = 'busy' | 'ok' | 'changed' | 'fixed' | 'failed'
type Entry = { kind: 'row'; change: Change } | { kind: 'group'; members: Change[] }

const matches = (change: Change, filter: Filter) =>
  filter === 'all' ||
  (filter === 'auto' && change.who === 'auto' && change.kind !== 'reset') ||
  (filter === 'hand' && change.who === 'hand') ||
  (filter === 'undone' && change.undone !== undefined)

/** 새것부터(같은 날은 저장 차례). 처음 만든 묶음은 '모두' · '저절로'에서 한 줄로 모은다(처음 만든 기록이 있을 때) */
function entriesOf(changes: readonly Change[], filter: Filter, grouped: boolean): Entry[] {
  const sorted = changes.map((change, index) => ({ change, index })).sort((x, y) => (x.change.at === y.change.at ? x.index - y.index : x.change.at < y.change.at ? 1 : -1))
  const collect = grouped && (filter === 'all' || filter === 'auto')
  const out: Entry[] = []
  let group: { kind: 'group'; members: Change[] } | null = null
  for (const { change } of sorted) {
    if (!matches(change, filter)) continue
    if (collect && change.group === 'first') {
      if (group === null) {
        group = { kind: 'group', members: [] }
        out.push(group)
      }
      group.members.push(change)
      continue
    }
    out.push({ kind: 'row', change })
  }
  return out
}

/** 바뀜 한 줄(시안 logRows): 날짜 · 종류 + 이름 · 전 · 뒤 · 근거 · 누가 · 되돌리기. 실패면 바로 아래 줄에 오류 카드 */
function ChangeRow({ change, state, today, onRevert }: { change: Change; state: RowState | undefined; today: string; onRevert(): void }) {
  const reset = change.kind === 'reset'
  const undone = change.undone ?? (state === 'ok' ? today : undefined)
  const why = whyText(change)
  let act: ReactNode = null
  if (reset) act = null
  else if (undone !== undefined) {
    act = (
      <p className={DONE}>
        <b className="block font-semibold text-ink">{`되돌림 ${monthDay(undone)}`}</b>
        다시 안 배움
      </p>
    )
  } else if (state === 'changed') act = <p className={DONE}>{NOT_REVERTED}</p>
  else if (change.fixed || state === 'fixed') act = <p className={DONE}>{fixedText}</p>
  else {
    const busy = state === 'busy'
    act = (
      <button type="button" className={ds.button.secondarySmall} aria-busy={busy || undefined} onClick={() => !busy && onRevert()}>
        되돌리기
      </button>
    )
  }
  const muted = undone !== undefined
  return (
    <>
      <tr className={muted ? 'text-muted' : 'text-ink'}>
        <td className={`${TD} text-muted tabular-nums`}>{monthDay(change.at)}</td>
        <td className={TD}>
          <span className={SUB}>{reset ? resetRow.label : change.label}</span>
          {reset ? resetRow.what : change.what}
        </td>
        <td className={TD}>{reset ? null : <Template text={change.before} />}</td>
        <td className={`${TD}${muted ? ' text-muted line-through' : ''}`}>{reset ? null : <Template text={change.after} />}</td>
        <td className={TD}>
          {why.text}
          {why.sub && <span className={SUB}>{why.sub}</span>}
        </td>
        <td className={TD}>
          {reset ? (
            resetRow.who
          ) : change.who === 'hand' ? (
            <>
              사람<span className={SUB}>이 칸은 저절로 안 바꿈</span>
            </>
          ) : (
            '저절로'
          )}
        </td>
        <td className={`${TD} text-right`}>{act}</td>
      </tr>
      {state === 'failed' && undone === undefined && (
        <tr>
          <td colSpan={HEADS.length} className="border-b border-line px-2.5 pb-3">
            <ErrorCard code="E-MEMO-AUTO-FAILED" />
          </td>
        </tr>
      )}
    </>
  )
}

function Changes({ state, today, onRevert }: { state: MemoAutoState; today: string; onRevert(id: string): Promise<AutoRevertOutcome> }) {
  const titleId = useId()
  const [filter, setFilter] = useState<Filter>('all')
  const [openFirst, setOpenFirst] = useState(false)
  const [rows, setRows] = useState<Readonly<Record<string, RowState>>>({})
  const first = state.lastEval?.first ?? null

  const revert = async (id: string) => {
    if (rows[id] === 'busy') return
    setRows((now) => ({ ...now, [id]: 'busy' }))
    let outcome: RowState
    try {
      const result = await onRevert(id)
      outcome = result === 'done' ? 'ok' : result
    } catch {
      outcome = 'failed'
    }
    setRows((now) => ({ ...now, [id]: outcome }))
  }
  const row = (change: Change) => <ChangeRow key={change.id} change={change} state={rows[change.id]} today={today} onRevert={() => void revert(change.id)} />

  const entries = entriesOf(state.changes, filter, first !== null)
  const body: ReactNode[] = entries.flatMap((entry) => {
    if (entry.kind === 'row') return [row(entry.change)]
    if (first === null) return entry.members.map(row)
    const summary = ` · 지난 메모 ${num(first.memos)}건으로 설정 ${num(first.made)}개를 만들었어요 · 그대로 나온 메모 ${floorPct(first.before, first.visits)}% → ${floorPct(first.after, first.visits)}%`
    return [
      <tr key="first" className="bg-canvas text-ink">
        <td className={`${TD} text-muted tabular-nums`}>{monthDay(first.at)}</td>
        <td colSpan={5} className={TD}>
          <b className="font-semibold text-ink">처음 만듦</b>
          {summary}
        </td>
        <td className={`${TD} text-right`}>
          <button type="button" className={ds.button.secondarySmall} aria-expanded={openFirst} onClick={() => setOpenFirst((now) => !now)}>
            {openFirst ? '접기' : `${num(first.made)}개 보기`}
          </button>
        </td>
      </tr>,
      ...(openFirst ? entry.members.map(row) : []),
    ]
  })

  return (
    <section aria-labelledby={titleId} className={SECTION}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 id={titleId} className={H3}>
          바뀐 것
        </h3>
        <span className={SMALL}>최근 200개까지 보여요</span>
        <span className="flex-1" />
        <div role="group" aria-label="누가 바꿨나로 골라 보기" className={ds.segment.group}>
          {FILTERS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`${ds.segment.button} ${filter === key ? ds.segment.on : ds.segment.off}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className={ds.table.wrap}>
        <table aria-labelledby={titleId} className="w-full table-fixed border-collapse text-small">
          <colgroup>
            <col className="w-16" />
            <col className="w-[17%]" />
            <col />
            <col />
            <col className="w-[17%]" />
            <col className="w-35" />
            <col className="w-36" />
          </colgroup>
          <thead>
            <tr>
              {HEADS.map((head) => (
                <th key={head} scope="col" className={`${TH} ${head === '되돌리기' ? 'text-right' : 'text-left'}`}>
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.length > 0 ? (
              body
            ) : (
              <tr>
                <td colSpan={HEADS.length} className={`${TD} text-muted`}>
                  {NO_ROWS}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className={SMALL}>{FOOT}</p>
    </section>
  )
}

export function AutoTab({
  load,
  today,
  onRetry,
  onToggle,
  onRevert,
  onAnswer,
  onOpenProc,
}: {
  load: AutoLoad
  /** 한국 오늘(이번 달 숫자 · 되돌린 날) */
  today: string
  /** [다시 불러오기] */
  onRetry(): void
  /** 스위치(AC-10713.2): 바로 setMemoAutoOn. 실패는 던진다 */
  onToggle(on: boolean): Promise<void>
  /** [되돌리기](AC-10713.6): 바로 revertMemoAuto. 실패는 던진다 */
  onRevert(id: string): Promise<AutoRevertOutcome>
  /** 물음 답(AC-10713.6): 바로 answerMemoAsk. 실패는 던진다 */
  onAnswer(id: string, pick: 'a' | 'b'): Promise<AutoAnswerOutcome>
  /** 경고 줄 [시술별 문구와 약에서 고치기](AC-10713.4) */
  onOpenProc(): void
}) {
  if (load.kind === 'loading') return <p className="text-small text-muted">저절로 바뀐 것을 읽는 중이에요…</p>
  if (load.kind === 'failed') {
    return (
      <div className="flex flex-col items-start gap-2">
        <ErrorCard code="E-MEMO-AUTO-FAILED" />
        <button type="button" className={ds.button.secondarySmall} onClick={onRetry}>
          다시 불러오기
        </button>
      </div>
    )
  }
  const { state } = load
  return (
    <div className="flex flex-col gap-4">
      <SwitchSection on={state.on} onToggle={onToggle} />
      <Measure last={state.lastEval} months={state.months} today={today} />
      <Look asks={state.asks} warns={state.lastEval?.warns ?? []} onAnswer={onAnswer} onOpenProc={onOpenProc} />
      <Changes state={state} today={today} onRevert={onRevert} />
    </div>
  )
}
