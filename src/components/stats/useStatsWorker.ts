'use client'

import { useCallback, useEffect, useState } from 'react'
import { useBridge } from '@/components/claim/useBridge'
import type { BoardAppt } from '@/lib/analytics/board'
import type { StayCodes } from '@/lib/analytics/board/stays'
import { isErrorCode } from '@/lib/errors'
import type { RxGroupDef } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { YearAsk } from '@/types/freshYear'
import type { ErrorCode } from '@/types/errors'
import type { PickSet } from '@/types/monthOnce'
import type { DoctorLines, StatsSunapGroups } from '@/types/stats'
import {
  createStatsWorker,
  requestBoard,
  requestInjWeek,
  requestLoad,
  requestSections,
  requestSplit,
  requestUisHapbon,
  requestUisMerge,
  requestUisStore,
} from '@/workers/statsClient'

// 통계 Worker 하나와 통로 (stats REQ-514, design.md TASK-14). 조각은 통로 포트로 Worker에만 가고(lib/bridge/workerSink.ts), 화면은 숫자만 받는다.
// 진료 줄은 Worker 메모리에 남아 기간을 바꿀 때마다 처방별 신환·재진을 다시 센다. 화면을 떠나면 Worker를 끝낸다

// 답 없이 멈춘 불러오기의 한도(AC-514.12). 조각은 화면을 거치지 않으니 stream을 부른 때부터 잰다. end 뒤는 statsClient의 120초다.
// 불러온 범위 전체를 읽는 SQL 문장 5개가 모두 한도(150초)까지 걸려도 12분 30초라, 정직하게 오래 걸리는 불러오기는 자르지 않는다
const STREAM_LIMIT_MS = 1_200_000

// Worker는 통로가 붙는 순간(useBridge의 effect, 브라우저에서만) 만든다. effect로 Worker를 먼저 만들면 useBridge가 Worker 없이 붙었다가 다시 붙고,
// 확장이 옛 연결을 아직 잡고 있으면 다른 창(E-BRIDGE-BUSY)으로 보인다
function lazyStatsWorker() {
  let worker: Worker | null = null
  const current = () => (worker ??= createStatsWorker())
  return {
    current,
    postMessage(message: unknown, transfer: Transferable[]) {
      try {
        current().postMessage(message, transfer)
      } catch {
        // Worker를 못 만드는 브라우저. 저장된 숫자는 그대로 보이고, 불러오기만 오류 번호로 끝난다
      }
    },
    terminate() {
      worker?.terminate()
      worker = null
    },
  }
}

/** 통로·Worker가 준 오류 번호. 표에 없는 글자나 다른 예외의 내용은 옮기지 않는다 */
export function errorCodeOf(error: unknown): ErrorCode {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && isErrorCode(code) ? code : 'E-ANALYZE-FAILED'
}

export function useStatsWorker() {
  const [worker] = useState(lazyStatsWorker)
  const { state, hello, helloError, retry, stream, call, close } = useBridge({ worker })

  useEffect(() => () => worker.terminate(), [worker])

  const load = useCallback(
    async ({
      range,
      today,
      closeToday,
      groups,
      keep,
      sunap,
      picks,
      course,
      year,
      limitMs = STREAM_LIMIT_MS,
    }: {
      range: DateRange
      today: string
      closeToday: boolean
      groups?: Promise<readonly RxGroupDef[]> // 처방별 추세 묶음 다시 읽기(treatment-trend AC-1205.7). 없으면 []
      keep?: boolean // false = 이 조각으로 Worker 메모리를 바꾸지 않는다(stats-load-range AC-3304.2). 도우미 요청에는 가지 않는다
      sunap?: StatsSunapGroups | null // 수납일지 Block·물리치료 묶음 정의: Worker가 날 저장 줄마다 그날 Block 전환을 센다(admin-view REQ-8018). 도우미 요청에는 가지 않는다
      // 고른 처방 묶음(rx-month-once AC-4303.2): 주면 Worker가 날 저장 줄마다 그 달 1회 신환 환자를 센다(monthOnce: { picks }). 안 주면 monthOnce가 없다.
      // 묶음처럼 비트 요청과 함께 읽고 비트 요청은 그것을 기다리지 않는다. 도우미 요청에는 가지 않는다
      picks?: Promise<PickSet | null>
      course?: DateRange // 우리 의원 경험(dx-course AC-21803.1): 시작한 날을 셀 기간. 주면 답에 course가 온다. 도우미 요청에는 가지 않는다
      year?: YearAsk // 신환 1년(fresh-year AC-21902.8): 여섯 달씩 나눠 읽는 몇 번째 조각인가. 주면 답에 year가 온다. 도우미 요청에는 가지 않는다
      limitMs?: number // 답 없이 기다리는 한도. 안 주면 20분
    }) => {
      const { from, to } = range
      // 묶음은 비트 요청과 함께 읽고, 비트 요청(stats.rows)은 그것을 기다리지 않는다. 거절이면 묶음 없이 센다.
      // 거절을 지금 받아 두어 비트 요청이 먼저 실패해도 처리되지 않은 거절이 남지 않는다
      const defs = (groups ?? Promise.resolve([])).catch((): readonly RxGroupDef[] => [])
      // 고른 처방도 같다: 거절을 지금 받아 두고 거절이면 null(고른 처방 없이 센다). 통계 화면이 주는 약속은 거절하지 않는다
      const pickSet = picks?.catch((): PickSet | null => null)
      // 시계는 이 요청이 끝날 때 멈춘다. 화면을 떠나면 useBridge가 연결을 닫아 요청이 끝나므로 시계가 남지 않는다
      const clock = setTimeout(close, limitMs)
      const { id } = await stream('stats.rows', { from, to }).finally(() => clearTimeout(clock))
      const monthOnce = pickSet === undefined ? undefined : { picks: await pickSet }
      return requestLoad(worker.current(), { streamId: id, from, to, today, closeToday, groups: await defs, keep, sunap, monthOnce, course, year })
    },
    [close, stream, worker],
  )

  const split = useCallback(async ({ from, to }: DateRange) => requestSplit(worker.current(), { from, to }), [worker])

  // 세 칸 보기(stats-bit-sections): 고른 기간과 견줄 기간(range.previous)의 from·to만 Worker로 간다. 답은 묶음 이름과 수뿐이다.
  // sunap = 수납일지 Block·물리치료 묶음 정의(sunap-ilji AC-4906.3). 주면 답에 그 기간 Block 전환 수가 함께 온다.
  // lines = 병원이 만든 줄(room-rx AC-9903.2). 이름·코드만 Worker로 가고, 없거나 null이면 빈 줄로 센다(불러온 묶음이 있으면 답에 doctorRx가 온다)
  const sections = useCallback(
    async ({
      from,
      to,
      previous,
      sunap,
      lines,
    }: DateRange & { previous?: DateRange | null; sunap?: StatsSunapGroups | null; lines?: DoctorLines | null }) =>
      requestSections(worker.current(), { from, to, previous: previous ?? null, sunap: sunap ?? null, lines: lines ?? null }),
    [worker],
  )

  // 주차별 주사치료 현황(inj-week AC-8401.1): 달 글자와 묶음 열쇠만 Worker로 간다. 답은 원장님 이름·달·숫자뿐이다
  const injWeek = useCallback(
    async ({ months, group }: { months: readonly string[]; group: string }) => requestInjWeek(worker.current(), { months, group }),
    [worker],
  )

  // 통계 카드 새 합계(stats-board AC-10007.1): 기간·견줄 기간·오늘과 예약 여섯 칸(toBoardAppts)·고른 처방 코드(볼 · 뺄, new-stay)만 Worker로 간다.
  // 답은 합계(또는 null)뿐이다
  const board = useCallback(
    async ({
      from,
      to,
      previous,
      today,
      appts,
      stay,
    }: DateRange & { previous?: DateRange | null; today: string; appts?: readonly BoardAppt[]; stay?: StayCodes }) =>
      requestBoard(worker.current(), { from, to, previous: previous ?? null, today, appts: appts ?? [], stay }),
    [worker],
  )

  // 의사랑 엑셀 합치기(uis-merge AC-11109.1): 같은 통계 Worker에 파일 바이트만(이름 없이, transfer) · 오늘 · 오늘 진료 끝 · 묶음 열쇠와 코드가 간다.
  // 의사랑 의원은 통로가 없어도 Worker를 만든다(worker.current()). 묶음 · 고른 처방은 load와 같은 약속으로 받고, 거절이면 묶음 없이 · 고른 처방 없이 센다.
  // 답은 숫자뿐인 UisMergeReply다. 100개 넘는 파일은 읽지 않고 E-UIS-TOO-MANY(AC-11109.6)
  const uisMerge = useCallback(
    async ({
      files,
      today,
      closeToday,
      groups,
      sunap,
      picks,
    }: {
      files: readonly File[]
      today: string
      closeToday: boolean
      groups?: Promise<readonly RxGroupDef[]>
      sunap?: StatsSunapGroups | null
      picks?: Promise<PickSet | null>
    }) => {
      // 거절을 지금 받아 두어 처리되지 않은 거절이 남지 않게 한다
      const defs = (groups ?? Promise.resolve([])).catch((): readonly RxGroupDef[] => [])
      const pickSet = picks?.catch((): PickSet | null => null)
      const monthOnce = pickSet === undefined ? undefined : { picks: await pickSet }
      return requestUisMerge(worker.current(), { files, today, closeToday, groups: await defs, sunap, monthOnce })
    },
    [worker],
  )

  // 이 PC에 둔 의사랑 자료(spec uis-helper AC-18113.5): attach로 이 통계 Worker에 의사랑 도우미 통로를 준 뒤 기간만 말하면 Worker가 스스로 읽어 합친다.
  // 환자 줄은 화면을 거치지 않는다. 통로가 없으면 E-BRIDGE-DISCONNECTED로 던진다
  const uisStore = useCallback(
    async ({
      attach,
      span,
      today,
      groups,
      sunap,
      picks,
    }: {
      attach: (target: Pick<Worker, 'postMessage'>) => boolean
      span: DateRange
      today: string
      groups: Promise<readonly RxGroupDef[]>
      sunap: StatsSunapGroups | null
      picks: Promise<PickSet | null>
    }) => {
      const [defs, pickSet] = await Promise.all([groups.catch((): readonly RxGroupDef[] => []), picks.catch((): PickSet | null => null)])
      if (!attach(worker.current())) throw Object.assign(new Error('통로 없음'), { code: 'E-BRIDGE-DISCONNECTED' })
      return requestUisStore(worker.current(), { span, today, closeToday: false, groups: defs, sunap, monthOnce: { picks: pickSet } })
    },
    [worker],
  )

  // 의사랑 합본 받기(uis-merge AC-11113.2): 오늘 · 지금 시각만 Worker로 간다. 답은 창 메모리 전체로 만든 xlsx 바이트와 이름 — 화면은 받자마자 saveFile에만 넘긴다
  const uisHapbon = useCallback(
    async ({ today, nowHm }: { today: string; nowHm: string }) => requestUisHapbon(worker.current(), { today, nowHm }),
    [worker],
  )

  // 매출 빈 날 읽기(stats-revenue AC-4108.2): 통계가 쥔 이 연결의 call로 묻는다(새 연결 없음). 매출을 따로 useBridge로 붙이면 확장이 다른 창(E-BRIDGE-BUSY)으로 본다.
  // 도우미에는 from·to만 간다. 답은 통로가 검사한 숫자(날 줄·코드 줄·날 단위 처방 줄)이고 Worker로 가지 않는다
  const revenueDays = useCallback(({ from, to }: DateRange) => call('revenue.days', { from, to }), [call])

  // 연결된 도우미 판(first90 AC-4407.1): 매출 다시 읽을 날 고르기가 쓴다. 연결 전·hello 전은 null
  const helperVersion = hello?.helperVersion ?? null

  return { state, helloError, retry, load, split, sections, injWeek, board, uisMerge, uisStore, uisHapbon, revenueDays, helperVersion }
}
