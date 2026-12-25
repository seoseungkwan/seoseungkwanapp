'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { compareVersions } from '@/lib/bridge/handshake'
import { QTY_HELPER } from '@/lib/bridge/versions'
import { isErrorCode } from '@/lib/errors'
import { addDays } from '@/lib/analytics/dates'
import { checkRanges, diffDays, runsOf, type CheckAnswer, type CheckDay } from '@/lib/revenue/deep/check'
import { createRevenueStore, type RevenueRangeStore } from '@/lib/storage/revenue'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import { REVENUE_MAX_DAYS, type RevenueDaysResult } from '@/types/revenue'
import type { RevenueCall } from '../useStatsRevenue'

// 비트와 맞춰 보기(spec stats-deep REQ-20908 · stats-deep-rx REQ-21109). 두 걸음이다:
// ① 고른 기간을 31일씩 새것부터 모두 읽어 저장된 날 줄 · 처방 줄과 하루 · 칸 · 처방마다 견준다. 여기서는 아무것도 저장하지 않는다(다른 의원 비트인지 다 보고 나서 고친다).
// ② 다른 날이 든 자리만 비트 값으로 저장하고(비트가 모르는 날은 건드리지 않음), 저장된 것을 다시 읽어 비트와 같은지 한 번 더 본다. 그 뒤에야 '고쳤다'고 센다.
// 비트 통로는 통계 훅이 쥔 같은 연결의 call을 받는다(두 번째 연결 = E-BRIDGE-BUSY). 옛 도우미(총투여량 모름)로 저장하면 처방 줄이 덜 채워져 읽은 답도 쓰지 않는다.
// 거절하지 않는다: 멈춘 까닭은 view.stop이다. 결과는 React 상태에만 둔다

export type CheckStop = { code: ErrorCode } | { stranger: number }
export type CheckView =
  | { kind: 'running'; done: number; total: number }
  | {
      kind: 'done'
      range: DateRange
      /** 끝까지 맞춰 본 가장 이른 날. 하나도 못 맞춰 봤으면 null */
      checkedFrom: string | null
      /** 맞춰 본 시각 */
      at: string
      /** 비트에서 읽어 견준 날 수 */
      days: number
      /** 비트 값으로 고치고 다시 읽어 확인한 날 */
      diffs: CheckDay[]
      /** 비트와 다른데 고친 것을 확인하지 못한 날 수 */
      left: number
      /** 비트 답에 줄이 없던 날 */
      unread: string[]
      /** 비트가 숫자를 정하지 못해 견주지 않은 날 */
      unsure: string[]
      stop: CheckStop | null
    }
export type BitCheck = { view: CheckView | null; check(range: DateRange): Promise<void> }

const CLOCK = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Seoul' })
const MIN_SAVED = 5
const SAVE_FAILED: ErrorCode = 'E-REVENUE-SAVE-FAILED'

function codeOf(error: unknown): ErrorCode {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && isErrorCode(code) ? code : 'E-BIT-READ-FAILED'
}

/** 저장된 날 다섯 이상 가운데 절반 넘게 내원 수가 다르면 그 날 수(다른 의원 비트일 수 있음, AC-20908.6). 아니면 0 */
function strangerOf({ saved, diffs }: Pick<CheckAnswer, 'saved' | 'diffs'>): number {
  const other = diffs.filter(({ changes }) => changes.some(({ name }) => name === '내원')).length
  return saved >= MIN_SAVED && other * 2 > saved ? other : 0
}

/** 처방 줄마다 총투여량 칸이 있는 답인가(없으면 옛 도우미: 저장하면 총투여량이 지워진다) */
const hasQty = ({ dayCodes }: RevenueDaysResult) => dayCodes !== undefined && dayCodes.every((row) => row.length === 5)

/** 멈춘 까닭(어느 걸음에서든 던지면 거기서 끝난다) */
class Halt extends Error {
  constructor(readonly stop: CheckStop) {
    super('halt')
  }
}
/** 화면을 떠남: 결과를 남길 곳이 없다 */
class Left extends Error {}

type Fix = { bit: RevenueDaysResult; answer: CheckAnswer }

/** 저장된 날 줄 · 날마다 처방 줄을 읽어 비트 답과 견준다 */
async function compareSaved(store: RevenueRangeStore, bit: RevenueDaysResult, range: DateRange): Promise<CheckAnswer> {
  const [rows, saved] = await Promise.all([store.loadDays(range), store.dayCodes(range)])
  const blank = new Set(rows.filter(({ dayCodes }) => dayCodes === false).map(({ date }) => date))
  return diffDays(rows, bit.days, range, { saved, bit: bit.dayCodes ?? [], blank })
}

export function useBitCheck({ call, helperVersion, onSaved }: { call: RevenueCall; helperVersion: string | null; onSaved: () => void }): BitCheck {
  const [view, setView] = useState<CheckView | null>(null)
  const running = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const check = useCallback(
    async (range: DateRange) => {
      if (running.current) return
      running.current = true
      const seen = { checkedFrom: null as string | null, days: 0, saved: 0, diffs: [] as CheckDay[], unread: [] as string[], unsure: [] as string[] }
      const fixed: CheckDay[] = []
      const fixes: Fix[] = []
      let stop: CheckStop | null = null
      let saved = false
      const stay = () => {
        if (!alive.current) throw new Left()
      }
      try {
        if (helperVersion === null || compareVersions(helperVersion, QTY_HELPER) < 0) throw new Halt({ code: 'E-HELPER-OLD' })
        const store = createRevenueStore(supabaseBrowser())
        const compareChunk = async (chunk: DateRange) => {
          stay()
          const bit = await call(chunk)
          if (!hasQty(bit)) throw new Halt({ code: 'E-HELPER-OLD' })
          return { bit, answer: await compareSaved(store, bit, chunk) }
        }
        const refuse = (answer: Pick<CheckAnswer, 'saved' | 'diffs'>) => {
          const stranger = strangerOf(answer)
          if (stranger > 0) throw new Halt({ stranger })
        }

        // ① 모두 읽어 견주기
        const ranges = checkRanges(range)
        for (const [i, chunk] of ranges.entries()) {
          stay()
          setView({ kind: 'running', done: i, total: ranges.length })
          const { bit, answer } = await compareChunk(chunk)
          refuse(answer)
          seen.checkedFrom = chunk.from
          seen.days += answer.days
          seen.saved += answer.saved
          seen.diffs.push(...answer.diffs)
          seen.unread.push(...answer.unread)
          seen.unsure.push(...answer.unsure)
          if (answer.diffs.length > 0) fixes.push({ bit, answer })
        }
        refuse(seen)
        // 견줄 것이 거의 없던 기간이면 바로 앞 31일로 이 의원 비트가 맞는지 먼저 본다(고치지는 않는다)
        if (fixes.length > 0 && seen.saved < MIN_SAVED) {
          const to = addDays(range.from, -1)
          refuse((await compareChunk({ from: addDays(to, 1 - REVENUE_MAX_DAYS), to })).answer)
        }

        // ② 다른 날만 고치고 다시 읽어 확인
        for (const { bit, answer } of fixes)
          for (const run of runsOf(answer)) {
            stay()
            const inRun = (day: string) => day >= run.from && day <= run.to
            const part: RevenueDaysResult = { days: bit.days.filter(({ date }) => inRun(date)), codes: [], dayCodes: bit.dayCodes!.filter(([day]) => inRun(day)) }
            await store.saveRange(run, part)
            saved = true
            const again = await compareSaved(store, part, run)
            if (again.diffs.length > 0 || again.unsure.length > 0) throw new Halt({ code: SAVE_FAILED })
            fixed.push(...answer.diffs.filter(({ day }) => inRun(day)))
          }
      } catch (error) {
        stop = error instanceof Halt ? error.stop : { code: codeOf(error) }
      } finally {
        running.current = false
        const byDay = (a: string, b: string) => (a < b ? -1 : 1)
        // 다른 의원 비트로 보이면 견준 결과도 이 의원 것이 아니다: 아무 날도 맞춰 본 것으로 세지 않는다
        const none = stop !== null && 'stranger' in stop
        if (alive.current)
          setView({
            kind: 'done',
            range,
            checkedFrom: none ? null : seen.checkedFrom,
            days: none ? 0 : seen.days,
            diffs: fixed.sort((a, b) => byDay(a.day, b.day)),
            left: none ? 0 : seen.diffs.length - fixed.length,
            unread: none ? [] : seen.unread.sort(byDay),
            unsure: none ? [] : seen.unsure.sort(byDay),
            at: CLOCK.format(new Date()),
            stop,
          })
        if (saved) onSaved()
      }
    },
    [call, helperVersion, onSaved],
  )

  return { view, check }
}
