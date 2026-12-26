'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { addDays } from '@/lib/analytics/dates'
import { courseSpan } from '@/lib/analytics/course/span'
import { newerSpan } from '@/lib/analytics/course/view'
import { readCourse, saveCourse } from '@/lib/storage/courses'
import type { CourseSaved, CourseTotals } from '@/types/course'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { StatsLoaded } from '@/types/stats'
import { groupKey } from '../../treatmentView'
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
  groups: readonly StatsRxGroup[]
  /** 통계 화면의 비트 연결로 한 번 읽는다(메모리를 바꾸지 않는다) */
  load(ask: { range: DateRange; course: DateRange }): Promise<Pick<StatsLoaded, 'course'>>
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

export function useCourse({ on, today, groups, load }: Ask): Course {
  const [held, setHeld] = useState<Held | null>(null)
  const [code, setCode] = useState('')
  const [counting, setCounting] = useState(false)
  const [problem, setProblem] = useState<ErrorCode | null>(null)
  const asked = useRef(false)
  // 세는 동안 묶음을 고쳐도 다 센 때의 이름을 붙인다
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
      const { span, read } = courseSpan(lastDone)
      const { course } = await latest.current.load({ range: read, course: span })
      if (course == null) return setProblem('E-COURSE-NO-DX')
      const saved = await saveCourse({ v: 1, ...course, names: namesOf(course, latest.current.groups) })
      setHeld({ state: 'ready', saved })
    } catch (error) {
      setProblem(errorCodeOf(error))
    } finally {
      setCounting(false)
    }
  }

  const saved = held?.saved ?? null
  return { state: held?.state ?? 'reading', saved, code, pick: setCode, counting, problem, newer: saved === null ? null : newerSpan(saved.body.span, lastDone), retry: start, count }
}
