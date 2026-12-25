'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { compareVersions } from '@/lib/bridge/handshake'
import { QTY_HELPER } from '@/lib/bridge/versions'
import { isErrorCode } from '@/lib/errors'
import { checkRanges, diffDays, type CheckDay } from '@/lib/revenue/deep/check'
import { createRevenueStore } from '@/lib/storage/revenue'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { RevenueCall } from '../useStatsRevenue'

// 비트와 맞춰 보기(spec stats-deep REQ-20908): 비트를 31일씩 새것부터 다시 읽어 저장된 날 줄과 하루 · 칸마다 견준다.
// 다른 날이 든 덩어리만 비트 값으로 저장하고, 저장된 것을 다시 읽어 비트와 같은지 한 번 더 본다. 그 뒤에야 '고쳤다'고 센다.
// 비트 통로는 통계 훅이 쥔 같은 연결의 call을 받는다(두 번째 연결 = E-BRIDGE-BUSY). 옛 도우미(총투여량 모름)는 저장하면 처방 줄이 덜 채워져 읽지 않는다.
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
      diffs: CheckDay[]
      unread: string[]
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
function strangerOf(saved: number, diffs: readonly CheckDay[]): number {
  const other = diffs.filter(({ changes }) => changes.some(({ name }) => name === '내원')).length
  return saved >= MIN_SAVED && other * 2 > saved ? other : 0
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
      const ranges = checkRanges(range)
      const found = { checkedFrom: null as string | null, days: 0, diffs: [] as CheckDay[], unread: [] as string[] }
      let stop: CheckStop | null = null
      let saved = false
      try {
        if (helperVersion === null || compareVersions(helperVersion, QTY_HELPER) < 0) {
          stop = { code: 'E-HELPER-OLD' }
          return
        }
        const store = createRevenueStore(supabaseBrowser())
        for (const [i, chunk] of ranges.entries()) {
          if (!alive.current) return
          setView({ kind: 'running', done: i, total: ranges.length })
          const bit = await call(chunk)
          const rows = await store.loadDays(chunk)
          const answer = diffDays(rows, bit.days, chunk)
          const stranger = strangerOf(rows.length, answer.diffs)
          if (stranger > 0) {
            stop = { stranger }
            return
          }
          if (answer.diffs.length > 0) {
            if (!alive.current) return
            await store.saveRange(chunk, bit)
            saved = true
            if (diffDays(await store.loadDays(chunk), bit.days, chunk).diffs.length > 0) {
              stop = { code: SAVE_FAILED }
              return
            }
          }
          found.checkedFrom = chunk.from
          found.days += answer.days
          found.diffs.push(...answer.diffs)
          found.unread.push(...answer.unread)
        }
      } catch (error) {
        stop = { code: codeOf(error) }
      } finally {
        running.current = false
        const byDay = (a: string, b: string) => (a < b ? -1 : 1)
        if (alive.current)
          setView({
            kind: 'done',
            range,
            ...found,
            diffs: found.diffs.sort((a, b) => byDay(a.day, b.day)),
            unread: found.unread.sort(byDay),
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
