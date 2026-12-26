import { FAMILY } from '@/lib/analytics/course/view'
import { dxNameOf, type DxNames } from '@/lib/precheck/sam/dxNames'
import type { CourseBody, CourseDx } from '@/types/course'
import type { DateRange } from '@/types/dates'
import { monthText } from '../parts'

// 우리 의원 경험 두 화면(병원 화면 · 환자분 화면)이 함께 쓰는 글과 고르기(spec dx-course)

/** '2025년 10월 ~ 2026년 9월' */
export const spanMonths = ({ from, to }: DateRange) => `${monthText(from.slice(0, 7))} ~ ${monthText(to.slice(0, 7))}`

/** 'M75 어깨병변'. 이름표를 못 불렀으면 코드만 */
export const dxLabel = (names: DxNames | null, code: string) => [code, dxNameOf(names, code)].filter(Boolean).join(' ')

/** 고른 상병. 목록에 없으면 가장 많은 앞 세 자리 상병, 하나도 없으면 null */
export const chosenDx = ({ dx }: CourseBody, code: string): CourseDx | null => dx.find((one) => one.code === code) ?? dx.find((one) => one.code.length === FAMILY) ?? null
