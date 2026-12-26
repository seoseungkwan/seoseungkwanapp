import { courseBodyOf } from '@/lib/analytics/course/check'
import { countedStore } from './counted'

// 우리 의원 경험 저장본 읽고 쓰기(spec dx-course REQ-21803 · ADR-114)
export const { read: readCourse, save: saveCourse } = countedStore('stats_courses', courseBodyOf)
