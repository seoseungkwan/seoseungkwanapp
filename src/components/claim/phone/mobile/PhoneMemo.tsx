'use client'

import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { phoneCode, uisWords, type PhoneEmr } from '@/components/erp/phone/words'
import { ds } from '@/components/ui/classes'
import { addDays, todayInKorea } from '@/lib/analytics/dates'
import { ALWAYS_AWAY, ALWAYS_LOOK } from '@/lib/errors'
import { awayMinutes } from '@/lib/phoneLink/poll'
import { pickByCode } from '@/lib/phoneMemo/codes'
import { formatCode } from '@/lib/phoneMemo/crypto'
import { isListSpan } from '@/lib/phoneMemo/messages'
import { sameSpan, spanOf } from '@/lib/phoneMemo/span'
import type { ErrorCode } from '@/types/errors'
import type { PhoneItem, PhoneSpan } from '@/types/phoneMemo'
import { InfoError } from '../../ClaimError'
import { ClaimNav } from '../../ClaimNav'
import { dayLabel } from '../../dateList'
import { useSplitKeys } from '../../memo/useSplitKeys'
import { PhoneCodes } from '../../rows/PhoneCodes'
import { DeskDetail, DeskRow } from '../../rows/PhoneDesk'
import { DayLine, extraSummary, PhoneCard, PhoneDoneRow, PhoneEdit, PhoneRunName, swapsMemo, SwitchKnob, type PhoneChanges } from '../../rows/PhoneRows'
import { PhoneDetail, PhoneRow } from '../../rows/PhoneSplit'
import { monthDay, phoneTime, phoneUi, shortDay, spanText, weekDay } from './phoneUi'
import { createSession, isOn, isTablet, type PhonePorts, type PhoneSession, type PhoneView } from './session'

const ROUND = { borderRadius: '50%' } as const

type Screen = { view: PhoneView; session: PhoneSession }
const row = 'flex items-center justify-between gap-2.5'
const steps = [
  <>비트 PC에서 웹앱 <b>청구</b> 탭을 열고 <b>[폰 연결하기]</b>를 누르세요.</>,
  <>아래 <b>[이 폰 연결]</b>을 누르세요.</>,
  <>폰과 PC에 같은 숫자 6개가 나오면, PC에 뜬 창에서 <b>[연결]</b>을 누르세요.</>,
]

function Steps({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className={`${ds.panel} flex list-none flex-col gap-3 p-3.5`}>
      {steps.map((step, i) => (
        <li className="flex gap-3 text-body leading-relaxed" key={i}>
          <span className="grid size-6 shrink-0 place-items-center rounded-float border border-accent-rim bg-accent-soft text-small font-semibold text-accent-strong">{i + 1}</span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  )
}

/** PC에서 늘 연결을 켜서 끊긴 폰(specs/phone-always 시안 ⑥, AC-19706.2) */
function Rejoin({ view, session }: Screen) {
  const device = isTablet() ? '태블릿' : '폰'
  return (
    <>
      <h1 className={phoneUi.heading}>이 {device}을 <em className="text-accent-strong not-italic">한 번만</em> 다시 연결해 주세요.</h1>
      <p className="text-body leading-relaxed text-muted">PC에서 늘 연결을 켰어요. 다시 연결하면 그 뒤로는 PC에서 웹앱을 열어 두지 않아도 돼요.</p>
      <Steps
        steps={[
          <>비트 PC 앞에서 아래 <b>[이 {device} 연결]</b>을 누르세요.</>,
          <>폰과 PC에 같은 숫자 6개가 나오면, PC에 뜬 창에서 <b>[연결]</b>을 누르세요.</>,
        ]}
      />
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.primary} disabled={!!view.waiting} onClick={session.join}>이 {device} 연결</button>
      </div>
    </>
  )
}

function Start({ view, session, uis }: Screen & { uis: boolean }) {
  if (view.rejoin) return <Rejoin view={view} session={session} />
  return (
    <>
      <h1 className={phoneUi.heading}>{uis ? uisWords.pair : '폰으로 청구메모 넣기'}</h1>
      <p className="text-body leading-relaxed text-muted">{uis ? uisWords.pairNote : '비트 PC가 켜져 있으면, 폰에서 메모를 보고 [넣기]를 눌러 그 PC의 비트에 넣을 수 있어요. 처음 한 번만 PC 옆에서 짝을 지어 주세요.'}</p>
      <Steps steps={uis ? [<>{uisWords.pairAt} <b>[폰 연결하기]</b>를 누르세요.</>, ...steps.slice(1)] : steps} />
      {!uis && <p className={phoneUi.note}>환자 이름 · 메모는 잠근 채로만 서버를 지나요. 이 폰과 그 PC만 풀어 볼 수 있고, 폰에는 저장하지 않아요.</p>}
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.primary} disabled={!!view.waiting} onClick={session.join}>이 폰 연결</button>
      </div>
    </>
  )
}

function Pair({ code, session, uis }: { code: string; session: PhoneSession; uis: boolean }) {
  return (
    <>
      <h1 className={phoneUi.heading}>PC 화면의 숫자와 같은지 보세요</h1>
      <div className={`${phoneUi.panel} text-center`}>
        <p className="mt-1.5 text-display font-semibold tracking-widest tabular-nums">{formatCode(code)}</p>
        <p className="text-muted">PC에서 [연결]을 누르기를 기다리는 중…</p>
      </div>
      <p className={phoneUi.note}>숫자가 다르면 PC 창에서 [취소]를 누르고 처음부터 다시 해 주세요.{!uis && ' 숫자가 같아야 이 폰과 그 PC만 메모를 풀어 볼 수 있어요.'}</p>
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.secondary} onClick={session.disconnect}>취소</button>
      </div>
    </>
  )
}

function Contact({ view }: { view: PhoneView }) {
  const away = view.page.kind === 'away'
  const minutes = awayMinutes(view.seen, view.time)
  return (
    <div className={row}>
      <span className="text-muted">비트 PC</span>
      {view.seen && (
        <span>
          <i className={`mr-1.5 inline-block size-2 rounded-float align-middle ${away ? 'bg-warning' : 'bg-positive'}`} />
          {away ? `마지막 답 ${phoneTime(view.seen)}` : minutes ? `켜짐 · ${minutes}분 전 답함` : '켜짐 · 방금 답함'}
        </span>
      )}
    </div>
  )
}

function Away({ view, session }: Screen) {
  return (
    <>
      <h1 className={phoneUi.heading}>비트 PC가 {awayMinutes(view.seen, view.time)}분째 답이 없어요</h1>
      <div className={phoneUi.panel}><Contact view={view} /></div>
      <p className="rounded-float border border-warning-edge bg-warning-soft px-3.5 py-3 text-body leading-relaxed text-warning">{view.always ? ALWAYS_LOOK : 'PC의 청구 탭이 닫혔거나, PC가 잠자기에 들어갔을 수 있어요. PC에서 청구 탭을 다시 열면 저절로 이어져요.'}</p>
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.secondary} onClick={() => session.send({ k: 'ask', q: 'state' })}>다시 확인</button>
        <button type="button" className={phoneUi.ghost} onClick={session.disconnect}>이 폰 연결 끊기</button>
      </div>
    </>
  )
}

/** 자동 승인 켜기 · 끄기(AC-19116.1): ③ · ④ · ⑦ 아래 줄. 태블릿 두 칸에서는 단추가 글 왼쪽이다(시안 tablet.html). short = 넓은 태블릿 위쪽 줄의 한 줄 글(긴 글은 ③에 있다, AC-19123.1) */
function AutoRow({ view, session, wide = false, short = false }: Screen & { wide?: boolean; short?: boolean }) {
  return (
    <div className={`flex items-center gap-3 ${wide ? 'flex-row-reverse justify-end' : 'justify-between px-0.5 pb-1'}`}>
      <div className="min-w-0">
        <b className="block text-lead font-semibold">자동 승인</b>
        <span id="phone-auto" className="mt-0.5 block text-caption leading-normal text-muted">{short ? '켜면 저절로 넣어요' : '켜면 이 화면이 열려 있는 동안 저절로 넣어요. 비트에 있던 메모는 지우고 바꿔요. 규칙 경고가 있는 사람은 빼 두어요.'}</span>
      </div>
      <button type="button" role="switch" aria-label="자동 승인" aria-describedby="phone-auto" aria-checked={view.auto}
        onClick={() => session.setAuto(!view.auto)} className={`flex h-11 shrink-0 cursor-pointer items-center rounded-float px-1.5 ${ds.focusRing}`}>
        <SwitchKnob on={view.auto} />
      </button>
    </div>
  )
}

/** 날 고르기(오늘 · 어제 · 하루 · 기간): ③과 넓은 태블릿의 날짜 단추가 함께 쓴다. from = 처음에 골라져 있을 날 */
function useDayPick(view: PhoneView, from: PhoneSpan | undefined) {
  const today = todayInKorea(new Date(view.time))
  const yesterday = addDays(today, -1)
  const period = view.info?.period
  /** 비트를 저절로 여는 PC: 내원내역 기간과 상관없이 오늘까지 고른다(bit-open AC-19603.3) */
  const opens = view.info?.opens === true
  const pickable = opens ? { to: today } : period
  const inside = (date: string) => !!pickable && date !== '' && (opens || date >= period!.from) && date <= pickable.to
  const [choice, setChoice] = useState<string | null>(from?.day ?? null)
  /** 기간의 끝. 아직 고르지 않았으면 시작과 같다 */
  const [end, setEnd] = useState<string | null>(from?.to ?? null)
  const [picking, setPicking] = useState<'day' | 'range' | null>(from?.to ? 'range' : null)
  const day = choice ?? (inside(yesterday) || !period ? yesterday : inside(today) ? today : period.to)
  const ranged = picking === 'range'
  const to = end ?? day
  // 시작과 끝이 같으면 하루로 부른다(AC-19120.2)
  const span: PhoneSpan = ranged && to !== day ? { day, to } : { day }
  const ready = inside(day) && (span.to === undefined || (inside(span.to) && isListSpan(day, span.to)))
  const loading = view.waiting === 'list'
  const chip = (active: boolean) => `${phoneUi.chip} ${active ? 'border-accent bg-accent-soft font-semibold text-accent-strong' : 'border-line-strong bg-surface text-ink'}`
  const dateInput = (value: string, set: (value: string) => void, label?: string) => pickable && (
    <input type="date" className={ds.input} aria-label={label} min={opens ? undefined : period?.from} max={pickable.to}
      value={value} disabled={loading} onChange={(event) => set(event.target.value)} />
  )
  const fields = (
    <>
      <div className="flex flex-wrap gap-2">
        {[today, yesterday].map((date, i) => (
          <button type="button" key={date} disabled={!inside(date) || loading} aria-pressed={!ranged && date === day}
            className={chip(!ranged && date === day)} onClick={() => { setChoice(date); setPicking(null) }}>
            {i === 0 ? '오늘' : '어제'} <small className="text-caption text-muted">{shortDay(date)}</small>
          </button>
        ))}
        {([['day', '하루 고르기'], ['range', '기간 고르기']] as const).map(([kind, label]) => (
          <button type="button" key={kind} className={chip(picking === kind)} aria-expanded={picking === kind} disabled={!pickable || loading}
            onClick={() => { setPicking(picking === kind ? null : kind); setEnd(null) }}>{label}</button>
        ))}
      </div>
      {picking === 'day' && dateInput(day, setChoice, '하루 고르기')}
      {ranged && (
        <>
          <div className="flex items-end gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-small text-muted">시작{dateInput(day, setChoice)}</label>
            <span className="pb-3 text-muted">~</span>
            <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-small text-muted">끝{dateInput(to, setEnd)}</label>
          </div>
          <p className={phoneUi.note}>기간으로 부르면 자동 승인이 켜져 있어도 저절로 넣지 않아요. 보고 나서 직접 눌러 주세요.</p>
        </>
      )}
    </>
  )
  const loadButton = (session: PhoneSession, onLoad?: () => void) => (
    <button type="button" className={phoneUi.primary} disabled={!ready || !view.info?.ready || !!view.waiting}
      onClick={() => { onLoad?.(); void session.send({ k: 'list', ...span }, ranged) }}>{day && span.to !== '' && spanText(span)} 메모 불러오기</button>
  )
  return { period, opens, loading, span, fields, loadButton }
}

function Home({ view, session }: Screen) {
  const empty = view.page.kind === 'home' ? view.page.empty : undefined
  const { period, opens, loading, span, fields, loadButton } = useDayPick(view, empty)

  return (
    <>
      <h1 className={phoneUi.heading}>어느 날 메모를 넣을까요?</h1>
      <div className={phoneUi.panel}>
        <Contact view={view} />
        <div className={row}>
          <span className="text-muted">비트 내원내역</span>
          {period ? <span>{monthDay(period.from)} ~ {monthDay(period.to)}</span> : opens && <span>닫혀 있음 · 넣을 때 저절로 열어요</span>}
        </div>
      </div>
      {fields}
      <p className={phoneUi.note}>{opens ? '비트가 꺼져 있거나 다른 날짜여도 PC가 저절로 열고 날짜를 맞춰요.' : 'PC 비트의 내원내역 창에 들어 있는 날만 넣을 수 있어요. 다른 날은 PC에서 내원내역 기간을 바꿔 주세요.'}</p>
      {!loading && empty && sameSpan(empty, span) && <p role="status" className={phoneUi.note}>{span.to ? '그 기간에 넣을 메모가 없어요.' : '그날 넣을 메모가 없어요.'}</p>}
      <div className={phoneUi.dock}>
        <AutoRow view={view} session={session} />
        {loadButton(session)}
        <button type="button" className={phoneUi.ghost} onClick={session.disconnect}>이 폰 연결 끊기</button>
      </div>
    </>
  )
}

/** 넓은 태블릿 첫 줄 오른쪽의 날짜 단추(AC-19123.5): 누르면 ③과 같은 고르기가 그 아래에 열린다 */
function DateButton({ view, session, span, open, onOpen }: Screen & { span: PhoneSpan; open: boolean; onOpen(open: boolean): void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) onOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      onOpen(false)
      box.current?.querySelector('button')?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open, onOpen])
  const label = view.waiting === 'list' ? '불러오는 중…' : `${dayLabel(span.day)}${span.to ? ` ~ ${dayLabel(span.to)}` : ''}`
  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={`날짜 고르기 ${label}`} aria-haspopup="dialog" aria-expanded={open} disabled={!!view.waiting}
        className={`${ds.button.compact} pointer-coarse:h-11`} onClick={() => { if (!open) session.openDates(); onOpen(!open) }}>
        <Icon name="cal" size={15} />
        {label}
        <Icon name="chev" size={14} />
      </button>
      {open && <DatePop view={view} session={session} span={span} onClose={() => onOpen(false)} />}
    </div>
  )
}

function DatePop({ view, session, span, onClose }: Screen & { span: PhoneSpan; onClose(): void }) {
  const { fields, loadButton } = useDayPick(view, span)
  return (
    <div role="dialog" aria-label="날짜 고르기" className={`absolute top-full right-0 mt-2 flex w-110 flex-col gap-3 p-4 ${ds.layer}`}>
      <b className="text-lead font-semibold text-ink">어느 날 메모를 넣을까요?</b>
      {fields}
      {loadButton(session, onClose)}
    </div>
  )
}

function Confirm({ center, span, rx, institution, selected, onCancel, onConfirm }: {
  /** 태블릿 두 칸: 아래에서 올라오는 판 대신 화면 가운데 창(AC-19117.5) */
  center: boolean
  span: PhoneSpan
  /** 처방코드로 거른 채면 그 코드와 이름 또는 적은 글(AC-19121.5) */
  rx: string | null
  institution: string
  selected: PhoneItem[]
  onCancel(): void
  onConfirm(): void
}) {
  const sheet = useRef<HTMLDialogElement>(null)
  const swaps = selected.filter(swapsMemo).length
  const warned = selected.filter((item) => item.warns.length > 0).length
  useEffect(() => {
    const element = sheet.current!
    if (element.showModal) element.showModal()
    else element.open = true
    return () => element.close?.()
  }, [])

  return (
    <dialog ref={sheet} aria-labelledby="phone-confirm" onCancel={onCancel}
      className={`fixed max-h-[90dvh] w-full overflow-y-auto rounded-float border-line-strong bg-raised p-0 text-ink backdrop:bg-canvas/70 ${center ? 'inset-0 m-auto max-w-120 border' : 'inset-x-0 top-auto bottom-0 m-0 mx-auto max-w-150 border-t'}`}>
      <div className={`flex flex-col gap-3 ${center ? 'p-5' : 'px-4 pt-2.5 pb-6'}`}>
        {!center && <div className="mx-auto mb-1.5 h-1 w-10 rounded-float bg-line-strong" />}
        <h2 id="phone-confirm" className="text-title font-semibold">비트에 청구메모를 넣을까요?</h2>
        <div className={phoneUi.panel}>
          <div className={row}><span className="text-muted">날짜</span><span>{weekDay(span.day)}{span.to && ` ~ ${weekDay(span.to)}`}</span></div>
          {rx && <div className={row}><span className="shrink-0 text-muted">처방코드</span><span className="min-w-0 text-right break-words">{rx}</span></div>}
          <div className={row}><span className="text-muted">사람</span><span>{selected.length}명</span></div>
          {swaps > 0 && <div className={row}><span className="text-muted">비트 메모 바꿈</span><span>{swaps}명</span></div>}
          {warned > 0 && <div className={row}><span className="text-muted">규칙 경고</span><span>{warned}명</span></div>}
          <div className={row}><span className="text-muted">기관기호</span><span>{institution.slice(0, -4)}****</span></div>
        </div>
        <ul className="list-disc pl-5 text-body leading-relaxed text-muted">
          {selected.some(extraSummary) && <li>고른 특정내역 · 상병도 함께 넣어요.</li>}
          {swaps > 0 && <li>비트에 다른 메모가 있는 {swaps}명은 그 메모를 지우고 새 메모로 바꿔요.</li>}
          {warned > 0 && <li>규칙 경고가 있는 {warned}명도 함께 넣어요.</li>}
          <li>넣는 동안 그 PC 화면이 저절로 움직여요. PC 옆에 사람이 있으면 마우스를 놓아 달라고 해 주세요.</li>
        </ul>
        <div className={center ? 'grid grid-cols-[1fr_2fr] gap-2.5' : 'flex flex-col gap-3'}>
          <button type="button" className={phoneUi.primary} onClick={onConfirm}>넣기</button>
          <button type="button" className={`${phoneUi.secondary} ${center ? 'order-first' : ''}`} onClick={onCancel}>취소</button>
        </div>
      </div>
    </dialog>
  )
}

function Summary({ count, check, done, swaps = 0 }: { count: number; check: number; done?: number; swaps?: number }) {
  return (
    <div className="flex flex-wrap gap-2">
      {done === undefined
        ? <span className={`${phoneUi.pill} border-positive-edge bg-positive-soft text-positive`}>넣음 {count}</span>
        : <span className={`${phoneUi.pill} border-accent-rim bg-accent-soft text-accent-strong`}>넣기 {count}</span>}
      <span className={`${phoneUi.pill} border-warning-edge bg-warning-soft text-warning`}>확인 필요 {check}</span>
      {swaps > 0 && <span className={`${phoneUi.pill} border-warning-edge bg-warning-soft text-warning`}>비트 메모 바꿈 {swaps}</span>}
      {done !== undefined && <span className={`${phoneUi.pill} border-positive-edge bg-positive-soft text-positive`}>이미 넣음 {done}</span>}
    </div>
  )
}

/**
 * 목록의 모양: 폰 한 줄 · 태블릿 두 칸(split, 창 768부터, AC-19117.1) · 컴퓨터처럼(desk, 창 1180부터, AC-19123.1).
 * 태블릿은 화면 짧은 변이 600 이상이다(가로로 돌린 폰은 짧은 변이 400쯤이다).
 * 창 높이나 방향으로 재지 않는다: 글 칸을 눌러 자판이 올라오면 창이 낮아지는 기기가 있다
 */
type Shape = 'phone' | 'split' | 'desk'
const shapeNow = (): Shape =>
  window.innerWidth < 768 || Math.min(window.screen.width, window.screen.height) < 600 ? 'phone' : window.innerWidth < 1180 ? 'split' : 'desk'
const phoneShape = (): Shape => 'phone'
function watchSize(change: () => void) {
  window.addEventListener('resize', change)
  return () => window.removeEventListener('resize', change)
}
/** 고치는 중 · 확인 창(held)에는 돌려도 모양을 바꾸지 않는다: 바꾸면 쓰던 글이 사라진다(AC-19117.3) */
function useShape(held: boolean) {
  const live = useSyncExternalStore(watchSize, shapeNow, phoneShape)
  const [shape, setShape] = useState(live)
  if (!held && shape !== live) setShape(live)
  return held ? shape : live
}

function MemoList({ view, session, page }: Screen & { page: Extract<PhoneView['page'], { kind: 'list' }> }) {
  const { items, counts } = page.list
  const span = spanOf(page.list)
  const [edit, setEdit] = useState<{ listId: number; id: string } | null>(null)
  /** 태블릿 오른쪽에 보이는 사람. 새 목록에서도 이어지고, 없으면 첫 사람이다 */
  const [picked, setPicked] = useState<string | null>(null)
  /** [앞 분] · [다음 분]으로 마지막에 넘겨 온 사람 */
  const [stepped, setStepped] = useState<string | null>(null)
  /** 저장하지 않은 고친 글. 같은 글인지만 본다 */
  const [draft, setDraft] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  /** 날짜 단추를 눌러 고르기가 열려 있다(AC-19123.5) */
  const [dating, setDating] = useState(false)
  /** 처방코드로 거르기(REQ-19121): 적은 글과 누른 칩 */
  const [filter, setFilter] = useState<{ listId: number; typed: string; code: string | null }>({ listId: page.id, typed: '', code: null })
  const found = pickByCode(items, filter)
  // 새 목록에 그 처방이 있는 사람이 없어졌으면 푼다(AC-19121.7). 사람이 적어서 아무도 없는 것은 그대로 둔다
  if (filter.listId !== page.id) setFilter(found.shown.length ? { ...filter, listId: page.id } : { listId: page.id, typed: '', code: null })
  const { shown, on: filtering } = found
  const institution = view.info?.institution
  const editing = edit?.listId === page.id ? items.find((item) => item.id === edit.id) : null
  const selected = items.filter((item) => isOn(view.choices, item))
  /** 넣을 사람: 보이는 사람 가운데 켜진 사람(AC-19121.4) */
  const going = shown.filter((item) => isOn(view.choices, item))
  const all = shown.length > 0 && going.length === shown.length
  const dirty = draft !== null
  // 폰 고치기는 열려만 있어도 고치는 중이다
  const text = draft ?? (editing ? '' : null)
  const busy = text !== null || confirm
  const held = busy || dating
  const shape = useShape(held)
  const desk = shape === 'desk'
  const split = shape !== 'phone'
  useEffect(() => {
    session.hold(held, text)
    return () => session.hold(false)
  }, [session, held, text])
  useEffect(() => session.filter(filtering), [session, filtering])
  // 두 칸은 위에 붙는 묶음 바로 아래를 꽉 채운다: 목록이 오면 그 자리로 한 번 민다(design.md 3차)
  const panes = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (split) panes.current?.closest('section')?.scrollIntoView?.({ block: 'start' })
  }, [split, desk])
  /** ↑ · ↓(REQ-19122): 태블릿은 [앞 분] · [다음 분]처럼 고른 사람을, 폰은 카드의 초점을 옮긴다 */
  const move = (step: 1 | -1) => {
    const lines = [...(panes.current?.querySelectorAll<HTMLElement>('[data-person]') ?? [])]
    const focus = (line?: HTMLElement) => line?.querySelector('button')?.focus({ preventScroll: true })
    const from = lines.findIndex((line) => line.contains(document.activeElement))
    if (split) {
      const to = Math.max(0, shown.findIndex((item) => item.id === picked)) + step
      if (!shown[to]) return
      setPicked(shown[to].id)
      setStepped(shown[to].id)
      if (from >= 0) focus(lines[to])
      return
    }
    // 초점이 카드에 없으면 화면에 보이는(위에 붙은 머리에 다 가리지 않은) 첫 카드부터
    const seen = lines.findIndex((line) => line.getBoundingClientRect().bottom > (parseFloat(getComputedStyle(line).scrollMarginTop) || 0))
    const first = seen < 0 ? lines.length : seen
    const next = lines[from >= 0 ? from + step : step > 0 ? first : first - 1]
    focus(next)
    next?.scrollIntoView?.({ block: 'start' })
  }
  // 계정 메뉴 · 전체 메뉴 · 공지 · 보는 의원 창이 떠 있으면 키를 그쪽에 둔다(AC-19122.3)
  useSplitKeys({ enabled: !held && !view.waiting, onMove: move, held: () => document.querySelector('[role="dialog"], [role="menu"]') !== null })
  const insert = () => void session.send({ k: 'input', ...span, items: going.map(({ id, c }) => ({ id, c })) })

  if (editing) {
    return <PhoneEdit item={editing} saving={view.waiting === 'edit'} onDraft={setDraft}
      onCancel={() => { setEdit(null); session.giveUp() }}
      onSave={(changes) => session.send({ k: 'edit', ...span, id: editing.id, ...changes })} />
  }

  const title = <>{spanText(span)} · 넣을 메모 <em className="text-accent-strong not-italic">{counts.go}명</em></>
  const summary = <Summary count={selected.length} check={counts.check} done={counts.done} swaps={selected.filter(swapsMemo).length} />
  const allButton = (look: string) => (
    <button type="button" className={`${phoneUi.secondary} shrink-0 ${look}`} disabled={!shown.length || !!view.waiting}
      onClick={() => session.toggleAll(shown, !all)}>{all ? '모두 끄기' : '모두 켜기'}</button>
  )
  const insertButton = (
    <button type="button" className={phoneUi.primary} disabled={!going.length || !institution || !!view.waiting}
      onClick={() => view.auto && !filtering && !page.byRange ? insert() : setConfirm(true)}>{filtering && `${found.picked?.code ?? filter.typed.trim()} `}{going.length}명 비트에 넣기</button>
  )
  const codes = items.some((item) => item.rx.length > 0) && (
    <PhoneCodes wide={split} bar={desk} total={items.length} typed={filter.typed} found={found}
      onType={(typed) => setFilter({ listId: page.id, typed, code: null })} onCode={(code) => setFilter({ ...filter, code })} />
  )
  const others = (look: string) => filtering && <p className={`${phoneUi.note} ${look}`}>다른 처방 {selected.length - going.length}명은 넣지 않아요. 켜고 끈 것은 그대로 남아요.</p>
  /** 보이는 사람들. 기간 목록이면 날이 바뀌는 자리에 날 줄을 둔다(AC-19120.4) */
  const people = (line: (date: string, count: number) => ReactNode, person: (item: PhoneItem) => ReactNode) => shown.map((item, i) => (
    <Fragment key={item.id}>
      {span.to && item.date !== shown[i - 1]?.date && line(item.date, shown.filter(({ date }) => date === item.date).length)}
      {person(item)}
    </Fragment>
  ))
  const sheet = confirm && institution && (
    <Confirm center={split} span={span} rx={filtering ? (found.picked ? `${found.picked.code} ${found.picked.name}` : filter.typed.trim()) : null} institution={institution} selected={going} onCancel={() => setConfirm(false)}
      onConfirm={() => {
        setConfirm(false)
        insert()
      }} />
  )

  if (shape !== 'phone') {
    const at = Math.max(0, shown.findIndex((item) => item.id === picked))
    /** 거르기에 아무도 없으면 없다 */
    const person: PhoneItem | undefined = shown[at]
    // 누르지 않고 보이던 첫 사람도 고른 것이다: 새 목록의 차례가 바뀌어도 그 사람을 이어 보인다(AC-19117.4)
    if (person && picked !== person.id) setPicked(person.id)
    const go = (to: number) => shown[to] && (() => { setPicked(shown[to].id); setStepped(shown[to].id) })
    /** 두 모양의 줄 · 자세히가 함께 받는 것 */
    const lineOf = (item: PhoneItem) => ({
      item, on: isOn(view.choices, item), selected: item === person, follow: item === person && item.id === stepped,
      onSelect: () => setPicked(item.id), onToggle: () => session.toggle(item),
    })
    const detailOf = (item: PhoneItem) => ({
      item, locked: !!view.waiting || confirm, saving: view.waiting === 'edit',
      onPrev: go(at - 1), onNext: go(at + 1), onDraft: setDraft, onReset: session.giveUp,
      onSave: (changes: PhoneChanges) => void session.send({ k: 'edit', ...span, id: item.id, ...changes }),
    })
    if (desk) {
      return (
        <div ref={panes} data-split="" data-desk="" data-wide-page="" className="flex min-h-0 flex-1 flex-col gap-2.5">
          {/* 날짜 고르기가 아래 칸 위에 뜬다. 위에 붙은 머리(z-10)보다는 아래다 */}
          <div inert={busy} className={`relative z-1 shrink-0 ${dirty ? 'opacity-40' : ''}`}>
            <ClaimNav current="/claim"
              steps={<div className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><h1 className="text-title font-semibold text-ink">{title}</h1>{summary}</div>}
              aside={<DateButton view={view} session={session} span={span} open={dating} onOpen={setDating} />} />
          </div>
          <div inert={busy} className={`${ds.panel} flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1.5 px-4 py-2 ${dirty ? 'opacity-40' : ''}`}>
            <div className="flex min-w-0 flex-1">{codes}</div>
            <AutoRow wide short view={view} session={session} />
            <div className="w-56 shrink-0">{insertButton}</div>
            {others('basis-full')}
          </div>
          <div className={`${ds.panel} isolate grid min-h-0 flex-1 grid-cols-[clamp(17rem,20%,21rem)_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-clip`}>
            <div inert={!!view.waiting || busy} className={`flex min-h-0 flex-col border-r border-line ${dirty ? 'opacity-40' : ''}`}>
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line py-1.5 pr-2.5 pl-4">
                <span className="text-small font-semibold text-ink">입력할 사람 <small className="text-caption font-normal text-muted">{shown.length}명</small></span>
                {allButton('w-auto! min-h-10! px-3! text-small!')}
              </div>
              <ul aria-label="넣을 메모" className="min-h-0 flex-1 list-none overflow-y-auto overscroll-contain">
                {people(
                  (date, count) => <li className="border-b border-line px-4 pt-2.5 pb-1.5"><DayLine day={date} count={count} /></li>,
                  (item) => <DeskRow {...lineOf(item)} no={shown.indexOf(item) + 1} />,
                )}
              </ul>
            </div>
            {person && <DeskDetail key={`${page.id}:${person.id}`} {...detailOf(person)} index={at + 1} total={shown.length} />}
          </div>
          {sheet}
        </div>
      )
    }
    return (
      <div ref={panes} data-split="" data-wide-page="" className="flex min-h-0 flex-1 flex-col overflow-clip rounded-card border border-line">
        <div className="grid min-h-0 flex-1 grid-cols-[300px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] lg:grid-cols-[clamp(340px,31%,392px)_minmax(0,1fr)]">
          <div inert={!!view.waiting || held} className={`flex min-h-0 flex-col border-r border-line ${dirty ? 'opacity-40' : ''}`}>
            <div className="flex flex-col gap-2.5 border-b border-line px-3.5 pt-4 pb-3">
              <h1 className="text-title font-semibold text-ink">{title}</h1>
              {summary}
              <div className="flex items-center justify-between gap-2">
                <span className={phoneUi.note}>누르면 자세히 나와요</span>
                {allButton('w-auto! min-h-11!')}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {codes && <div className="border-b border-line p-3">{codes}</div>}
              <ul aria-label="넣을 메모" className="list-none">
                {people(
                  (date, count) => <li className="border-b border-line px-3.5 pt-3 pb-1.5"><DayLine day={date} count={count} /></li>,
                  (item) => (
                    <PhoneRow {...lineOf(item)} />
                  ),
                )}
              </ul>
            </div>
          </div>
          {/* 새 목록이 오면(저장 뒤 포함) 받은 글로 새로 그린다 */}
          {person && (
            <PhoneDetail key={`${page.id}:${person.id}`} {...detailOf(person)} />
          )}
        </div>
        {/* 고치는 중에는 붙이지 않는다: 잠긴 줄이 [저장] 줄을 가리지 않게 */}
        <div data-foot="" inert={held} className={`flex items-center gap-5 border-t border-line bg-canvas px-4 py-3 ${dirty ? 'opacity-40' : 'sticky bottom-0 z-10'}`}>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5"><AutoRow wide view={view} session={session} />{others('')}</div>
          <div className="w-56 shrink-0 lg:w-72">{insertButton}</div>
        </div>
        {sheet}
      </div>
    )
  }

  return (
    <>
      <h1 className={phoneUi.heading}>{title}</h1>
      {summary}
      <div ref={panes} className="flex flex-col gap-3.5" inert={!!view.waiting || confirm}>
        {codes}
        {people(
          (date, count) => <DayLine day={date} count={count} />,
          (item) => (
            <PhoneCard item={item} on={isOn(view.choices, item)} onToggle={() => session.toggle(item)}
              onEdit={() => setEdit({ listId: page.id, id: item.id })} />
          ),
        )}
      </div>
      <p className={phoneUi.note}>메모를 누르면 청구메모 · 특정내역 · 상병을 고칠 수 있어요.</p>
      <div className={`${phoneUi.dock} border-t border-line`}>
        <AutoRow view={view} session={session} />
        {others('text-center')}
        <div className="flex gap-2">
          {allButton('max-w-30')}
          {insertButton}
        </div>
      </div>
      {sheet}
    </>
  )
}

function Content({ view, session, uis }: Screen & { uis: boolean }) {
  const { page } = view
  switch (page.kind) {
    case 'start': return <Start view={view} session={session} uis={uis} />
    case 'pair': return <Pair code={page.code} session={session} uis={uis} />
    case 'home': return <Home view={view} session={session} />
    case 'away': return <Away view={view} session={session} />
    // 다른 날짜(기간)의 목록이면 거르기 · 고른 사람을 처음부터 둔다(AC-19121.7)
    case 'list': return <MemoList key={`${page.list.day} ${page.list.to}`} view={view} session={session} page={page} />
    case 'run': {
      const { done, total } = page.run
      const stopping = view.waiting === 'stop'
      return (
        <>
          <h1 className={phoneUi.heading}>PC가 비트에 넣고 있어요</h1>
          {/* 진행 고리: 청구 메모 고리와 같은 data-ring(globals.css 원뿔 채우기). 청구 소스는 그림 태그를 직접 그리지 않는다(AC-408.2) */}
          <div data-ring="" style={{ '--to': String(done / Math.max(1, total)) } as CSSProperties} className="mx-auto mt-4 mb-1.5 grid size-37.5 place-items-center">
            <span style={ROUND} className="grid size-31 place-items-center bg-canvas text-center text-heading font-semibold tabular-nums">
              <span>{done} / {total}<small className="block text-small font-normal text-muted">명</small></span>
            </span>
          </div>
          {page.name && <PhoneRunName name={page.name} />}
          <p className={`${phoneUi.note} text-center`}>폰 화면을 꺼도 PC는 계속 넣어요. 다시 열면 이어서 보여요.</p>
          <div className={phoneUi.dock}>
            <button type="button" className={phoneUi.danger} disabled={stopping} onClick={() => session.send({ k: 'stop' })}>
              {stopping ? '멈추는 중…' : '멈추기'}
            </button>
          </div>
        </>
      )
    }
    case 'done': {
      const { entered, lines, left } = page.result
      return (
        <>
          <h1 className={phoneUi.heading}><em className="text-accent-strong not-italic">{entered}명</em> 넣었어요</h1>
          {/* 멈춰서 넣지 못하고 남은 사람(left)도 PC에서 확인할 사람이다([이어서 하기]) */}
          <Summary count={entered} check={lines.length + (left > 0 ? left : 0)} />
          <div className="flex flex-col gap-2">
            {lines.map((line) => <PhoneDoneRow key={line.id} line={line} />)}
          </div>
          {/* 이어 주는 쪽이 넣은 결과는 PC 청구 탭의 입력 결과에 없다(specs/phone-always AC-19706.5) */}
          <p className={phoneUi.note}>{view.always ? '확인 필요한 사람은 PC 청구 탭에 아직 안 넣은 사람으로 남아요.' : '확인 필요한 사람은 PC 청구 탭의 입력 결과에도 그대로 남아요.'}</p>
          <div className={phoneUi.dock}>
            <AutoRow view={view} session={session} />
            <button type="button" className={phoneUi.primary} onClick={session.home}>다른 날 넣기</button>
          </div>
        </>
      )
    }
  }
}

/** 늘 연결 PC면 '답 없음' 번호의 고치는 법만 바꾼다(specs/phone-always AC-19706.1) */
function PhoneError({ code, always }: { code: ErrorCode; always: boolean }) {
  const info = always ? ALWAYS_AWAY[code] : undefined
  return info ? <InfoError code={code} info={info} /> : <ErrorCard code={code} />
}

export function PhoneMemo({ keys, server, client, ticks, now, onPaired, emr = 'bit' }: PhonePorts & { emr?: PhoneEmr }) {
  const [screen, setScreen] = useState<Screen | null>(null)
  useEffect(() => {
    const session = createSession({ keys, server, client, ticks, now, onPaired }, (view) => setScreen({ view, session }))
    void session.start()
    return session.close
  }, [keys, server, client, ticks, now, onPaired])

  return (
    // 한 줄 모양은 720 너비로 가운데. 태블릿 두 칸은 앱 폭을 다 쓰고, 위에 붙는 묶음(117)과 위아래 8을 뺀 화면 높이를 꽉 채운다
    <section className="mx-auto flex min-h-[calc(100svh-12rem)] w-full max-w-180 min-w-0 flex-col gap-3.5 text-ink has-[[data-split]]:h-[max(22rem,calc(100dvh-133px))] has-[[data-split]]:min-h-0 has-[[data-split]]:max-w-none scroll-mt-[125px]" aria-busy={!screen}>
      {screen?.view.error && <PhoneError code={phoneCode(emr, screen.view.error)} always={screen.view.always} />}
      {screen && <Content {...screen} uis={emr === 'uisarang'} />}
    </section>
  )
}
