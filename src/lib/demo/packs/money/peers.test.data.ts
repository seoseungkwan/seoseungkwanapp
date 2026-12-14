import { eachDay } from '@/lib/analytics/dates'
import type { DemoPack, DemoWorld } from '../../types'
import { sumVisits } from '../../world'
import { BLOCK_GROUP, PT_GROUP } from './groups'
import { sunapTargets } from './sunapTargets'

// 이 묶음의 화면이 읽는 다른 묶음의 것(시험용 작은 묶음). 진짜는 통계 묶음(처방 묶음 · revenue.days)과 환자 묶음(contact.targets)이 준다.
// 앱 코드는 이 파일을 부르지 않는다

function revenueDay(w: DemoWorld, date: string) {
  const sum = sumVisits(w.visitsOn(date))
  // 비급여는 본인이 낸 만큼만(자동차보험 · 산재의 비급여는 청구액에 들어 있다) → 나눔 셋의 합 = 총진료비
  const noncovered = Math.min(sum.patientPay, sum.noncovered)
  return {
    date,
    visits: sum.visits,
    newPatients: sum.new,
    returnVisits: sum.visits - sum.new,
    total: sum.total,
    insurer: sum.claim,
    noncovered,
    copay: sum.patientPay - noncovered,
    otherTotal: 0,
    cash: sum.cash,
    card: sum.card,
    transfer: sum.transfer,
    receivableIn: 0,
    unconfirmed: false,
    splitUnconfirmed: false,
  }
}

export const peers: DemoPack = {
  tables: () => ({ stats_rx_groups: [BLOCK_GROUP, PT_GROUP] }),
  bit: {
    'contact.targets': (args, db, w) => (args.kind === 'sunap' ? sunapTargets(args, db, w) : { error: 'E-HELPER-BAD-MESSAGE' }),
    'revenue.days': ({ from, to }, _db, w) => ({
      small: { days: eachDay({ from: String(from), to: String(to) }).map((day) => revenueDay(w, day)), codes: [] },
    }),
  },
}
