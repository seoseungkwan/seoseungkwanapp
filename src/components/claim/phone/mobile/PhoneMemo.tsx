'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { addDays, todayInKorea, weekdayOf } from '@/lib/analytics/dates'
import { awayMinutes } from '@/lib/phoneLink/poll'
import { formatCode } from '@/lib/phoneMemo/crypto'
import type { PhoneItem } from '@/types/phoneMemo'
import { extraSummary, PhoneCard, PhoneDoneRow, PhoneEdit, PhoneRunName, swapsMemo, SwitchKnob } from '../../rows/PhoneRows'
import { PhoneDetail, PhoneRow } from '../../rows/PhoneSplit'
import { monthDay, phoneUi, shortDay } from './phoneUi'
import { createSession, isOn, type PhonePorts, type PhoneSession, type PhoneView } from './session'

const ROUND = { borderRadius: '50%' } as const

type Screen = { view: PhoneView; session: PhoneSession }
const row = 'flex items-center justify-between gap-2.5'
const steps = [
  <>비트 PC에서 웹앱 <b>청구</b> 탭을 열고 <b>[폰 연결하기]</b>를 누르세요.</>,
  <>아래 <b>[이 폰 연결]</b>을 누르세요.</>,
  <>폰과 PC에 같은 숫자 6개가 나오면, PC에 뜬 창에서 <b>[연결]</b>을 누르세요.</>,
]

function Start({ view, session }: Screen) {
  return (
    <>
      <h1 className={phoneUi.heading}>폰으로 청구메모 넣기</h1>
      <p className="text-body leading-relaxed text-muted">비트 PC가 켜져 있으면, 폰에서 메모를 보고 [넣기]를 눌러 그 PC의 비트에 넣을 수 있어요. 처음 한 번만 PC 옆에서 짝을 지어 주세요.</p>
      <ol className={`${ds.panel} flex list-none flex-col gap-3 p-3.5`}>
        {steps.map((step, i) => (
          <li className="flex gap-3 text-body leading-relaxed" key={i}>
            <span className="grid size-6 shrink-0 place-items-center rounded-float border border-accent-rim bg-accent-soft text-small font-semibold text-accent-strong">{i + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      <p className={phoneUi.note}>환자 이름 · 메모는 잠근 채로만 서버를 지나요. 이 폰과 그 PC만 풀어 볼 수 있고, 폰에는 저장하지 않아요.</p>
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.primary} disabled={!!view.waiting} onClick={session.join}>이 폰 연결</button>
      </div>
    </>
  )
}

function Pair({ code, session }: { code: string; session: PhoneSession }) {
  return (
    <>
      <h1 className={phoneUi.heading}>PC 화면의 숫자와 같은지 보세요</h1>
      <div className={`${phoneUi.panel} text-center`}>
        <p className="mt-1.5 text-display font-semibold tracking-widest tabular-nums">{formatCode(code)}</p>
        <p className="text-muted">PC에서 [연결]을 누르기를 기다리는 중…</p>
      </div>
      <p className={phoneUi.note}>숫자가 다르면 PC 창에서 [취소]를 누르고 처음부터 다시 해 주세요. 숫자가 같아야 이 폰과 그 PC만 메모를 풀어 볼 수 있어요.</p>
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.secondary} onClick={session.disconnect}>취소</button>
      </div>
    </>
  )
}

const clock = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
function lastAnswer(seen: string) {
  // 한국어 로캘이 없는 기기에서도 AM/PM 대신 시안의 오전 · 오후로 보인다.
  const [hour, minute] = clock.format(new Date(seen)).split(':')
  const h = Number(hour)
  return `마지막 답 ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${minute}`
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
          {away ? lastAnswer(view.seen) : minutes ? `켜짐 · ${minutes}분 전 답함` : '켜짐 · 방금 답함'}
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
      <p className="rounded-float border border-warning-edge bg-warning-soft px-3.5 py-3 text-body leading-relaxed text-warning">PC의 청구 탭이 닫혔거나, PC가 잠자기에 들어갔을 수 있어요. PC에서 청구 탭을 다시 열면 저절로 이어져요.</p>
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.secondary} onClick={() => session.send({ k: 'ask', q: 'state' })}>다시 확인</button>
        <button type="button" className={phoneUi.ghost} onClick={session.disconnect}>이 폰 연결 끊기</button>
      </div>
    </>
  )
}

/** 자동 승인 켜기 · 끄기(AC-19116.1): ③ · ④ · ⑦ 아래 줄. 태블릿 두 칸에서는 단추가 글 왼쪽이다(시안 tablet.html) */
function AutoRow({ view, session, wide = false }: Screen & { wide?: boolean }) {
  return (
    <div className={`flex items-center gap-3 ${wide ? 'flex-row-reverse justify-end' : 'justify-between px-0.5 pb-1'}`}>
      <div className="min-w-0">
        <b className="block text-lead font-semibold">자동 승인</b>
        <span id="phone-auto" className="mt-0.5 block text-caption leading-normal text-muted">켜면 이 화면이 열려 있는 동안 저절로 넣어요. 비트에 있던 메모는 지우고 바꿔요. 규칙 경고가 있는 사람은 빼 두어요.</span>
      </div>
      <button type="button" role="switch" aria-label="자동 승인" aria-describedby="phone-auto" aria-checked={view.auto}
        onClick={() => session.setAuto(!view.auto)} className={`flex h-11 shrink-0 cursor-pointer items-center rounded-float px-1.5 ${ds.focusRing}`}>
        <SwitchKnob on={view.auto} />
      </button>
    </div>
  )
}

function Home({ view, session }: Screen) {
  const today = todayInKorea(new Date(view.time))
  const yesterday = addDays(today, -1)
  const period = view.info?.period
  const inside = (date: string) => !!period && date >= period.from && date <= period.to
  const emptyDay = view.page.kind === 'home' ? view.page.emptyDay : undefined
  const [choice, setChoice] = useState<string | null>(emptyDay ?? null)
  const [picking, setPicking] = useState(false)
  const day = choice ?? (inside(yesterday) || !period ? yesterday : inside(today) ? today : period.to)
  const loading = view.waiting === 'list'
  const chip = (active: boolean) => `${phoneUi.chip} ${active ? 'border-accent bg-accent-soft font-semibold text-accent-strong' : 'border-line-strong bg-surface text-ink'}`

  return (
    <>
      <h1 className={phoneUi.heading}>어느 날 메모를 넣을까요?</h1>
      <div className={phoneUi.panel}>
        <Contact view={view} />
        <div className={row}>
          <span className="text-muted">비트 내원내역</span>
          {period && <span>{monthDay(period.from)} ~ {monthDay(period.to)}</span>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {[today, yesterday].map((date, i) => (
          <button type="button" key={date} disabled={!inside(date) || loading} aria-pressed={date === day}
            className={chip(date === day)} onClick={() => { setChoice(date); setPicking(false) }}>
            {i === 0 ? '오늘' : '어제'} <small className="text-caption text-muted">{shortDay(date)}</small>
          </button>
        ))}
        <button type="button" className={chip(picking)} aria-expanded={picking} disabled={!period || loading}
          onClick={() => setPicking(!picking)}>날짜 고르기</button>
      </div>
      {picking && period && (
        <input type="date" className={ds.input} aria-label="날짜 고르기" min={period.from} max={period.to}
          value={day} disabled={loading} onChange={(event) => setChoice(event.target.value)} />
      )}
      <p className={phoneUi.note}>PC 비트의 내원내역 창에 들어 있는 날만 넣을 수 있어요. 다른 날은 PC에서 내원내역 기간을 바꿔 주세요.</p>
      {!loading && emptyDay === day && <p role="status" className={phoneUi.note}>그날 넣을 메모가 없어요.</p>}
      <div className={phoneUi.dock}>
        <AutoRow view={view} session={session} />
        <button type="button" className={phoneUi.primary} disabled={!inside(day) || !view.info?.ready || !!view.waiting}
          onClick={() => session.send({ k: 'list', day })}>{day && monthDay(day)} 메모 불러오기</button>
        <button type="button" className={phoneUi.ghost} onClick={session.disconnect}>이 폰 연결 끊기</button>
      </div>
    </>
  )
}

function Confirm({ center, day, institution, selected, onCancel, onConfirm }: {
  /** 태블릿 두 칸: 아래에서 올라오는 판 대신 화면 가운데 창(AC-19117.5) */
  center: boolean
  day: string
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
          <div className={row}><span className="text-muted">날짜</span><span>{monthDay(day)}({'월화수목금토일'[weekdayOf(day) - 1]})</span></div>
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

// 태블릿 두 칸(AC-19117.1): 창이 768 이상이고 화면 짧은 변이 600 이상(가로로 돌린 폰은 짧은 변이 400쯤이다).
// 창 높이로 재지 않는다: 글 칸을 눌러 자판이 올라오면 창이 낮아지는 기기가 있다
const isWide = () => window.innerWidth >= 768 && Math.min(window.screen.width, window.screen.height) >= 600
const notWide = () => false
function watchSize(change: () => void) {
  window.addEventListener('resize', change)
  return () => window.removeEventListener('resize', change)
}
/** 고치는 중 · 확인 창(held)에는 돌려도 모양을 바꾸지 않는다: 바꾸면 쓰던 글이 사라진다(AC-19117.3) */
function useSplit(held: boolean) {
  const wide = useSyncExternalStore(watchSize, isWide, notWide)
  const [split, setSplit] = useState(wide)
  if (!held && split !== wide) setSplit(wide)
  return held ? split : wide
}

function MemoList({ view, session, page }: Screen & { page: Extract<PhoneView['page'], { kind: 'list' }> }) {
  const { items, counts, day } = page.list
  const [edit, setEdit] = useState<{ listId: number; id: string } | null>(null)
  /** 태블릿 오른쪽에 보이는 사람. 새 목록에서도 이어지고, 없으면 첫 사람이다 */
  const [picked, setPicked] = useState<string | null>(null)
  /** 저장하지 않은 고친 글. 같은 글인지만 본다 */
  const [draft, setDraft] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const institution = view.info?.institution
  const editing = edit?.listId === page.id ? items.find((item) => item.id === edit.id) : null
  const selected = items.filter((item) => isOn(view.choices, item))
  const all = selected.length === items.length
  const dirty = draft !== null
  // 폰 고치기는 열려만 있어도 고치는 중이다
  const text = draft ?? (editing ? '' : null)
  const held = text !== null || confirm
  const split = useSplit(held)
  useEffect(() => {
    session.hold(held, text)
    return () => session.hold(false)
  }, [session, held, text])
  // 두 칸은 위에 붙는 묶음 바로 아래를 꽉 채운다: 목록이 오면 그 자리로 한 번 민다(design.md 3차)
  const panes = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (split) panes.current?.closest('section')?.scrollIntoView?.({ block: 'start' })
  }, [split])
  const insert = () => void session.send({ k: 'input', day, items: selected.map(({ id, c }) => ({ id, c })) })

  if (editing) {
    return <PhoneEdit item={editing} saving={view.waiting === 'edit'} onDraft={setDraft}
      onCancel={() => { setEdit(null); session.giveUp() }}
      onSave={(changes) => session.send({ k: 'edit', day, id: editing.id, ...changes })} />
  }

  const title = <>{monthDay(day)} · 넣을 메모 <em className="text-accent-strong not-italic">{counts.go}명</em></>
  const summary = <Summary count={selected.length} check={counts.check} done={counts.done} swaps={selected.filter(swapsMemo).length} />
  const allButton = (look: string) => (
    <button type="button" className={`${phoneUi.secondary} shrink-0 ${look}`} disabled={!!view.waiting}
      onClick={() => session.toggleAll(items, !all)}>{all ? '모두 끄기' : '모두 켜기'}</button>
  )
  const insertButton = (
    <button type="button" className={phoneUi.primary} disabled={!selected.length || !institution || !!view.waiting}
      onClick={() => view.auto ? insert() : setConfirm(true)}>{selected.length}명 비트에 넣기</button>
  )
  const sheet = confirm && institution && (
    <Confirm center={split} day={day} institution={institution} selected={selected} onCancel={() => setConfirm(false)}
      onConfirm={() => {
        setConfirm(false)
        insert()
      }} />
  )

  if (split) {
    const at = Math.max(0, items.findIndex((item) => item.id === picked))
    const shown = items[at]
    // 누르지 않고 보이던 첫 사람도 고른 것이다: 새 목록의 차례가 바뀌어도 그 사람을 이어 보인다(AC-19117.4)
    if (picked !== shown.id) setPicked(shown.id)
    const go = (to: number) => items[to] && (() => setPicked(items[to].id))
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
            <ul aria-label="넣을 메모" className="min-h-0 flex-1 list-none overflow-y-auto">
              {items.map((item) => (
                <PhoneRow key={item.id} item={item} on={isOn(view.choices, item)} selected={item === shown}
                  onSelect={() => setPicked(item.id)} onToggle={() => session.toggle(item)} />
              ))}
            </ul>
          </div>
          {/* 새 목록이 오면(저장 뒤 포함) 받은 글로 새로 그린다 */}
          <PhoneDetail key={`${page.id}:${shown.id}`} item={shown} locked={!!view.waiting || confirm} saving={view.waiting === 'edit'}
            onPrev={go(at - 1)} onNext={go(at + 1)} onDraft={setDraft} onReset={session.giveUp}
            onSave={(changes) => session.send({ k: 'edit', day, id: shown.id, ...changes })} />
        </div>
        {/* 고치는 중에는 붙이지 않는다: 잠긴 줄이 [저장] 줄을 가리지 않게 */}
        <div data-foot="" inert={held} className={`flex items-center gap-5 border-t border-line bg-canvas px-4 py-3 ${dirty ? 'opacity-40' : 'sticky bottom-0 z-10'}`}>
          <div className="min-w-0 flex-1"><AutoRow wide view={view} session={session} /></div>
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
      <div className="flex flex-col gap-3.5" inert={!!view.waiting || confirm}>
        {items.map((item) => (
          <PhoneCard key={item.id} item={item} on={isOn(view.choices, item)} onToggle={() => session.toggle(item)}
            onEdit={() => setEdit({ listId: page.id, id: item.id })} />
        ))}
      </div>
      <p className={phoneUi.note}>메모를 누르면 청구메모 · 특정내역 · 상병을 고칠 수 있어요.</p>
      <div className={`${phoneUi.dock} border-t border-line`}>
        <AutoRow view={view} session={session} />
        <div className="flex gap-2">
          {allButton('max-w-30')}
          {insertButton}
        </div>
      </div>
      {sheet}
    </>
  )
}

function Content({ view, session }: Screen) {
  const { page } = view
  switch (page.kind) {
    case 'start': return <Start view={view} session={session} />
    case 'pair': return <Pair code={page.code} session={session} />
    case 'home': return <Home view={view} session={session} />
    case 'away': return <Away view={view} session={session} />
    case 'list': return <MemoList view={view} session={session} page={page} />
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
          <p className={phoneUi.note}>확인 필요한 사람은 PC 청구 탭의 입력 결과에도 그대로 남아요.</p>
          <div className={phoneUi.dock}>
            <AutoRow view={view} session={session} />
            <button type="button" className={phoneUi.primary} onClick={session.home}>다른 날 넣기</button>
          </div>
        </>
      )
    }
  }
}

export function PhoneMemo({ keys, server, client, ticks, now, onPaired }: PhonePorts) {
  const [screen, setScreen] = useState<Screen | null>(null)
  useEffect(() => {
    const session = createSession({ keys, server, client, ticks, now, onPaired }, (view) => setScreen({ view, session }))
    void session.start()
    return session.close
  }, [keys, server, client, ticks, now, onPaired])

  return (
    // 한 줄 모양은 720 너비로 가운데. 태블릿 두 칸은 앱 폭을 다 쓰고, 위에 붙는 묶음(117)과 위아래 8을 뺀 화면 높이를 꽉 채운다
    <section className="mx-auto flex min-h-[calc(100svh-12rem)] w-full max-w-180 min-w-0 flex-col gap-3.5 text-ink has-[[data-split]]:h-[max(22rem,calc(100dvh-133px))] has-[[data-split]]:min-h-0 has-[[data-split]]:max-w-none scroll-mt-[125px]" aria-busy={!screen}>
      {screen?.view.error && <ErrorCard code={screen.view.error} />}
      {screen && <Content {...screen} />}
    </section>
  )
}
