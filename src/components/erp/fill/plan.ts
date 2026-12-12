import { MAX_FILL_DAYS } from '@/lib/erp/fillJob'
import { fillableDays, jobOf } from '@/lib/erp/job'
import type { ErpList } from '@/types/erp'

// 확인 창에 보일 것(AC-11414.1 · AC-11414.4): 며칠부터 며칠까지, 며칠을 채우고 며칠을 건너뛰나. 순수 함수

export type FillPlan = {
  first: string
  last: string
  /** 채울 날 수 */
  open: number
  /** 진료 0건이라 건너뛸 날 수 */
  zero: number
  /** 진료는 있지만 넣을 숫자가 하나도 없어 건너뛸 날 수 */
  empty: number
  /** 쪽지에 실릴 병원 이름(ERP 화면에도 이 글자로 보인다) */
  hospital: string
}
/** long = 366일보다 긴 목록, none = 채울 날이 없음, broken = 쪽지를 만들 수 없음 */
export type FillStop = 'long' | 'none' | 'broken'

export function planOf(list: ErpList, hospital: string): FillPlan | FillStop {
  const { days } = list
  if (days.length > MAX_FILL_DAYS) return 'long'
  const open = fillableDays(list).length
  if (open === 0) return 'none'
  const zero = days.filter((day) => day.zero).length
  try {
    const job = jobOf(list, hospital, 0, 'plan')
    return { first: days[0].date, last: days[days.length - 1].date, open, zero, empty: days.length - open - zero, hospital: job.hospital }
  } catch {
    return 'broken'
  }
}
