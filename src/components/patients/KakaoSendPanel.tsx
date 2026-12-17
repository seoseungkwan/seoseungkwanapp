'use client'

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { isSender } from '@/components/kakao/panes/settings/model'
import type { KakaoHelper } from '@/components/kakao/useKakaoHelper'
import { ds } from '@/components/ui/classes'
import { addDays, isYmd, todayInKorea } from '@/lib/analytics/dates'
import {
  choices,
  confirmOf,
  DAY_WORD,
  FARTHEST_DAYS,
  firstTemplate,
  limitText,
  MARK_WORD,
  resultText,
  sendButtonText,
  sendRows,
  shortName,
  valuesOf,
  warningOf,
  type SendChoice,
  type SendRow,
  type SendSource,
} from '@/lib/patients/kakaoSend'
import { CHART, personKey, maskPhone } from '@/lib/patients/kakaoPick'
import { listDayPeople, listSends, sentToday } from '@/lib/storage/kakao'
import { KAKAO_ASK_MAX, type KakaoPerson, type KakaoSendLine, type KakaoSrc, type KakaoTemplate, type SolapiTemplate } from '@/types/kakao'
import { TalkIcon } from './ExcelButton'
import { DATE_INPUT, errorText, KakaoSection, TEXT_BUTTON, type KakaoSetup } from './KakaoPanel'
import { dayLabel } from './periods'
import { ErrorLine } from './rows/FollowupRows'
import { KakaoSendConfirm } from './rows/KakaoSendConfirm'
import { KakaoSendPreview, KakaoSendRows } from './rows/KakaoSendRows'
import { useKakaoSend, type SendOrder, type SendStep } from './useKakaoSend'

// 환자 탭 명단 넷(F/U · 예약 문자 · 구글 예약 · 정기 주사)의 [카톡 보내기] 칸(spec kakao-fu-send REQ-15004 · 15005, 시안 docs/mockups/kakao-fu-send).
// 실제 환자에게 나간다: 아무도 체크되지 않은 채 열리고, 확인 창의 [n명에게 보내기]를 눌러야만 첫 분을 차지한다. 보내는 차례와 멈추는 규칙은 useKakaoSend다.
// 도구는 줄(lib/patients/kakaoSend의 같은 모양) · 고른 날과, 간 분의 명단 표시를 찍을 onSent만 준다. 한 분이 갈 때마다 바로 알려 중간에 떠나도 표시가 남는다.
// 서버로 가는 것은 차트번호 · 날 · 문구 id · 명단 종류뿐이고, 이름 · 가린 번호 · 원장님이 쓴 말은 rows/KakaoSend*가 그리기만 한다.
// '환자에게 보내기'를 켠 의원인지는 도구가 본다(lib/kakao/view isLive). 아니면 이 칸이 없다

const MUTED = 'text-small text-muted'
const LOADING = '보낸 기록을 불러오는 중이에요'
const EMPTY: Record<KakaoSrc, string> = { fu: '이 날 오실 분이 없어요.', res: '이 날 예약이 없어요.', gcal: '이 날 예약이 없어요.', recall: '이 명단에 보낼 분이 없어요.' }
const PAST = '지난 날짜로는 보낼 수 없어요. 예약 날짜를 바꿔 주세요.'
const HINT = '누르면 바로 나가요. 밤 9시부터 아침 8시까지는 보내지 않아요.'
const ONCE = '같은 날짜로는 어느 명단에서든 한 분께 한 번만 가요.'
const OFF = '환자에게 보내기가 꺼졌거나 보내는 PC가 바뀌어 멈췄어요. 카톡알림 › 설정을 확인해 주세요.'
const CHECKING = '이 PC에서 보낼 수 있는지 확인하는 중이에요'
const LOCKED = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-40'
// 켜 둔 사이 자정이 지나면 '오늘'이 따라 바뀌게 다시 본다
const CLOCK_MS = 30_000

export type KakaoSendPanelProps = {
  src: KakaoSrc
  /** 명단의 줄. 고른 날이 있는 명단은 그날 것만 */
  list: readonly SendSource[]
  /** 줄을 아직 못 읽었으면 표 대신 보일 글 */
  wait?: string | null
  /** 고른 날. 정기 주사는 저마다 자기 예정일이라 null */
  day: string | null
  onDay?(day: string): void
  /** 고를 수 있는 끝 날(예약 문자 명단은 읽은 만큼만) */
  lastDay?: string
  kakao: KakaoSetup
  /** 명단 표시를 저장할 수 있는가. 거짓이면 표시했다고 말하지 않는다 */
  marks?: boolean
  /** 간 분의 명단 줄 열쇠. 한 분이 갈 때마다 부른다 */
  onSent?(keys: string[]): void
}

type Loaded = { key: string; sends: readonly KakaoSendLine[]; appts: readonly string[]; count: number }

/** 그 날들에 이미 보낸 줄 · (F/U) 그날 예약 · 오늘 보낸 수. again을 부르면 조용히 다시 읽고, 못 읽으면 앞 값이 남는다 */
function useSends(src: KakaoSrc, days: readonly string[]) {
  const key = days.join()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    const wanted = key === '' ? [] : key.split(',')
    setFailed(false)
    // 예약이 있는 분은 구글 예약 명단에서 보낸다. 정기 주사는 날이 많아 미리 읽지 않고 차지할 때 DB가 본다
    const appts = src === 'fu' && wanted.length > 0 ? listDayPeople(wanted[0]!).then((people) => people.appts) : Promise.resolve([])
    Promise.all([listSends(wanted), appts, sentToday()]).then(
      ([sends, charts, count]) => {
        if (live) setLoaded({ key, sends, appts: charts, count })
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [src, key, tries])
  const now = loaded?.key === key ? loaded : null
  return { loaded: now, failed: failed && now === null, again: () => setTries((n) => n + 1), update: setLoaded }
}

/**
 * 그 차트들의 비트 이름(AC-15004.6). 칸을 열 때와 차트가 바뀔 때 도우미에 100개씩 묻는다. 못 받은 분은 없는 채로 남아 고를 수 없다.
 * 이름은 이 칸의 메모리에만 있다 — 표에는 같은지 다른지만 보인다. ask가 없으면 묻지 않는다
 */
function useBitNames(ask: KakaoHelper['ask'] | undefined, charts: readonly string[]) {
  const key = charts.join()
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map())
  const add = useCallback((people: readonly KakaoPerson[]) => setNames((prev) => new Map([...prev, ...people.map(({ chart, name }) => [chart, name] as const)])), [])
  useEffect(() => {
    if (ask === undefined || key === '') return
    let live = true
    const wanted = key.split(',')
    void (async () => {
      for (let at = 0; live && at < wanted.length; at += KAKAO_ASK_MAX) {
        const answer = await ask({ do: 'people', charts: wanted.slice(at, at + KAKAO_ASK_MAX), appts: [] })
        if (live && answer.ok) add(answer.reply.people)
      }
    })()
    return () => {
      live = false
    }
  }, [ask, key, add])
  return { names, add }
}

export function KakaoSendPanel(props: KakaoSendPanelProps) {
  const [manual, setManual] = useState(false)
  const [date, setDate] = useState(() => todayInKorea())
  const [added, setAdded] = useState<SendSource[]>([])
  const active: KakaoSendPanelProps = manual ? { src: 'fu', day: date, onDay: (next) => { setDate(next); setAdded([]) }, kakao: props.kakao, list: added } : props
  return <SendPanel key={String(manual)} {...active} manual={manual} toggle={() => { setManual(!manual); setAdded([]) }} change={setAdded} />
}

type Manual = { manual: boolean; toggle(): void; change(rows: SendSource[]): void }

function SendPanel({ src, list, wait = null, day, onDay, lastDay, kakao, marks = true, onSent, manual, toggle, change }: KakaoSendPanelProps & Manual) {
  const { settings, templates, clinic, helper } = kakao
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), CLOCK_MS)
    return () => clearInterval(timer)
  }, [])
  const today = todayInKorea(now)

  const [picked, setPicked] = useState<string | null>(null)
  const templateId = templates.some(({ id }) => id === picked) ? picked : firstTemplate(templates, src)
  const template = templates.find(({ id }) => id === templateId) ?? null
  const [solapi, setSolapi] = useState<readonly SolapiTemplate[]>([])
  const options = choices(templates, src, solapi)
  const choice = options.find(({ id }) => id === templateId)
  const usable = template !== null && choice?.why === null

  // 고른 줄 열쇠. 열 때도 날을 바꿔도 아무도 고르지 않은 채다
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())
  const [shown, setShown] = useState<string | null>(null)
  const [order, setOrder] = useState<SendOrder | null>(null)
  const [lastSeen, setLastSeen] = useState(day)

  const days = day === null ? [...new Set(list.map((row) => row.day))].sort() : [day]
  const { loaded, failed, again, update } = useSends(src, days)
  // 이 칸에서 방금 보낸 결과(줄 열쇠 → 결과). 다시 읽은 것보다 이것이 확실하다
  const [mine, setMine] = useState<ReadonlyMap<string, KakaoSendLine>>(new Map())
  const [booked, setBooked] = useState<ReadonlySet<string>>(new Set())

  const onStep = ({ row, sent, booked: hasAppt, line }: SendStep) => {
    if (line !== null) {
      // 안 간 것이 분명해 다시 고를 수 있는 분은 남기지 않는다(그 사이 다른 PC에서 보낼 수 있다)
      const keep = line.state !== 'fail' || line.code === 'E-KAKAO-NOTALK'
      setMine((prev) => {
        const next = new Map(prev)
        if (keep) next.set(row.key, line)
        else next.delete(row.key)
        return next
      })
      if (line.state !== 'fail') update((prev) => prev && { ...prev, count: prev.count + 1 })
    }
    if (hasAppt) setBooked((prev) => new Set(prev).add(row.key))
    if (sent) onSent?.(row.keys)
  }
  const patient = helper?.patient === true
  const ask = helper?.ask
  const past = day !== null && day < today
  const { names, add: addNames } = useBitNames(
    src === 'gcal' && patient && !past ? ask : undefined,
    list.flatMap(({ chart }) => (CHART.test(chart) ? chart : [])),
  )
  const rows = loaded === null || past ? [] : sendRows(src, list, { sends: [...loaded.sends, ...mine.values()], appts: loaded.appts, today, late: templateId === 'late', booked, names })
  // 보내는 중에 다른 날로 옮겨 가면 이 명단은 그날 것이 아니라 확인 창의 이름으로 견준다
  const nameNow = (row: SendRow) => (row.day === day ? (rows.find(({ key }) => key === row.key)?.name ?? null) : row.name)
  const { run, result, start, clear } = useKakaoSend({ helper, settings, clinic, nameNow, onNames: addNames }, onStep)
  const busy = run !== null

  if (day !== lastSeen) {
    setLastSeen(day)
    setChecked(new Set())
    setOrder(null)
    clear()
  }

  // 열쇠를 카톡알림 › 설정에서 막 넣었을 수 있어 열 때 다시 묻는다
  const [linkCode, setLinkCode] = useState<string | null>(null)
  useEffect(() => {
    if (!patient || ask === undefined) return
    let live = true
    void ask({ do: 'status' }).then((answer) => {
      if (live) setLinkCode(answer.ok ? null : answer.code)
    })
    return () => {
      live = false
    }
  }, [patient, ask])

  const open = rows.filter((row) => row.why === null)
  const chosen = open.filter((row) => checked.has(row.key))
  const blocked = busy || chosen.length === 0 || !usable
  // 미리 보기: 누른 줄, 아니면 고른 첫 분, 아무도 없으면 보낼 수 있는 첫 분
  const preview = open.find((row) => row.key === shown) ?? chosen[0] ?? open[0]

  const sender = helper !== undefined && patient && isSender(settings, helper)
  const why =
    helper === undefined
      ? '비트 PC에서 보낼 수 있어요.'
      : !patient
        ? '도우미 0.25.0 이상이면 쓸 수 있어요.'
        : helper.link === null
          ? CHECKING
          : sender
            ? null
            : '열쇠를 넣은 PC에서만 보낼 수 있어요.'

  function check(keys: readonly string[], on: boolean) {
    setChecked((prev) => {
      const next = new Set(prev)
      for (const key of keys) {
        if (on) next.add(key)
        else next.delete(key)
      }
      return next
    })
    if (on && keys.length === 1) setShown(keys[0]!)
    clear()
  }

  function pickTemplate(id: string) {
    setPicked(id)
    clear()
  }

  async function send(wanted: SendOrder) {
    setOrder(null)
    await start(wanted)
    setChecked(new Set())
    again()
  }

  return (
    <KakaoSection real>
      {sender && <div className="mt-3 flex items-center gap-3 text-small">
        <b>{manual ? '직접 선택' : '기존 명단'}</b>
        <button type="button" className={TEXT_BUTTON} disabled={busy || !!order} onClick={toggle}>{manual ? '명단으로 돌아가기' : '+ 받는 분 직접 추가'}</button>
      </div>}
      {manual && sender && helper && day && <DirectPicker key={day} day={day} helper={helper} locked={busy || !!order} list={list} change={(next) => { change(next); setChecked(new Set()); clear() }} />}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        {day !== null && <DayPick key={day} word={DAY_WORD[src] ?? ''} day={day} first={today} last={lastDay ?? addDays(today, FARTHEST_DAYS)} locked={busy} onDay={onDay} />}
        <span className={`text-small font-semibold text-ink ${day === null ? '' : 'ml-3'}`}>문구</span>
        <TemplatePick
          options={options}
          value={choice}
          locked={busy}
          onPick={pickTemplate}
          onOpen={() => {
            // 잇지 않은 문구가 심사 중인지는 솔라피만 안다. 못 읽으면 '잇지 않았어요'로 남는다
            if (!sender || ask === undefined || solapi.length > 0 || templates.every(({ talk }) => talk !== null)) return
            void ask({ do: 'talks' }).then((answer) => {
              if (answer.ok) setSolapi(answer.reply.templates)
            })
          }}
        />
        <span className={ds.help}>{HINT}</span>
      </div>

      {past ? (
        <p className={`mt-4 ${MUTED}`}>{PAST}</p>
      ) : wait !== null ? (
        <p role="status" className={`mt-4 ${MUTED}`}>
          {wait}
        </p>
      ) : loaded === null ? (
        <div className="mt-4">
          {failed ? (
            <ErrorLine text={errorText('E-KAKAO-READ')} code="E-KAKAO-READ" onReload={again} />
          ) : (
            <p role="status" className={MUTED}>
              {LOADING}
            </p>
          )}
        </div>
      ) : rows.length === 0 ? (
        <p className={`mt-4 ${MUTED}`}>{manual ? '받는 분을 추가하고 아래 명단에서 체크해 주세요.' : EMPTY[src]}</p>
      ) : (
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_300px] items-start gap-6">
          <div className="min-w-0">
            <KakaoSendRows src={src} rows={rows} checked={checked} locked={busy} templateName={shortName(choice?.name ?? '')} onCheck={check} onShow={setShown} />
            {result && (
              <div className="mt-3.5 grid gap-3">
                <ResultLine text={resultText(result, marks && onSent ? MARK_WORD[src] : null, src !== 'gcal')} />
                {result.stop === 'off' ? (
                  <p role="alert" className="rounded-control bg-negative-soft px-4 py-3 text-small text-ink-2">
                    {OFF}
                  </p>
                ) : (
                  result.stop && <ErrorCard code={result.stop.code} />
                )}
              </div>
            )}
            <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-2">
              {why === null || busy ? (
                <button
                  type="button"
                  aria-disabled={blocked || undefined}
                  aria-busy={busy || undefined}
                  className={ds.button.primary}
                  onClick={() => {
                    if (!blocked && template !== null) setOrder({ src, template, rows: chosen })
                  }}
                >
                  <TalkIcon />
                  {run ? `보내는 중… ${run.at}/${run.total}` : sendButtonText(chosen.length)}
                </button>
              ) : linkCode !== null && why === CHECKING ? (
                <ErrorLine text="이 PC의 도우미가 답하지 않아요." code={linkCode} />
              ) : (
                <b className="text-small font-semibold text-ink">{why}</b>
              )}
              <span className={ds.help}>
                {manual ? '같은 날짜에는 차트별 또는 직접 입력 번호별로 한 번만 보내요.' : ONCE} {limitText(loaded.count, settings, today)}
              </span>
            </div>
          </div>
          {usable && preview && <KakaoSendPreview template={template} values={valuesOf(src, preview, clinic)} clinic={clinic.name} />}
          {!usable && <NotUsable template={template} choice={choice} />}
        </div>
      )}
      {order && (
        <KakaoSendConfirm text={confirmOf(order.src, manual ? order.rows.map(r => ({ ...r, name: [r.name, r.directPhone ? '직접 입력' : '차트 ' + r.chart, r.phone].join(' · ') })) : order.rows, order.template.name)} warning={manual ? '받는 분과 번호, 오실 날을 확인해 주세요.' : warningOf(order.src)} onSend={() => void send(order)} onClose={() => setOrder(null)} />
      )}
    </KakaoSection>
  )
}

function ResultLine({ text: { head, rest } }: { text: { head: string; rest: string } }) {
  return (
    <p role="status" aria-label="보낸 결과" className="text-small text-ink-2">
      <b className="font-semibold text-ink">{head}</b>
      {rest && ` ${rest}`}
    </p>
  )
}

/** 고른 문구로 보낼 수 없을 때 미리 보기 자리의 글 */
function NotUsable({ template, choice }: { template: KakaoTemplate | null; choice: SendChoice | undefined }) {
  return (
    <p className="rounded-control bg-canvas px-4 py-3 text-small text-ink-2">
      {template === null || !choice ? (
        '보낼 수 있는 문구가 없어요. 카톡알림 › 문구에서 통과한 솔라피 문구를 이어 주세요.'
      ) : (
        <>
          <b className="font-semibold text-ink">{choice.name}</b>: {choice.why}. 다른 문구를 골라 주세요.
        </>
      )}
    </p>
  )
}

/** `오실 날 12월 16일 (수) [바꾸기]`. 지난 날 · 크롬이 연도를 치는 동안 내는 0002-… 값은 쓰지 않는다 */
function DayPick({ word, day, first, last, locked, onDay }: { word: string; day: string; first: string; last: string; locked: boolean; onDay?(day: string): void }) {
  const id = useId()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(day)
  return (
    <>
      <span className="text-small text-ink-2">
        {word} <b className="font-semibold text-ink">{dayLabel(day)}</b>
      </span>
      {onDay && (
        <button type="button" aria-expanded={editing} aria-disabled={locked || undefined} className={`${TEXT_BUTTON} ${LOCKED}`} onClick={() => !locked && setEditing((now) => !now)}>
          바꾸기
        </button>
      )}
      {onDay && editing && !locked && (
        <>
          <label className="sr-only" htmlFor={id}>
            {word}
          </label>
          <input
            id={id}
            type="date"
            className={DATE_INPUT}
            min={first}
            max={last}
            value={text}
            onChange={(event) => {
              const next = event.target.value
              setText(next)
              if (isYmd(next) && next >= first && next <= last && next !== day) onDay(next)
            }}
            onBlur={() => setText(day)}
          />
        </>
      )}
    </>
  )
}

/** 문구 고르기: 카톡알림의 문구가 모두 보이고, 못 고르는 것은 까닭이 보인다(AC-15004.3) */
function TemplatePick({ options, value, locked, onPick, onOpen }: { options: readonly SendChoice[]; value: SendChoice | undefined; locked: boolean; onPick(id: string): void; onOpen(): void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const listId = useId()
  const shown = open && !locked
  useEffect(() => {
    if (!shown) return
    const outside = (event: MouseEvent) => {
      if (event.target instanceof Node && !box.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [shown])
  const close = () => {
    setOpen(false)
    button.current?.focus()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !shown) return
    event.stopPropagation()
    close()
  }
  return (
    <span ref={box} className="relative inline-block" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        aria-label="문구 고르기"
        aria-haspopup="listbox"
        aria-expanded={shown}
        aria-controls={shown ? listId : undefined}
        aria-disabled={locked || undefined}
        className={`inline-flex h-8 w-65 cursor-pointer items-center justify-between gap-2 rounded-control border border-line-strong bg-surface px-3 text-small text-ink ${ds.focusRing} ${LOCKED}`}
        onClick={() => {
          if (locked) return
          if (!open) onOpen()
          setOpen(!open)
        }}
      >
        <span className="truncate">{value?.name ?? '문구 고르기'}</span>
        <Icon name="chev" size={12} className="shrink-0" />
      </button>
      {shown && (
        <span id={listId} role="listbox" aria-label="문구" className="absolute top-9 left-0 z-20 grid max-h-90 w-100 overflow-y-auto rounded-control border border-line-strong bg-surface py-1 shadow-float">
          {options.map(({ id, name, why }) => (
            <button
              key={id}
              type="button"
              role="option"
              aria-selected={id === value?.id}
              aria-disabled={why !== null || undefined}
              className={`flex min-h-9 w-full cursor-pointer items-center justify-between gap-3 px-3 py-1 text-left text-small text-ink hover:bg-canvas aria-disabled:cursor-not-allowed aria-disabled:text-muted aria-selected:bg-accent-soft aria-selected:font-semibold ${ds.focusRing}`}
              onClick={() => {
                if (why !== null) return
                onPick(id)
                close()
              }}
            >
              <span>{name}</span>
              {why === null ? <span className={ds.chip.positive}>통과</span> : <span className={ds.help}>{why}</span>}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}


function DirectPicker({ helper, day, list, change, locked }: Pick<KakaoSendPanelProps, 'list'> & Pick<Manual, 'change'> & { day: string; helper: KakaoHelper; locked: boolean }) {
  const [q, query] = useState('')
  const [name, rename] = useState('')
  const [phone, number] = useState('')
  const [people, found] = useState<KakaoPerson[]>([])
  const [message, say] = useState('')
  const [pending, wait] = useState(false)
  const [byPhone, switchMode] = useState(false)
  const disabled = locked || pending
  const current = useRef(false)
  useEffect(() => {
    current.current = !locked
    return () => { current.current = false }
  }, [locked])
  function add(person: KakaoPerson, digits?: string) {
    if (!current.current) return
    if (list.some(r => personKey(r.chart) === personKey(person.chart))) return say('이미 추가한 분이에요.')
    if (list.some(r => !!digits !== !!r.directPhone && r.phone === person.mask)) return say('같은 끝번호가 있어요. 중복 발송을 피하려면 먼저 받는 분을 확인해 주세요.')
    change([...list, { manual: true, directPhone: digits, day, keys: [], chart: person.chart, name: person.name, mobile: true, phone: person.mask, kind: digits ? '직접 입력' : '비트', time: '', note: '' }])
    say('추가했어요. 보낼 분을 체크해 주세요.')
    query(''); rename(''); number(''); found([])
  }
  async function find() {
    if (disabled) return
    say(''); found([]); wait(true)
    try {
      if (byPhone) {
        const digits = phone.replace(/[- ]/g, '')
        if (!/^[가-힣a-zA-Z· ]{1,20}$/.test(name.trim()) || !/^01[016789][0-9]{7,8}$/.test(digits)) return say('이름과 휴대폰 번호를 확인해 주세요.')
        const result = await helper.ask({ do: 'token', phone: digits })
        if (!result.ok) return say('번호를 확인하지 못했어요. 보내는 PC의 도우미를 확인해 주세요.')
        return add({ name: name.trim(), chart: 'n:@' + result.reply.token, kind: 'm', mask: maskPhone(digits) }, digits)
      }
      const text = q.trim()
      if (!CHART.test(text) && !/^[가-힣a-zA-Z· ]{2,20}$/.test(text)) return say('차트번호를 입력하거나 이름을 두 글자 이상 입력해 주세요.')
      if (!CHART.test(text) && !helper.direct) return say('이름 검색은 도우미 0.26.0 이상이 필요해요.')
      const result = CHART.test(text) ? await helper.ask({ do: 'people', charts: [text], appts: [] }) : await helper.ask({ do: 'lookup', q: text })
      if (!result.ok) return say('비트에서 찾지 못했어요. 도우미 연결을 확인해 주세요.')
      const rows = result.reply.people.filter(p => p.name.trim())
      found(rows)
      if (!rows.length) say('일치하는 환자가 없어요.')
      if (rows.length === 20) say('최대 20명까지 표시해요. 이름을 더 입력해 주세요.')
    } catch { say('도우미 연결을 확인해 주세요.') } finally { wait(false) }
  }
  return <fieldset disabled={disabled} className="mt-3 grid gap-2 rounded-control border border-line-strong bg-canvas p-3 text-small text-ink">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={TEXT_BUTTON} onClick={() => { switchMode(!byPhone); found([]); say(''); query(''); number(''); rename('') }}>{byPhone ? '비트 환자 검색' : '휴대폰 번호 직접 입력'}</button>
      {byPhone && !helper.direct ? <span>도우미 0.26.0 이상으로 업데이트해 주세요.</span> :
      <form autoComplete="off" className="flex items-center gap-2" onSubmit={e => { e.preventDefault(); void find() }}>
        {byPhone ? <>
          <input className={DATE_INPUT} aria-label="받는 분 이름" placeholder="받는 분 이름" maxLength={20} value={name} onChange={e => rename(e.target.value)} />
          <input className={DATE_INPUT} aria-label="휴대폰 번호" placeholder="010-0000-0000" type="tel" maxLength={13} value={phone} onChange={e => number(e.target.value)} />
        </> : <input className={DATE_INPUT} aria-label="이름 또는 차트번호" placeholder="이름 또는 차트번호" maxLength={20} value={q} onChange={e => { query(e.target.value); found([]); say('') }} />}
        <button type="submit" className={ds.button.primary}>{pending ? '확인 중…' : byPhone ? '번호 추가' : '환자 검색'}</button>
      </form>}
      <span role="status" className={MUTED}>{message}</span>
    </div>
    {people.length > 0 && <div className="grid max-h-44 gap-1 overflow-auto">{people.map(p => <button type="button" className="flex items-center gap-3 rounded-control bg-surface px-3 py-2 text-left hover:underline disabled:opacity-50" disabled={p.kind !== 'm'} key={p.chart} onClick={() => add(p)}>
      <b>{p.name}</b> 차트 {p.chart} · {p.mask || '번호 없음'} <span className="text-accent">{p.kind === 'm' ? '추가' : '휴대폰 없음'}</span>
    </button>)}</div>}
    {list.length > 0 && <div className="flex flex-wrap gap-3">{list.map(row => <button type="button" key={row.chart} className={TEXT_BUTTON} onClick={() => change(list.filter(r => r !== row))}>{row.name} {row.phone} 빼기 ×</button>)}</div>}
  </fieldset>
}
