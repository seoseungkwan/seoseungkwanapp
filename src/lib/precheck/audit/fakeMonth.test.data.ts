import { utils, write } from 'xlsx'
import type { CatalogCode, ClaimMonthJson, GridRow } from '@/types/precheck'

// 실사 대비 시험 자료: 도우미 claim.month JSON과 입고 엑셀 모양. 이름 · 차트번호 · 병원 약 이름은 모두 지어낸 값이다

export type FakeRx = [code: string, name?: string, qty?: string, pay?: string]
/** text가 빈 글자면 차트 글 없는 날이다(진료가 되지 않고 처방만 남는다) */
export type FakeVisit = { id: string; chart: number; date: string; text: string; rx: FakeRx[]; dx?: string }

const catalog = (code: string, name: string, kind: CatalogCode['kind'], standardCode: string): CatalogCode => ({ code, name, kind, active: true, standardCode })
export const CATALOG: CatalogCode[] = [
  catalog('L1', '가상마취주', 'drug', '625300030'),
  catalog('T1', '가상호르몬주', 'drug', '642306741'),
  catalog('P1', '가상승압주', 'drug', '645100741'), // 분류번호는 스테로이드와 같은 245, 성분은 에피네프린
  catalog('C1', '가상영상주', 'drug', '645102953'), // 조영제인데 이름에 조영제가 없다
  catalog('C2', '가상영상주 큰병', 'drug', '8806451029588'), // C1과 포장 자리만 다르다
  catalog('D1', '가상조영 30', 'drug', '621400091'), // D1과 D2는 앞 8자리가 같고 용량이 다르다
  catalog('D2', '가상조영 60', 'drug', '621400092'),
  catalog('N1', '리도카인 가상주', 'drug', ''),
  catalog('N2', '덱사메타손 가상정', 'drug', ''),
  catalog('HA1', '관절조영술', 'other', 'HA280'),
]

const chartOf = (n: number) => `9${String(n).padStart(5, '0')}`

export function fakeMonth(visits: readonly FakeVisit[], from = '2026-10-01', to = '2026-10-31'): ClaimMonthJson {
  const base = (v: FakeVisit) => ({ 내원번호: v.id, 차트번호: chartOf(v.chart) })
  const s83: GridRow[] = visits.map((v) => ({ ...base(v), 환자명: `가상환자${v.chart}`, 증상: v.text, 기록날짜: v.date }))
  const s83d: GridRow[] = visits.map((v) => ({ ...base(v), 상병청구코드: v.dx ?? 'M1706', 상병명칭: '가상 상병', 주상병여부: '주상병' }))
  const s47: GridRow[] = visits.flatMap((v) =>
    v.rx.map(([code, name, qty, pay]) => ({ 처방코드: code, 처방명칭: name ?? code, 차트번호: chartOf(v.chart), 처방일자: v.date, 급여구분: pay ?? '급여', 수량: qty ?? '1' })),
  )
  const history = visits.map((v) => ({ v: v.id, p: chartOf(v.chart), d: v.date, c: v.rx.map(([code]) => code), m: '' }))
  return {
    version: 1,
    period: { from, to },
    historyRange: { from: '2025-10-01', to },
    trendRange: { from: '2025-11-01', to },
    counts: { s83: s83.length, s83d: s83d.length, s47: s47.length, history: history.length },
    s83,
    s83d,
    s47,
    history,
    historyStats: { invalidRows: 0, invalidCodes: 0, truncated: 0 },
    dxTrend: { visits: 0, invalidRows: 0, truncated: 0, codes: [], suggestions: [] },
    catalog: { codes: CATALOG, la: [] },
  }
}

/** 관절강내주사와 관절천자를 같은 날(IJ-08, 자율점검 항목) */
export const KNEE: FakeRx[] = [['KK090'], ['C8020'], ['T1', '가상호르몬주']]
export const knee = (id: string, chart: number, date: string): FakeVisit => ({ id, chart, date, text: 'S) Rt knee pain', rx: KNEE })

type Cell = string | number
export function sheetBytes(rows: Cell[][], bookType: 'xlsx' | 'biff8' = 'xlsx'): Uint8Array {
  const book = utils.book_new()
  utils.book_append_sheet(book, utils.aoa_to_sheet(rows), '자료')
  return new Uint8Array(write(book, { type: 'array', bookType }) as ArrayBuffer)
}
export const PURCHASE_HEAD = ['입고일자', '제품코드', '제품명', '공급업체명', '입고수량', '입고금액']
