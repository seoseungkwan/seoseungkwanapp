'use client'

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { isSender } from '@/components/kakao/panes/settings/model'
import type { KakaoHelper } from '@/components/kakao/useKakaoHelper'
import { ds } from '@/components/ui/classes'
import { addDays, isYmd, todayInKorea } from '@/lib/analytics/dates'
import {
  ADDED_WARNING,
  addedRows,
  addedSource,
  choices,
  confirmOf,
  DAY_WORD,
  FARTHEST_DAYS,
  firstTemplate,
  keyOf,
  limitText,
  MARK_WORD,
  resultText,
  sendButtonText,
  sendRows,
  shortName,
  twinOf,
  valuesOf,
  warningOf,
  type SendChoice,
  type SendRow,
  type SendSource,
} from '@/lib/patients/kakaoSend'
import { CHART, personKey } from '@/lib/patients/kakaoPick'
import { listDayPeople, listSends, sentToday } from '@/lib/storage/kakao'
import { KAKAO_ASK_MAX, type KakaoPerson, type KakaoSendLine, type KakaoSrc, type KakaoTemplate, type SolapiTemplate } from '@/types/kakao'
import { TalkIcon } from './ExcelButton'
import { DATE_INPUT, errorText, KakaoSection, TEXT_BUTTON, type KakaoSetup } from './KakaoPanel'
import { dayLabel } from './periods'
import { ErrorLine } from './rows/FollowupRows'
import { KakaoAddBox, type AddAnswer } from './rows/KakaoAddBox'
import { KakaoSendConfirm } from './rows/KakaoSendConfirm'
import { KakaoSendPreview, KakaoSendRows } from './rows/KakaoSendRows'
import { useKakaoSend, type SendOrder, type SendStep } from './useKakaoSend'

// 환자 탭 명단 넷(F/U · 예약 문자 · 구글 예약 · 정기 주사)의 [카톡 보내기] 칸(spec kakao-fu-send REQ-15004 · 15005, 시안 docs/mockups/kakao-fu-send).
// 실제 환자에게 나간다: 아무도 체크되지 않은 채 열리고, 확인 창의 [n명에게 보내기]를 눌러야만 첫 분을 차지한다. 보내는 차례와 멈추는 규칙은 useKakaoSend다.
// 도구는 줄(lib/patients/kakaoSend의 같은 모양) · 고른 날과, 간 분의 명단 표시를 찍을 onSent만 준다. 한 분이 갈 때마다 바로 알려 중간에 떠나도 표시가 남는다.
// 서버로 가는 것은 차트번호 · 날 · 문구 id · 명단 종류뿐이고, 이름 · 가린 번호 · 원장님이 쓴 말은 rows/KakaoSend*가 그리기만 한다.
// '환자에게 보내기'를 켠 의원인지는 도구가 본다(lib/kakao/view isLive). 아니면 이 칸이 없다.
// 명단에 없는 분은 표 위의 칸(rows/KakaoAddBox)으로 더한다(spec kakao-add-easy). 더한 분은 이 칸의 메모리에만 있고 명단 줄 위에 체크된 채 놓인다.
// 명단 줄은 그 명단의 종류로, 더한 분은 fu로 셈하고 보낸다. 명단에도 있는 분이면 명단 줄 하나만 남긴다

const MUTED = 'text-small text-muted'
const LOADING = '보낸 기록을 불러오는 중이에요'
const EMPTY: Record<KakaoSrc, string> = { fu: '이 날 오실 분이 없어요.', res: '이 날 예약이 없어요.', gcal: '이 날 예약이 없어요.', recall: '이 명단에 보낼 분이 없어요.' }
const PAST = '지난 날짜로는 보낼 수 없어요. 예약 날짜를 바꿔 주세요.'
const HINT = '누르면 바로 나가요. 밤 9시부터 아침 8시까지는 보내지 않아요.'
const ONCE = '같은 날짜로는 어느 명단에서든 한 분께 한 번만 가요.'
// 직접 적은 번호는 어느 차트의 분인지 서버가 모른다
const ONCE_PHONE = '직접 적은 번호는 같은 날짜에 그 번호로 한 번만 가요.'
const OFF = '환자에게 보내기가 꺼졌거나 보내는 PC가 바뀌어 멈췄어요. 카톡알림 › 설정을 확인해 주세요.'
const CHECKING = '이 PC에서 보낼 수 있는지 확인하는 중이에요'
const LOCKED = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-40'
// 켜 둔 사이 자정이 지나면 '오늘'이 따라 바뀌게 다시 본다
const CLOCK_MS = 30_000

export type KakaoSendPanelProps = {
  src: KakaoSrc
  /** 명단의 줄. 고른 날이 있는 명단은 그날 것만 */
  list: readonly SendSource[]
  /** 원장님을 골라 list가 줄었을 때 그날 명단 전체(spec fu-doctor AC-15703.6). 안 보이는 분을 직접 더해 같은 분께 두 번 가지 않게 본다 */
  all?: readonly SendSource[]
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

/** appts = 날 → 그날 산 예약이 있는 차트번호(F/U의 고른 날과 더한 분의 날만) */
type Loaded = { base: string; sends: readonly KakaoSendLine[]; appts: ReadonlyMap<string, readonly string[]>; count: number }
const keyOfDays = (days: readonly string[]) => [...new Set(days)].sort().join()
const daysOfKey = (key: string) => (key === '' ? [] : key.split(','))

/**
 * 그 날들에 이미 보낸 줄 · 그날 예약 · 오늘 보낸 수. again을 부르면 조용히 다시 읽고, 못 읽으면 앞 값이 남는다.
 * 더한 분의 날(added)이 늘어도 명단의 날이 그대로면 앞 값을 두고 읽는다 — 명단 표가 사라지지 않고, 아직 못 읽은 날의 더한 분만 기다린다(addedRows)
 */
function useSends(src: KakaoSrc, days: readonly string[], added: readonly string[]) {
  const base = keyOfDays(days)
  const all = keyOfDays([...days, ...added])
  // 예약이 있는 분은 구글 예약 명단에서 보낸다. 정기 주사 명단 줄은 날이 많아 미리 읽지 않고 차지할 때 DB가 본다
  const apptDays = keyOfDays([...(src === 'fu' ? days : []), ...added])
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    setFailed(false)
    const appts = Promise.all(daysOfKey(apptDays).map(async (day) => [day, (await listDayPeople(day)).appts] as const))
    Promise.all([listSends(daysOfKey(all)), appts, sentToday()]).then(
      ([sends, charts, count]) => {
        if (live) setLoaded({ base, sends, appts: new Map(charts), count })
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [base, all, apptDays, tries])
  return { loaded: loaded?.base === base ? loaded : null, /** 날을 바꾸기 앞에 읽은 것까지 */ last: loaded, failed, again: () => setTries((n) => n + 1), update: setLoaded }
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

export function KakaoSendPanel({ src, list, all = list, wait = null, day, onDay, lastDay, kakao, marks = true, onSent }: KakaoSendPanelProps) {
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

  // 더한 분(새로 더한 분이 위). 고른 날이 있는 명단에서는 늘 그날을 따라가고, 정기 주사 명단에서는 더할 때 고른 날이 남는다
  const [added, setAdded] = useState<readonly SendSource[]>([])
  const own = day === null ? added : added.map((row) => ({ ...row, day }))
  const { loaded, last, failed, again, update } = useSends(
    src,
    day === null ? list.map((row) => row.day) : [day],
    own.map((row) => row.day),
  )
  // 이 칸에서 방금 보낸 결과(줄 열쇠 → 결과). 다시 읽은 것보다 이것이 확실하다
  const [mine, setMine] = useState<ReadonlyMap<string, KakaoSendLine>>(new Map())
  const [booked, setBooked] = useState<ReadonlySet<string>>(new Set())
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set())

  const onStep = ({ row, sent, booked: hasAppt, changed: differs, line }: SendStep) => {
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
    // 구글 예약 명단 줄의 까닭은 다시 받은 비트 이름(names)으로 저절로 바뀐다
    if (differs && row.manual) setChanged((prev) => new Set(prev).add(row.key))
    // 더한 분은 명단에 줄이 없어 찍을 표시가 없다
    if (sent && row.keys.length > 0) onSent?.(row.keys)
  }
  const patient = helper?.patient === true
  const ask = helper?.ask
  const past = day !== null && day < today
  const { names, add: addNames } = useBitNames(
    src === 'gcal' && patient && !past ? ask : undefined,
    list.flatMap(({ chart }) => (CHART.test(chart) ? chart : [])),
  )
  const sends = loaded === null ? [] : [...loaded.sends, ...mine.values()]
  const extra = loaded === null || past ? [] : addedRows(own, all, { sends, appts: loaded.appts, today, template, booked, changed })
  const listed =
    loaded === null || past ? [] : sendRows(src, list, { sends, appts: src === 'fu' && day !== null ? (loaded.appts.get(day) ?? []) : [], today, late: templateId === 'late', booked, names })
  const rows = [...extra, ...listed]
  // 더한 분의 날을 못 읽었다(명단의 날은 앞서 읽었다)
  const stuck = failed && loaded !== null && extra.some((row) => !loaded.appts.has(row.day))
  // 보내는 중에 다른 날로 옮겨 가면 이 명단은 그날 것이 아니라 확인 창의 이름으로 견준다
  const nameNow = (row: SendRow) => (row.day === day ? (rows.find(({ key }) => key === row.key)?.name ?? null) : row.name)
  const { run, result, start, clear } = useKakaoSend({ helper, settings, clinic, nameNow, onNames: addNames }, onStep)
  const busy = run !== null

  if (day !== lastSeen) {
    setLastSeen(day)
    setChecked(new Set())
    // 앞 날짜로 이미 보냈거나 갔는지 모르는 더한 분은 남기지 않는다: 새 날짜로 또 가지 않게. 보내는 중이거나 앞 날의 기록을 못 읽었으면 누가 갔는지 몰라 모두 뺀다
    const went = new Set([...(last?.sends ?? []), ...mine.values()].filter((line) => line.state !== 'fail' && line.day === lastSeen).map((line) => personKey(line.chart)))
    const known = !busy && last !== null && last.base === lastSeen
    setAdded((prev) => (known ? prev.filter((row) => !went.has(personKey(row.chart))) : []))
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

  // 표가 보이는가(미리 보기는 표와 함께만 있다)
  const tabled = wait === null && rows.length > 0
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

  /** 더한 분을 맨 위에 체크된 채 놓는다. 이미 있는 분이면 그 줄을 체크하고, 같은 분인지 모르면 더하지 않는다 */
  function add(person: KakaoPerson, pickedDay: string | null, digits?: string): AddAnswer {
    const one = addedSource(person, day ?? pickedDay ?? today, digits)
    const seen = new Set(list.map(keyOf))
    const hidden = twinOf(all.filter((row) => !seen.has(keyOf(row))), one)
    if (hidden !== null)
      return {
        ok: false,
        text: hidden.same
          ? '다른 원장님 명단에 있는 분이에요. 원장님을 [전체]로 바꾸면 체크할 수 있어요.'
          : '끝 번호가 같은 분이 다른 원장님 명단에 있어요. 원장님을 [전체]로 바꿔 확인해 주세요.',
      }
    const twin = twinOf(rows, one)
    if (twin === null) {
      // 표를 읽는 중이면 twinOf가 모르므로 여기서도 같은 분은 하나만 둔다
      setAdded((prev) => [one, ...prev.filter((row) => personKey(row.chart) !== personKey(one.chart))])
      check([keyOf(one)], true)
      return { ok: true, text: `${one.name} 님을 명단 맨 위에 더했어요.` }
    }
    const { row, same } = twin
    if (!same) return { ok: false, text: '끝 번호가 같은 분이 이미 명단에 있어요. 같은 분이면 그 줄을 체크해 주세요.' }
    if (row.manual && row.day !== one.day) return { ok: false, text: `이미 명단에 있어요(${dayLabel(row.day)}). 날짜를 바꾸려면 [빼기]를 누르고 다시 더해 주세요.` }
    if (row.why !== null) return { ok: true, text: `이미 명단에 있어요. 지금은 보낼 수 없어요: ${row.why.text}` }
    check([row.key], true)
    return { ok: true, text: `이미 명단에 있는 분이라 그 줄${row.day === one.day ? '' : `(${dayLabel(row.day)})`}을 체크했어요.` }
  }

  function remove(key: string) {
    setAdded((prev) => prev.filter((row) => keyOf(day === null ? row : { ...row, day }) !== key))
    setChanged((prev) => new Set([...prev].filter((one) => one !== key)))
    check([key], false)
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

      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_300px] items-start gap-6 max-md:grid-cols-1">
        <div className="min-w-0">
          {sender && <KakaoAddBox ask={helper.ask} direct={helper.direct === true} today={today} pickDay={day === null} locked={busy || order !== null || past} onAdd={add} />}
          {past ? (
            <p className={MUTED}>{PAST}</p>
          ) : wait !== null ? (
            <p role="status" className={MUTED}>
              {wait}
            </p>
          ) : loaded === null ? (
            failed ? (
              <ErrorLine text={errorText('E-KAKAO-READ')} code="E-KAKAO-READ" onReload={again} />
            ) : (
              <p role="status" className={MUTED}>
                {LOADING}
              </p>
            )
          ) : rows.length === 0 ? (
            <p className={MUTED}>{EMPTY[src]}</p>
          ) : (
            <>
              {stuck && <ErrorLine text={errorText('E-KAKAO-READ')} code="E-KAKAO-READ" onReload={again} />}
              <KakaoSendRows
                src={src}
                rows={rows}
                checked={checked}
                locked={busy || order !== null}
                templateName={shortName(choice?.name ?? '')}
                onCheck={check}
                onShow={setShown}
                onRemove={remove}
              />
              {result && (
                <div className="mt-3.5 grid gap-3">
                  <ResultLine
                    text={resultText(result, marks && onSent && result.sent > result.added.sent ? MARK_WORD[src] : null, src !== 'gcal' && result.added.noTalk === 0)}
                  />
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
                      if (!blocked && template !== null) setOrder({ template, rows: chosen })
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
                  {ONCE} {extra.some((row) => row.directPhone !== undefined) && `${ONCE_PHONE} `}
                  {limitText(loaded.count, settings, today)}
                </span>
              </div>
            </>
          )}
        </div>
        {tabled && usable && preview && <KakaoSendPreview template={template} values={valuesOf(preview.src, preview, clinic)} clinic={clinic.name} />}
        {tabled && !usable && <NotUsable template={template} choice={choice} />}
      </div>
      {order && (
        <KakaoSendConfirm
          text={confirmOf(src, order.rows, order.template.name)}
          warning={order.rows.some((row) => row.manual) ? `${warningOf(src)} ${ADDED_WARNING}` : warningOf(src)}
          onSend={() => void send(order)}
          onClose={() => setOrder(null)}
        />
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
        <span id={listId} role="listbox" aria-label="문구" className="absolute top-9 left-0 z-20 grid max-h-90 w-100 overflow-y-auto rounded-control max-md:w-[min(25rem,calc(100vw-3rem))] border border-line-strong bg-surface py-1 shadow-float">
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
