'use client'

import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Icon } from '@/components/common/Icon'
import { MOBILE_HELP, mobileOf } from '@/components/kakao/rows/mobile'
import { useViewing } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { compareYmd, todayInKorea } from '@/lib/analytics/dates'
import { phonesOf, phoneView, STAGE_LABEL, type KakaoPhones } from '@/lib/kakao/view'
import { dueAtOf, dueLabel, isPast } from '@/lib/kakao/when'
import { afterSave, listKakaoDue, loadKakao } from '@/lib/storage/kakao'
import type { CalAppt } from '@/types/calendar'
import type { KakaoMode, KakaoMsg, KakaoSettings } from '@/types/kakao'
import { HINT, INPUT, LABEL, type AddDraft } from './AddPanel'
import type { CalendarWorkerApi } from './useCalendarWorker'

// 예약 더하기 · 고치기 판 '카톡 안내' 칸(spec kakao-alimtalk REQ-11316, 시안 docs/mockups/kakao-alimtalk ?s=add|addnew).
// KakaoBox = 그리기만. useApptKakao = 설정 읽기 · 받는 번호 찾기 · 고른 것 · 예약을 저장한 뒤 넣기(CalendarScreen이 쓴다).
// 칸은 카톡알림을 켠 의원에만 있다: 안 켬 · 꺼 둠 · 읽기 실패 · 다른 의원 보는 중 · 지난 날 · 고치기에서 보낼 줄을 모를 때는 칸이 없고(판이 지금과 같다) 저장 뒤 아무것도 부르지 않는다.
// 신환이 적은 휴대폰은 입력 칸에만 있다(상태에 두지 않음) → 저장할 때 읽어 이 PC 도우미(keep)에만 준다. 서버 · Worker · 주소 · 기록에는 없다

const STAGES = ['pre', 'day'] as const
type Stage = (typeof STAGES)[number]

const FIND_WAIT_MS = 400 // 차트번호를 적고 멈춘 뒤 가린 번호를 찾기까지
const CHART = /^\d{1,10}$/
const NO_PHONES = phonesOf([], [])
const SMALL_TEXT_BUTTON = ds.textButton.replace('text-body', 'text-small')

// ── 전날 · 당일 줄 고르기 ────────────────────────────────────

/** 보낼 줄: 보내지 않기로 한 종류와 이미 지난 때는 뺀다. rows = 이 예약에서 이미 만든 줄(그 날 그대로면 그 줄의 때 — 설정을 바꿔도 만든 줄의 때는 그대로다) */
export function apptLines(
  { day, kindId }: Pick<AddDraft, 'day' | 'kindId'>,
  settings: Pick<KakaoSettings, 'preAt' | 'dayAt' | 'kindMap'>,
  rows: readonly KakaoMsg[],
  now: Date,
): { stage: Stage; dueAt: string }[] {
  const words = kindId === null ? undefined : settings.kindMap[kindId]
  return STAGES.filter((stage) => words?.[stage] !== null)
    .map((stage) => ({ stage, dueAt: rows.find((row) => row.stage === stage && row.day === day)?.dueAt ?? dueAtOf(day, stage, settings) }))
    .filter(({ dueAt }) => !isPast(dueAt, now))
}

// ── 그리기 ──────────────────────────────────────────────────

export type KakaoBoxProps = {
  mode: KakaoMode
  /** 받는 번호 줄 · 신환 휴대폰 칸('input') · 없음(고치기, 이름 · 차트번호를 아직 안 적음) */
  to: { text: string; missing: boolean; hint: string | null } | 'input' | null
  /** 신환 휴대폰 칸. 저장할 때만 읽는다 */
  phone: RefObject<HTMLInputElement | null>
  /** 확정 안내 체크. 고치기면 null(체크 없음, AC-11316.4) */
  confirm: boolean | null
  lines: readonly { stage: Stage; when: string; skipped: boolean }[]
  onConfirm(on: boolean): void
  /** 보내지 않기(참) · 되돌리기(거짓) */
  onSkip(stage: Stage, on: boolean): void
}

export function KakaoBox({ mode, to, phone, confirm, lines, onConfirm, onSkip }: KakaoBoxProps) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="grid gap-2 rounded-float border border-line bg-canvas p-4">
      <div className="flex items-center justify-between gap-2">
        <span id={id} className="text-small font-semibold text-ink">
          카톡 안내
        </span>
        <span className={ds.chip.warning}>{mode === 'me' ? '시험 중 · 내 번호로만' : '시험 중 · 기록만'}</span>
      </div>
      {to === 'input' ? (
        <PhoneField phone={phone} />
      ) : (
        to !== null && (
          <p className="text-small text-ink-2">
            받는 번호 <b className={`font-semibold tabular-nums ${to.missing ? 'text-negative' : 'text-ink'}`}>{to.text}</b>
            {to.hint !== null && <span className={HINT}>{` ${to.hint}`}</span>}
          </p>
        )
      )}
      {confirm !== null && (
        <label className="flex w-fit cursor-pointer items-center gap-2 text-small text-ink">
          <span className={ds.checkboxWrap}>
            <input type="checkbox" className={ds.checkbox} checked={confirm} onChange={(event) => onConfirm(event.target.checked)} />
            <Icon name="check" className={ds.checkboxMark} />
          </span>
          저장하면 확정 안내 바로 보내기
        </label>
      )}
      {lines.length > 0 && (
        <div className="grid gap-1">
          {lines.map(({ stage, when, skipped }) => {
            const action = skipped ? '되돌리기' : '보내지 않기'
            return (
              <div key={stage} className={`grid grid-cols-[4.75rem_minmax(0,1fr)_auto] items-center gap-x-2 text-small ${skipped ? 'text-muted' : 'text-ink'}`}>
                <b className="font-semibold">{STAGE_LABEL[stage]}</b>
                <span className="tabular-nums">{skipped ? `${when} · 보내지 않음` : when}</span>
                <button type="button" aria-label={`${STAGE_LABEL[stage]} ${action}`} className={SMALL_TEXT_BUTTON} onClick={() => onSkip(stage, !skipped)}>
                  {action}
                </button>
              </div>
            )
          })}
        </div>
      )}
      <p className={HINT}>예약을 옮기면 새 시간으로 다시 맞추고, 취소하면 같이 취소돼요.</p>
    </div>
  )
}

/** 신환 휴대폰 칸(AC-11316.2). 꼴이 틀려도 예약 저장은 막지 않는다 — 벗어날 때 알리기만 한다 */
function PhoneField({ phone }: { phone: RefObject<HTMLInputElement | null> }) {
  const id = useId()
  const [bad, setBad] = useState(false)
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={LABEL}>
        휴대폰 <span className={HINT}>신환이라 비트에 번호가 없어요</span>
      </label>
      <input
        ref={phone}
        id={id}
        type="text"
        inputMode="tel"
        autoComplete="off"
        maxLength={20}
        placeholder="010-0000-0000"
        aria-invalid={bad || undefined}
        aria-describedby={`${id}-help`}
        className={`${INPUT} tabular-nums aria-invalid:border-negative`}
        onBlur={(event) => setBad(event.target.value.trim() !== '' && mobileOf(event.target.value) === null)}
      />
      {bad && <span className={ds.fieldError}>{MOBILE_HELP}</span>}
      <span id={`${id}-help`} className={HINT}>
        이 PC에만 두고, 차트번호가 생기면 비트 번호로 바꿔요. 비워도 예약은 저장돼요.
      </span>
    </div>
  )
}

// ── 판과 잇기 ────────────────────────────────────────────────

/** 판을 한 번 연 것(화면의 layer 그대로 — 새로 열면 새 것). appt = 고치는 예약의 연 때 모습, 더하기면 null */
type Opening = { appt: CalAppt | null }
/** 저장할 때 판에서 꺼낸 것. phone = 신환 칸에 적힌 글(빈 칸이면 null) */
export type KakaoTake = { confirm: boolean; skipped: Stage[]; phone: string | null }

export type ApptKakao = {
  /** AddPanel kakao 자리에 넣을 칸. 없으면 null */
  box: ReactNode
  /** [저장]을 누른 때 고른 것. 칸이 없거나 고치기에서 바꾼 것이 없으면 null(아무것도 저장하지 않는다) */
  take(): KakaoTake | null
  /** 예약을 저장한 뒤: 확정 안내 · 보내지 않기(서버) → 신환 번호(이 PC 도우미). 모두 됐으면 참. 던지지 않는다 */
  save(apptId: string, taken: KakaoTake): Promise<boolean>
}

/** 사람 열쇠(DB kakao_person과 같다): 차트번호가 있으면 앞자리 0을 뗀 차트번호(0123과 123은 한 분), 없으면 이름 */
const personOf = (chart: string | null, name: string) => (chart?.trim() ? `c:${chart.trim().replace(/^0+(?=.)/, '')}` : `n:${name.trim()}`)
/** 보낼 줄이 있을 수 있는 예약(DB kakao_alive와 같다): 취소 · 왔음 · 안 옴 · 구글에서 지워짐이 아님 */
const isAlive = (appt: CalAppt) => appt.status === 'auto' && appt.auto === null && !appt.gGone

export function useApptKakao(opening: Opening | null, draft: AddDraft, { bit, ask }: { bit: boolean; ask: CalendarWorkerApi['askKakao'] }): ApptKakao {
  const settings = useSettings(opening !== null)
  const before = opening?.appt ?? null
  const adding = opening !== null && before === null && settings !== null
  const rows = useMade(settings === null ? null : opening)
  const phones = useMasks(adding && bit ? draft.chart : '', ask)
  const pcTag = useSender(adding && bit && settings.pcTag !== null, ask)
  const sender = bit && pcTag !== null && pcTag === settings?.pcTag

  const phone = useRef<HTMLInputElement>(null)
  // 고른 것은 이번에 연 판의 것만 쓴다(새로 열면 처음 값부터)
  const [choice, setChoice] = useState<{ of: Opening | null; confirm?: boolean; skip?: Partial<Record<Stage, boolean>> }>({ of: null })
  const mine = choice.of === opening ? choice : { of: opening }
  const confirm = mine.confirm ?? settings?.confirmDefault ?? false
  const wasSkipped = (stage: Stage) => rows?.some((row) => row.stage === stage && row.state === 'skip') ?? false
  const isSkipped = (stage: Stage) => mine.skip?.[stage] ?? wasSkipped(stage)

  const now = new Date()
  const open = opening !== null && settings !== null && rows !== null && compareYmd(draft.day, todayInKorea(now)) >= 0
  const lines = open ? apptLines(draft, settings, rows, now) : []
  const shown = open && (before === null || lines.length > 0)

  function receiver(): KakaoBoxProps['to'] {
    if (!adding) return null
    if (draft.chart !== '') {
      const { text, missing } = phoneView({ chart: draft.chart, apptId: null }, bit ? phones : null)
      const kind = bit ? phones.people.get(draft.chart)?.kind : undefined
      return { text, missing, hint: kind === 'm' ? '비트에서 찾았어요' : kind === 't' ? '휴대폰이 아니에요' : null }
    }
    if (draft.name.trim() === '') return null // 아직 누구인지 모른다
    return sender ? 'input' : { text: '번호 없음', missing: true, hint: '보내는 PC에서 넣을 수 있어요' }
  }

  return {
    box: shown ? (
      <KakaoBox
        mode={settings.mode}
        to={receiver()}
        phone={phone}
        confirm={before === null ? confirm : null}
        lines={lines.map(({ stage, dueAt }) => ({ stage, when: dueLabel(dueAt, now), skipped: isSkipped(stage) }))}
        onConfirm={(on) => setChoice({ ...mine, confirm: on })}
        onSkip={(stage, on) => setChoice({ ...mine, skip: { ...mine.skip, [stage]: on } })}
      />
    ) : null,
    take() {
      if (!shown) return null
      const skipped = STAGES.filter(isSkipped)
      if (before === null) return { confirm, skipped, phone: phone.current?.value.trim() || null }
      // 고치기: 줄을 바꿨거나, 보내지 않기를 눌러 둔 예약을 다른 날 · 다른 분으로 옮길 때만 넣는다. 나머지는 예약 저장이 DB에서 저절로 맞춘다 —
      // 그대로인데 넣으면 판을 연 사이 다른 PC가 누른 보내지 않기가 풀린다
      const touched = STAGES.some((stage) => isSkipped(stage) !== wasSkipped(stage))
      const moved = draft.day !== before.day || personOf(draft.chart, draft.name) !== personOf(before.chart, before.name)
      return touched || (moved && skipped.length > 0) ? { confirm: false, skipped, phone: null } : null
    },
    async save(apptId, taken) {
      const saved = await afterSave(apptId, taken.confirm, taken.skipped).then(
        () => true,
        () => false,
      )
      if (taken.phone === null) return saved
      const digits = mobileOf(taken.phone)
      if (digits === null) return false
      const answer = await ask({ do: 'keep', appt: apptId, phone: digits })
      return saved && answer.ok && answer.reply.ok
    },
  }
}

/** 켠 의원의 설정. 화면을 열 때와 판을 열 때마다 읽는다(다른 PC가 바꿨을 수 있다). 안 켬 · 꺼 둠 · 읽기 실패 · 다른 의원 보는 중이면 null */
function useSettings(open: boolean): KakaoSettings | null {
  const viewing = useViewing() !== null
  const [settings, setSettings] = useState<KakaoSettings | null>(null)
  const loaded = useRef(false)
  useEffect(() => {
    if (viewing || (!open && loaded.current)) return
    let live = true
    loadKakao().then(
      (data) => {
        if (!live) return
        loaded.current = true
        setSettings(data?.settings.enabled ? data.settings : null)
      },
      () => {}, // 카톡 칸만 없다(예약은 그대로 쓴다)
    )
    return () => {
      live = false
    }
  }, [open, viewing])
  return viewing ? null : settings
}

const NO_ROWS: KakaoMsg[] = []

/** 고치는 예약에서 이미 만든 전날 · 당일 줄(아직 안 보낸 것). 더하기면 빈 목록, 읽기 전 · 실패 · 보낼 일이 없는 예약이면 null */
function useMade(opening: Opening | null): KakaoMsg[] | null {
  const [made, setMade] = useState<{ of: Opening; rows: KakaoMsg[] } | null>(null)
  useEffect(() => {
    const appt = opening?.appt
    if (!opening || !appt || !isAlive(appt)) return
    let live = true
    const person = personOf(appt.chart, appt.name)
    // 지난 날 예약은 남은 줄이 없다
    const due = compareYmd(appt.day, todayInKorea()) < 0 ? Promise.resolve(NO_ROWS) : listKakaoDue(appt.day)
    due.then(
      (rows) => {
        if (live) setMade({ of: opening, rows: rows.filter((row) => row.person === person && row.day === appt.day && (row.stage === 'pre' || row.stage === 'day')) })
      },
      () => {}, // 지금 상태를 모르면 칸을 보이지 않는다
    )
    return () => {
      live = false
    }
  }, [opening])
  if (opening === null) return null
  if (opening.appt === null) return NO_ROWS
  return made?.of === opening ? made.rows : null
}

/** 적은 차트번호의 가린 번호를 비트에서 찾는다(적고 멈추면 한 번, 이미 찾은 것은 다시 묻지 않음). 빈 글이면 묻지 않는다 */
function useMasks(chart: string, ask: CalendarWorkerApi['askKakao']): KakaoPhones {
  const [phones, setPhones] = useState<KakaoPhones>(NO_PHONES)
  const wanted = CHART.test(chart) && !phones.people.has(chart) ? chart : null
  useEffect(() => {
    if (wanted === null) return
    const timer = setTimeout(() => {
      void ask({ do: 'people', charts: [wanted], appts: [] }).then((answer) => {
        if (answer.ok) setPhones((known) => ({ ...known, people: new Map([...known.people, ...phonesOf(answer.reply.people, []).people]) }))
      })
    }, FIND_WAIT_MS)
    return () => clearTimeout(timer)
  }, [ask, wanted])
  return phones
}

/** 이 PC 도우미의 표시(보내는 PC인지 견주려고). 처음 필요할 때 한 번 묻고, 모르면 null */
function useSender(wanted: boolean, ask: CalendarWorkerApi['askKakao']): string | null {
  const [tag, setTag] = useState<string | null>(null)
  const missing = wanted && tag === null
  useEffect(() => {
    if (!missing) return
    void ask({ do: 'status' }).then((answer) => {
      if (answer.ok) setTag(answer.reply.pcTag)
    })
  }, [ask, missing])
  return tag
}
