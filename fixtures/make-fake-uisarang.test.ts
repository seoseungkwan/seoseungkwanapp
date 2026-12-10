import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as XLSX from 'xlsx'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AGE_BANDS } from '@/lib/analytics/patientMix'
import { readGrid, sniffFormat } from '@/lib/parsers/common'
import { toRegion } from '@/lib/parsers/region'
import { findHeader } from '@/lib/parsers/uisarang/kind'
import { readUisFile } from '@/lib/parsers/uisarang/readFile'
import {
  bookBytes,
  bookSheets,
  CODES_HEADER,
  codesRows,
  PAID_HEADER,
  PAID_UNDATED_HEADER,
  paidRows,
  PATIENTS_DATED_HEADER,
  PATIENTS_HEADER,
  patientRows,
  RX_HEADER,
  RXLOG_HEADER,
  rxlogRows,
  VISITS_HEADER,
  INCOME_HEADER,
} from '@/lib/parsers/uisarang/testBooks'
import type { Cell, Grid } from '@/types/parse'
import {
  makeFakeUisarang,
  UIS_DOCTORS,
  UIS_FAKE_ADDRESSES,
  UIS_FAKE_MONTH,
  UIS_FAKE_SEED,
  UIS_FAKE_TODAY,
  uisFixtureJson,
  writeUisBooks,
  type UisFakeFile,
} from './make-fake-uisarang'

// 가짜 의사랑 엑셀 생성기(specs/uis-merge REQ-11117). 정답은 생성기 속을 믿지 않고 만든 엑셀을 다시 읽어 따로 셈한 값과 견준다

const SLOW = { timeout: 120_000 }
const FIXTURE_DIR = fileURLToPath(new URL('./fake-uisarang/', import.meta.url))
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const GROUP_NAMES = ['도수', '충격파', 'C-arm', '주사', '물리']

type Rec = Record<string, Cell>
type Header = readonly (string | null)[]

const sq = (cell: Cell | undefined) => (cell === null || cell === undefined ? '' : String(cell).replace(/\s+/g, ''))
const text = (cell: Cell | undefined) => (cell === null || cell === undefined ? '' : String(cell).trim())
const num = (cell: Cell | undefined) => (typeof cell === 'number' ? cell : Number(text(cell).replace(/,/g, '')))

function gridOf(file: Pick<UisFakeFile, 'name' | 'bytes'>): Grid {
  const grid = readGrid(file.bytes)
  if (!grid.ok) throw new Error(`${file.name}: ${grid.code}`)
  return grid.value
}

function isHeaderRow(row: readonly Cell[], header: Header): boolean {
  const n = Math.max(row.length, header.length)
  for (let c = 0; c < n; c++) if (sq(row[c]) !== sq(header[c] ?? null)) return false
  return true
}

/** 머리 줄(위 30줄 안) 아래 줄들을 칸 이름 → 값으로. 되풀이 머리 줄은 뺀다 */
function recordsOf(file: UisFakeFile, header: Header): { at: number; recs: Rec[] } {
  const grid = gridOf(file)
  const at = grid.findIndex((row) => isHeaderRow(row, header))
  if (at < 0 || at >= 30) throw new Error(`${file.name}: 머리 줄 ${at}`)
  const recs = grid
    .slice(at + 1)
    .filter((row) => !isHeaderRow(row, header))
    .map((row) => {
      const rec: Rec = {}
      header.forEach((name, c) => {
        if (name !== null) rec[name] = row[c] ?? null
      })
      return rec
    })
  return { at, recs }
}

/** 머리 줄 위 글자들(제목·라벨) */
function topTexts(file: UisFakeFile, header: Header): string[] {
  const grid = gridOf(file)
  const at = grid.findIndex((row) => isHeaderRow(row, header))
  return grid.slice(0, at).flatMap((row) => row.map(text).filter((t) => t !== ''))
}

// 생성기 밖에서 따로 만든 나이 띠(specs/uis-merge AC-11112.3 · 지금 visitPatients 규칙): 주민번호 앞 일곱 자 → 그날 만 나이 10살 띠, 모르면 마지막 칸
function bandOf(rrn: string, day: string): number {
  const unknown = AGE_BANDS.length
  const head = rrn.replace(/[\s-]/g, '').slice(0, 7)
  if (!/^\d{7}$/.test(head)) return unknown
  const century = '1256'.includes(head[6]) ? 1900 : '3478'.includes(head[6]) ? 2000 : 1800
  const birth = Number(`${century + Number(head.slice(0, 2))}${head.slice(2, 6)}`)
  const at = Number(day.replaceAll('-', ''))
  if (birth > at) return unknown
  return Math.min(Math.floor(Math.floor((at - birth) / 10000) / 10), AGE_BANDS.length - 1)
}

const month = makeFakeUisarang()
const { answer, files, people } = month
const ofKind = (kind: UisFakeFile['kind']) => files.filter((f) => f.kind === kind)
function single(kind: UisFakeFile['kind']): UisFakeFile {
  const found = files.filter((f) => f.kind === kind && f.dated !== false)
  expect(found, kind).toHaveLength(1)
  return found[0]
}

// 만든 엑셀을 다시 읽어 셈한 값(정답 대조용)
function recount() {
  const rxlog = recordsOf(single('rxlog'), RXLOG_HEADER).recs
  const paid = recordsOf(single('paid'), PAID_HEADER).recs.filter((r) => !['소계', '합계'].includes(sq(r['일자'])) && text(r['차트번호']) !== '')
  const persons = recordsOf(single('dayppl'), PATIENTS_HEADER).recs.filter((r) => text(r['차트번호']) !== '')
  const codeRecs = recordsOf(single('codes'), CODES_HEADER).recs

  const visits = new Map<string, { chart: string; day: string; total: number; rows: number }>()
  for (const r of paid) {
    const chart = text(r['차트번호'])
    const day = text(r['일자'])
    const key = `${chart}|${day}`
    const v = visits.get(key) ?? { chart, day, total: 0, rows: 0 }
    v.total += num(r['총진료비'])
    v.rows += 1
    visits.set(key, v)
  }
  const personOf = new Map(persons.map((p) => [text(p['차트번호']), p]))
  const newCharts = new Set(persons.filter((p) => sq(p['신규환자']) === '신규').map((p) => text(p['차트번호'])))
  const firstDay = new Map<string, string>()
  for (const v of visits.values()) {
    if (!newCharts.has(v.chart)) continue
    const before = firstDay.get(v.chart)
    if (before === undefined || v.day < before) firstDay.set(v.chart, v.day)
  }

  const rxKeys = new Map<string, Rec>()
  const rxRowsOf = new Map<string, Rec[]>()
  for (const r of rxlog) {
    const chart = text(r['차트번호'])
    const day = text(r['내원일'])
    rxKeys.set(`${chart}|${day}|${text(r['사용자코드'])}`, r)
    const list = rxRowsOf.get(`${chart}|${day}`) ?? []
    list.push(r)
    rxRowsOf.set(`${chart}|${day}`, list)
  }
  const doctorOf = (chart: string, day: string) => {
    const names = (rxRowsOf.get(`${chart}|${day}`) ?? []).map((r) => text(r['진료의'])).filter((t) => t !== '').sort()
    return names[0] ?? text(personOf.get(chart)?.['진료실'])
  }

  const days = new Map<string, { day: string; patients: number; newPatients: number; first90: number; total: number }>()
  const doctorDays = new Map<string, number>()
  const ages = new Map<string, { day: string; bands: number[]; newBands: number[] }>()
  for (const v of visits.values()) {
    const d = days.get(v.day) ?? { day: v.day, patients: 0, newPatients: 0, first90: 0, total: 0 }
    const isNew = firstDay.get(v.chart) === v.day
    d.patients += 1
    d.total += v.total
    if (isNew) d.newPatients += 1
    const rows = rxRowsOf.get(`${v.chart}|${v.day}`) ?? []
    if (!isNew && rows.some((r) => sq(r['초/재진']) === '초진')) d.first90 += 1
    days.set(v.day, d)
    const doctorKey = `${v.day}|${doctorOf(v.chart, v.day)}`
    doctorDays.set(doctorKey, (doctorDays.get(doctorKey) ?? 0) + v.total)
    const a = ages.get(v.day) ?? { day: v.day, bands: Array<number>(AGE_BANDS.length + 1).fill(0), newBands: Array<number>(AGE_BANDS.length + 1).fill(0) }
    const band = bandOf(text(personOf.get(v.chart)?.['주민등록번호']), v.day)
    a.bands[band] += 1
    if (isNew) a.newBands[band] += 1
    ages.set(v.day, a)
  }

  const split = new Map<string, { seen: Set<string>; fresh: Set<string> }>()
  for (const key of rxKeys.keys()) {
    const [chart, day, code] = key.split('|')
    const s = split.get(code) ?? { seen: new Set(), fresh: new Set() }
    s.seen.add(chart)
    if (firstDay.get(chart) === day) s.fresh.add(chart)
    split.set(code, s)
  }
  return { rxlog, paid, persons, codeRecs, visits, firstDay, rxKeys, rxRowsOf, days, doctorDays, ages, split }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('make-fake-uisarang', () => {
  it('AC-11117.1 같은 시드는 같은 바이트다(지금 시각과 상관없이) · 다른 시드는 다른 자료다', SLOW, () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2031-05-06T07:08:09Z'))
    const later = makeFakeUisarang({ seed: UIS_FAKE_SEED })
    vi.useRealTimers()
    expect(later.files.map((f) => f.name)).toEqual(files.map((f) => f.name))
    files.forEach((f, i) => expect(Buffer.from(later.files[i].bytes).equals(Buffer.from(f.bytes)), f.name).toBe(true))
    expect(later.answer).toEqual(answer)

    const other = makeFakeUisarang({ seed: UIS_FAKE_SEED + 1 })
    expect(other.answer.days).not.toEqual(answer.days)
    const rxlogOf = (m: typeof month) => m.files.find((f) => f.kind === 'rxlog')!
    expect(Buffer.from(rxlogOf(other).bytes).equals(Buffer.from(rxlogOf(month).bytes))).toBe(false)
  })

  it('AC-11117.1 한 달치 일곱 가지: 처방 기록 · 환자별 수납(날 칸 있는 한 달 + 날 칸 없는 하루치) · 환자 목록(기간) · 처방 목록 · 날 합계 · 처방량 · 매출 합계 하루치', () => {
    expect(UIS_FAKE_MONTH).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(answer.month).toEqual(UIS_FAKE_MONTH)
    const worked = answer.days.map((d) => d.day)
    // 2026-11 월~토 25일(일요일 다섯 날 휴진), 날마다 환자가 있다
    expect(worked).toHaveLength(25)
    for (const day of worked) expect(new Date(`${day}T00:00:00Z`).getUTCDay(), day).not.toBe(0)
    for (const kind of ['rxlog', 'dayppl', 'codes', 'daysum', 'rxqty'] as const) expect(ofKind(kind), kind).toHaveLength(1)
    const paid = ofKind('paid')
    expect(paid.filter((f) => f.dated === true)).toHaveLength(1)
    expect(paid.filter((f) => f.dated === false).map((f) => f.span?.from)).toEqual(worked)
    expect(ofKind('paysum').map((f) => f.span?.from)).toEqual(worked)
    for (const f of [...ofKind('paysum'), ...paid.filter((p) => p.dated === false)]) expect(f.span?.to, f.name).toBe(f.span?.from)
    for (const f of files.filter((x) => !['paysum', 'codes'].includes(x.kind) && x.dated !== false)) expect(f.span, f.name).toEqual(UIS_FAKE_MONTH)
    expect(single('codes').span).toBeNull()
    expect(new Set(files.map((f) => f.name)).size).toBe(files.length)
    expect(answer.files.map((f) => f.name)).toEqual(files.map((f) => f.name))
  })

  it('AC-11117.1 머리 줄은 testBooks 꾸러미 그대로이고 위 30줄 안에 있다 · 위 꼬리에 기간 글', () => {
    const headerOf: Record<UisFakeFile['kind'], (f: UisFakeFile) => Header> = {
      rxlog: () => RXLOG_HEADER,
      paid: (f) => (f.dated ? PAID_HEADER : PAID_UNDATED_HEADER),
      dayppl: () => PATIENTS_HEADER,
      codes: () => CODES_HEADER,
      daysum: () => VISITS_HEADER,
      rxqty: () => RX_HEADER,
      paysum: () => INCOME_HEADER,
    }
    for (const f of files) {
      const { at } = recordsOf(f, headerOf[f.kind](f))
      expect(at, f.name).toBeLessThan(30)
      const tops = topTexts(f, headerOf[f.kind](f)).join(' | ')
      if (f.span === null) expect(tops, f.name).not.toMatch(/\d{4}-\d{2}-\d{2}/)
      else {
        const span = f.span.from === f.span.to ? f.span.from : `${f.span.from} ~ ${f.span.to}`
        expect(tops, f.name).toContain(f.kind === 'rxlog' ? `[기 간] ${span}` : `[조 회 일] ${span}`)
      }
    }
    // 새 종류는 지금(옛 모양) 종류 표에 맞지 않는다 — 옛 모양 결과가 바뀌지 않게
    expect(findHeader(gridOf(single('rxlog')))).toBeNull()
    expect(findHeader(gridOf(single('codes')))).toBeNull()
  })

  it('AC-11117.1 원장 둘 · 환자 약 300명 · 처방 코드 약 40개 · 묶음 이름(도수·충격파·C-arm·주사·물리)이 처방명에 걸린다', () => {
    const { rxlog, persons, codeRecs, visits } = recount()
    expect([...UIS_DOCTORS]).toEqual(['원장 A', '원장 B'])
    expect([...new Set(rxlog.map((r) => text(r['진료의'])))].sort()).toEqual([...UIS_DOCTORS])
    expect(persons.length).toBeGreaterThanOrEqual(280)
    expect(persons.length).toBeLessThanOrEqual(320)
    expect(answer.counts.patients).toBe(persons.length)
    expect(new Set([...visits.values()].map((v) => v.chart)).size).toBe(persons.length)
    expect(answer.counts.visits).toBe(visits.size)
    const allCodes = new Set([...codeRecs.map((r) => text(r['사용자코드'])), ...rxlog.map((r) => text(r['사용자코드']))])
    expect(allCodes.size).toBeGreaterThanOrEqual(35)
    expect(allCodes.size).toBeLessThanOrEqual(45)
    expect(answer.groups.map((g) => g.name)).toEqual(GROUP_NAMES)
    const nameOf = new Map(rxlog.map((r) => [text(r['사용자코드']), text(r['처방명'])]))
    for (const group of answer.groups) {
      expect(group.codes.length, group.name).toBeGreaterThan(0)
      for (const code of group.codes) expect(nameOf.get(code), `${group.name} ${code}`).toContain(group.name)
      // 이름에 묶음 낱말이 든 쓰인 코드는 모두 그 묶음에 있다
      const named = [...nameOf].filter(([, name]) => name.includes(group.name)).map(([code]) => code).sort()
      expect([...group.codes].sort(), group.name).toEqual(named)
    }
  })

  it('AC-11117.1 일부러 넣은 것: 같은 (차트, 날, 코드) 두 줄 · 한 환자 하루 수납 두 줄 · 진찰료만 받은 내원 · 앞 0 차트번호 · 신규·초진·재진·빈칸 · 처방 목록에 없는 코드 · 생년월일 없음', () => {
    const { rxlog, rxKeys, visits, persons, codeRecs, rxRowsOf } = recount()
    expect(rxlog.length - rxKeys.size).toBe(answer.counts.dupRxlog)
    expect(answer.counts.dupRxlog).toBeGreaterThan(0)
    const twoRows = [...visits.values()].filter((v) => v.rows === 2)
    expect(twoRows.length).toBe(answer.counts.twoPayRows)
    expect(twoRows.length).toBeGreaterThan(0)
    expect([...visits.values()].every((v) => v.rows <= 2)).toBe(true)
    const examOnly = [...visits.keys()].filter((key) => !rxRowsOf.has(key))
    expect(examOnly.length).toBe(answer.counts.examOnly)
    expect(examOnly.length).toBeGreaterThan(0)
    // 처방 기록의 (차트, 날)은 모두 수납에도 있다
    for (const key of rxRowsOf.keys()) expect(visits.has(key), key).toBe(true)

    // 앞 0 차트번호는 글자 칸이라 다시 읽어도 앞 0이 남는다(세 파일 모두)
    const zero = (charts: Cell[]) => new Set(charts.filter((c) => typeof c === 'string' && c.startsWith('0')))
    const zeroPeople = zero(persons.map((p) => p['차트번호']))
    expect(zeroPeople.size).toBe(answer.counts.zeroCharts)
    expect(zeroPeople.size).toBeGreaterThan(0)
    expect(zero(rxlog.map((r) => r['차트번호'])).size).toBeGreaterThan(0)
    expect(zero([...visits.values()].map((v) => v.chart)).size).toBe(zeroPeople.size)

    const visitTexts = rxlog.map((r) => text(r['초/재진']))
    expect(new Set(visitTexts)).toEqual(new Set(['초진', '재진', '']))
    const blankVisits = new Set(rxlog.filter((r) => text(r['초/재진']) === '').map((r) => `${text(r['차트번호'])}|${text(r['내원일'])}`))
    expect(blankVisits.size).toBe(answer.counts.blankVisit)
    expect(persons.some((p) => sq(p['신규환자']) === '신규')).toBe(true)
    expect(persons.filter((p) => sq(p['신규환자']) === '신규').length).toBe(answer.counts.newPatients)
    expect(answer.counts.noFirst).toBe(persons.length - answer.counts.newPatients)

    const listed = new Set(codeRecs.map((r) => text(r['사용자코드'])))
    const missing = [...new Set(rxlog.map((r) => text(r['사용자코드'])))].filter((code) => !listed.has(code)).sort()
    expect(missing).toEqual(answer.notInCodes)
    expect(missing.length).toBeGreaterThan(0)

    const noBirth = persons.filter((p) => bandOf(text(p['주민등록번호']), UIS_FAKE_MONTH.to) === AGE_BANDS.length)
    expect(noBirth.length).toBe(answer.counts.noBirth)
    expect(noBirth.length).toBeGreaterThan(0)
  })

  it('AC-11117.1 정답(날마다 인원·신규·90일초진·진료비 · 처방별 신환·재진 · 원장님별 총진료비 · 나이대)이 엑셀을 다시 읽어 센 값과 같다', () => {
    const { days, split, doctorDays, ages, rxKeys } = recount()
    expect(answer.days).toEqual([...days.values()].sort((a, b) => a.day.localeCompare(b.day)))
    expect(answer.days.reduce((s, d) => s + d.newPatients, 0)).toBe(answer.counts.newPatients)
    expect(answer.days.some((d) => d.first90 > 0)).toBe(true)
    const lines = [...split]
      .map(([code, s]) => ({ code, newPatients: s.fresh.size, returning: s.seen.size - s.fresh.size, total: s.seen.size }))
      .sort((a, b) => a.code.localeCompare(b.code))
    expect(answer.rx.map(({ code, newPatients, returning, total }) => ({ code, newPatients, returning, total }))).toEqual(lines)
    expect(answer.counts.rxRows).toBe(rxKeys.size)
    const doctorRows = [...doctorDays]
      .map(([key, amount]) => [...key.split('|'), amount] as [string, string, number])
      .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
    expect(answer.doctorDays).toEqual(doctorRows)
    expect(answer.doctorTotals.map((t) => t.doctor)).toEqual([...UIS_DOCTORS])
    for (const t of answer.doctorTotals) expect(t.total, t.doctor).toBe(doctorRows.filter((r) => r[1] === t.doctor).reduce((s, r) => s + r[2], 0))
    expect(answer.ages).toEqual([...ages.values()].sort((a, b) => a.day.localeCompare(b.day)))
    for (const a of answer.ages) expect(a.bands.reduce((s, n) => s + n, 0), a.day).toBe(days.get(a.day)?.patients)
  })

  it('AC-11117.1 지금 의사랑 파서(옛 모양)로 읽은 날 합계 · 처방량 · 매출 합계가 정답과 같다', () => {
    const daysum = readUisFile(single('daysum').bytes, UIS_FAKE_TODAY)
    expect(daysum.status === 'read' && daysum.read.kind === 'visits' ? daysum.read.days : daysum).toEqual(
      answer.days.map(({ day, patients, newPatients }) => ({ day, patients, newPatients })),
    )
    const rxqty = readUisFile(single('rxqty').bytes, UIS_FAKE_TODAY)
    if (rxqty.status !== 'read' || rxqty.read.kind !== 'rx') throw new Error(JSON.stringify(rxqty))
    const qtyOf = new Map(rxqty.read.payload.rows.map((r) => [r.code, r]))
    expect([...qtyOf.keys()].sort()).toEqual(answer.rx.map((r) => r.code))
    for (const r of answer.rx) expect({ qty: qtyOf.get(r.code)?.qty, amount: qtyOf.get(r.code)?.amount, name: qtyOf.get(r.code)?.name }, r.code).toEqual({ qty: r.qty, amount: r.amount, name: r.name })
    expect(rxqty.read.payload.total).toBe(answer.rx.reduce((s, r) => s + r.amount, 0))
    for (const f of ofKind('paysum')) {
      const day = answer.days.find((d) => d.day === f.span?.from)!
      const read = readUisFile(f.bytes, UIS_FAKE_TODAY)
      if (read.status !== 'read' || read.read.kind !== 'income') throw new Error(`${f.name} ${JSON.stringify(read)}`)
      expect(read.read.row, f.name).toMatchObject({ date: day.day, total: day.total, visits: day.patients, unconfirmed: false, splitUnconfirmed: false })
    }
  })

  it('AC-11117.1 날 칸 없는 하루치 환자별 수납은 날 칸 있는 한 달 파일의 그날 줄과 같다', () => {
    const { paid } = recount()
    for (const f of ofKind('paid').filter((p) => p.dated === false)) {
      const day = f.span!.from
      const recs = recordsOf(f, PAID_UNDATED_HEADER).recs.filter((r) => sq(r['차트번호']) !== '합계' && text(r['차트번호']) !== '')
      const strip = (r: Rec) => PAID_UNDATED_HEADER.map((name) => text(r[name]))
      expect(recs.map(strip), f.name).toEqual(paid.filter((r) => text(r['일자']) === day).map(strip))
    }
  })

  it('AC-11117.1 저장된 fixtures/fake-uisarang는 생성기 결과 그대로다(npm run fixtures:uis를 다시 돌렸나) · 스크립트 한 줄', () => {
    const json = uisFixtureJson()
    expect(Object.keys(json)).toEqual(['answer.json'])
    expect(JSON.parse(json['answer.json'])).toEqual(answer)
    expect(readdirSync(FIXTURE_DIR).sort()).toEqual(Object.keys(json).sort())
    for (const [name, body] of Object.entries(json)) expect(readFileSync(join(FIXTURE_DIR, name), 'utf8'), name).toBe(body)
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    expect(pkg.scripts['fixtures:uis']).toBe('tsx fixtures/make-fake-uisarang.ts')
  })

  it('AC-11117.1 --books 폴더에 가짜 엑셀을 쓴다(손으로 넣어 볼 때)', SLOW, () => {
    const dir = mkdtempSync(join(tmpdir(), 'fake-uis-'))
    try {
      const written = writeUisBooks(dir, 'xlsx')
      expect(written.map((p) => p.slice(dir.length + 1))).toEqual(makeFakeUisarang({ format: 'xlsx' }).files.map((f) => f.name))
      for (const path of written) expect(statSync(path).size, path).toBeGreaterThan(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('AC-11117.2 형식은 biff8 · xlsx · html 셋을 고르고, 셋 다 readGrid로 같은 표가 된다(기본 biff8)', SLOW, () => {
    const norm = (rows: readonly (readonly Cell[])[]) =>
      rows
        .map((row) => {
          const cells = row.map((c) => (c === null || c === undefined || c === '' ? '' : String(c)))
          while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop()
          return cells
        })
        .filter((row) => row.length > 0)
    const sniffed = { biff8: 'xls', xlsx: 'xlsx', html: 'html' } as const
    const ext = { biff8: '.xls', xlsx: '.xlsx', html: '.xls' } as const
    for (const format of ['biff8', 'xlsx', 'html'] as const) {
      const made = format === 'biff8' ? month : makeFakeUisarang({ format })
      expect(made.answer.days, format).toEqual(answer.days)
      made.files.forEach((f, i) => {
        expect(f.name, format).toBe(files[i].name.replace(/\.xls$/, ext[format]))
        expect(sniffFormat(f.bytes), f.name).toBe(sniffed[format])
        expect(norm(gridOf(f)), `${format} ${f.name}`).toEqual(norm(files[i].rows))
      })
    }
    expect(files.every((f) => f.name.endsWith('.xls') && sniffFormat(f.bytes) === 'xls')).toBe(true)
  })

  it('AC-11117.2 이름·주민번호·전화·주소는 지어낸 값뿐이고, people 목록이 파일 속 글자와 같다', () => {
    const { rxlog, paid, persons } = recount()
    const names = new Set([...rxlog, ...paid, ...persons].map((r) => text(r['수진자명'])))
    for (const name of names) expect(name).toMatch(/^가짜환자\d{3}$/)
    expect([...names].sort()).toEqual([...people.names].sort())
    expect(persons.map((p) => text(p['차트번호'])).sort()).toEqual([...people.charts].sort())
    for (const p of persons) {
      expect(text(p['전화번호'])).toMatch(/^055-0000-\d{4}$/)
      expect(text(p['휴대전화'])).toMatch(/^010-0000-\d{4}$/)
      const rrn = text(p['주민등록번호'])
      expect(rrn === '' || rrn === '******-*******' || /^\d{6}-[1-4]000\d{3}$/.test(rrn), rrn).toBe(true)
      const address = text(p['주소'])
      expect(address === '' || UIS_FAKE_ADDRESSES.some((a) => a.address === address), address).toBe(true)
    }
    expect([...people.rrns].sort()).toEqual(persons.map((p) => text(p['주민등록번호'])).filter((r) => /^\d/.test(r)).sort())
    expect([...people.phones].sort()).toEqual(persons.flatMap((p) => [text(p['전화번호']), text(p['휴대전화'])]).sort())
    expect([...people.addresses].sort()).toEqual([...new Set(persons.map((p) => text(p['주소'])).filter((a) => a !== ''))].sort())
    for (const a of UIS_FAKE_ADDRESSES) {
      expect(a.address).toMatch(/가짜|가상/)
      expect(toRegion(a.address), a.address).toBe(a.area)
    }
    expect([...people.areas].sort()).toEqual([...new Set(people.addresses.map((a) => toRegion(a)))].sort())
    // 생년월일은 주민번호 앞 여섯 자리와 같은 날
    expect(people.births).toHaveLength(people.rrns.length)
    for (const birth of people.births) expect(birth).toMatch(/^(19|20)\d{2}-\d{2}-\d{2}$/)
  })

  it('AC-11117.2 저장하는 정답 JSON에는 차트번호·이름·주민번호·전화·생년월일·주소가 없다', () => {
    const saved = uisFixtureJson()['answer.json']
    for (const chart of people.charts) expect(saved.includes(`"${chart}"`), chart).toBe(false)
    for (const value of [...people.names, ...people.rrns, ...people.phones, ...people.births, ...people.addresses]) expect(saved.includes(value), value).toBe(false)
  })

  it('AC-11117.3 저장소에 실제 엑셀 파일을 두지 않는다: fixtures/fake-uisarang · src/lib/parsers/uisarang에 엑셀·CSV 파일이 없다', () => {
    const walk = (dir: string): string[] =>
      existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])) : []
    const books = [...walk(FIXTURE_DIR), ...walk(join(ROOT, 'src', 'lib', 'parsers', 'uisarang'))].filter((p) => /\.(xlsx?|xls|csv)$/i.test(p))
    expect(books).toEqual([])
  })

  it('AC-11117.3 testBooks 새 종류 머리 줄 꾸러미: 역할 후보를 하나씩 갖고 없어야 할 칸이 없다 · 기본 줄이 그 머리 줄로 읽힌다', () => {
    const has = (header: Header, names: string[]) => names.some((n) => header.includes(n))
    expect(has(RXLOG_HEADER, ['차트번호', '차트']) && has(RXLOG_HEADER, ['사용자코드', '처방코드', '코드'])).toBe(true)
    expect(has(RXLOG_HEADER, ['내원일', '진료일', '처방일', '처방일자', '일자'])).toBe(true)
    for (const name of ['처방명', '진료의', '초/재진', '진료실', '수진자명']) expect(RXLOG_HEADER, name).toContain(name)
    expect(has(RXLOG_HEADER, ['외래/입원', '총액'])).toBe(false)
    for (const name of ['일자', '차트번호', '총진료비', '보험구분', '급여총액', '청구액', '본인부담금', '비급여', '진료수납액', '현금수납액', '카드수납액', '현금영수증수납액']) {
      expect(PAID_HEADER, name).toContain(name)
    }
    expect([...PAID_UNDATED_HEADER]).toEqual(PAID_HEADER.filter((n) => n !== '일자'))
    expect(has(CODES_HEADER, ['사용자코드', '코드']) && has(CODES_HEADER, ['청구코드', '보험코드', 'EDI코드']) && has(CODES_HEADER, ['명칭', '처방명칭', '처방명'])).toBe(true)
    expect(has(CODES_HEADER, ['차트번호', '총액', '총투여량'])).toBe(false)
    expect([...PATIENTS_DATED_HEADER]).toEqual(['내원일', ...PATIENTS_HEADER])

    const fake = (rows: Cell[][], header: Header) => recordsOf({ name: 'x', kind: 'rxlog', dated: null, span: null, rows, bytes: bookBytes(rows) }, header).recs
    expect(fake(rxlogRows(), RXLOG_HEADER).length).toBeGreaterThan(0)
    expect(fake(paidRows(), PAID_HEADER).length).toBeGreaterThan(0)
    expect(fake(paidRows({ dated: false }), PAID_UNDATED_HEADER).length).toBeGreaterThan(0)
    expect(fake(codesRows(), CODES_HEADER).length).toBeGreaterThan(0)
    expect(fake(patientRows({ dated: true, lines: [{ chart: '880077', rrn: null, day: '2026-11-03' }] }), PATIENTS_DATED_HEADER)).toEqual([
      expect.objectContaining({ 내원일: '2026-11-03', 차트번호: '880077' }),
    ])
    // 기본 꾸러미에도 같은 (차트, 날, 코드) 두 줄 · 한 환자 하루 두 줄 · 앞 0 차트번호가 있다
    const rx = fake(rxlogRows(), RXLOG_HEADER).map((r) => `${text(r['차트번호'])}|${text(r['내원일'])}|${text(r['사용자코드'])}`)
    expect(new Set(rx).size).toBeLessThan(rx.length)
    const pay = fake(paidRows(), PAID_HEADER).filter((r) => text(r['차트번호']) !== '').map((r) => `${text(r['차트번호'])}|${text(r['일자'])}`)
    expect(new Set(pay).size).toBeLessThan(pay.length)
    expect(rx.some((k) => k.startsWith('0'))).toBe(true)
  })

  it('AC-11117.3 bookSheets: 여러 장 xlsx — 장 이름·차례·칸 그대로, 글자 칸은 글자 서식이라 앞 0이 남는다', () => {
    const bytes = bookSheets([
      ['환자별 소모 통계', [['환자별 소모 통계'], ['기간: 2026-11-01 ~ 2026-11-30'], [], ['차트번호', '처방일자'], ['000881', '2026-11-02']]],
      ['내원', [['차트번호', '총진료비'], ['000881', 30000]]],
      ['합본 정보', [['의사랑 합본'], ['판', '1']]],
    ])
    expect(sniffFormat(bytes)).toBe('xlsx')
    const book = XLSX.read(bytes, { type: 'array', cellNF: true })
    expect(book.SheetNames).toEqual(['환자별 소모 통계', '내원', '합본 정보'])
    const rows = (name: string) => XLSX.utils.sheet_to_json<Cell[]>(book.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true })
    expect(rows('내원')).toEqual([['차트번호', '총진료비'], ['000881', 30000]])
    expect(rows('합본 정보')).toEqual([['의사랑 합본', null], ['판', '1']]) // defval이 장 넓이까지 채운다
    expect(book.Sheets['내원'].A2).toMatchObject({ t: 's', v: '000881', z: '@' })
    expect(book.Sheets['내원'].B2).toMatchObject({ t: 'n', v: 30000 })
    expect(book.Sheets['환자별 소모 통계'].A3).toBeUndefined() // 빈 칸은 칸 없음
    // readGrid는 첫 장만 읽는다(빈 줄은 뺀다)
    expect(gridOf({ name: 'book', bytes }).slice(2)).toEqual([
      ['차트번호', '처방일자'],
      ['000881', '2026-11-02'],
    ])
  })
})
