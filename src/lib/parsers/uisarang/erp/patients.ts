import { compareYmd, isYmd } from '@/lib/analytics/dates'
import type { ErpUisRead } from '@/types/erp'
import type { Cell } from '@/types/parse'
import { squash } from '../cells'
import { rsvDateOf } from './rsvDate'
import type { ErpSheet } from './sheet'

// 환자별 아래쪽 표 둘 → 수만(specs/erp-tab design.md 4절, 본 C# UisPatients · UisAge) [환자 자료 구역].
// 차트번호는 '환자 줄인가'와 서로 다른 수 세기에만, 주민등록번호는 나이 띠 하나를 정하는 데만 쓰고 이 파일 안에서 버린다.
// 이름 · 전화 · 주소 · 보험구분 · 진료실 칸은 찾지도 않는다

type ReadOf<K extends ErpUisRead['kind']> = Extract<ErpUisRead, { kind: K }>

/** 10대미만 · 10대 · … · 90대(90살부터 모두) */
const BANDS = 10
const CHART = /^[0-9]{1,12}$/
const CHART_END = 1_000_000_000_000
const RRN_HEAD = /^[0-9]{7}$/

/** 차트번호(숫자 1 ~ 12자리). 환자 줄이 아니면(합계 · 글 줄) null. 앞 0이 달라도 같은 사람이라 수로 견준다 */
function chartOf(cell: Cell): number | null {
  if (typeof cell === 'number') return Number.isSafeInteger(cell) && cell >= 0 && cell < CHART_END ? cell : null
  return typeof cell === 'string' && CHART.test(cell.trim()) ? Number(cell.trim()) : null
}

const ymdNumber = (ymd: string) => Number(ymd.replaceAll('-', ''))

/** 주민등록번호 앞 일곱 자 → 그날 만 나이의 10살 띠. 일곱째 자리 1·2·5·6 → 1900, 3·4·7·8 → 2000, 9·0 → 1800년대. 못 세면 null */
function bandOf(cell: Cell, day: string): number | null {
  if (typeof cell !== 'string') return null
  const head = squash(cell).replaceAll('-', '').slice(0, 7)
  if (!RRN_HEAD.test(head)) return null
  const century = '1256'.includes(head[6]) ? 1900 : '3478'.includes(head[6]) ? 2000 : 1800
  const birth = `${century + Number(head.slice(0, 2))}-${head.slice(2, 4)}-${head.slice(4, 6)}`
  if (!isYmd(birth) || compareYmd(birth, day) > 0) return null
  const age = Math.floor((ymdNumber(day) - ymdNumber(birth)) / 10000)
  return Math.min(Math.floor(age / 10), BANDS - 1)
}

/** 내원일별환자현황 아래쪽 표: 환자 줄 수 · 신규 · 나이 띠마다 신규/그 밖 · 나이 못 셈 */
export function readErpVisitPatients(sheet: ErpSheet, date: string): ReadOf<'visitPatients'> {
  const bands = Array.from({ length: BANDS }, () => ({ fresh: 0, rest: 0 }))
  let rows = 0
  let fresh = 0
  let noAge = 0
  for (const row of sheet.rows) {
    if (chartOf(sheet.cell(row, '차트번호')) === null) continue
    const isNew = squash(sheet.cell(row, '신규환자')) === '신규'
    const band = bandOf(sheet.cell(row, '주민등록번호'), date)
    rows++
    if (isNew) fresh++
    if (band === null) noAge++
    else bands[band][isNew ? 'fresh' : 'rest']++
  }
  return { kind: 'visitPatients', date, rows, fresh, bands, noAge, columns: sheet.columns }
}

/** 환자 줄 예약일 칸에서 찾은 날짜의 처음 ~ 끝. 어느 줄에서도 못 찾으면 null. year = 연도 없는 예약일의 해 */
export function rsvSpanOf(sheet: ErpSheet, year: number): { from: string; to: string } | null {
  let span: { from: string; to: string } | null = null
  for (const row of sheet.rows) {
    if (chartOf(sheet.cell(row, '차트번호')) === null) continue
    const day = rsvDateOf(sheet.cell(row, '예약일'), year)
    if (day === null) continue
    if (span === null) span = { from: day, to: day }
    else if (compareYmd(day, span.from) < 0) span.from = day
    else if (compareYmd(day, span.to) > 0) span.to = day
  }
  return span
}

/** 예약환자통계 아래쪽 표: 예약 줄 수 · 방문 줄 수 · 서로 다른 사람 수(실예약환자수) */
export function readErpRsvPatients(sheet: ErpSheet, date: string): ReadOf<'rsvPatients'> {
  const charts = new Set<number>()
  let rows = 0
  let visited = 0
  for (const row of sheet.rows) {
    const chart = chartOf(sheet.cell(row, '차트번호'))
    if (chart === null) continue
    charts.add(chart)
    rows++
    if (squash(sheet.cell(row, '방문여부')) === '방문') visited++
  }
  return { kind: 'rsvPatients', date, rows, visited, people: charts.size, columns: sheet.columns }
}
