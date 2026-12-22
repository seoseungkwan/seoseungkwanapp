import type { BoardTotals } from '@/lib/analytics/board'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { MIN_REGION_PATIENTS, validateSnapshotRow } from '@/lib/payload/validate'
import type { RxGroupDef } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { SavedDoctorLine } from '@/types/db'
import type { SnapshotRow, UisSavedCaps } from '@/types/snapshot'
import type { BitSectionsView, DoctorLines, MixRow, PatientMix, RxSplitView, StatsChecks, StatsLoaded, StatsSunapGroups } from '@/types/stats'
import type { SnapshotJob } from './spans'

// 통째 저장 줄 만들기(spec stats-snapshot AC-4202.7). Worker 답(섹션·처방별 신환·재진·보고 숫자)을 칸마다 저장 줄로 나누고,
// 줄마다 validateSnapshotRow를 지난 것만 준다. 환자 구성은 동네(구·시·동) 5명 미만 줄만 '그 밖'으로 접는다(연령대·보험은 그대로, ADR-061).
// 서명(sig)은 저장할 때 실은 처방 묶음·Block/물리치료 묶음 열쇠·원장님 만든 줄의 지문이다 — 바뀌면 다시 저장한다

// FNV-1a 64비트(treatmentView groupKey와 같은 상수). 목표가 ES2017이라 BigInt 글자(…n) 대신 BigInt()로 만든다
const FNV_OFFSET = BigInt('0xcbf29ce484222325')
const FNV_PRIME = BigInt('0x100000001b3')
const SIG_DIGITS = 16
// 저장 줄 판. 2 = board 칸·ytd 열쇠를 더한 판(spec stats-board AC-10007.3) — 판이 바뀌면 서명이 달라져 표시 줄(q7d·q12m bit)이
// 지금 것이 아니게 되므로, 배포 뒤 첫 열기에 매일·달마다 일이 모든 열쇠를 한 번 다시 저장한다(board · ytd 줄이 바로 생긴다)
const SAVE_VERSION = 2
const REST_LABEL = /^그 밖 ([\d,]+)곳$/

const comma = (n: number) => n.toLocaleString('en-US')

/**
 * 환자가 머문 시간 카드(spec new-stay AC-10906.4)가 서명에 넣는 것: 병원이 고른 볼 · 뺄 처방 코드(글자만, 고른 차례)와
 * 도우미가 STAY_HELPER 이상인지(on — 머문 시간 줄을 보내는 판)
 */
export type SigStay = { view: readonly string[]; skip: readonly string[]; on: boolean }

/**
 * 저장 줄 판·처방 묶음 열쇠 차례·Block·물리치료 묶음 열쇠(없으면 null)·만든 줄의 JSON 글 → 's' + 16진 16자.
 * stay는 코드가 하나라도 있거나 on이 참일 때만 맨 끝에 { view, skip, on }으로 넣는다 — 코드가 없고 옛 도우미면 지금 글 그대로다
 * (배포만으로 다시 저장하지 않음). SAVE_VERSION은 그대로다
 */
export function snapshotSig(rx: readonly RxGroupDef[], sunap: StatsSunapGroups | null, lines: DoctorLines, stay?: SigStay): string {
  const base = { v: SAVE_VERSION, rx: rx.map((group) => group.id), block: sunap?.block.id ?? null, pt: sunap?.pt.id ?? null, lines }
  const quiet = stay === undefined || (stay.view.length === 0 && stay.skip.length === 0 && !stay.on)
  const text = JSON.stringify(quiet ? base : { ...base, stay: { view: [...stay.view], skip: [...stay.skip], on: stay.on } })
  let hash = FNV_OFFSET
  for (const byte of new TextEncoder().encode(text)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * FNV_PRIME)
  return `s${hash.toString(16).padStart(SIG_DIGITS, '0')}`
}

/** 저장된 만든 줄(만든 차례)을 fresh·dose의 이름·코드로 나눈다 */
export function linesOfSaved(saved: readonly SavedDoctorLine[]): DoctorLines {
  const of = (kind: SavedDoctorLine['kind']) => saved.filter((line) => line.kind === kind).map((line) => ({ name: line.name, codes: [...line.codes] }))
  return { fresh: of('fresh'), dose: of('dose') }
}

// 동네 목록 하나: 5명 미만 row 줄을 빼서 rest 줄 하나로 더한다(없으면 row 줄 뒤에 새로). 라벨 N = 원래 rest 곳 수 + 뺀 줄 수
function foldPlaces(rows: readonly MixRow[], total: number): MixRow[] {
  const small = rows.filter((row) => row.kind === 'row' && row.people < MIN_REGION_PATIENTS)
  if (small.length === 0) return rows.map((row) => ({ ...row }))
  const kept = rows.filter((row) => !small.includes(row))
  const rest = kept.find((row) => row.kind === 'rest')
  const places = (rest === undefined ? 0 : Number(REST_LABEL.exec(rest.label)?.[1]?.replace(/,/g, '') ?? 0)) + small.length
  const people = (rest?.people ?? 0) + small.reduce((sum, row) => sum + row.people, 0)
  const visits = (rest?.visits ?? 0) + small.reduce((sum, row) => sum + row.visits, 0)
  const folded: MixRow = { label: `그 밖 ${comma(places)}곳`, people, visits, share: total > 0 ? people / total : 0, kind: 'rest', previous: null }
  const others = kept.filter((row) => row !== rest).map((row) => ({ ...row }))
  const at = others.filter((row) => row.kind === 'row').length // row 줄 뒤(동 없는 주소·주소 없음 앞)
  return [...others.slice(0, at), folded, ...others.slice(at)]
}

/** 환자 구성의 구·시·동 두 목록만 접는다. 연령대·보험·합계는 그대로 */
export function foldRegions(mix: PatientMix): PatientMix {
  const total = mix.total.people
  return { ...mix, city: foldPlaces(mix.city, total), town: foldPlaces(mix.town, total) }
}

/**
 * 열쇠 하나의 저장 줄: bit(섹션 ready에서 doctorRx·dropoff·values를 뺀 칸 + 확인 건수) · split(답이 split이면 split, 아니면 null) ·
 * rx(doctorRx가 있을 때만, 실은 만든 줄과 함께). 섹션 답이 ready가 아니거나 bit 줄이 검사에 걸리면 [], split·rx는 걸린 줄만 뺀다
 */
export function keyRows(a: {
  job: SnapshotJob
  asOf: string
  sig: string
  sections: BitSectionsView
  split: RxSplitView
  checks: StatsChecks
  lines: DoctorLines
}): SnapshotRow[] {
  const { job, asOf, sig, sections } = a
  if (sections.kind !== 'ready') return []
  const head = { key: job.key, asOf, span: job.span, sig }
  const sunap = sections.sunap ?? null
  const bit = validateSnapshotRow({
    ...head,
    part: 'bit',
    body: {
      v: 1,
      mix: { all: foldRegions(sections.mix.all), new: foldRegions(sections.mix.new) },
      hours: sections.hours,
      doctors: sections.doctors,
      sunap,
      sunapDoctors: sunap === null ? null : (sections.sunapDoctors ?? null),
      period: sections.period ?? null,
      checks: a.checks,
    },
  })
  if (bit === null) return []
  const split = validateSnapshotRow({ ...head, part: 'split', body: { v: 1, split: a.split.kind === 'split' ? a.split.split : null } })
  const rx = sections.doctorRx === undefined ? null : validateSnapshotRow({ ...head, part: 'rx', body: { v: 1, doctorRx: sections.doctorRx, lines: a.lines } })
  return [bit, ...(split === null ? [] : [split]), ...(rx === null ? [] : [rx])]
}

/**
 * 열쇠 하나의 board 줄(spec stats-board AC-10007.1·AC-10007.3): Worker 'board' 일 합계를 몸 { v: 1, totals }로, 열쇠·span·asOf·sig는 keyRows와 같다.
 * uis(의사랑 자료로 센 줄에만, spec uis-helper AC-18110.2)는 몸에 함께 둔다. 합계가 null(Worker가 세지 못함)이거나 줄이 검사(lib/payload/board 포함)에 걸리면 null — 저장하지 않는다
 */
export function boardRow(a: { job: SnapshotJob; asOf: string; sig: string; totals: BoardTotals | null; uis?: UisSavedCaps }): SnapshotRow | null {
  const { job, asOf, sig, totals, uis } = a
  if (totals === null) return null
  return validateSnapshotRow({ key: job.key, part: 'board', asOf, span: job.span, sig, body: { v: 1, totals, ...(uis === undefined ? {} : { uis }) } })
}

const allSpan = (read: DateRange) => ({ from: read.from, to: read.to, prevFrom: null, prevTo: null })

/** all/report 줄: 어제(읽은 끝 날) 일일 벌과 그 달·앞 달 월말 벌이 다 있을 때만. asOf = 읽은 끝 날 */
export function reportRow(a: { read: DateRange; sig: string; report: StatsLoaded['report'] }): SnapshotRow | null {
  const { read, sig, report } = a
  const month = monthOf(read.to)
  const daily = report.daily.find((set) => set.period === read.to)
  const current = report.monthly.find((set) => set.period === month)
  const previous = report.monthly.find((set) => set.period === addMonths(month, -1))
  if (daily === undefined || current === undefined || previous === undefined) return null
  return validateSnapshotRow({ key: 'all', part: 'report', asOf: read.to, span: allSpan(read), sig, body: { v: 1, daily: [daily], monthly: [current, previous] } })
}

/** all/wide 줄: 섹션 답의 몇 번까지 받나·달마다 신환 1명당(없으면 null). ready가 아니면 null. asOf = 읽은 끝 날 */
export function wideRow(a: { read: DateRange; sig: string; sections: BitSectionsView }): SnapshotRow | null {
  const { read, sig, sections } = a
  if (sections.kind !== 'ready') return null
  const body = { v: 1, dropoff: sections.dropoff ?? null, values: sections.values ?? null }
  return validateSnapshotRow({ key: 'all', part: 'wide', asOf: read.to, span: allSpan(read), sig, body })
}
