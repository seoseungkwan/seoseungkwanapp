import { NO_DOCTOR } from './doctorStats'
import type { VisitLine } from './patientMix'

// 1회 신환의 원장님 몫 찾기 [환자 자료 구역] (spec rx-once-doctor AC-2301.5).
// (환자, 날) → 그날 그 환자 접수 줄 가운데 접수 시(h, 모르면 뒤) 차례 · 같으면 줄 차례로 보아 이름이 있는 진료의가 적힌 첫 줄의 이름.
// 이름이 있는 진료의가 없거나(진료의 없음·이름 없음·빈 이름·표에 없는 코드) 그 (환자, 날) 접수 줄이 없으면 '진료의 미지정'.
// 차트번호 없는 접수 줄(p < 0)은 보지 않는다. 표는 한 번만 만들고 돌려준 함수는 찾기만 한다. 환자 번호는 이 함수 밖으로 나가지 않는다

type Seen = { h: number | null; name: string }

// a가 b보다 앞선 접수 시인지. 모르는 시(null)는 아는 시 뒤이고, 같으면 앞서지 않는다(먼저 본 줄을 남긴다)
const isEarlier = (a: number | null, b: number | null) => a !== null && (b === null || a < b)

export function onceDoctorOf(
  visits: readonly Pick<VisitLine, 'p' | 'd' | 'h' | 'doc'>[],
  doctors: ReadonlyMap<string, string | null>,
): (patient: number, day: string) => string {
  const first = new Map<number, Map<string, Seen>>() // 환자 → (날 → 이름이 있는 첫 줄)
  for (const { p, d, h, doc } of visits) {
    if (p < 0 || doc === null) continue
    const name = doctors.get(doc)
    if (typeof name !== 'string' || name === '') continue
    let byDay = first.get(p)
    if (byDay === undefined) {
      byDay = new Map()
      first.set(p, byDay)
    }
    const seen = byDay.get(d)
    if (seen === undefined || isEarlier(h, seen.h)) byDay.set(d, { h, name })
  }
  return (patient, day) => first.get(patient)?.get(day)?.name ?? NO_DOCTOR
}
