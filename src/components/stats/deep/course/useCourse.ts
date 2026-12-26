'use client'

import { useState } from 'react'
import { addDays } from '@/lib/analytics/dates'
import { courseSpan } from '@/lib/analytics/course/span'
import { newerSpan } from '@/lib/analytics/course/view'
import { readCourse, saveCourse } from '@/lib/storage/courses'
import type { RxGroupDef } from '@/types/analysis'
import type { CourseSaved } from '@/types/course'
import type { DateRange } from '@/types/dates'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { StatsLoaded } from '@/types/stats'
import { groupDefs } from '../../treatmentView'
import { mustBeSure, namesOf, stopWith, useCounted, useLatest, type Counted } from '../useCounted'

// 깊이 보기 [병마다 경과](spec dx-course REQ-21801 · REQ-21803): 비트 PC에서 한 번 읽어 세고 저장한 합계 한 줄.
// 고른 상병도 여기 두어 보기 단추를 옮겼다 와도 남는다

export type Course = Counted<CourseSaved> & {
  /** 고른 상병. 아직이면 빈 글 */
  code: string
  pick(code: string): void
}

type Ask = {
  on: boolean
  today: string
  /** 화면의 묶음(저장된 것이 없으면 제안). 아직 못 읽었으면 null */
  groups: readonly StatsRxGroup[] | null
  /** 통계 화면의 비트 연결로 한 번 읽는다(메모리를 바꾸지 않는다) */
  load(ask: { range: DateRange; course: DateRange; groups: RxGroupDef[] }): Promise<Pick<StatsLoaded, 'course' | 'quality'>>
}

export function useCourse({ on, today, groups, load }: Ask): Course {
  const [code, setCode] = useState('')
  const latest = useLatest(load)
  const lastDone = addDays(today, -1)
  const counted = useCounted<CourseSaved>({
    on,
    groups,
    read: readCourse,
    run: async (mine) => {
      const { span, read } = courseSpan(lastDone)
      const { course, quality } = await latest.current({ range: read, course: span, groups: groupDefs(mine) })
      if (course == null) throw stopWith('E-COURSE-NO-DX')
      mustBeSure(quality)
      return saveCourse({ v: 1, ...course, names: namesOf(course.dx.flatMap(({ rx }) => rx.map(({ id }) => id)), mine) })
    },
  })
  return { ...counted, code, pick: setCode, newer: counted.saved === null ? null : newerSpan(counted.saved.body.span, lastDone) }
}
