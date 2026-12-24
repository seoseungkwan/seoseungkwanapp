'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PhoneMemo } from '@/components/claim/phone/mobile/PhoneMemo'
import { monthDay, phoneUi, shortDay } from '@/components/claim/phone/mobile/phoneUi'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ds } from '@/components/ui/classes'
import { addDays, todayInKorea } from '@/lib/analytics/dates'
import { awayMinutes } from '@/lib/phoneLink/poll'
import { isErpSpan } from '@/lib/phoneMemo/messages'
import type { ErpEnd, ErpRun } from '@/types/phoneMemo'
import { createErpSession, type ErpPage, type ErpPorts, type ErpSession, type ErpView, type Span } from './erpSession'
import { fillDays, filledCells, type DayNums, type ErpNumbers, type NumGroup, type NumSection } from './numbers'
import { dayName, endOf } from './texts'

// 폰 · 태블릿의 ERP 마감(specs/phone-erp, 승인 시안 docs/mockups/phone-erp): 날짜 고르기 → 숫자 보기 → 한 번 더 확인 → 병원 PC가 채움 → 결과.
// 흐름은 erpSession이 쥐고 여기는 그리기만 한다. 짝이 없으면 청구 탭과 같은 짝짓기 화면(PhoneMemo)을 빌려 쓴다.
// 숫자는 이 화면 메모리에만 있다(AC-19402.6). 사용자가 폰용이라고 직접 말한 화면이라 폰 모양이다

const ROUND = { borderRadius: '50%' } as const
const row = 'flex items-baseline justify-between gap-3'
const warn = 'rounded-float border border-warning-edge bg-warning-soft px-3.5 py-3 text-body leading-relaxed text-warning'
const chipOf = (on: boolean) => `${phoneUi.chip} flex-1 whitespace-nowrap ${on ? 'border-accent bg-accent-soft font-semibold text-accent-strong' : 'border-line-strong bg-surface text-ink'}`

type Screen = { view: ErpView; session: ErpSession }
type Of<K extends ErpPage['kind']> = Extract<ErpPage, { kind: K }>

function Pairs({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <div className={`${phoneUi.panel} gap-2.5`}>
      {rows.map(([name, value]) => (
        <div key={name} className={row}>
          <span className="shrink-0 text-muted">{name}</span>
          <span className="min-w-0 text-right">{value}</span>
        </div>
      ))}
    </div>
  )
}

/** 기다리는 동안의 한 줄 */
function Waiting({ children }: { children: ReactNode }) {
  return (
    <p role="status" className={`${phoneUi.note} flex items-center gap-2`}>
      <ReadSpin />
      {children}
    </p>
  )
}

// ── 날짜 고르기 ───────────────────────────────────────

type Pick = 'today' | 'yesterday' | 'many'

function Home({ view, session, page }: Screen & { page: Of<'home'> }) {
  const { info, waiting, time, seen } = view
  const today = todayInKorea(new Date(time))
  const yesterday = addDays(today, -1)
  const same = (day: string) => page.span !== null && page.span.from === day && page.span.to === day
  const [pick, setPick] = useState<Pick>(page.span === null || same(today) ? 'today' : same(yesterday) ? 'yesterday' : 'many')
  const [span, setSpan] = useState<Span>(page.span ?? { from: addDays(yesterday, -4), to: yesterday })
  const chosen: Span = pick === 'today' ? { from: today, to: today } : pick === 'yesterday' ? { from: yesterday, to: yesterday } : span
  const fits = isErpSpan(chosen.from, chosen.to) && chosen.to <= today
  const minutes = awayMinutes(seen, time)
  const locked = waiting !== null
  const usable = info !== null && info.code === null

  return (
    <>
      <h1 className={phoneUi.heading}>어느 날 마감일지를 채울까요?</h1>
      <Pairs rows={[['병원 PC', <><i className="mr-1.5 inline-block size-2 bg-positive align-middle" style={ROUND} />{minutes ? `켜짐 · ${minutes}분 전 답함` : '켜짐 · 방금 답함'}</>]]} />
      <div className="flex gap-2">
        <button type="button" className={chipOf(pick === 'today')} aria-pressed={pick === 'today'} disabled={locked} onClick={() => setPick('today')}>
          오늘 <small className="text-caption text-muted">{shortDay(today)}</small>
        </button>
        <button type="button" className={chipOf(pick === 'yesterday')} aria-pressed={pick === 'yesterday'} disabled={locked} onClick={() => setPick('yesterday')}>
          어제 <small className="text-caption text-muted">{shortDay(yesterday)}</small>
        </button>
        <button type="button" className={chipOf(pick === 'many')} aria-pressed={pick === 'many'} disabled={locked} onClick={() => setPick('many')}>여러 날</button>
      </div>
      {pick === 'many' && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-muted">
          <input type="date" aria-label="시작 날짜" className={`${ds.input} w-full`} max={today} value={span.from} disabled={locked} onChange={(event) => setSpan({ ...span, from: event.target.value })} />
          ~
          <input type="date" aria-label="끝 날짜" className={`${ds.input} w-full`} max={today} value={span.to} disabled={locked} onChange={(event) => setSpan({ ...span, to: event.target.value })} />
        </div>
      )}
      {pick === 'today' && <p className={phoneUi.note}>오늘 것은 진료와 수납이 다 끝난 뒤에 채워 주세요.</p>}
      {pick === 'many' && <p className={phoneUi.note}>한 번에 31일까지 고를 수 있어요.</p>}
      {waiting === 'erpNums' && <Waiting>병원 PC가 비트에서 숫자를 세고 있어요. 하루에 2초쯤 걸려요.</Waiting>}
      {waiting === 'erp' && <Waiting>병원 PC의 답을 기다리는 중이에요.</Waiting>}
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.primary} disabled={!usable || locked || !fits} onClick={() => session.load(chosen)}>숫자 불러오기</button>
        {!usable && !locked && <button type="button" className={phoneUi.ghost} onClick={session.recheck}>다시 확인</button>}
      </div>
    </>
  )
}

function Away({ view, session }: Screen) {
  return (
    <>
      <h1 className={phoneUi.heading}>병원 PC가 {awayMinutes(view.seen, view.time)}분째 답이 없어요</h1>
      <p className={warn}>병원 PC가 꺼졌거나 잠자기에 들어갔을 수 있어요. PC를 켜면 저절로 이어져요. 늘 연결을 켜지 않은 PC라면 청구 탭도 열어 주세요.</p>
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.secondary} onClick={session.recheck}>다시 확인</button>
      </div>
    </>
  )
}

// ── 숫자 보기 ─────────────────────────────────────────

function Rows({ rows }: { rows: NumGroup['rows'] }) {
  return (
    <dl className="px-3.5 pb-2.5">
      {rows.map(({ name, text, blank }) => (
        <div key={name} className="flex justify-between gap-3 border-t border-line py-2 text-body">
          <dt className="min-w-0 text-muted">{name}</dt>
          <dd className={blank ? 'shrink-0 text-small text-muted' : 'shrink-0 tabular-nums'}>{text}</dd>
        </div>
      ))}
    </dl>
  )
}

/** 누르면 펼치고 접는 묶음 하나. 업무일지 2는 안에 작은 묶음이 한 겹 더 있다 */
function Fold({ group, open: first = false, inner = false }: { group: NumGroup | NumSection; open?: boolean; inner?: boolean }) {
  const [open, setOpen] = useState(first)
  const subs = 'subs' in group ? group.subs : []
  return (
    <section className={inner ? 'border-t border-line' : `${ds.panel} overflow-clip`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className={`flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 text-left text-body ${inner ? 'min-h-11' : 'min-h-12 font-semibold'} ${ds.focusRing}`}>
        {group.name}
        <small className="shrink-0 text-small font-normal text-muted">{group.count}</small>
      </button>
      {open && group.rows.length > 0 && <Rows rows={group.rows} />}
      {open && subs.map((sub) => <Fold key={sub.name} group={sub} inner />)}
    </section>
  )
}

function DayView({ day, notes }: { day: DayNums; notes: readonly string[] }) {
  return (
    <>
      <h1 className={phoneUi.heading}>{dayName(day.date)} 숫자예요</h1>
      <div className="grid grid-cols-2 gap-2.5">
        {day.tiles.map(({ name, value, unit }) => (
          <div key={name} className={`${ds.panel} px-3.5 py-3`}>
            <span className="block text-small text-muted">{name}</span>
            <b className="mt-0.5 block text-heading-m font-semibold tabular-nums">
              {value ?? '—'}
              {value !== null && unit !== '' && <small className="ml-0.5 text-body font-normal text-muted">{unit}</small>}
            </b>
          </div>
        ))}
      </div>
      {day.warns.map((text) => <p key={text} className={warn}>확인할 것 · {text}</p>)}
      {day.sections.map((section, i) => <Fold key={section.name} group={section} open={i === 0} />)}
      {notes.map((note) => <p key={note} className={phoneUi.note}>{note}</p>)}
    </>
  )
}

function DayLine({ day, onOpen }: { day: DayNums; onOpen(): void }) {
  const [total, , sales] = day.tiles
  return (
    <button type="button" disabled={day.zero} onClick={onOpen}
      className={`${ds.panel} grid w-full cursor-pointer grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 px-3.5 py-3 text-left disabled:cursor-default disabled:opacity-50 ${ds.focusRing}`}>
      <b className="text-lead font-semibold">{dayName(day.date)}</b>
      <span className="text-right text-lead tabular-nums">{day.zero ? '' : (sales.value ?? '—')}</span>
      <small className="text-small text-muted">{day.zero ? '진료 0건이라 건너뛰어요' : `환자 ${total.value ?? '—'}명`}</small>
      {day.warns.length > 0 && !day.zero && <small className="text-right text-small text-warning">확인할 것 {day.warns.length}</small>}
    </button>
  )
}

const spanText = ({ from, to }: Span) => (from === to ? dayName(from) : `${monthDay(from)} ~ ${monthDay(to)}`)

/** 아래에서 올라오는 판(AC-19403.1): 여기서 [채우고 저장]을 눌러야 보낸다 */
function Confirm({ nums, span, onCancel, onConfirm }: { nums: ErpNumbers; span: Span; onCancel(): void; onConfirm(): void }) {
  const sheet = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = sheet.current!
    if (element.showModal) element.showModal()
    else element.open = true
    return () => element.close?.()
  }, [])
  const many = span.from !== span.to
  return (
    <dialog ref={sheet} aria-labelledby="phone-erp-confirm" onCancel={onCancel}
      className="fixed top-auto right-0 bottom-0 left-0 m-0 mx-auto max-h-[90dvh] w-full max-w-150 overflow-y-auto rounded-float border-t border-line-strong bg-raised p-0 text-ink backdrop:bg-canvas/70">
      <div className="flex flex-col gap-3 px-4 pt-2.5 pb-6">
        <div className="mx-auto mb-1.5 h-1 w-10 rounded-float bg-line-strong" />
        <h2 id="phone-erp-confirm" className="text-title font-semibold">ERP에 채우고 저장할까요?</h2>
        <Pairs rows={[
          ['날짜', many ? `${spanText(span)} · ${fillDays(nums).length}일` : spanText(span)],
          ['병원', nums.hospital],
          ['채울 칸', `${filledCells(nums).toLocaleString('ko-KR')}칸`],
        ]} />
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-body leading-relaxed text-muted">
          <li>ERP에 이미 적어 둔 숫자는 <b className="font-semibold text-ink">지금 숫자로 바뀌어요.</b></li>
          <li>ERP에서 <b className="font-semibold text-ink">확정한 날은 건드리지 않아요.</b></li>
          <li>병원 PC에 ERP 창이 하나 열려요.</li>
        </ul>
        <button type="button" className={phoneUi.primary} onClick={onConfirm}>채우고 저장</button>
        <button type="button" className={phoneUi.ghost} onClick={onCancel}>취소</button>
      </div>
    </dialog>
  )
}

function Nums({ view, session, page }: Screen & { page: Of<'nums'> }) {
  const { nums, span } = page
  const [open, setOpen] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const top = useTop(open)
  const days = fillDays(nums)
  const many = span.from !== span.to
  const back = <button type="button" className={phoneUi.ghost} disabled={view.waiting !== null} onClick={() => session.home(span)}>다른 날 고르기</button>

  if (days.length === 0) {
    return (
      <>
        <h1 className={phoneUi.heading}>채울 수 있는 날이 없어요</h1>
        <div className={phoneUi.dock}>{back}</div>
      </>
    )
  }
  const shown = many ? days.find(({ date }) => date === open) : days[0]
  return (
    <>
      <span ref={top} className={`-mb-3.5 ${TOP}`} />
      {shown ? <DayView day={shown} notes={many ? [] : nums.notes} /> : (
        <>
          <h1 className={phoneUi.heading}>{days.length}일을 채울 수 있어요</h1>
          {nums.days.map((day) => <DayLine key={day.date} day={day} onOpen={() => setOpen(day.date)} />)}
          <p className={phoneUi.note}>오른쪽은 외래 총매출이에요. 날을 누르면 숫자를 모두 볼 수 있어요.</p>
          {nums.notes.map((note) => <p key={note} className={phoneUi.note}>{note}</p>)}
        </>
      )}
      {view.waiting === 'erpFill' && <Waiting>병원 PC가 ERP 창을 여는 중이에요. 1분쯤 걸릴 수 있어요.</Waiting>}
      <div className={phoneUi.dock}>
        {many && shown ? (
          <button type="button" className={phoneUi.secondary} onClick={() => setOpen(null)}>{days.length}일 모두 보기</button>
        ) : (
          <>
            <button type="button" className={phoneUi.primary} disabled={view.waiting !== null} onClick={() => setConfirm(true)}>{many ? `${days.length}일 ERP에 채우기` : 'ERP에 채우기'}</button>
            {back}
          </>
        )}
      </div>
      {confirm && <Confirm nums={nums} span={span} onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); session.fill() }} />}
    </>
  )
}

// ── 진행 · 결과 ───────────────────────────────────────

function Step({ state, children }: { state: 'ok' | 'now' | 'todo'; children: ReactNode }) {
  const mark = { ok: 'border-positive-edge bg-positive-soft text-positive', now: 'border-accent-rim', todo: 'border-line-strong' }[state]
  return (
    <li aria-current={state === 'now' ? 'step' : undefined} className={`flex items-center gap-3 text-lead ${state === 'todo' ? 'text-muted' : state === 'now' ? 'font-semibold text-ink' : 'text-ink'}`}>
      <i style={ROUND} className={`grid size-7 shrink-0 place-items-center border-2 text-small not-italic ${mark}`}>{state === 'ok' ? '✓' : state === 'now' ? <ReadSpin /> : null}</i>
      {children}
    </li>
  )
}

function Run({ view, session, run }: Screen & { run: ErpRun }) {
  // 살펴보기는 아직 아무 칸도 안 채운 때라 창 열기에 넣는다
  const at = run.step === 'save' ? 2 : run.step === 'fill' ? 1 : 0
  const state = (i: number) => (i < at ? 'ok' : i === at ? 'now' : 'todo')
  const day = run.day ?? (run.from === run.to ? run.from : null)
  const stopping = view.waiting === 'erpStop'
  return (
    <>
      <h1 className={phoneUi.heading}>병원 PC가 채우고 있어요</h1>
      <ol className={`${phoneUi.panel} list-none gap-4 py-4`}>
        <Step state={state(0)}>ERP 창 열기</Step>
        <Step state={state(1)}>
          <span>{day === null ? '칸 채우기' : `${monthDay(day)} 칸 채우기`}</span>
          {run.of > 1 && run.i > 0 && <small className="ml-auto text-small font-normal text-muted tabular-nums">{run.i} / {run.of}일째</small>}
        </Step>
        <Step state={state(2)}>저장</Step>
      </ol>
      <p className={phoneUi.note}>폰은 꺼도 돼요. 병원 PC가 끝까지 채우고, 이 화면을 다시 열면 결과가 보여요.</p>
      <div className={phoneUi.dock}>
        <button type="button" className={phoneUi.secondary} disabled={stopping} onClick={session.stop}>{stopping ? '멈추는 중…' : '멈추기'}</button>
      </div>
    </>
  )
}

function End({ session, end }: { session: ErpSession; end: ErpEnd }) {
  const { report } = end
  const next = <div className={phoneUi.dock}><button type="button" className={phoneUi.primary} onClick={() => session.home()}>다른 날 채우기</button></div>
  if (report === null) {
    return (
      <>
        <h1 className={phoneUi.heading}>{spanText(end)} 마감일지를 확인해 주세요</h1>
        <ErrorCard code="E-PHONE-ERP-LOST" />
        {next}
      </>
    )
  }
  if (report.s === 'login') {
    return (
      <>
        <h1 className={phoneUi.heading}>병원 PC에서 ERP 로그인이 필요해요</h1>
        <p className={warn}>아직 아무 칸도 바꾸지 않았어요.</p>
        <p className="text-body leading-relaxed text-muted">병원 PC에 열린 ERP 창에서 로그인해 주세요. 로그인할 때 &apos;자동 로그인&apos;을 켜 두면 30일 동안 다시 묻지 않아요.</p>
        <div className={phoneUi.dock}>
          <button type="button" className={phoneUi.primary} onClick={session.retry}>다시 하기</button>
          <button type="button" className={phoneUi.ghost} onClick={() => session.home()}>닫기</button>
        </div>
      </>
    )
  }
  const { tone, title, rows, notes } = endOf({ ...end, report })
  return (
    <>
      {tone === 'ok' && <div aria-hidden="true" style={ROUND} className="mx-auto mt-5 mb-1 grid size-18 place-items-center border border-positive-edge bg-positive-soft text-heading text-positive">✓</div>}
      <h1 className={`${phoneUi.heading} ${tone === 'ok' ? 'text-center' : ''}`}>{title}</h1>
      <Pairs rows={rows} />
      {notes.map((note) => <p key={note} className={phoneUi.note}>{note}</p>)}
      {next}
    </>
  )
}

// ── 틀 ────────────────────────────────────────────────

/** 위에 붙는 머리 아래로 */
const TOP = 'scroll-mt-[125px]'
/** 화면이 바뀌면 맨 위부터 보인다(처음 그릴 때는 그대로) */
function useTop(shown: string | null) {
  const top = useRef<HTMLElement>(null)
  const last = useRef(shown)
  useEffect(() => {
    if (last.current === shown) return
    last.current = shown
    top.current?.scrollIntoView?.({ block: 'start' })
  }, [shown])
  return top
}

function Content({ view, session }: Screen) {
  const { page } = view
  switch (page.kind) {
    case 'home':
      return <Home view={view} session={session} page={page} />
    case 'away':
      return <Away view={view} session={session} />
    case 'nums':
      return <Nums view={view} session={session} page={page} />
    case 'run':
      return <Run view={view} session={session} run={page.run} />
    case 'end':
      return <End session={session} end={page.end} />
    case 'start': // 짝을 읽지 못했다
      return view.error === null ? null : <button type="button" className={phoneUi.secondary} onClick={() => void session.start()}>다시 확인</button>
    default:
      return null
  }
}

export function PhoneErp({ keys, server, client, ticks, now }: ErpPorts) {
  const [screen, setScreen] = useState<Screen | null>(null)
  useEffect(() => {
    const session = createErpSession({ keys, server, client, ticks, now }, (view) => setScreen({ view, session }))
    void session.start()
    return session.close
  }, [keys, server, client, ticks, now])
  const top = useTop(screen?.view.page.kind ?? null)

  if (screen?.view.page.kind === 'pair') return <PhoneMemo onPaired={screen.session.start} />
  // 못 쓰는 까닭(코드 설정 없음 · 옛 도우미)은 날짜 고르기 위에 둔다
  const error = screen?.view.error ?? (screen?.view.page.kind === 'home' ? screen.view.info?.code : null) ?? null
  return (
    <section ref={top} aria-busy={!screen} className={`mx-auto flex min-h-[calc(100svh-12rem)] w-full max-w-180 min-w-0 flex-col gap-3.5 text-ink ${TOP}`}>
      <p className="-mb-2.5 text-small text-muted">ERP 마감</p>
      {error !== null && <ErrorCard code={error} />}
      {screen && <Content {...screen} />}
    </section>
  )
}
