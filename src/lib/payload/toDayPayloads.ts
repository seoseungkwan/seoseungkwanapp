import { bucketState } from '@/lib/analytics/coverage'
import { addDays, compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import type { BucketRef, BucketStats, Summary } from '@/types/analysis'
import type { AnalysisResult } from '@/types/analyze'
import type { OnceDoctor, PickOnce } from '@/types/monthOnce'
import { AGAIN_WINDOWS, type AgainCounts, type DayAgainPayload, type DayPayload } from '@/types/payload'
import { compareText, revisitPayload, totalsPayload } from './toMonthPayload'
import { isText } from './validate'

// 분석 결과 → 병원 계정에 저장할 일 숫자(폰에서 '어제'를 보려고). 줄이 있는 날마다 하나, 날짜 오름차순.
// 정해진 열쇠만 골라 새로 만든다. 동네(하루 칸은 작다)와 F/U(하루는 늘 1회)는 싣지 않는다.
// 같은 처방 재방문(again)은 처방별 몇 명·몇 번뿐이다(환자 번호·날짜 목록 없음, fu-rate).
// 합계의 first90(90일초진)과 처방 줄의 once(1회 신환)는 칸에 있을 때만 옮긴다(spec first90 AC-4402.4·AC-4409.2).
// 그 달 1회 신환(spec rx-month-once AC-4302.1)은 둘째 인자가 있을 때만 싣는다: lastDone = 불러온 자료에서 끝난 마지막 날,
// pickKey = 고른 처방 묶음 열쇠(null = 고른 처방 없음·못 읽음). 둘째 인자가 없으면(파일 길) 지금과 같다
type MonthOnceSave = { lastDone: string; pickKey: string | null }

// 집계 오류가 섞인 묶음(quality !== 'valid')이면 null — 멀쩡한 날만 골라 저장하지도 않는다
export function toDayPayloads(result: AnalysisResult, monthOnce?: MonthOnceSave): DayPayload[] | null {
  if (result.quality !== 'valid') return null
  const refOf = new Map(result.summary.series.day.map((ref) => [ref.key, ref]))
  return [...result.aggregates.day]
    .sort((a, b) => compareText(a.key, b.key))
    .map((bucket) => {
      const payload = toPayload(bucket, refOf.get(bucket.key), result.summary)
      return monthOnce === undefined ? payload : withMonthOnce(payload, bucket, monthOnce)
    })
}

// 같은 처방 재방문의 창 N이 숫자가 되나: 신환 재방문 within7/14/30(요약의 revisitView)과 같은 규칙으로
// 그날 ~ 그날 + N일이 다 덮이고 끝났을 때만. 일부인 날(partial)은 모두 false(검사가 그렇게 받는다)
function againReady(day: string, partial: boolean, summary: Summary): DayAgainPayload['ready'] {
  const ready = (n: number) => !partial && bucketState({ from: day, to: addDays(day, n) }, summary.covered, summary.today) === 'complete'
  const [n7, n14, n30] = AGAIN_WINDOWS
  const ready7 = ready(n7)
  const ready14 = ready7 && ready(n14) // 앞에서 뒤로 번진다
  return [ready7, ready14, ready14 && ready(n30)]
}

// 센 그대로의 숫자 중 아직 다 지나지 않은 창은 null. 배열은 새로 만든다(넣은 결과와 나눠 쓰지 않는다)
const againCounts = (counts: readonly number[], ready: DayAgainPayload['ready']): AgainCounts => [
  ready[0] ? counts[0] : null,
  ready[1] ? counts[1] : null,
  ready[2] ? counts[2] : null,
]

// 칸의 again(그날 시작이 있는 처방만)에서 정해진 네 열쇠만 골라 코드 순으로
function againPayload(bucket: BucketStats, partial: boolean, summary: Summary): DayAgainPayload {
  const ready = againReady(bucket.key, partial, summary)
  return {
    ready,
    rx: (bucket.again ?? [])
      .map((x) => ({ code: x.code, starts: x.starts, back: againCounts(x.back, ready), more: againCounts(x.more, ready) }))
      .sort((a, b) => compareText(a.code, b.code)),
  }
}

type DayRx = DayPayload['rx'][number]

function rxPayload({ code, name, type, patients, newPatients, returning, once }: BucketStats['rx'][number]): DayRx {
  const line: DayRx = { code, name, type, patients, newPatients, returning }
  if (once !== undefined) line.once = once
  return line
}

// 원장님 몫(spec rx-once-doctor AC-2302.1): name·newPatients·once만 새 객체로 옮긴다. 이름이 isText(이름, true)를 지나지 못하면
// (개인정보 모양·빈 글·101자 이상) '진료의 미지정'으로 바꾸고 같은 이름 항목은 합친다. 이름 글자 차례
function doctorsPayload(doctors: readonly OnceDoctor[]): OnceDoctor[] {
  const merged = new Map<string, OnceDoctor>()
  for (const { name, newPatients, once } of doctors) {
    const kept = isText(name, true) ? name : NO_DOCTOR
    const before = merged.get(kept)
    merged.set(kept, { name: kept, newPatients: (before?.newPatients ?? 0) + newPatients, once: (before?.once ?? 0) + once })
  }
  return [...merged.values()].sort((a, b) => compareText(a.name, b.name))
}

// 처방 줄 monthOnce와, 칸에 있으면 그 줄 원장님 몫 onceDoctors
function rxMonthOnce(cell: BucketStats['rx'][number]): Pick<DayRx, 'monthOnce' | 'onceDoctors'> {
  return cell.onceDoctors === undefined ? { monthOnce: cell.monthOnce } : { monthOnce: cell.monthOnce, onceDoctors: doctorsPayload(cell.onceDoctors) }
}

// pickOnce 두 수와, 칸에 있으면 합쳐서 원장님 몫 doctors. 다른 칸(환자 번호 등)은 옮기지 않는다
function pickOncePayload(key: string, { newPatients, once, doctors }: NonNullable<BucketStats['pickOnce']>): PickOnce {
  return doctors === undefined ? { key, newPatients, once } : { key, newPatients, once, doctors: doctorsPayload(doctors) }
}

// 셈 끝 날 = earlier(lastDone, 그 달 말일). 그날 − 1일보다 앞이면(정상 흐름에는 없음) 세 칸 모두 두지 않는다.
// 처방 줄 monthOnce는 신환이 있는 줄에만(0인 줄은 날 줄 크기를 아끼려고 열쇠 없음), pickOnce는 pickKey가 글자이고 칸에 있을 때만.
// 처방 줄 onceDoctors·pickOnce.doctors(원장님 몫)는 monthOnce·pickOnce를 실을 때 칸에 있으면 함께 싣는다(spec rx-once-doctor AC-2302.1).
// 처방 줄은 이미 코드 순으로 새로 만든 것이라 코드로 칸 줄을 찾는다. 환자 번호는 옮기지 않는다
function withMonthOnce(payload: DayPayload, bucket: BucketStats, { lastDone, pickKey }: MonthOnceSave): DayPayload {
  const day = payload.day
  const end = monthRange(monthOf(day)).to
  const monthOnceTo = compareYmd(lastDone, end) <= 0 ? lastDone : end
  if (compareYmd(monthOnceTo, addDays(day, -1)) < 0) return payload
  const counted = new Map(bucket.rx.map((x) => [x.code, x]))
  const rx = payload.rx.map((line) => {
    const cell = counted.get(line.code)
    return line.newPatients > 0 && cell?.monthOnce !== undefined ? { ...line, ...rxMonthOnce(cell) } : line
  })
  const pick = pickKey !== null && bucket.pickOnce !== undefined ? { pickOnce: pickOncePayload(pickKey, bucket.pickOnce) } : {}
  return { ...payload, rx, monthOnceTo, ...pick }
}

function toPayload(bucket: BucketStats, ref: BucketRef | undefined, summary: Summary): DayPayload {
  const partial = ref?.state !== 'complete' // 오늘(집계 중)·덜 덮인 날
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: bucket.key,
    partial,
    totals: totalsPayload(bucket.totals),
    rx: bucket.rx.map(rxPayload).sort((a, b) => compareText(a.code, b.code)),
    groups: bucket.groups
      .map((g) => ({ id: g.id, patients: g.patients, newPatients: g.newPatients, returning: g.returning }))
      .sort((a, b) => compareText(a.id, b.id)),
    revisit: revisitPayload(bucket, ref),
    again: againPayload(bucket, partial, summary),
  }
}
