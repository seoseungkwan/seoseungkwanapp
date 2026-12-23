import { bitAll } from '@/lib/erp/erp.test.data'
import type { ClosingDay } from '@/types/closing'
import { numsSay } from './say'

// 시험 전용(specs/phone-erp): 병원 PC가 보내는 숫자 글. 숫자 · 병원 이름은 모두 지어낸 값이다

export const HOSPITAL = '샘플정형외과의원'

export const sayOf = (days: ClosingDay[], settings = bitAll()) => numsSay(days, settings, HOSPITAL, 1_766_500_000_000, 'job-1')
