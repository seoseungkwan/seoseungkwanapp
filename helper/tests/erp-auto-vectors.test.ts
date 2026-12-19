// spec erp-auto TASK-2(AC-17006.1 ~ 17006.4): 보기 파일 지킴이. 웹 TS(src/)의 진짜 함수와 가짜 책을 불러만 써서 보기 파일을 만들고,
// 저장된 helper/tests/erp-auto/*.json과 글자가 같은지 본다(TS 셈이 바뀌면 깨진다). ERP_AUTO_WRITE=1이면 다시 쓴다.
// C# 시험(helper/tests/ErpAuto.Uis.Tests)이 같은 파일을 싣는다 → C# 셈 = TS 셈. 값은 모두 지어낸 것이다
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { readErpFile } from '@/lib/parsers/uisarang/erp/read'
import { settleErpFiles } from '@/lib/parsers/uisarang/erp/settle'
import { DAY, dayPatientRows, dayRxRows, dayVisitsRows, erpRsvPatientRows, erpRsvRows, RSV_PEOPLE } from '@/lib/parsers/uisarang/erp/testErpBooks'
import { FAKE_TEXTS, incomeRows, TODAY, type Row } from '@/lib/parsers/uisarang/testBooks'
import type { ErpUisFile, ErpUisRead } from '@/types/erp'
import { makeCalcVectors } from './erp-auto/make-calc-vectors'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIR = path.join(ROOT, 'helper', 'tests', 'erp-auto')
const MADE = 'helper/tests/erp-auto-vectors.test.ts'

type Format = 'biff8' | 'xlsx' | 'html' | 'xlml'
type Case = { name: string; input: unknown; output: unknown }
type Kind = ErpUisRead['kind']

const vector = (cases: Case[]) => ({ v: 1, made: MADE, fake: [...FAKE_TEXTS], cases })

function bytesOf(rows: readonly Row[], format: Format): Uint8Array {
  const sheet = XLSX.utils.aoa_to_sheet(rows.map((row) => [...row]))
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, 'Sheet1')
  if (format === 'html' || format === 'xlml') return new TextEncoder().encode(XLSX.write(book, { type: 'string', bookType: format }) as string)
  return new Uint8Array(XLSX.write(book, { type: 'array', bookType: format }) as ArrayBuffer)
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

const SPAN_DAY = '2026-11-02'
const BOOKS: Record<Kind, (span: string | null) => Row[]> = {
  income: (span) => incomeRows({ span }),
  rx: (span) => dayRxRows(undefined, 'auto', span),
  visits: (span) => dayVisitsRows(97, 7, span),
  visitPatients: (span) => dayPatientRows(undefined, span),
  rsv: (span) => erpRsvRows({ span }),
  rsvPatients: (span) => erpRsvPatientRows({ span }),
}
const DAY_OF: Record<Kind, string> = { income: SPAN_DAY, rx: DAY, visits: DAY, visitPatients: DAY, rsv: DAY, rsvPatients: DAY }
const KINDS = Object.keys(BOOKS) as Kind[]
/** 머리 줄 끝에 읽는 칸 하나를 한 번 더 → 그 칸만 못 찾음 */
const TWICE: Record<Kind, string> = { income: '카드수납액', rx: '총투여량', visits: '인원수', visitPatients: '주민등록번호', rsv: '이행건수', rsvPatients: '방문여부' }

const withTwice = (rows: Row[], name: string): Row[] => rows.map((row) => (row.includes(name) && row.length > 2 ? [...row, name] : row))
const withFilter = (rows: Row[]): Row[] => [rows[0], ['[외/입 구분] 외래'], ...rows.slice(1)]

function readCase(name: string, rows: Row[] | Uint8Array, format: Format, today = TODAY): Case {
  const bytes = rows instanceof Uint8Array ? rows : bytesOf(rows, format)
  return { name, input: { bytes: base64(bytes), today }, output: readErpFile(bytes, today) }
}

function readCases(): Case[] {
  const cases: Case[] = []
  for (const kind of KINDS) {
    const day = DAY_OF[kind]
    for (const format of ['biff8', 'xlsx', 'html', 'xlml'] as const) cases.push(readCase(`${kind}-normal-${format}`, BOOKS[kind](day), format))
    cases.push(readCase(`${kind}-twice-column`, withTwice(BOOKS[kind](day), TWICE[kind]), 'biff8'))
    cases.push(readCase(`${kind}-week`, BOOKS[kind]('2026-11-16 ~ 2026-11-22'), 'biff8'))
    cases.push(readCase(`${kind}-no-date`, BOOKS[kind](null), 'html'))
    cases.push(readCase(`${kind}-future`, BOOKS[kind]('2026-12-01'), 'xlsx'))
    cases.push(readCase(`${kind}-filter`, withFilter(BOOKS[kind](day)), 'biff8'))
    cases.push(readCase(`${kind}-before-today`, BOOKS[kind](day), 'html', '2026-11-01'))
  }
  cases.push(readCase('rsvPatients-days', erpRsvPatientRows({ people: [...RSV_PEOPLE, { day: '2026-11-24', chart: '880080', visit: '방문' }] }), 'biff8'))
  cases.push(readCase('visits-number-text-html', dayVisitsRows('1,097', ' 7 ', DAY), 'html'))
  cases.push(readCase('income-number-text-xlml', incomeRows({ span: SPAN_DAY, total: { 진료수납액: '551,660', 현금수납액: '151,660' } }), 'xlml'))
  const zero = { 총진료비: 0, 급여총액: 0, 청구액: 0, 진료수납액: 0, 본인부담금: 0, 비급여: 0, 초진수: 0, 재진수: 0, 인원계: 0, 현금수납액: 0, 카드수납액: 0 }
  cases.push(readCase('income-empty-day', incomeRows({ span: SPAN_DAY, insurance: [], total: zero }), 'biff8'))
  cases.push(readCase('rx-empty-day', dayRxRows([], 'auto', DAY), 'biff8'))
  cases.push(readCase('visits-empty-day', dayVisitsRows(0, 0, DAY), 'biff8'))
  cases.push(readCase('visitPatients-empty-day', dayPatientRows([], DAY), 'html'))
  cases.push(readCase('unknown-kind', [['아무 표'], ['가', '나', '다'], [1, 2, 3]], 'biff8'))
  cases.push(readCase('broken-ole', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array<number>(504).fill(0)]), 'biff8'))
  return cases
}

const visitsRead = (date: string, people: number | null, fresh: number | null): ErpUisRead => ({ kind: 'visits', date, people, fresh, columns: [] })

function settleCases(): Case[] {
  const read = (r: ErpUisRead): ErpUisFile => ({ status: 'read', read: r })
  const refused: ErpUisFile = { status: 'refused', code: 'E-UIS-DATE', kind: 'income', span: null }
  const rx = (rows: Array<[string, number, number]>): ErpUisRead => ({ kind: 'rx', date: DAY, rows: rows.map(([code, qty, amount]) => ({ code, name: null, qty, amount })), sum: 100, columns: [] })
  const groups: Array<[string, ErpUisFile[]]> = [
    ['one', [read(visitsRead(DAY, 97, 7))]],
    ['same-twice', [read(visitsRead(DAY, 97, 7)), read(visitsRead(DAY, 97, 7))]],
    ['differ-twice', [read(visitsRead(DAY, 97, 7)), read(visitsRead(DAY, 98, 7))]],
    ['other-days', [read(visitsRead(DAY, 97, 7)), read(visitsRead('2026-11-24', 98, 7))]],
    ['refused-kept', [refused, read(visitsRead(DAY, 97, 7)), read(visitsRead(DAY, 97, 7))]],
    ['rx-order-free', [read(rx([['A1', 1, 50], ['B2', 2, 50]])), read(rx([['B2', 2, 50], ['A1', 1, 50]]))]],
    ['rx-differ', [read(rx([['A1', 1, 50]])), read(rx([['A1', 2, 50]]))]],
  ]
  return groups.map(([name, files]) => ({ name, input: { files }, output: settleErpFiles(files) }))
}

/** 맞춰 보기(REQ-17022): 위쪽 표 · 아래쪽 표 엑셀을 웹으로 읽은 것 + 요청한 날 → 받아도 되나(design.md 6절 규칙) */
function matchCases(): Case[] {
  const readOf = (rows: Row[]) => {
    const file = readErpFile(bytesOf(rows, 'biff8'), TODAY)
    if (file.status !== 'read') throw new Error('보기 책을 읽지 못함')
    return file.read
  }
  const visits = readOf(dayVisitsRows(17, 2, DAY))
  const patients = readOf(dayPatientRows(undefined, DAY))
  if (patients.kind !== 'visitPatients' || visits.kind !== 'visits') throw new Error('종류')
  const top = { ...visits, people: patients.rows, fresh: patients.fresh }
  const rsv = readOf(erpRsvRows({ lines: [[DAY, 4, 3], ['합계', 4, 3]] }))
  const rsvPatients = readOf(erpRsvPatientRows())
  const visitsOk = (t: ErpUisRead, b: ErpUisRead, day: string) =>
    t.kind === 'visits' && b.kind === 'visitPatients' && t.date === day && b.date === day && b.rows === t.people && b.fresh === t.fresh
  const rsvOk = (t: ErpUisRead, b: ErpUisRead, day: string) =>
    t.kind === 'rsv' && b.kind === 'rsvPatients' && t.date === day && b.date === day && b.rows === t.total && b.visited === t.visited
  const c = (name: string, kind: 'visits' | 'rsv', t: ErpUisRead, b: ErpUisRead, day: string): Case => ({
    name,
    input: { kind, top: t, bottom: b, day },
    output: kind === 'visits' ? visitsOk(t, b, day) : rsvOk(t, b, day),
  })
  const part = readOf(dayPatientRows(undefined, DAY).slice(0, -4))
  return [
    c('visits-match', 'visits', top, patients, DAY),
    c('visits-part-rows', 'visits', top, part, DAY),
    c('visits-other-day', 'visits', top, patients, '2026-11-24'),
    c('visits-fresh-differs', 'visits', { ...top, fresh: (top.fresh ?? 0) + 1 }, patients, DAY),
    c('rsv-match', 'rsv', rsv, rsvPatients, DAY),
    c('rsv-part-rows', 'rsv', rsv, readOf(erpRsvPatientRows({ people: RSV_PEOPLE.slice(0, 2) })), DAY),
  ]
}

/** 열쇠를 정렬한 JSON + LF(글자로 견준다) */
function stable(value: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sort) : v !== null && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort((v as Record<string, unknown>)[k])])) : v
  return `${JSON.stringify(sort(value), null, 1)}\n`
}

const ALL: Record<string, unknown> = {
  'uis-read.json': vector(readCases()),
  'uis-settle.json': vector(settleCases()),
  'uis-match.json': vector(matchCases()),
  ...makeCalcVectors(),
}

const casesOf = (file: string) => (ALL[file] as { cases: Case[] } | undefined)?.cases ?? []

describe('erp-auto 보기 파일', () => {
  for (const [file, data] of Object.entries(ALL)) {
    it(`AC-17006.1 AC-17006.2 ${file}: 다시 만든 글자가 저장된 것과 같다`, () => {
      const target = path.join(DIR, file)
      const text = stable(data)
      if (process.env.ERP_AUTO_WRITE === '1' || !existsSync(target)) writeFileSync(target, text)
      expect(readFileSync(target, 'utf8')).toBe(text)
    })
  }

  it('AC-17006.3 AC-17004.1: 읽기 60개 이상 · 종류 여섯 · 꼴 넷 · 맞춰 보기에 예약 한 경우', () => {
    const read = casesOf('uis-read.json')
    expect(read.length).toBeGreaterThanOrEqual(60)
    for (const kind of KINDS) for (const format of ['biff8', 'xlsx', 'html', 'xlml']) expect(read.some((x) => x.name === `${kind}-normal-${format}`)).toBe(true)
    const kinds = new Set(read.flatMap((x) => (x.output as ErpUisFile).status === 'read' ? [(x.output as { read: ErpUisRead }).read.kind] : []))
    expect([...kinds].sort()).toEqual([...KINDS].sort())
    expect(casesOf('uis-match.json').some((x) => x.name.startsWith('rsv-'))).toBe(true)
  })

  it('AC-17004.2: 하루 아님 · 날짜 없음 · 미래 · 조건 경우가 웹 오류 번호를 갖는다', () => {
    const codes = new Set(casesOf('uis-read.json').flatMap((x) => (x.output as ErpUisFile).status === 'refused' ? [(x.output as { code: string }).code] : []))
    for (const code of ['E-UIS-ONE-DAY', 'E-UIS-DATE', 'E-UIS-FUTURE', 'E-UIS-FILTER']) expect(codes).toContain(code)
  })

  it('AC-17004.6: 빈 날(공휴일) 경우가 읽힌다', () => {
    const empty = casesOf('uis-read.json').filter((x) => x.name.endsWith('-empty-day'))
    expect(empty.length).toBeGreaterThanOrEqual(3)
    for (const x of empty) expect((x.output as ErpUisFile).status).toBe('read')
  })

  it('AC-17006.4: 어떤 output에도 가짜 환자 글자가 없다', () => {
    for (const data of Object.values(ALL)) {
      for (const x of (data as { cases: Case[] }).cases) {
        const text = JSON.stringify(x.output)
        for (const fake of FAKE_TEXTS) expect(text.includes(fake), `${x.name}: ${fake}`).toBe(false)
      }
    }
  })
})
