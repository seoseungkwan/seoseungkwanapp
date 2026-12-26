import { yearBodyOf } from '@/lib/analytics/freshYear/check'
import { countedStore } from './counted'

// 신환 1년 저장본 읽고 쓰기(spec fresh-year REQ-21903 · ADR-115)
export const { read: readFreshYear, save: saveFreshYear } = countedStore('stats_fresh_years', yearBodyOf)
