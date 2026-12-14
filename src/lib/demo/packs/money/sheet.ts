import { addDays } from '@/lib/analytics/dates'
import { DEMO_HOSPITAL } from '../../mode'
import type { BitAnswer, DemoOrderKind, DemoPack, DemoWorld } from '../../types'
import { sumByCode, visitsIn } from '../../world'

// 구글 시트는 아직 잇지 않은 병원의 모양이다(AC-14005.4). 구글로 나가는 명령은 모두 거절해, 설정을 저장해도 이어진 것이 되지 않는다.
// 이어졌다는 표시(secret_tag)가 생기면 화면이 진짜 구글 시트를 띄우려 하므로 비밀 글자를 만드는 명령(sheet.code · sheet.import)도 거절한다

/** 코드 주소를 아직 넣지 않았다 */
const NO_URL = { error: 'E-GSHEET-NOURL' } as const
const REFUSED = { error: 'E-GSHEET-FAILED' } as const

const CLASS: Record<DemoOrderKind, string> = { fee: '진찰', block: '처치', injection: '주사', drug: '약', exam: '방사선', physio: '물리치료', manual: '물리치료', eswt: '물리치료', other: '기타' }

/** 설정 화면이 고르게 하는 비트 목록(진료실 · 치료 처방). 숫자는 지난 90일 접수 */
function catalog(w: DemoWorld): BitAnswer {
  const visits = visitsIn(w, addDays(w.today, -90), w.today)
  const today = new Set(w.visitsOn(w.today).map((visit) => visit.doctor))
  return {
    small: {
      v: 1,
      hospitals: [{ code: '1', name: DEMO_HOSPITAL.name, recent: visits.length }],
      depts: w.doctors.map(({ id, name }, i) => ({ code: String(i + 1), name: `${i + 1}진료실 ${name}`, n90: visits.filter((visit) => visit.doctor === id).length, today: today.has(id) })),
      rx: sumByCode(visits).map(({ code, name, kind, visits: n90 }) => ({ code, name, cls: CLASS[kind], n90 })),
      hospitalName: DEMO_HOSPITAL.name,
    },
  }
}

export const sheetBit: NonNullable<DemoPack['bit']> = {
  'sheet.status': () => ({ small: { v: 1, secretTag: null, bitsheet: false, codeVersion: '8', url: null, shareWith: [], verified: false } }),
  'sheet.catalog': (_args, _db, w) => catalog(w),
  'sheet.ping': () => ({ small: { v: 1, ok: false, code: NO_URL.error } }),
  'sheet.code': () => REFUSED,
  'sheet.import': () => REFUSED,
  'sheet.link': () => REFUSED,
  'sheet.months': () => NO_URL,
  'sheet.fill': () => NO_URL,
}
