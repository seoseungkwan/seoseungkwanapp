'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { eachDay } from '@/lib/analytics/dates'
import { isClosingDay } from '@/lib/bridge/closingResult'
import { BridgeError } from '@/lib/bridge/protocol'
import { toGroups } from '@/lib/erp/settings'
import type { ClosingDay, ClosingDayArgs } from '@/types/closing'
import type { BitErpSettings } from '@/types/erp'

// 비트 목록 세기(specs/erp-tab design.md 7절, AC-11402.2 · AC-11410.3 ~ .6): 날마다 하나씩 차례로 closing.day를 부른다.
// 통로는 열지 않고 받은 call만 쓴다. 안 메뉴([코드 설정])를 오가도 목록이 남게 이 훅은 부모가 부르고 결과를 BitListPanel에 넘긴다.
// 답은 날짜별 합계 숫자뿐이고 화면 메모리에만 둔다

/** 통로 훅 useBridge().call을 그대로 넘기면 된다 */
export type ClosingCall = (cmd: 'closing.day', args: ClosingDayArgs) => Promise<ClosingDay>

type State = {
  phase: 'idle' | 'loading' | 'ready' | 'error'
  /** 세는 기간의 날(날짜 차례) */
  dates: string[]
  /** 센 날의 답. 멈췄으면 멈춘 날 앞까지 */
  answers: ClosingDay[]
  /** 셀 때 쓴 코드 설정(목록은 이 설정으로 만든다) */
  used: BitErpSettings | null
  /** 다 센 때 또는 멈춘 때(ms). 센 날이 없으면 null */
  madeAt: number | null
  stoppedAt: string | null
  /** 멈춘 오류 번호 */
  code: string | null
}
export type BitList = State & {
  /** 센 뒤 코드 설정이 바뀜: 목록을 다시 만들어야 한다 */
  stale: boolean
  /** 통로가 준비되고 설정도 읽음 */
  canStart: boolean
  start(from: string, to: string): void
  /** 멈춘 날부터 이어 센다. 그사이 설정이 바뀌었으면 처음 날부터 */
  resume(): void
  /** [그만두기]: 처음 상태로 */
  cancel(): void
}

const IDLE: State = { phase: 'idle', dates: [], answers: [], used: null, madeAt: null, stoppedAt: null, code: null }

// 칸 차례가 달라도 내용이 같으면 같은 설정이다(저장하고 다시 읽으면 칸 차례가 바뀔 수 있다)
const textOf = (settings: BitErpSettings | null) =>
  JSON.stringify(settings, (_key, value: unknown) =>
    typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value,
  )

type Reply = { day: ClosingDay } | { code: string }

async function ask(call: ClosingCall, args: ClosingDayArgs): Promise<Reply> {
  try {
    const day: unknown = await call('closing.day', args)
    return isClosingDay(day, args.date) ? { day } : { code: 'E-BRIDGE-BAD-REPLY' }
  } catch (error) {
    return { code: error instanceof BridgeError ? error.code : 'E-BRIDGE-REJECTED' } // 번호만 남기고 원래 오류 글은 버린다
  }
}

export function useBitList({ call, ready, settings }: { call: ClosingCall; ready: boolean; settings: BitErpSettings | null }): BitList {
  const [state, setState] = useState<State>(IDLE)
  const latest = useRef({ call, ready, settings, state })
  useEffect(() => {
    latest.current = { call, ready, settings, state }
  })
  // 세기 번호: 그만두거나 새로 세거나 화면을 떠나면 올라가고, 앞 번호의 답은 버린다
  const run = useRef(0)
  useEffect(
    () => () => {
      run.current += 1
    },
    [],
  )
  // 도우미는 한 번에 하나만 센다: 그만둔 요청이 아직 돌고 있으면 끝난 뒤에 부른다
  const asking = useRef<Promise<unknown>>(Promise.resolve())

  const count = useCallback(async (dates: string[], done: ClosingDay[], used: BitErpSettings) => {
    const mine = ++run.current
    const gone = () => run.current !== mine
    const groups = toGroups(used)
    let answers = done
    setState({ ...IDLE, phase: 'loading', dates, answers, used })
    await asking.current
    for (const date of dates.slice(done.length)) {
      if (gone()) return
      const reply = ask(latest.current.call, { date, groups })
      asking.current = reply
      const result = await reply
      if (gone()) return
      if ('code' in result) {
        setState({ phase: 'error', dates, answers, used, madeAt: answers.length > 0 ? Date.now() : null, stoppedAt: date, code: result.code })
        return
      }
      answers = [...answers, result.day]
      setState({ ...IDLE, phase: 'loading', dates, answers, used })
    }
    if (!gone()) setState({ ...IDLE, phase: 'ready', dates, answers, used, madeAt: Date.now() })
  }, [])

  const start = useCallback(
    (from: string, to: string) => {
      const { ready: open, settings: now } = latest.current
      if (open && now !== null) void count(eachDay({ from, to }), [], now)
    },
    [count],
  )
  const resume = useCallback(() => {
    const { ready: open, settings: now, state: last } = latest.current
    if (!open || now === null || last.phase !== 'error') return
    const same = textOf(last.used) === textOf(now)
    void count(last.dates, same ? last.answers : [], now)
  }, [count])
  const cancel = useCallback(() => {
    run.current += 1
    setState(IDLE)
  }, [])

  return {
    ...state,
    stale: state.used !== null && settings !== null && textOf(state.used) !== textOf(settings),
    canStart: ready && settings !== null,
    start,
    resume,
    cancel,
  }
}
