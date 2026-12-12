import fs from 'node:fs'
import path from 'node:path'
import * as XLSX from 'xlsx'
import { beforeAll, describe, expect, it } from 'vitest'
import type { ErpCell, ErpList, ErpRow, ErpWhy } from '@/types/erp'
import { buildBitList } from './bitList'
import { bitAll, rowsOf, sampleDay, zeroDay } from './erp.test.data'
import { erpListWorkbook } from './excel'
import { allPicked, dayOf } from './uis.test.data'
import { buildUisList } from './uisList'

// [엑셀로 받기] 파일(specs/erp-tab AC-11408.1). 만든 파일을 다시 읽어 본다. 숫자는 모두 지어낸 값

type Read = { sheet: XLSX.WorkSheet; names: string[]; xml: string; parts: string[] }
function read(bytes: Uint8Array): Read {
  const book = XLSX.read(bytes, { type: 'array' })
  const zip = XLSX.CFB.read(bytes, { type: 'array' })
  const found = XLSX.CFB.find(zip, '/xl/worksheets/sheet1.xml')
  return {
    sheet: book.Sheets[book.SheetNames[0]],
    names: book.SheetNames,
    xml: new TextDecoder().decode(Uint8Array.from(found!.content as ArrayLike<number>)),
    parts: zip.FullPaths.filter((name: string) => !name.endsWith('/')),
  }
}
const grid = (sheet: XLSX.WorkSheet) => XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, { header: 1, defval: null, raw: true })

const v = (value: string): ErpCell => ({ value })
const w = (why: ErpWhy): ErpCell => ({ why })
const row = (key: string, name: string, col: string | null, cells: ErpCell[], rowWhy: ErpWhy | null = null): ErpRow => ({
  kind: 'row', key, where: null, section: '묶음', name, col, cells, rowWhy,
})
const LIST: ErpList = {
  source: 'bit',
  days: ['2026-11-01', '2026-11-02', '2026-11-03'].map((date, i) => ({ date, zero: i === 0, warn: i === 2, files: null })),
  lines: [
    { kind: 'journal', text: '업무일지 1' },
    { kind: 'section', text: '외래 수입' },
    row('a', '외래 총매출', null, [v('0'), v('1234567'), v('-33000')]),
    row('b', '미수입금(+)', null, [v('0'), w('unknown'), v('12000')]),
    row('c', '수술', null, [w('unpicked'), w('unpicked'), w('unpicked')], 'unpicked'),
    row('d', '기타3', '재진', [w('missing'), w('unpicked'), w('missing')]),
    { kind: 'section', text: '치료별 매출', sub: '금액(원)' },
    row('e', '=1+1 &<>"', null, [v('1'), v('2'), v('3')]),
  ],
  rowCount: 5,
  directCount: 0,
  whys: ['unpicked', 'unknown', 'missing'],
  warnings: [{ date: '2026-11-03', text: '환불 33,000원이 있어요. 금액을 확인해 주세요.' }],
  notes: ['씨암 · SONO를 같이 받은 진료 1건은 코드 설정대로 둘 다에 넣었어요.'],
}

describe('AC-11408.1 erpListWorkbook', () => {
  let file: { name: string; bytes: Uint8Array }
  let got: Read
  beforeAll(async () => {
    file = await erpListWorkbook(LIST)
    got = read(file.bytes)
  })

  it('AC-11408.1: 파일 이름은 첫날과 끝날, 시트 하나', () => {
    expect(file.name).toBe('ERP마감일지_입력목록_2026-11-01_2026-11-03.xlsx')
    expect(got.names).toEqual(['ERP 마감일지 입력 목록'])
    expect(file.bytes).toBeInstanceOf(Uint8Array)
  })

  it('AC-11408.1: 첫 줄은 항목 · 날짜 · 빈 칸 까닭, 숫자는 숫자 칸, 빈 칸은 비고 끝 열에 까닭을 적는다', () => {
    expect(grid(got.sheet)).toEqual([
      ['항목', '11/1 (일) 진료 0건', '11/2 (월)', '11/3 (화)', '빈 칸 까닭'],
      ['업무일지 1', null, null, null, null],
      ['외래 수입', null, null, null, null],
      ['외래 총매출', 0, 1234567, -33000, null],
      ['미수입금(+)', 0, null, 12000, '비트로 셀 수 없음 (11/2)'],
      ['수술', null, null, null, '코드를 고르지 않음'],
      ['기타3 재진', null, null, null, '코드를 고르지 않음 (11/2), 못 읽음 (11/1 · 11/3)'],
      ['치료별 매출 금액(원)', null, null, null, null],
      ['=1+1 &<>"', 1, 2, 3, null],
    ])
    expect([got.sheet.C4.t, got.sheet.D4.t, got.sheet.A9.t]).toEqual(['n', 'n', 's'])
    expect([got.sheet.C5, got.sheet.B6, got.sheet.A9.f]).toEqual([undefined, undefined, undefined])
  })

  it('AC-11408.1: A열과 첫 줄이 고정이고, 열 너비가 있고, 확인할 것 글은 들어가지 않는다', () => {
    expect(got.xml).toContain('<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>')
    expect(got.xml.match(/<sheetView /g)).toHaveLength(1)
    expect(got.xml).toMatch(/<cols><col min="1" max="1" width="\d/)
    expect(new TextDecoder('latin1').decode(file.bytes.slice(0, 2))).toBe('PK')
    const texts = grid(got.sheet).flat().join('|')
    expect(texts).not.toMatch(/환불|같이 받은/)
  })

  it('AC-11408.1: 파일 안 부품은 SheetJS가 쓰는 것 그대로다(고정 줄을 넣느라 빠지거나 늘지 않음)', () => {
    const plain = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(plain, XLSX.utils.aoa_to_sheet([['항목']]), '시트')
    const before = XLSX.CFB.read(new Uint8Array(XLSX.write(plain, { type: 'array', bookType: 'xlsx' })), { type: 'array' })
    expect(got.parts).toEqual(before.FullPaths.filter((name: string) => !name.endsWith('/')))
  })

  it('AC-11408.1: 비트 131줄과 의사랑 149줄이 같은 모양으로 들어간다', async () => {
    const bit = buildBitList([zeroDay('2026-11-01'), sampleDay('2026-11-02')], bitAll())
    const uis = buildUisList([dayOf({}, '2026-12-07'), dayOf({ rsvPatients: null }, '2026-12-09')], allPicked())
    for (const [list, name] of [[bit, '2026-11-01_2026-11-02'], [uis, '2026-12-07_2026-12-09']] as const) {
      const one = await erpListWorkbook(list)
      const rows = grid(read(one.bytes).sheet)
      expect(one.name).toBe(`ERP마감일지_입력목록_${name}.xlsx`)
      expect(rows).toHaveLength(1 + list.lines.length)
      // 값이 있는 칸은 모두 그 자리에 숫자로 있다
      const at = list.lines.findIndex((l) => l.kind === 'row')
      expect(rows[at + 1].slice(1, 3)).toEqual((list.lines[at] as ErpRow).cells.map((c) => ('value' in c ? Number(c.value) : null)))
      const numbers = rows.slice(1).flat().filter((cell) => typeof cell === 'number')
      expect(numbers).toEqual(rowsOf(list).flatMap((r) => r.cells.flatMap((c) => ('value' in c ? [Number(c.value)] : []))))
    }
    const uisRows = grid(read((await erpListWorkbook(uis)).bytes).sheet)
    expect(uisRows.find((r) => r[0] === '실예약환자수')).toEqual(['실예약환자수', 41, null, '못 읽음 (12/9)'])
    expect(uisRows.find((r) => r[0] === 'MOU 감액')).toEqual(['MOU 감액', null, null, '직접 입력'])
  })

  it('AC-11408.1: 엑셀 묶음(xlsx)은 부를 때만 싣는다', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'src/lib/erp/excel.ts'), 'utf8')
    expect(source).toContain("await import('xlsx')")
    expect(source).not.toMatch(/^import (?!type).*from 'xlsx'/m)
  })
})
