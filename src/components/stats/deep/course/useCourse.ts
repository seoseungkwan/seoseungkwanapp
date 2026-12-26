'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { addDays } from '@/lib/analytics/dates'
import { courseSpan } from '@/lib/analytics/course/span'
import { newerSpan } from '@/lib/analytics/course/view'
import { readCourse, saveCourse } from '@/lib/storage/courses'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import type { RxGroupDef } from '@/types/analysis'
import type { CourseSaved, CourseTotals } from '@/types/course'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { StatsLoaded } from '@/types/stats'
import { groupDefs, groupKey } from '../../treatmentView'
import { FOR_LOAD_LIMIT_MS } from '../../useStatsRxGroups'
import { errorCodeOf } from '../../useStatsWorker'
import type { DeepDaysState } from '../useDeepDays'

// 깊이 보기 [병마다 경과](spec dx-course REQ-21801 · REQ-21803): 저장된 합계 한 줄 읽기와, 비트 PC에서 한 번 읽어 세고 저장하기.
// 환자 줄은 통계 Worker 안에만 있고 여기는 합계만 받는다. 고른 상병도 여기 두어 보기 단추를 옮겼다 와도 남는다

export type Course = {
  state: DeepDaysState
  saved: CourseSaved | null
  /** 고른 상병. 아직이면 빈 글 */
  code: string
  pick(code: string): void
  counting: boolean
  /** 마지막으로 세다가 막힌 까닭 */
  problem: ErrorCode | null
  /** 저장된 것보다 더 새 달까지 셀 수 있으면 그 달(YYYY-MM) */
  newer: string | null
  retry(): void
  /** 비트에서 세어 저장한다. 거절하지 않는다(까닭은 problem) */
  count(): Promise<void>
}

type Ask = {
  on: boolean
  today: string
  /** 화면의 묶음(저장된 것이 없으면 제안). 아직 못 읽었으면 null */
  groups: readonly StatsRxGroup[] | null
  /** 통계 화면의 비트 연결로 한 번 읽는다(메모리를 바꾸지 않는다) */
  load(ask: { range: DateRange; course: DateRange; groups: RxGroupDef[] }): Promise<Pick<StatsLoaded, 'course' | 'quality'>>
}
type Held = { state: DeepDaysState; saved: CourseSaved | null }

/** 센 것에 나온 묶음의 이름만. 같은 처방 묶음이 둘이면 앞 이름이다(groupDefs와 같은 차례) */
function namesOf({ dx }: CourseTotals, groups: readonly StatsRxGroup[]): Record<string, string> {
  const used = new Set(dx.flatMap(({ rx }) => rx.map(({ id }) => id)))
  const names = new Map<string, string>()
  for (const group of [...groups].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const key = groupKey(group.codes, group)
    if (used.has(key) && !names.has(key)) names.set(key, group.name)
  }
  return Object.fromEntries(names)
}

/** 저장된 묶음을 다시 읽는다(다른 기기에서 고쳤을 수 있다). 화면 상태의 묶음은 바꾸지 않는다. 비었거나 못 읽거나 늦으면 null */
async function savedGroups(): Promise<readonly StatsRxGroup[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), FOR_LOAD_LIMIT_MS)))
  const rows = await Promise.race([listStatsRxGroups().catch(() => null), late])
  clearTimeout(timer)
  return rows === null || rows.length === 0 ? null : rows
}

/** 이 화면에서는 기간을 줄일 수 없다 */
const codeOf = (error: unknown): ErrorCode => {
  const code = errorCodeOf(error)
  return code === 'E-STATS-TOO-BIG' ? 'E-COURSE-TOO-BIG' : code
}

export function useCourse({ on, today, groups, load }: Ask): Course {
  const [held, setHeld] = useState<Held | null>(null)
  const [code, setCode] = useState('')
  const [counting, setCounting] = useState(false)
  const [problem, setProblem] = useState<ErrorCode | null>(null)
  const asked = useRef(false)
  // 읽기가 끝난 뒤에도 지금 화면의 것을 본다
  const latest = useRef({ groups, load })
  useEffect(() => {
    latest.current = { groups, load }
  })

  const start = useCallback(() => {
    asked.current = true
    setHeld({ state: 'reading', saved: null })
    readCourse().then(
      (saved) => setHeld({ state: 'ready', saved }),
      () => setHeld({ state: 'failed', saved: null }),
    )
  }, [])
  useEffect(() => {
    if (on && !asked.current) start()
  }, [on, start])

  const lastDone = addDays(today, -1)
  async function count() {
    setCounting(true)
    setProblem(null)
    try {
      // 셈에 쓸 정의와 이름을 여기서 함께 굳힌다: 세는 동안 묶음을 고쳐도 센 것과 이름이 어긋나지 않는다(AC-21803.8)
      const mine = (await savedGroups()) ?? latest.current.groups
      if (mine === null) return setProblem('E-COURSE-NO-GROUPS')
      const { span, read } = courseSpan(lastDone)
      const { course, quality } = await latest.current.load({ range: read, course: span, groups: groupDefs(mine) })
      if (course == null) return setProblem('E-COURSE-NO-DX')
      if (quality !== 'valid') return setProblem('E-BIT-DATA-UNSURE')
      const saved = await saveCourse({ v: 1, ...course, names: namesOf(course, mine) })
      setHeld({ state: 'ready', saved })
    } catch (error) {
      setProblem(codeOf(error))
    } finally {
      setCounting(false)
    }
  }

  const saved = held?.saved ?? null
  return { state: held?.state ?? 'reading', saved, code, pick: setCode, counting, problem, newer: saved === null ? null : newerSpan(saved.body.span, lastDone), retry: start, count }
}
