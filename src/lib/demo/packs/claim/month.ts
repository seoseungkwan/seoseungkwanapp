import { addDays, compareYmd, isYmd } from '@/lib/analytics/dates'
import type { BitAnswer, DemoOrderKind, DemoVisit, DemoWorld, Row } from '../../types'
import { DEMO_CODES, visitsIn } from '../../world'
import { trendOf } from './trend'

// 도우미 claim.dates · claim.month · claim.memos 답(specs/demo AC-14005.1). 모양은 helper의 ClaimDates · ClaimMonthPayload · MemoRowsRead와 같다:
// 칸 값은 모두 글자, counts는 줄 수, 이력은 기간 365일 전부터, 상병 추세는 오늘까지 365일. 계산은 진짜 청구 Worker가 한다

const HISTORY_DAYS = 365
const TREND_DAYS = 364

/** 차트 글 앞에 붙는 머리말(진료 기록에 적는 차례 S · O · A · P) */
const HEAD: Record<DemoVisit['notes'][number]['kind'], string> = { subj: 'S) ', exam: 'O) ', img: 'O) ', dx: 'A) ', plan: 'P) ' }

/** 처방 목록의 갈래(helper CatalogRead.Classify) */
const CATALOG_KIND: Partial<Record<DemoOrderKind, 'drug' | 'procedure'>> = {
  drug: 'drug',
  block: 'procedure',
  injection: 'procedure',
  physio: 'procedure',
  manual: 'procedure',
  eswt: 'procedure',
}
export const CATALOG = {
  codes: DEMO_CODES.map(({ code, name, kind, standard }) => ({ code, name, kind: CATALOG_KIND[kind] ?? 'other', active: true, standardCode: standard })),
  la: DEMO_CODES.filter(({ code, name }) => code.startsWith('LA') && name.includes('신경')).map(({ code, name }) => ({ code, name, active: true })),
}

/** 청구메모가 필요한 진료인가: 신경차단술이나 주사를 한 날(병원 문구의 시술 코드와 같은 뜻) */
export const needsMemo = (visit: DemoVisit) => visit.orders.some(({ kind }) => kind === 'block' || kind === 'injection')

const BAD: BitAnswer = { error: 'E-HELPER-BAD-MESSAGE' }
const text = (value: unknown): BitAnswer => ({ text: JSON.stringify(value) })
const compact = (date: string) => date.replaceAll('-', '')

function periodOf({ from, to }: Row): { from: string; to: string } | null {
  return isYmd(from as string) && isYmd(to as string) && compareYmd(from as string, to as string) <= 0 ? { from: from as string, to: to as string } : null
}

/** 날짜마다 외래 진료 수와 비트에 메모가 든 진료 수. 진료가 없던 날은 빠진다 */
export function claimDates(args: Row, w: DemoWorld): BitAnswer {
  const period = periodOf(args)
  if (!period) return BAD
  const days = new Map<string, { date: string; visits: number; memoInBit: number }>()
  for (const visit of visitsIn(w, period.from, period.to)) {
    const day = days.get(visit.date) ?? { date: visit.date, visits: 0, memoInBit: 0 }
    days.set(visit.date, day)
    day.visits++
    if (visit.memo !== null) day.memoInBit++
  }
  return { small: { days: [...days.values()] } }
}

export function claimMonth(args: Row, w: DemoWorld): BitAnswer {
  const period = periodOf(args)
  if (!period) return BAD
  const visits = visitsIn(w, period.from, period.to)
  const historyFrom = addDays(period.from, -HISTORY_DAYS)
  const here = new Set(visits.map((visit) => visit.chart))

  const s83 = visits.flatMap((visit) =>
    visit.notes.map((note) => ({ 내원번호: visit.key, 차트번호: visit.chart, 환자명: w.patient(visit.chart)?.name ?? '', 증상: HEAD[note.kind] + note.text, 기록날짜: compact(visit.date) })),
  )
  const s83d = visits.flatMap((visit) =>
    visit.dx.map((dx) => ({
      내원번호: visit.key,
      차트번호: visit.chart,
      상병청구코드: dx.code,
      상병명칭: dx.name,
      주상병여부: dx.main ? '주상병' : '부상병',
      산정특례기호: '',
      과목코드: 'OS',
      진단일자: compact(visit.date),
    })),
  )
  const s47 = visits.flatMap((visit) =>
    visit.orders.map((order) => ({
      처방코드: order.code,
      처방명칭: order.name,
      차트번호: visit.chart,
      처방일자: compact(visit.date),
      급여구분: order.covered ? '급여' : '비급여',
      수량: String(order.qty * order.days),
    })),
  )
  // 이 기간에 온 환자의 지난 1년 내원
  const history = visitsIn(w, historyFrom, period.to)
    .filter((visit) => here.has(visit.chart))
    .map((visit) => ({ v: visit.key, p: visit.chart, d: visit.date, c: [...new Set(visit.orders.map((order) => order.code.toUpperCase()))].filter((code) => /^[0-9A-Z]/.test(code)), m: visit.memo ?? '' }))
    .filter((row) => row.c.length > 0)
  const doctorRows = new Map(visits.map((visit) => [`${visit.chart}|${visit.date}|${visit.doctor}`, [visit.chart, visit.date, visit.doctor]]))

  return text({
    version: 1,
    period,
    historyRange: { from: historyFrom, to: period.to },
    trendRange: { from: addDays(w.today, -TREND_DAYS), to: w.today },
    counts: { s83: s83.length, s83d: s83d.length, s47: s47.length, history: history.length },
    s83,
    s83d,
    s47,
    history,
    historyStats: { invalidRows: 0, invalidCodes: 0, truncated: 0 },
    dxTrend: trendOf(w),
    catalog: CATALOG,
    visitDoctors: [...doctorRows.values()],
    doctors: w.doctors.filter((doctor) => visits.some((visit) => visit.doctor === doctor.id)).map((doctor) => [doctor.id, doctor.name]),
  })
}

/** 비트에 든 청구메모(빈 메모는 싣지 않는다) */
export function claimMemos(args: Row, w: DemoWorld): BitAnswer {
  const period = periodOf(args)
  if (!period) return BAD
  const rows = visitsIn(w, period.from, period.to).flatMap((visit) => (visit.memo === null ? [] : [{ v: visit.key, p: visit.chart, d: visit.date, m: visit.memo }]))
  return text({ version: 1, period, truncated: false, invalidRows: 0, rows })
}
