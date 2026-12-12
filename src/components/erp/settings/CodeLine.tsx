'use client'

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Icon } from '@/components/common/Icon'
import { cleanCode, cleanPrefix } from '@/lib/erp/settings'
import { MAX_CODE_LENGTH } from '@/types/closing'
import { NONE, SearchIcon, SMALL_BUTTON, SMALL_FIELD, TEXT_BUTTON } from './parts'
import { errorLine } from './texts'

// 코드 한 줄(AC-11413.1·2·5): 고른 칩 · [+ 코드 넣기] · 열면 찾기 칸(목록이 없으면 직접 적는 칸). 모양과 글은 승인 시안 chipsHtml · findHtml.
// 넣고 뺀 뒤 자리(초점)는 찾기 칸에 남아 이어서 넣을 수 있다. 예약 메모 · 앞글자 줄도 같은 부품이다

/** 찾기 결과 한 줄. tail = 오른쪽 작은 글(지난 1년 n회 · 총투여량 · 총액) */
export type FindRow = { value: string; name: string | null; tail: string }
/** 도우미에 물은 답. 실패는 오류 번호 */
export type FindAnswer = { codes: { code: string; name: string | null }[] } | { error: string }
export type FindSource =
  /** 받은 목록에서 찾기 */
  | { kind: 'list'; rows: readonly FindRow[] }
  /** 도우미에 물어 찾기(closing.findCodes). ask는 같은 함수를 계속 준다. backup = 묻지 못할 때 찾을 1년 목록 */
  | { kind: 'ask'; ask: (text: string) => Promise<FindAnswer>; backup: readonly FindRow[] | null }
  /** 목록을 기다리는 중 */
  | { kind: 'wait'; text: string }
  /** 직접 적어 넣기 */
  | { kind: 'type'; note: string }

type What = 'code' | 'memo' | 'prefix'
export type CodeLineProps = {
  what: What
  /** 무엇의 코드인가(단추 · 칸 이름 앞에 붙는다): '씨암' · '도수 건수로 셀' · '예약 주사' */
  label: string
  values: readonly string[]
  nameOf: (value: string) => string | null
  source: FindSource
  open: boolean
  onOpen: () => void
  onClose: () => void
  onChange: (values: string[]) => void
  max?: number
  /** 넣을 수 없는 코드(읽지 않을 처방의 '이 처방' 자신) */
  not?: string
  /** 하나 남은 것은 뺄 수 없다 */
  keepLast?: boolean
}

/** 한 번에 보이는 찾기 결과 수 */
export const MAX_HITS = 30
/** 치기를 멈춘 뒤 도우미에 묻기까지 · 묻는 글자 수(closing.findCodes는 2~20자) */
const ASK_DELAY_MS = 400
const ASK_MIN = 2

const WORDS = {
  code: { noun: '코드', find: '코드나 이름으로 찾기', none: '맞는 코드가 없어요.', typed: '코드 적기', again: '이미 넣은 코드예요.', long: `코드는 ${MAX_CODE_LENGTH}자까지 적을 수 있어요.` },
  memo: { noun: '메모', find: '메모 번호나 이름으로 찾기', none: '맞는 예약 메모가 없어요.', typed: '메모 번호 적기', again: '이미 넣은 메모예요.', long: `메모 번호는 ${MAX_CODE_LENGTH}자까지 적을 수 있어요.` },
  prefix: { noun: '앞글자', find: '', none: '', typed: '예: LA', again: '이미 넣은 앞글자예요.', long: '앞글자는 빈칸 없이 10자까지 적을 수 있어요.' },
} satisfies Record<What, object>
const START = '코드나 이름을 넣어 찾아요.'
const TOO_SHORT = '두 글자부터 찾아요.'
const WAITING = '찾는 중…'
const MORE = '더 있어요. 글자를 더 넣어 찾아 주세요.'
const SAME_AS_RULE = "'이 처방'과 다른 코드를 넣어 주세요."

const same = (a: string, b: string) => a.toUpperCase() === b.toUpperCase()
const shown = (what: What, value: string) => (what === 'memo' ? `메모 ${value}` : value)

export function CodeLine({ what, label, values, nameOf, source, open, onOpen, onClose, onChange, max, not, keepLast }: CodeLineProps) {
  const root = useRef<HTMLDivElement>(null)
  // 열면 찾기 칸으로 간다. 넣기 · 빼기 · Esc로 누른 것이 사라지거나 막히면 찾기 칸 → [코드 넣기] → 끝 칩 차례로 옮긴다
  const moveFocus = useRef(open)
  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    const spots = root.current?.querySelectorAll<HTMLElement>('[data-spot]') ?? []
    const spot = [...spots].reverse().find((el) => el.dataset.spot !== 'chip') ?? spots[spots.length - 1]
    spot?.focus()
  })

  const full = max !== undefined && values.length >= max
  const change = (next: string[]) => {
    moveFocus.current = true
    onChange(next)
  }
  const add = (value: string) => {
    if (!full && !values.some((one) => same(one, value))) change([...values, value])
  }
  const toggle = (go: () => void) => {
    moveFocus.current = true
    go()
  }
  const { noun } = WORDS[what]
  const fixed = keepLast === true && values.length === 1

  return (
    <div ref={root} className="grid gap-1.5">
      <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-1.5">
        {values.length === 0 && <span className={NONE}>고르지 않았어요</span>}
        {values.map((value) => (
          <Chip key={value} text={shown(what, value)} name={nameOf(value)} onRemove={fixed ? null : () => change(values.filter((one) => one !== value))} />
        ))}
        {full && <span className={NONE}>{max}개까지 고를 수 있어요</span>}
        {!full && !open && (
          <button type="button" data-spot="add" aria-label={`${label} ${noun} 넣기`} onClick={() => toggle(onOpen)} className={TEXT_BUTTON}>
            <Icon name="plus" size={14} />
            {noun} 넣기
          </button>
        )}
      </div>
      {open && !full && (
        <div className="max-w-160" onKeyDown={(event) => closeOnEscape(event, () => toggle(onClose))}>
          {source.kind === 'type' ? (
            <Typed what={what} label={label} note={source.note} values={values} not={not} onAdd={add} />
          ) : (
            <Finder what={what} label={label} source={source} values={values} not={not} onAdd={add} />
          )}
        </div>
      )}
    </div>
  )
}

/** 찾기 칸만 닫는다(바깥 창의 Esc까지 가지 않게). 한글을 맞추는 중의 Esc는 두고 본다 */
function closeOnEscape(event: KeyboardEvent, close: () => void) {
  if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
  event.preventDefault()
  event.stopPropagation()
  close()
}

function Chip({ text, name, onRemove }: { text: string; name: string | null; onRemove: (() => void) | null }) {
  return (
    <span className={`inline-flex min-h-6.5 max-w-full items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft py-0.5 pl-2 text-caption text-accent-strong ${onRemove === null ? 'pr-2' : 'pr-0.5'}`}>
      <code className="font-mono font-semibold whitespace-nowrap">{text}</code>
      {name !== null && <span className="min-w-0 truncate">{name}</span>}
      {onRemove !== null && (
        <button
          type="button"
          data-spot="chip"
          aria-label={`${text} 빼기`}
          onClick={onRemove}
          className="inline-grid size-5 flex-none cursor-pointer place-items-center rounded-full hover:bg-accent/15 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Icon name="x" size={12} />
        </button>
      )}
    </span>
  )
}

type AdderProps = { what: What; label: string; values: readonly string[]; not: string | undefined; onAdd: (value: string) => void }

// ── 찾기 ──────────────────────────────────────────────

type View = { rows: FindRow[]; note: string | null; none: boolean; typed: boolean }
const only = (note: string): View => ({ rows: [], note, none: false, typed: false })

function Finder({ what, label, source, values, not, onAdd }: AdderProps & { source: Exclude<FindSource, { kind: 'type' }> }) {
  const [text, setText] = useState('')
  const query = text.trim()
  const answer = useAnswer(source.kind === 'ask' ? source.ask : null, query.slice(0, MAX_CODE_LENGTH))

  const usable = (rows: readonly FindRow[]) => rows.filter(({ value }) => cleanCode(value) === value && (not === undefined || !same(value, not)))
  const hits = (rows: readonly FindRow[]): View => {
    const q = query.toLowerCase()
    if (q === '' && what !== 'memo') return only(START)
    const found = usable(rows).filter(({ value, name }) => value.toLowerCase().includes(q) || (name ?? '').toLowerCase().includes(q))
    return { rows: found, note: null, none: found.length === 0, typed: false }
  }
  const view = ((): View => {
    if (source.kind === 'wait') return only(source.text)
    if (source.kind === 'list') return hits(source.rows)
    if (query === '') return only(START)
    if (query.length < ASK_MIN) return only(TOO_SHORT)
    if (answer === null) return only(WAITING)
    if ('error' in answer) {
      const note = errorLine(answer.error)
      return source.backup === null ? { ...only(note), typed: true } : { ...hits(source.backup), note }
    }
    const rows = usable(answer.codes.map(({ code, name }) => ({ value: code, name, tail: '' })))
    return { rows, note: null, none: rows.length === 0, typed: false }
  })()
  const rows = what === 'memo' ? view.rows : view.rows.slice(0, MAX_HITS)
  const message = [view.note, view.none ? WORDS[what].none : null].filter((line) => line !== null).join(' ')

  return (
    <div className="grid gap-1">
      <label className="relative block">
        <SearchIcon className="pointer-events-none absolute top-2 left-2 text-muted" />
        <input
          type="search"
          data-spot="input"
          aria-label={`${label} ${WORDS[what].noun} 찾기`}
          placeholder={WORDS[what].find}
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="h-7.5 w-full rounded-control border border-accent bg-surface pr-2.5 pl-7.5 text-small text-ink ring-1 ring-accent outline-hidden placeholder:text-muted"
        />
      </label>
      <div className="max-h-55 overflow-y-auto rounded-control border border-line bg-surface">
        {/* 결과 수 · 없음 · 찾는 중을 화면 읽기에도 알린다(결과가 보일 때는 수만 소리로) */}
        <p aria-live="polite" className={message === '' ? 'sr-only' : 'px-2.5 py-2 text-small text-muted'}>
          {message === '' ? `${rows.length}개를 찾았어요` : message}
        </p>
        {rows.length > 0 && (
          <ul>
            {rows.map(({ value, name, tail }) => {
              const have = values.some((one) => same(one, value))
              return (
                <li key={value} className="grid min-h-8.5 grid-cols-[minmax(64px,max-content)_minmax(0,1fr)_auto_auto] items-center gap-2 border-t border-line py-0.5 pr-1.5 pl-2.5 text-small text-ink-2 first:border-t-0">
                  <code className="font-mono text-caption font-semibold whitespace-nowrap text-ink">{shown(what, value)}</code>
                  <span className="truncate">{name}</span>
                  <span className="text-caption whitespace-nowrap text-muted">{tail}</span>
                  <button type="button" disabled={have} aria-label={`${shown(what, value)} ${have ? '넣었어요' : '넣기'}`} onClick={() => onAdd(value)} className={SMALL_BUTTON}>
                    {have ? '넣었어요' : '넣기'}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {rows.length >= MAX_HITS && what !== 'memo' && (view.rows.length > MAX_HITS || source.kind === 'ask') && (
          <p className="border-t border-line px-2.5 py-2 text-small text-muted">{MORE}</p>
        )}
      </div>
      {view.typed && <Typed what={what} label={label} note={null} values={values} not={not} onAdd={onAdd} />}
    </div>
  )
}

/** 치기를 멈추면 도우미에 묻는다. 답은 물은 글자와 함께 두어, 늦게 온 앞 질문의 답이 새 결과를 덮지 않는다 */
function useAnswer(ask: ((text: string) => Promise<FindAnswer>) | null, text: string): FindAnswer | null {
  const [last, setLast] = useState<{ text: string; answer: FindAnswer } | null>(null)
  useEffect(() => {
    if (ask === null || text.length < ASK_MIN) return
    let gone = false
    const timer = setTimeout(() => {
      void ask(text).then((answer) => {
        if (!gone) setLast({ text, answer })
      })
    }, ASK_DELAY_MS)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [ask, text])
  return last?.text === text ? last.answer : null
}

// ── 직접 적어 넣기 ────────────────────────────────────

function Typed({ what, label, note, values, not, onAdd }: AdderProps & { note: string | null }) {
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const id = useId()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (text.trim() === '') return
    const value = (what === 'prefix' ? cleanPrefix(text) : cleanCode(text))?.toUpperCase() ?? null
    if (value === null) return setProblem(WORDS[what].long)
    if (not !== undefined && same(value, not)) return setProblem(SAME_AS_RULE)
    if (values.some((one) => same(one, value))) return setProblem(WORDS[what].again)
    setText('')
    onAdd(value)
  }

  return (
    <form onSubmit={submit} className="grid gap-1">
      {note !== null && (
        <p id={`${id}-note`} className={NONE}>
          {note}
        </p>
      )}
      <div className="flex items-center gap-2">
        <input
          type="text"
          data-spot="input"
          aria-label={`${label} ${WORDS[what].noun} 적어 넣기`}
          aria-invalid={problem !== null}
          aria-describedby={problem !== null ? `${id}-problem` : note !== null ? `${id}-note` : undefined}
          placeholder={WORDS[what].typed}
          autoComplete="off"
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setProblem(null)
          }}
          className={`${SMALL_FIELD} w-50`}
        />
        <button type="submit" disabled={text.trim() === ''} className={SMALL_BUTTON}>
          넣기
        </button>
      </div>
      {problem !== null && (
        <p id={`${id}-problem`} role="alert" className="text-caption font-medium text-negative">
          {problem}
        </p>
      )}
    </form>
  )
}
