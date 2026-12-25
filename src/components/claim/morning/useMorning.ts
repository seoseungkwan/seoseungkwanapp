'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { todayInKorea } from '@/lib/analytics/dates'
import { readMorningOn, saveMorningOn } from '@/lib/storage/claimMorning'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { CheckedClaim } from '../claimLoad'
import type { DateRow } from '../dateList'
import type { DatesState } from '../DateStep'
import type { RuleHide } from '../useRuleHide'
import { dayOf, mayStart, readMemo, writeDay, writeUsed } from './memo'
import { fixVisits, morningPeriod } from './plan'

// 저절로 점검의 차례(specs/claim-morning design.md 5절): 언제 · 어느 기간을 점검하고 무엇을 기억하나. 불러오기와 점검은 청구 화면의 load를 그대로 부른다.
// tab = 청구 탭(하는 중 · 못 함 화면을 그린다) · quiet = 앱 틀이 보이지 않게 그린 청구 화면(끝나면 onEnd 한 번, 센 수는 앱 틀이 적는다)

export type MorningEnd = 'none' | 'done' | 'failed'
export type MorningMode = { mode: 'tab' } | { mode: 'quiet'; onEnd(how: MorningEnd): void }
/** 불러오기를 누가 시켰나: 사람 · 폰 · 저절로 점검 */
export type LoadBy = 'hand' | 'phone' | 'morning'
/** 불러오기의 끝: 점검까지 됨 · 실패 · 그새 다른 불러오기나 멈추기가 대신함 */
export type LoadEnd = 'done' | 'failed' | 'gone'

/** 못 한 화면에서 비트 연결을 다시 보는 간격(AC-20704.2) */
const RETRY_MS = 60_000
/** 켜 둔 채 날이 바뀌었는지 보는 간격과, 사람이 쓰지 않는다고 보는 시간(AC-20701.8) */
const LOOK_MS = 5 * 60_000
const IDLE_MS = 10 * 60_000
/** 점검이 끝난 뒤 숨은 화면을 내리기까지: 지난 메모 한 장이 올라갈 틈(useMemoBookUpload는 화면이 있는 동안만 올린다) */
const SETTLE_MS = 5_000

const NOTHING = { done: undefined, from: undefined, to: undefined, fix: undefined }

export type Morning = {
  /** [저절로 점검]이 켜졌나. null = 아직 모르거나 읽지 못했다(줄을 그리지 않는다) */
  on: boolean | null
  /** 저절로 한 점검이 하는 중이거나 못 했다. period = 아직 날짜를 못 읽었으면 null */
  auto: { period: DateRange | null } | null
  /** 마지막으로 못 한 때 */
  failedAt: Date | null
  /** 연결되면 저절로 다시 한다 */
  retries: boolean
  /** 못 한 화면의 [다시 점검]: 날짜부터 다시 읽는다 */
  again(): void
  /** 끝난 화면의 [다시 점검]: 같은 기간을 비트에서 다시 읽는다 */
  redo(period: DateRange): void
  /** [멈추기] */
  stop(): void
  /** 사람 · 폰이 불러온다: 하던 저절로 점검은 그만두고, 사람이면 그날은 더 하지 않는다 */
  leave(by: LoadBy): void
  /** 사람이 기간을 건드렸다: 화면을 열 때의 저절로 점검을 하지 않는다 */
  touchPeriod(): void
  toggle(on: boolean): Promise<void>
}

export function useMorning(deps: {
  mode: MorningMode | undefined
  dates: DatesState
  /** 하는 불러오기가 없다 */
  resting: boolean
  result: CheckedClaim | null
  /** 지금 결과가 저절로 한 점검의 것이다 */
  ours: boolean
  verifying: boolean
  /** 못 한 화면이 보인다 */
  offShown: boolean
  hide: RuleHide
  /** 불러오는 중 · 비트에 넣는 중 */
  busy(): boolean
  /** 비트에 정상으로 붙어 있나. 도우미가 꺼졌다 켜졌으면 다시 붙어 본다(던질 수 있다) */
  linked(): Promise<boolean>
  /** 날짜 목록을 처음부터 읽는다(못 읽으면 null) */
  loadDates(): Promise<DateRow[] | null>
  /** 보던 목록을 둔 채 다시 읽는다(못 읽거나 바쁘면 null) */
  refreshDates(): Promise<DateRow[] | null>
  load(period: DateRange): Promise<LoadEnd>
  /** 하는 중 · 못 함 화면이 있는 칸(점검 결과)으로 간다 */
  toResult(): void
}): Morning {
  const { mode, dates, resting, result, ours, verifying, offShown, hide } = deps
  const active = mode !== undefined
  const quiet = mode?.mode === 'quiet'
  const now = useRef(deps)
  now.current = deps

  const [on, setOn] = useState<boolean | null>(null)
  const [user, setUser] = useState<string | null>(null)
  /** 설정과 로그인을 다 읽었다(못 읽은 것도) */
  const [known, setKnown] = useState(false)
  const [auto, setAuto] = useState<Morning['auto']>(null)
  const [failedAt, setFailedAt] = useState<Date | null>(null)
  const seen = useRef({ on, user })
  seen.current = { on, user }
  /** 하던 차례. 멈추거나 다른 불러오기가 시작하면 오른다 */
  const turn = useRef(0)
  const running = useRef(false)
  const opened = useRef(false)
  const periodTouched = useRef(false)
  const touchedAt = useRef(Date.now())
  const ended = useRef(false)
  /** 로그인을 읽기 전에 사람이 멈췄거나 불러왔다: 알게 되면 적는다(AC-20701.7) */
  const offLate = useRef(false)

  const write = (patch: Parameters<typeof writeDay>[2]) => {
    if (seen.current.user !== null) writeDay(seen.current.user, todayInKorea(), patch)
  }
  const end = (how: MorningEnd) => {
    const hidden = now.current.mode
    if (hidden?.mode !== 'quiet' || ended.current) return
    ended.current = true
    hidden.onEnd(how)
  }
  /** 못 했거나 비켰다: 하루 다섯 번 가운데 한 번(AC-20701.4). 숨은 화면의 것은 앱 틀이 센다 */
  const countTry = () => {
    const { user } = seen.current
    if (user !== null && now.current.mode?.mode === 'tab') write({ tries: (dayOf(readMemo(user), todayInKorea()).tries ?? 0) + 1 })
  }
  const begin = (period: DateRange | null) => {
    setAuto({ period })
    now.current.toResult()
  }
  const fail = () => {
    running.current = false
    countTry()
    setFailedAt(new Date())
    end('failed')
  }
  /** 켜 둔 사이 다른 컴퓨터에서 껐을 수 있다: 저절로 하기 앞에 다시 본다(AC-20706.2). 못 읽으면 이번에는 하지 않는다 */
  const stillOn = async () => {
    const setting = await Promise.resolve()
      .then(() => readMorningOn(supabaseBrowser()))
      .catch(() => null)
    if (setting === false) setOn(false)
    return setting === true
  }
  const loadPeriod = async (period: DateRange, mine: number) => {
    running.current = true
    begin(period)
    const how = await now.current.load(period)
    if (mine !== turn.current) return
    if (how === 'failed') return fail()
    running.current = false
    setAuto(null)
  }
  /** 그 날짜 목록으로 점검한다. 할 날이 없으면 그날은 끝이다 */
  const check = async (rows: readonly DateRow[], mine: number) => {
    const period = morningPeriod(rows, todayInKorea())
    if (period) return loadPeriod(period, mine)
    running.current = false
    setAuto(null)
    write({ ...NOTHING, done: true })
    end('none')
  }

  useEffect(() => {
    if (!active) return
    let alive = true
    void Promise.allSettled([Promise.resolve().then(() => supabaseBrowser().auth.getSession()), Promise.resolve().then(() => readMorningOn(supabaseBrowser()))]).then(([session, setting]) => {
      if (!alive) return
      const id = session.status === 'fulfilled' ? (session.value.data.session?.user.id ?? null) : null
      if (id !== null && offLate.current) writeDay(id, todayInKorea(), { off: true })
      setUser(id)
      setOn(setting.status === 'fulfilled' && id !== null ? setting.value : null)
      setKnown(true)
    })
    return () => {
      alive = false
    }
  }, [active])

  // 이 브라우저는 비트에 연결된 청구 탭을 쓴다(AC-20701.3)
  useEffect(() => {
    if (active && !quiet && user !== null) writeUsed(user, todayInKorea())
  }, [active, quiet, user])

  // 화면을 열었을 때 한 번(AC-20701.2)
  useEffect(() => {
    if (!active || opened.current || !known || verifying || dates.kind === 'loading') return
    opened.current = true
    if (on !== true || user === null) return end(on === false ? 'none' : 'failed')
    if (!quiet && (result || !resting || periodTouched.current || !mayStart(readMemo(user), todayInKorea()))) return
    if (dates.kind === 'failed') {
      begin(null)
      return fail()
    }
    // 입력 건수를 못 읽은 목록은 모든 날이 덜 끝난 것으로 보인다: 그것으로 저절로 하지 않는다
    if (dates.countsFailed) return end('failed')
    void check(dates.rows, ++turn.current)
  }) // 아래 값들이 다 왔을 때 한 번뿐이라 opened가 막는다

  const again = useCallback(() => {
    const mine = ++turn.current
    running.current = true
    begin(null)
    void now.current.loadDates().then((rows) => {
      if (mine !== turn.current) return
      if (rows === null) fail()
      else void check(rows, mine)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fail · check는 ref만 본다
  }, [])

  const day = user === null ? null : readMemo(user)
  const retries = on === true && day !== null && mayStart(day, todayInKorea())
  // 못 한 화면: 1분마다 연결을 보고 정상이면 다시 한다(AC-20704.2)
  useEffect(() => {
    if (!active || quiet || !offShown || !retries) return
    let alive = true
    let asking = false
    const timer = window.setInterval(() => {
      if (asking) return
      asking = true
      void (async () => (await now.current.linked()) && alive && (await stillOn()))()
        .catch(() => false)
        .then((ok) => {
          asking = false
          if (alive && ok && !running.current) again()
        })
    }, RETRY_MS)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [active, quiet, offShown, retries, again])

  // 켜 둔 채 날이 바뀜(AC-20701.8)
  useEffect(() => {
    if (!active || quiet) return
    const touch = () => {
      touchedAt.current = Date.now()
    }
    const idle = () => !document.hidden && !running.current && !now.current.busy() && !now.current.verifying && Date.now() - touchedAt.current >= IDLE_MS
    const look = async () => {
      const { on, user } = seen.current
      if (on !== true || user === null || !idle()) return
      const today = todayInKorea()
      const memo = readMemo(user)
      if (dayOf(memo, today).done || !mayStart(memo, today)) return
      const { result, dates, refreshDates, loadDates } = now.current
      if ((result && todayInKorea(result.at) === today) || !(await stillOn()) || !idle()) return
      const rows = await (dates.kind === 'ready' ? refreshDates() : loadDates())
      if (rows !== null && idle()) void check(rows, ++turn.current)
    }
    const run = () => void look()
    const timer = window.setInterval(run, LOOK_MS)
    window.addEventListener('pointerdown', touch, true)
    window.addEventListener('keydown', touch, true)
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', run)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('pointerdown', touch, true)
      window.removeEventListener('keydown', touch, true)
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', run)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stillOn · check는 ref와 set만 본다
  }, [active, quiet])

  // 끝남과 고칠 환자 수를 적는다(AC-20705.2): 저절로 한 점검이거나, 오늘 센 기간을 모두 담은 점검이면. 안 볼 규칙을 다 읽은 뒤에만 센다
  const [noted, setNoted] = useState<CheckedClaim | null>(null)
  useEffect(() => {
    if (!active || on !== true || user === null || !result || !hide.ready) return
    const today = todayInKorea()
    if (todayInKorea(result.at) !== today) return
    const { from, to, done } = dayOf(readMemo(user), today)
    const { visible } = result
    const period = ours ? visible : done && from && to && visible.from <= from && visible.to >= to ? { from, to } : null
    if (period) writeDay(user, today, { done: true, ...period, fix: fixVisits(result.view.visits, hide.hidden, period).fix.length })
    setNoted(result)
  }, [active, on, user, result, ours, hide.ready, hide.hidden])

  useEffect(() => {
    if (!quiet || !noted) return
    const timer = window.setTimeout(() => end('done'), SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [quiet, noted])

  // 점검하다 청구 탭을 떠나면 비킨 것이다(AC-20701.4). 앱 틀이 이어서 한다
  useEffect(
    () => () => {
      if (running.current) countTry()
      running.current = false
      turn.current += 1
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 떠날 때 한 번, ref만 본다
    [],
  )

  const leave = (by: LoadBy) => {
    turn.current += 1
    running.current = false
    setAuto(null)
    if (by !== 'hand' || !now.current.mode) return
    if (seen.current.user === null) offLate.current = true
    else write({ off: true })
  }
  return {
    on,
    auto,
    failedAt,
    retries,
    again,
    redo: (period) => void loadPeriod(period, ++turn.current),
    stop: () => leave('hand'),
    leave,
    touchPeriod: () => {
      periodTouched.current = true
    },
    toggle: async (next) => {
      await saveMorningOn(supabaseBrowser(), next)
      setOn(next)
      if (!next) write(NOTHING)
    },
  }
}
