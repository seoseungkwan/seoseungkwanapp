// spec erp-auto TASK-2(AC-17006.1): 셈 보기 파일(uis-cells · uis-job · uis-settings · uis-codes).
// 웹 src/의 진짜 함수를 불러만 쓴다(src/는 고치지 않음). 값은 모두 지어낸 것이고 날짜 · id · 시각은 고정 글이다
import { fillableDays, jobOf } from '@/lib/erp/job'
import { readUisSettings, uisProblems } from '@/lib/erp/settings'
import { uisCells, uisWarnings } from '@/lib/erp/uisCells'
import { uisCodes, uisDays } from '@/lib/erp/uisDay'
import { buildUisList } from '@/lib/erp/uisList'
import { FAKE_TEXTS } from '@/lib/parsers/uisarang/testBooks'
import type { ErpUisRead, UisErpSettings } from '@/types/erp'

const MADE = 'helper/tests/erp-auto/make-calc-vectors.ts'
const DAY = '2026-11-23'
const DAY2 = '2026-11-24'
const HOLIDAY = '2026-11-25'
const MADE_AT = 1_795_000_000_000
const HOSPITAL = 'ERP 자동 마감'

type Read<K extends ErpUisRead['kind']> = Extract<ErpUisRead, { kind: K }>
type Case = { name: string; input: unknown; output: unknown }

const bands = (fresh: number, rest: number) =>
  Array.from({ length: 10 }, (_, i) => ({ fresh: i === 3 ? fresh : 0, rest: i === 3 ? rest : i === 5 ? 1 : 0 }))

function income(date = DAY, over: Partial<Read<'income'>> = {}): Read<'income'> {
  return {
    kind: 'income',
    date,
    total: 1_234_560,
    covered: 1_000_000,
    insurer: 700_000,
    received: 500_000,
    noncovered: 234_560,
    first: 10,
    again: 80,
    heads: 90,
    cash: 200_000,
    card: 300_000,
    columns: [],
    ...over,
  }
}
function rx(date = DAY, over: Partial<Read<'rx'>> = {}): Read<'rx'> {
  return {
    kind: 'rx',
    date,
    sum: 740_000,
    columns: [],
    rows: [
      { code: 'MT01', name: '가짜도수', qty: 3, amount: 150_000 },
      { code: 'ES01', name: '가짜충격', qty: 2, amount: 100_000 },
      { code: 'PT', name: '가짜물리', qty: 40, amount: 400_000 },
      { code: 'CA1', name: null, qty: 1, amount: 30_000 },
      { code: 'SN1', name: '가짜소노', qty: 2, amount: 60_000 },
    ],
    ...over,
  }
}
const visits = (date = DAY, people: number | null = 97, fresh: number | null = 7, columns: string[] = []): Read<'visits'> => ({
  kind: 'visits',
  date,
  people,
  fresh,
  columns,
})
const visitPatients = (date = DAY, rows = 97, fresh = 7, noAge = 0, columns: string[] = []): Read<'visitPatients'> => ({
  kind: 'visitPatients',
  date,
  rows,
  fresh,
  bands: bands(fresh, Math.max(0, rows - fresh - noAge - 1)),
  noAge,
  columns,
})
const rsv = (date = DAY, total: number | null = 32, visited: number | null = 25): Read<'rsv'> => ({ kind: 'rsv', date, total, visited, columns: [] })
const rsvPatients = (date = DAY, rows = 32, visited = 25, people = 30, columns: string[] = []): Read<'rsvPatients'> => ({
  kind: 'rsvPatients',
  date,
  rows,
  visited,
  people,
  columns,
})
const fullDay = (date = DAY): ErpUisRead[] => [income(date), rx(date), visits(date), visitPatients(date), rsv(date), rsvPatients(date)]
/** 진료 0건인 날(공휴일): 수입 0 · 처방 없음 · 내원 0 */
const holiday = (date = HOLIDAY): ErpUisRead[] => [
  income(date, { total: 0, covered: 0, insurer: 0, received: 0, noncovered: 0, first: 0, again: 0, heads: 0, cash: 0, card: 0 }),
  rx(date, { rows: [], sum: 0 }),
  visits(date, 0, 0),
  { kind: 'visitPatients', date, rows: 0, fresh: 0, bands: bands(0, 0).map(() => ({ fresh: 0, rest: 0 })), noAge: 0, columns: [] },
]

const PICKED: UisErpSettings = {
  v: 1,
  counts: { carm: ['CA1'], sono: ['SN1'], manual: ['MT01'], eswt: ['ES01'], ptVisit: ['PT'], eswtStd: ['ES01'] },
  sales: { carm: ['CA1'], sono: ['SN1'], manual: ['MT01'], eswt: ['ES01'], pt: ['PT'], etc1: ['ZZ9'], etc2: ['MT01'] },
  etcNames: { etc1: '가짜수액', etc2: '', etc3: '', etc4: '' },
}
const EMPTY: UisErpSettings = readUisSettings(null)

function cellsCase(name: string, reads: ErpUisRead[], settings: UisErpSettings = PICKED): Case {
  const day = uisDays(reads)[0] ?? { date: DAY, reads: {} }
  return { name, input: { day, settings }, output: { cells: uisCells(day, settings), warnings: uisWarnings(day, settings) } }
}

function cellsCases(): Case[] {
  const without = (kind: ErpUisRead['kind']) => fullDay().filter((read) => read.kind !== kind)
  return [
    cellsCase('full-day-picked', fullDay()),
    cellsCase('full-day-no-codes', fullDay(), EMPTY),
    cellsCase('holiday-zero', holiday(DAY)),
    cellsCase('no-reads', []),
    cellsCase('missing-income', without('income')),
    cellsCase('missing-rx', without('rx')),
    cellsCase('missing-visits', without('visits')),
    cellsCase('missing-visitPatients', without('visitPatients')),
    cellsCase('missing-rsv', without('rsv')),
    cellsCase('missing-rsvPatients', without('rsvPatients')),
    cellsCase('only-visitPatients-top-missing', [income(), rx(), visitPatients()]),
    cellsCase('rx-column-missing', [income(), rx(DAY, { columns: ['총투여량'] }), visits(), visitPatients()]),
    cellsCase('rx-amount-column-missing', [income(), rx(DAY, { columns: ['총액'] }), visits()]),
    cellsCase('income-column-missing', [income(DAY, { card: null, columns: ['카드수납액'] }), rx(), visits()]),
    cellsCase('negative-again', [income(DAY, { again: 30 }), rx(), visits()]),
    cellsCase('negative-no-fee', [income(), rx(), visits(DAY, 50, 7)]),
    cellsCase('fraction-qty', [income(), rx(DAY, { rows: [{ code: 'CA1', name: '가짜', qty: 1.5, amount: 30_000 }], sum: 30_000 }), visits()]),
    cellsCase('check-total-fee', [income(DAY, { total: 999 }), visits()]),
    cellsCase('check-received-heads', [income(DAY, { received: 12_345, heads: 1_234 })]),
    cellsCase('check-rx-sum', [rx(DAY, { sum: 1_000_000 })]),
    cellsCase('check-visit-rows-fresh', [visits(DAY, 100, 9), visitPatients(DAY, 97, 7)]),
    cellsCase('check-visit-rows-more', [visits(DAY, 90, 7), visitPatients(DAY, 97, 7)]),
    cellsCase('check-rsv', [rsv(DAY, 40, 20), rsvPatients(DAY, 32, 25, 30)]),
    cellsCase('no-age', [visits(), visitPatients(DAY, 97, 7, 3)]),
    cellsCase('patients-chart-missing', [visitPatients(DAY, 0, 0, 0, ['차트번호']), rsvPatients(DAY, 0, 0, 0, ['차트번호'])]),
    cellsCase('visits-unknown-people', [income(), visits(DAY, null, null, ['인원수', '신규환자'])]),
    cellsCase('etc-names-spaces', fullDay(), { ...PICKED, etcNames: { etc1: '  가짜   수액 ', etc2: '가짜패치', etc3: '', etc4: '' } }),
  ]
}

function jobCase(name: string, reads: ErpUisRead[], settings: UisErpSettings = PICKED, id = `auto-${DAY}-abcd1234`): Case {
  const list = buildUisList(uisDays(reads), settings)
  const output = fillableDays(list).length === 0 ? null : jobOf(list, HOSPITAL, MADE_AT, id)
  return { name, input: { reads, settings, id, madeAt: MADE_AT }, output }
}

function jobCases(): Case[] {
  return [
    jobCase('full-day', fullDay()),
    jobCase('two-days', [...fullDay(DAY), ...fullDay(DAY2)]),
    jobCase('day-and-holiday', [...fullDay(DAY), ...holiday()]),
    jobCase('holiday-only-null', holiday()),
    jobCase('no-reads-null', []),
    jobCase('no-codes', fullDay(), EMPTY),
    jobCase(
      'missing-rx-and-rsv',
      fullDay().filter((r) => r.kind !== 'rx' && r.kind !== 'rsv' && r.kind !== 'rsvPatients'),
    ),
    jobCase('only-rsv-patients', [rsvPatients()]),
    jobCase('same-day-twice-last-wins', [income(DAY, { total: 1 }), ...fullDay()]),
    jobCase('etc-name-clash-slot', fullDay(), { ...PICKED, etcNames: { etc1: '도수', etc2: '', etc3: '', etc4: '' } }),
    jobCase('long-id', fullDay(), PICKED, `auto-${DAY}-${'z'.repeat(48)}`),
  ]
}

const settingsCase = (name: string, raw: unknown): Case => {
  const settings = readUisSettings(raw)
  return { name, input: { raw }, output: { settings, problems: uisProblems(settings) } }
}

function settingsCases(): Case[] {
  const many = Array.from({ length: 25 }, (_, i) => `C${i}`)
  return [
    settingsCase('null', null),
    settingsCase('not-object', [1, 2]),
    settingsCase('wrong-v', { v: 2, counts: { carm: ['A1'] } }),
    settingsCase('picked', PICKED),
    settingsCase('unknown-keys-dropped', {
      v: 1,
      counts: { carm: ['A1'], pt: ['P1'], injection: ['I1'], nope: ['X'] },
      sales: { ptVisit: ['Q'], pt: ['P1'] },
      picks: { carm: ['B'] },
      extra: 1,
    }),
    settingsCase('bad-codes', { v: 1, counts: { carm: ['  a  b  ', 'a b', 'A B', '', '   ', 'x'.repeat(21), 7, null, 'ok\tno', 'PROLO C'] } }),
    settingsCase('too-many-codes', { v: 1, counts: { sono: many }, sales: { sono: many } }),
    settingsCase('not-lists', { v: 1, counts: { carm: 'A1' }, sales: 'x', etcNames: ['a'] }),
    settingsCase('etc-names-clean', { v: 1, etcNames: { etc1: ' 가짜\t수액\n', etc2: 'x'.repeat(30), etc3: 5, etc4: '' } }),
    settingsCase('etc-name-empty-with-codes', { v: 1, sales: { etc2: ['Z1'] }, etcNames: { etc1: '', etc2: ' ', etc3: '', etc4: '' } }),
    settingsCase('etc-name-fixed-row', { v: 1, etcNames: { etc1: '도수', etc2: 'sono', etc3: '씨암(주사)', etc4: '물리치료' } }),
    settingsCase('etc-name-twins', { v: 1, etcNames: { etc1: '가짜패치', etc2: '가짜 패치', etc3: '가짜패치', etc4: 'Abc' } }),
    settingsCase('etc-name-twins-case', { v: 1, etcNames: { etc1: 'Abc', etc2: 'aBC', etc3: '', etc4: '' } }),
  ]
}

function codesCases(): Case[] {
  const other = rx(DAY2, {
    rows: [
      { code: 'MT01', name: null, qty: 0.1, amount: 50_000 },
      { code: 'ZZ9', name: '가짜새코드', qty: 0.2, amount: 150_000 },
    ],
  })
  const tie = rx(HOLIDAY, {
    rows: [
      { code: 'B2', name: '가짜비', qty: 1, amount: 10 },
      { code: 'A1', name: '가짜에이', qty: 1, amount: 10 },
    ],
  })
  const codesCase = (name: string, reads: ErpUisRead[]): Case => ({ name, input: { reads }, output: uisCodes(reads) })
  return [
    codesCase('no-rx', [income(), visits()]),
    codesCase('one-day', [rx()]),
    codesCase('two-days-sum', [rx(), other]),
    codesCase('tie-by-code', [tie]),
    codesCase('mixed', [...fullDay(), other, tie]),
  ]
}

const file = (cases: Case[]) => ({ v: 1, made: MADE, fake: FAKE_TEXTS, cases })

export function makeCalcVectors(): Record<string, unknown> {
  return {
    'uis-cells.json': file(cellsCases()),
    'uis-job.json': file(jobCases()),
    'uis-settings.json': file(settingsCases()),
    'uis-codes.json': file(codesCases()),
  }
}
