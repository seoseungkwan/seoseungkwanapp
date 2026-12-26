'use client'

import { formatCount } from '@/components/charts/format'
import { FAMILY, familyOf, topDx, topOf } from '@/lib/analytics/course/view'
import type { DxNames } from '@/lib/precheck/sam/dxNames'
import type { CourseBody, CourseDx } from '@/types/course'
import { SELECT } from '../parts'
import { dxLabel } from './text'

// 상병 고르기(spec dx-course AC-21801.4 · AC-21806.2): 앞 세 자리 상병(그걸로 20명이 안 되면 네 자리 그대로), 그 아래 네 자리 상병이 있으면 한 칸 더

const LABEL = 'text-st-15 font-semibold text-st-ink'
const BOX = `${SELECT} max-w-100 min-w-0`

export function DxPicker({ body, one, names, onPick }: { body: CourseBody; one: CourseDx; names: DxNames | null; onPick: (code: string) => void }) {
  const head = topOf(body, one.code)
  const family = familyOf(body, head)
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <label className="flex max-w-full min-w-0 items-center gap-3">
        <span className={`shrink-0 ${LABEL}`}>상병</span>
        <select value={head} onChange={({ target }) => onPick(target.value)} className={BOX}>
          {topDx(body).map(({ code, n }) => (
            <option key={code} value={code}>{`${dxLabel(names, code)} · ${formatCount(n)}분`}</option>
          ))}
        </select>
      </label>
      {head.length === FAMILY && family.length > 1 && (
        <label className="flex max-w-full min-w-0 items-center gap-3">
          <span className={`shrink-0 ${LABEL}`}>자세한 상병</span>
          <select value={one.code} onChange={({ target }) => onPick(target.value)} className={BOX}>
            {family.map(({ code, n }) => (
              <option key={code} value={code}>{`${code === head ? `${code} 모두` : dxLabel(names, code)} · ${formatCount(n)}분`}</option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}
