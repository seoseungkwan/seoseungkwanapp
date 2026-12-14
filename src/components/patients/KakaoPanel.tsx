'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import type { SaveBody } from '@/components/kakao/TalkPreview'
import type { KakaoHelper } from '@/components/kakao/useKakaoHelper'
import { useReadOnly } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { addDays, isYmd, todayInKorea } from '@/lib/analytics/dates'
import { errorInfo } from '@/lib/errors'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { MODE_CHIP } from '@/lib/kakao/view'
import { dueAtOf } from '@/lib/kakao/when'
import { isLate, kakaoItems, kakaoPick, kakaoWhen, sendText, type KakaoPickView, type KakaoPickWhen } from '@/lib/patients/kakaoPick'
import { revisitDay } from '@/lib/patients/revisit'
import { addOne, listDayPeople, loadKakao, saveKakaoBody, type KakaoAdded, type KakaoData, type KakaoDayPeople } from '@/lib/storage/kakao'
import type { KakaoSettings } from '@/types/kakao'
import { TalkIcon } from './ExcelButton'
import { dayLabel } from './periods'
import { ErrorLine } from './rows/FollowupRows'
import { KakaoPickPreview, KakaoPickRows } from './rows/KakaoPickRows'

// 환자 탭 [카톡 보내기] 칸(spec kakao-alimtalk REQ-11317 · 11318, design.md 3-4 · 9절 5 · 9, 시안 ?s=fu · ?s=lapsed). 정기 주사 명단의 칸은 RecallKakao다.
// 도구가 이미 가진 보기 모양에서 오실 날 하루의 줄을 골라(lib/patients/kakaoPick) 예약 탭 · 이미 만든 줄과 견준다. 도우미를 더 부르지 않는다.
// 서버로 가는 것은 오실 날 · 보낼 때 · 차트번호 · 문구 id뿐이다(addOne). 이름 · 전화 · 원장님이 쓴 말은 rows/KakaoPickRows가 그리기만 하고,
// 명단의 연락함 표시(Worker · 도우미 저장)는 건드리지 않는다(AC-11317.4). 카톡알림을 켠 의원만, 다른 의원을 보는 중이면 읽지도 않는다

/** 카톡알림 설정 · 문구와 미리 보기에 넣을 병원 정보 */
export type KakaoSetup = KakaoData & {
  clinic: { name: string; tel: string | null }
  /** 미리 보기의 [문구 고치기](AC-11322.2). 환자 탭은 원장만 연다 */
  saveBody?: SaveBody
  /** 이 PC 도우미의 카톡 통로. '환자에게 보내기'를 켠 의원만 PatientsScreen이 넘긴다(spec kakao-fu-send) */
  helper?: KakaoHelper
}

/** 환자 탭에 들어올 때 한 번 읽고, 카톡알림 도구(away)에 있다가 떠나면 다시 읽는다(그 사이 켰거나 문구를 고쳤을 수 있다 — 읽는 동안 · 실패하면 앞 값). 켠 의원만 값이 있다: 안 켬 · 꺼짐 · 읽는 중 · 읽기 실패(SQL 실행 전 포함) · 보는 중이면 없고, 그러면 화면은 지금 그대로다 */
export function useKakaoSetup(clinic: KakaoSetup['clinic'], away = false): KakaoSetup | undefined {
  const readOnly = useReadOnly()
  const [data, setData] = useState<KakaoData | null>(null)
  useEffect(() => {
    if (readOnly || away) return
    let live = true
    loadKakao().then(
      (loaded) => {
        if (live) setData(loaded)
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [readOnly, away])
  const saveBody = useCallback<SaveBody>(async (template, body) => {
    const next = await saveKakaoBody(template.id, body)
    setData((prev) => prev && { ...prev, templates: prev.templates.map((one) => (one.id === next.id ? next : one)) })
  }, [])
  const { name, tel } = clinic
  return useMemo(() => (!readOnly && data?.settings.enabled ? { ...data, clinic: { name, tel }, saveBody } : undefined), [readOnly, data, name, tel, saveBody])
}

const MUTED = 'text-small text-muted'
export const TEXT_BUTTON = `inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-control text-small font-medium text-accent underline-offset-3 transition hover:underline ${ds.focusRing}`
export const DATE_INPUT = `h-8 w-35 rounded-control border border-line-strong bg-surface px-2 text-small text-ink ${ds.focusRing}`
const LATE = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-40'

const LOADING = '예약을 불러오는 중이에요'
const EMPTY = '이 날 오실 분이 없어요.'
const HINT = '예약 탭에 예약이 있는 분은 예약 안내에 이미 들어 있어서 빼 두었어요. 한 분께 두 번 만들지 않아요.'
// 서버가 받는 오실 날: 오늘부터 366일 뒤까지
const MAX_DAYS = 366
// 켜 둔 사이 보낼 때가 지나면 단추 글이 따라 바뀌게 다시 본다
const CLOCK_MS = 30_000

export const errorText = (code: 'E-KAKAO-READ' | 'E-KAKAO-SAVE') => {
  const { what, fix } = errorInfo(code)
  return `${what}. ${fix}`
}
export const addedText = ({ made, appt, again }: KakaoAdded, head = `보낼 카톡에 ${made}명을 넣었어요`) =>
  `${head}${appt + again > 0 ? ` · 예약이 있거나 이미 만든 ${appt + again}명은 뺐어요` : ''}`

// 시안 .chip-live: 다른 칩과 크기는 같고 남색 바탕에 흰 글자
const REAL_CHIP = 'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-control bg-accent px-1.5 text-caption font-medium text-surface'

/** 환자 탭 카톡 칸의 틀: 제목과 칩. real = 환자에게 진짜로 가는 칸(KakaoSendPanel), 아니면 시험 중 칩 */
export function KakaoSection({ mode, real = false, children }: { mode?: KakaoSettings['mode']; real?: boolean; children: ReactNode }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className="mt-6 rounded-float border border-line bg-surface px-5 pt-5 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 id={titleId} className="text-subtitle font-semibold text-ink">
          카톡 보내기
        </h3>
        {real ? <span className={REAL_CHIP}>환자에게 진짜로 가요</span> : mode && <span className={ds.chip.warning}>{MODE_CHIP[mode]}</span>}
      </div>
      {children}
    </section>
  )
}

export type KakaoPanelProps = {
  view: KakaoPickView
  /** 이 명단을 읽은 날. 처음 오실 날은 그다음 날이다 */
  today: string
  kakao: KakaoSetup
}

/** F/U 명단이 [카톡 보내기]를 누른 동안만 붙인다(펼칠 때마다 그날 예약을 새로 읽는다) */
export function KakaoPanel({ view, today, kakao }: KakaoPanelProps) {
  const { settings, templates, clinic, saveBody } = kakao
  const dayId = useId()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), CLOCK_MS)
    return () => clearInterval(timer)
  }, [])

  const [day, setDay] = useState(() => revisitDay(today))
  const [dayText, setDayText] = useState(day)
  const [editingDay, setEditingDay] = useState(false)
  const [wanted, setWanted] = useState<KakaoPickWhen>('pre')
  // 사람이 뺀 분. 오실 날을 바꾸면 처음처럼 모두 고른다
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())

  // 그날 예약 · 이미 만든 줄. 다른 날 것이면 아직 읽는 중이다
  const [loaded, setLoaded] = useState<{ day: string; people: KakaoDayPeople } | null>(null)
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    setFailed(false)
    listDayPeople(day).then(
      (people) => {
        if (live) setLoaded({ day, people })
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [day, tries])
  const people = loaded?.day === day ? loaded.people : null

  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<KakaoAdded | 'failed' | null>(null)

  const firstDay = todayInKorea(now)
  const lastDay = addDays(firstDay, MAX_DAYS)
  const when = kakaoWhen(wanted, day, settings, now)
  const rows = people ? kakaoPick(view, day, people, now) : []
  const items = kakaoItems(rows, off)
  const blocked = items.length === 0 || day < firstDay
  // 미리 보기: 고른 첫 분. 모두 뺐으면 보낼 수 있는 첫 분
  const shown = rows.find((row) => row.why === null && !off.has(row.chart)) ?? rows.find((row) => row.why === null)
  const templateOf = (id: string) => (templates.find((one) => one.id === id) ?? DEFAULT_TEMPLATES.find((one) => one.id === id))!
  const templateName = (id: string) => templateOf(id).name.replace(/ 안내$/, '')

  function changeDay(next: string) {
    setDayText(next)
    // 지난 날 · 크롬이 연도를 치는 동안 내는 0002-… 값은 쓰지 않는다
    if (!isYmd(next) || next < firstDay || next > lastDay || next === day) return
    setDay(next)
    setOff(new Set())
    setResult(null)
  }

  function pick(chart: string, on: boolean) {
    setOff((prev) => {
      const next = new Set(prev)
      if (on) next.delete(chart)
      else next.add(chart)
      return next
    })
  }

  async function send() {
    if (blocked || people === null || sending.current) return
    const at = new Date()
    setNow(at)
    // 켜 둔 사이 그 때가 지났다: 보내지 않고 바뀐 단추 글을 보고 다시 누르게 한다
    if (isLate(when, day, settings, at)) return
    sending.current = true
    setBusy(true)
    setResult(null)
    let added: KakaoAdded | null = null
    try {
      added = await addOne(day, when, items)
    } catch {
      // 종류만 있는 오류다. 화면 글은 E-KAKAO-SAVE 하나
    }
    const dueAt = when === 'now' ? at.toISOString() : dueAtOf(day, when, settings)
    // 만든 줄이 `… 시험 대기` · `… 시험 · 환자에게 안 나감`이 되게 그날 것을 다시 읽는다. 못 읽으면 방금 보낸 분만 더한다
    const fresh = await listDayPeople(day).catch(() => (added ? { ...people, made: [...people.made, ...items.map(({ chart }) => ({ chart, dueAt }))] } : people))
    setLoaded((prev) => (prev?.day === day ? { day, people: fresh } : prev))
    setNow(new Date()) // '지금' 줄은 서버가 적은 때가 누른 때보다 조금 늦다
    setResult(added ?? 'failed')
    sending.current = false
    setBusy(false)
  }

  return (
    <KakaoSection mode={settings.mode}>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-small text-ink-2">
          오실 날 <b className="font-semibold text-ink">{dayLabel(day)}</b>
        </span>
        <button type="button" aria-expanded={editingDay} className={TEXT_BUTTON} onClick={() => setEditingDay((open) => !open)}>
          바꾸기
        </button>
        {editingDay && (
          <>
            <label className="sr-only" htmlFor={dayId}>
              오실 날
            </label>
            <input
              id={dayId}
              type="date"
              className={DATE_INPUT}
              min={firstDay}
              max={lastDay}
              value={dayText}
              onChange={(event) => changeDay(event.target.value)}
              onBlur={() => setDayText(day)}
            />
          </>
        )}
        <span className="ml-3 text-small font-semibold text-ink">보낼 때</span>
        <div role="group" aria-label="보낼 때" className={ds.segment.group}>
          {(
            [
              ['pre', `전날 ${settings.preAt}`],
              ['day', `당일 ${settings.dayAt}`],
              ['now', '지금'],
            ] as const
          ).map(([id, text]) => {
            const late = isLate(id, day, settings, now)
            return (
              <button
                key={id}
                type="button"
                aria-pressed={id === when}
                aria-disabled={late ? true : undefined}
                className={`${ds.segment.button} ${id === when ? ds.segment.on : ds.segment.off} ${LATE}`}
                onClick={() => {
                  if (!late) setWanted(id)
                }}
              >
                {text}
              </button>
            )
          })}
        </div>
      </div>

      {people === null ? (
        <div className="mt-4">
          {failed ? (
            <ErrorLine text={errorText('E-KAKAO-READ')} code="E-KAKAO-READ" onReload={() => setTries((n) => n + 1)} />
          ) : (
            <p role="status" className={MUTED}>
              {LOADING}
            </p>
          )}
        </div>
      ) : rows.length === 0 ? (
        <p className={`mt-4 ${MUTED}`}>{EMPTY}</p>
      ) : (
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_300px] items-start gap-6">
          <div className="min-w-0">
            <KakaoPickRows rows={rows} off={off} templateNames={{ inj: templateName('inj'), fu: templateName('fu') }} onPick={pick} />
            <p className="mt-4 text-small text-ink-2">
              <b className="font-semibold text-ink">시험 중이라 환자에게는 아무것도 나가지 않아요.</b> 리비짓 카톡은 지금처럼 그대로 나가요.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
              <button type="button" aria-disabled={blocked ? true : undefined} aria-busy={busy ? true : undefined} className={ds.button.primary} onClick={() => void send()}>
                <TalkIcon />
                {sendText(items.length, when, day, settings, now)}
              </button>
              <span className={ds.help}>{HINT}</span>
            </div>
            {result === 'failed' ? (
              <div className="mt-2">
                <ErrorLine text={errorText('E-KAKAO-SAVE')} code="E-KAKAO-SAVE" />
              </div>
            ) : (
              result && (
                <p role="status" className={`mt-2 ${MUTED}`}>
                  {addedText(result)}
                </p>
              )
            )}
          </div>
          {shown && (
            <KakaoPickPreview
              name={shown.name}
              day={day}
              template={templateOf(shown.template)}
              clinic={clinic}
              saveBody={templates.some(({ id }) => id === shown.template) ? saveBody : undefined}
            />
          )}
        </div>
      )}
    </KakaoSection>
  )
}

/** 장기 미방문 명단의 [카톡 보내기]: 막는 글만 있고 보내는 단추가 없다(AC-11318.1) */
export function KakaoBlocked() {
  return (
    <KakaoSection>
      <div className="mt-3 grid gap-1 rounded-control bg-canvas px-4 py-3 text-small text-ink-2">
        <b className="font-semibold text-ink">이 명단은 카톡으로 보낼 수 없어요</b>
        <span>오래 안 오신 분께 다시 오시라고 하는 글은 카카오가 광고로 볼 수 있어요. 알림톡으로는 예약 · 예정일 같은 안내만 보낼 수 있어요.</span>
        <span>지금처럼 [명단 복사]로 문자를 보내 주세요.</span>
      </div>
    </KakaoSection>
  )
}
