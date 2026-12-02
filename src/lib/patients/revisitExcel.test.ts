import { strFromU8, unzipSync } from 'fflate'
import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { REVISIT_EXAMPLE, REVISIT_GUIDE, buildRevisitExcel } from './revisitExcel'

// 리비짓 '엑셀 업로드(날짜 지정)' 양식 파일(spec revisit-day REQ-8601, design 3절). 이름·전화·차트번호는 모두 지어낸 값이다.
// 만든 바이트를 SheetJS(XLSX.read)로 다시 읽어 값·서식을 보고, fflate(unzipSync)로 풀어 부품 XML을 본다

const HEAD = ['환자명', '전화번호', '주민등록번호', '차트번호', '예약시간', '진료항목', '담당자']
const GUIDE = [
  '1. 이 템플릿에서는 환자명, 전화번호, 주민등록번호가 필수 입력 항목입니다.',
  '2. 전화번호는 숫자만 입력(예: 01012345678)하거나, 대시(-)를 포함한 형식(예: 010-1234-5678)으로 입력할 수 있습니다.',
  '3. 주민등록번호는 앞 6자리와 뒷자리 첫 1자리를 입력해야 하며, 숫자만 입력(예: 9501011) 또는 대시 포함 형식(예: 950101-1) 모두 허용됩니다.',
  '4. 차트번호는 선택 입력 항목이며, 숫자 또는 문자 모두 입력할 수 있습니다.',
  '5. 예약시간은 선택 입력 항목으로, HH:MM 형식(예: 14:30), HHMM 형식(예: 1430)또는 오전,오후로 입력 가능합니다.',
  '6. 진료항목은 선택 입력 항목으로, 현재 저장된 진료항목과 그대로 입력하셔야 업로드 가능합니다. (, 구분)',
  '7. 담당자는 선택 입력 항목으로, 병원 계정에 등록된 담당자의 이름을 입력하세요. 한 명만 가능합니다.',
]
  .map((line) => `${line}\n`)
  .join('')

const ROWS = [
  ['김하늘', '01000001101', '', '1042', '09:40', '주사', '김원장'],
  ['박서준', '010-0000 1102', '', '0076', '', '진료', ''],
]
const OK = ROWS[0]

function readBack(bytes: ArrayBuffer) {
  const book = XLSX.read(bytes, { type: 'array', cellNF: true, cellFormula: true, sheetStubs: true })
  return { book, ws: book.Sheets.Sheet1 }
}

function partsOf(bytes: ArrayBuffer) {
  const files = unzipSync(new Uint8Array(bytes))
  return { names: Object.keys(files).sort(), text: (name: string) => strFromU8(files[name]) }
}

const attrs = (tag: string): Record<string, string> => Object.fromEntries([...tag.matchAll(/([\w:]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]))
const section = (xml: string, tag: string) => xml.match(new RegExp(`<${tag}[ >][\\s\\S]*?</${tag}>`))?.[0] ?? ''
const items = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1])
/** sheet1.xml 칸마다 서식 번호 s */
const styleOf = (sheet: string): Record<string, number> => Object.fromEntries([...sheet.matchAll(/<c r="([A-Z]+\d+)" s="(\d+)"/g)].map((m) => [m[1], Number(m[2])]))

describe('AC-8601.1 리비짓 양식(날짜 지정) 모양: Sheet1 · 머리 줄 · 예시 줄 · 환자 줄 · 안내 글', () => {
  const bytes = buildRevisitExcel(ROWS)
  const { book, ws } = readBack(bytes)

  it('AC-8601.1: 시트는 Sheet1 하나이고 1번째 줄 A~G는 칸 이름 7개', () => {
    expect(book.SheetNames).toEqual(['Sheet1'])
    expect(['A1', 'B1', 'C1', 'D1', 'E1', 'F1', 'G1'].map((ref) => ws[ref].v)).toEqual(HEAD)
    expect(ws.H1).toBeUndefined()
  })

  it('AC-8601.1: 2번째 줄은 양식 예시(홍길동 · 000-0000-0000 · 930710-1 · 0001 · 15:00 시간 칸 · 일반 진료, 건강검진 · 홍길동)', () => {
    expect(REVISIT_EXAMPLE).toEqual(['홍길동', '000-0000-0000', '930710-1', '0001', '15:00', '일반 진료, 건강검진', '홍길동'])
    expect(['A2', 'B2', 'C2', 'D2', 'F2', 'G2'].map((ref) => ws[ref].v)).toEqual(['홍길동', '000-0000-0000', '930710-1', '0001', '일반 진료, 건강검진', '홍길동'])
    expect(ws.E2).toMatchObject({ t: 'n', v: 0.625, z: 'h:mm' })
    expect(ws.H2).toBeUndefined()
  })

  it('AC-8601.1: 3번째 줄부터 환자 줄', () => {
    expect(['A3', 'B3', 'D3', 'F3', 'G3'].map((ref) => ws[ref].v)).toEqual(['김하늘', '01000001101', '1042', '주사', '김원장'])
    expect(['A4', 'B4', 'D4', 'F4'].map((ref) => ws[ref].v)).toEqual(['박서준', '01000001102', '0076', '진료'])
    expect(ws.A5).toBeUndefined()
  })

  it('AC-8601.1: H3은 안내사항, H4는 안내 글 일곱 줄(줄 끝마다 줄바꿈)이고 H4:H13이 합쳐져 있다', () => {
    expect(REVISIT_GUIDE).toBe(GUIDE)
    expect(ws.H3.v).toBe('안내사항')
    expect(ws.H4.v).toBe(GUIDE)
    expect((ws['!merges'] ?? []).map((range) => XLSX.utils.encode_range(range))).toEqual(['H4:H13'])
    expect(ws['!ref']).toBe('A1:H13')
  })

  it('AC-8601.1: 부품은 엑셀 파일 일곱 개(Sheet1 · 서식 · 공유 글)', () => {
    const { names, text } = partsOf(bytes)
    expect(names).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'])
    const types = text('[Content_Types].xml')
    expect(types).toContain('<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>')
    expect(types).toContain('<Default Extension="xml" ContentType="application/xml"/>')
    expect(types).toContain('<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>')
    expect(types).toContain('<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>')
    expect(types).toContain('<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>')
    expect(types).toContain('<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>')
    expect(text('_rels/.rels')).toMatch(/<Relationship Id="rId1" Type="[^"]+\/officeDocument" Target="xl\/workbook.xml"\/>/)
    expect(text('xl/workbook.xml')).toContain('<sheet name="Sheet1" sheetId="1" r:id="rId1"/>')
    const rels = text('xl/_rels/workbook.xml.rels')
    expect(rels).toMatch(/<Relationship Id="rId1" Type="[^"]+\/worksheet" Target="worksheets\/sheet1.xml"\/>/)
    expect(rels).toMatch(/<Relationship Id="rId2" Type="[^"]+\/styles" Target="styles.xml"\/>/)
    expect(rels).toMatch(/<Relationship Id="rId3" Type="[^"]+\/sharedStrings" Target="sharedStrings.xml"\/>/)
  })

  it('AC-8601.1: 환자 줄이 없어도 머리 줄·예시 줄·안내 글은 있다', () => {
    const { ws: empty } = readBack(buildRevisitExcel([]))
    expect(empty.A1.v).toBe('환자명')
    expect(empty.A2.v).toBe('홍길동')
    expect(empty.A3).toBeUndefined()
    expect(empty.H4.v).toBe(GUIDE)
  })
})

describe('AC-8601.2 칸 종류: 글자 칸 @ · 예약시간 시간 칸 · 진료항목·담당자 일반 · 빈 값은 서식만', () => {
  it('AC-8601.2: 환자명·전화번호·주민등록번호·차트번호는 글자 칸 @ — 앞자리 0이 남고 =·+로 시작해도 수식이 아니다', () => {
    const { ws } = readBack(buildRevisitExcel([['=HYPERLINK("x")', '+82 10-0000-1101', '900101-1', '=1+1', '', '=SUM(A1)', '+김원장'], ROWS[1]]))
    for (const ref of ['A3', 'B3', 'C3', 'D3', 'A4', 'B4', 'D4']) {
      expect(ws[ref].t, ref).toBe('s')
      expect(ws[ref].z, ref).toBe('@')
      expect(ws[ref].f, ref).toBeUndefined()
    }
    expect(ws.A3.v).toBe('=HYPERLINK("x")')
    expect(ws.B3.v).toBe('+821000001101')
    expect(ws.D3.v).toBe('=1+1')
    expect(ws.D4.v).toBe('0076')
    for (const ref of ['F3', 'G3']) {
      expect(ws[ref].t, ref).toBe('s')
      expect(ws[ref].z, ref).toBe('General')
      expect(ws[ref].f, ref).toBeUndefined()
    }
    expect(ws.F3.v).toBe('=SUM(A1)')
    expect(ws.G3.v).toBe('+김원장')
  })

  it('AC-8601.2: 예약시간 HH:MM은 하루의 몫 숫자(서식 h:mm), 빈칸은 값 없는 칸', () => {
    const { ws } = readBack(buildRevisitExcel([OK, ROWS[1], ['가', '01000000001', '', '1', '00:00', '', ''], ['나', '01000000002', '', '2', '23:59', '', '']]))
    expect(ws.E3).toMatchObject({ t: 'n', v: 580 / 1440, z: 'h:mm' })
    expect(ws.E5).toMatchObject({ t: 'n', v: 0, z: 'h:mm' })
    expect(ws.E6).toMatchObject({ t: 'n', v: 1439 / 1440, z: 'h:mm' })
    expect(ws.E4.v).toBeUndefined()
    expect(partsOf(buildRevisitExcel(ROWS)).text('xl/worksheets/sheet1.xml')).toContain('<c r="E4" s="3"/>')
  })

  it('AC-8601.2: 값은 앞뒤 빈칸을 빼고 전화번호는 줄표·빈칸을 뺀다', () => {
    const { ws } = readBack(buildRevisitExcel([[' 김하늘 ', ' 010-0000 1101 ', '  ', ' 1042', ' 14:30 ', ' 주사 ', ' 김원장']]))
    expect(['A3', 'B3', 'D3', 'F3', 'G3'].map((ref) => ws[ref].v)).toEqual(['김하늘', '01000001101', '1042', '주사', '김원장'])
    expect(ws.E3.v).toBe(870 / 1440)
    expect(ws.C3.v).toBeUndefined()
  })

  it('AC-8601.2: 빈 값은 값 없이 서식만 있는 칸이고 환자 줄 A~G는 늘 일곱 칸 모두 쓴다', () => {
    const sheet = partsOf(buildRevisitExcel(ROWS)).text('xl/worksheets/sheet1.xml')
    expect(sheet).toContain('<c r="C3" s="2"/>')
    expect(sheet).toContain('<c r="C4" s="2"/>')
    expect(sheet).toContain('<c r="G4" s="4"/>')
    const styles = styleOf(sheet)
    for (const row of [3, 4]) {
      expect(['A', 'B', 'C', 'D', 'E', 'F', 'G'].every((col) => `${col}${row}` in styles), String(row)).toBe(true)
    }
  })

  it('AC-8601.2: XML 글자(& < > " \')는 바꿔 쓰고 다시 읽으면 그대로다', () => {
    const name = '김&<하>"늘\''
    const bytes = buildRevisitExcel([[name, '01000001101', '', '1042', '', '주사 & 진료', '']])
    expect(readBack(bytes).ws.A3.v).toBe(name)
    expect(readBack(bytes).ws.F3.v).toBe('주사 & 진료')
    expect(partsOf(bytes).text('xl/sharedStrings.xml')).toContain('<t xml:space="preserve">김&amp;&lt;하&gt;&quot;늘&apos;</t>')
  })

  it('AC-8601.2: XML에 못 쓰는 제어 글자는 빼고 줄바꿈은 둔다', () => {
    const bytes = buildRevisitExcel([['가\u0001나\u001F다\u000B라\u000C마\u0000\u0008\u000E', '01000001101', '', '1042', '', '주사\n진료', '']])
    const { ws } = readBack(bytes)
    expect(ws.A3.v).toBe('가나다라마')
    expect(ws.F3.v).toBe('주사\n진료')
    expect(partsOf(bytes).text('xl/sharedStrings.xml')).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/)
  })

  it('AC-8601.2: 같은 글은 공유 글에 한 번만 둔다', () => {
    const sst = partsOf(buildRevisitExcel([OK, ['박서준', '01000001102', '', '0076', '', '주사', '김원장']])).text('xl/sharedStrings.xml')
    const texts = items(sst, 'si').map((si) => si.replace(/<t xml:space="preserve">([\s\S]*)<\/t>/, '$1'))
    expect(new Set(texts).size).toBe(texts.length)
    expect(texts.filter((t) => t === '주사')).toHaveLength(1)
    expect(texts.filter((t) => t === '김원장')).toHaveLength(1)
    // 홍길동은 예시 줄 A2·G2 두 칸이지만 한 번
    expect(texts.filter((t) => t === '홍길동')).toHaveLength(1)
    expect(attrs(sst.match(/<sst [^>]*>/)?.[0] ?? '').uniqueCount).toBe(String(texts.length))
    expect(items(sst, 'si').every((si) => si.startsWith('<t xml:space="preserve">'))).toBe(true)
  })
})

describe('AC-8601.3 서식: 맑은 고딕 12 · 살구색 머리 줄 · 회색 테두리 · 칸 너비 · 줄 높이 · 눈금선 숨김', () => {
  const bytes = buildRevisitExcel(ROWS)
  const { text } = partsOf(bytes)
  const styles = text('xl/styles.xml')
  const sheet = text('xl/worksheets/sheet1.xml')

  it('AC-8601.3: 글꼴 둘 — 맑은 고딕(Malgun Gothic) 12 검정, 1번은 굵게', () => {
    expect(styles).toContain('<fonts count="2">')
    const fonts = items(section(styles, 'fonts'), 'font')
    expect(fonts).toHaveLength(2)
    for (const font of fonts) {
      for (const part of ['<sz val="12"/>', '<color rgb="FF000000"/>', '<name val="Malgun Gothic"/>', '<family val="3"/>', '<charset val="129"/>']) expect(font).toContain(part)
    }
    expect(fonts[0]).not.toContain('<b/>')
    expect(fonts[1]).toContain('<b/>')
  })

  it('AC-8601.3: 바탕 넷 — 없음 · gray125 · 살구 F7CAAC · 흰색', () => {
    expect(styles).toContain('<fills count="4">')
    const fills = items(section(styles, 'fills'), 'fill')
    expect(fills).toHaveLength(4)
    expect(fills[0]).toContain('patternType="none"')
    expect(fills[1]).toContain('patternType="gray125"')
    expect(fills[2]).toContain('patternType="solid"')
    expect(fills[2]).toContain('<fgColor rgb="FFF7CAAC"/>')
    expect(fills[3]).toContain('patternType="solid"')
    expect(fills[3]).toContain('<fgColor rgb="FFFFFFFF"/>')
  })

  it('AC-8601.3: 테두리 셋 — 없음 · 위만 가는 회색 · 네 쪽 가는 회색(AAAAAA)', () => {
    expect(styles).toContain('<borders count="3">')
    const borders = items(section(styles, 'borders'), 'border')
    const sides = (border: string) => ['left', 'right', 'top', 'bottom'].filter((side) => border.includes(`<${side} style="thin"><color rgb="FFAAAAAA"/></${side}>`))
    expect(borders.map(sides)).toEqual([[], ['top'], ['left', 'right', 'top', 'bottom']])
  })

  it('AC-8601.3: cellStyleXfs 하나 · cellStyles Normal 하나', () => {
    expect(styles).toContain('<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>')
    expect(styles).toContain('<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>')
  })

  it('AC-8601.3: cellXfs 일곱(설계 3-2 표 차례: 서식 번호 · 글꼴 · 바탕 · 테두리 · 맞춤)', () => {
    expect(styles).toContain('<cellXfs count="7">')
    const xfs = [...section(styles, 'cellXfs').matchAll(/<xf ([^>]*?)(?:\/>|>([\s\S]*?)<\/xf>)/g)].map((m) => {
      const a = attrs(m[1])
      const align = attrs(m[2]?.match(/<alignment ([^>]*?)\/>/)?.[1] ?? '')
      return [Number(a.numFmtId), Number(a.fontId), Number(a.fillId), Number(a.borderId), a.xfId, align.horizontal ?? '', align.vertical ?? '', align.wrapText ?? '']
    })
    expect(xfs).toEqual([
      [0, 0, 0, 0, '0', '', 'center', ''],
      [49, 1, 2, 1, '0', 'center', 'center', ''],
      [49, 0, 3, 2, '0', 'center', 'center', ''],
      [20, 0, 0, 2, '0', 'center', 'center', ''],
      [0, 0, 0, 2, '0', 'center', 'center', ''],
      [49, 1, 2, 2, '0', 'center', 'center', ''],
      [49, 0, 2, 2, '0', 'left', 'center', '1'],
    ])
  })

  it('AC-8601.3: 칸마다 서식 번호 — 머리 줄 1 · A~D 2 · E 3 · F~G 4 · H3 5 · H4~H13 6', () => {
    const s = styleOf(sheet)
    for (const col of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) expect(s[`${col}1`], `${col}1`).toBe(1)
    for (const row of [2, 3, 4]) {
      for (const col of ['A', 'B', 'C', 'D']) expect(s[`${col}${row}`], `${col}${row}`).toBe(2)
      expect(s[`E${row}`], `E${row}`).toBe(3)
      for (const col of ['F', 'G']) expect(s[`${col}${row}`], `${col}${row}`).toBe(4)
    }
    expect(s.H3).toBe(5)
    for (let row = 4; row <= 13; row += 1) expect(s[`H${row}`], `H${row}`).toBe(6)
    expect(s.H1).toBeUndefined()
    expect(s.H2).toBeUndefined()
    expect(s.H14).toBeUndefined()
    // 5~13번째 줄 H는 값 없는 합친 칸
    expect(sheet).toContain('<c r="H5" s="6"/>')
    expect(sheet).toContain('<c r="H13" s="6"/>')
  })

  it('AC-8601.3: 눈금선 숨김 · 기본 줄 높이 15 · 칸 너비 여덟(A 14.16 … H 87.77)', () => {
    expect(sheet).toContain('<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>')
    expect(sheet).toContain('<sheetFormatPr defaultRowHeight="15"/>')
    const cols = [...sheet.matchAll(/<col ([^>]*?)\/>/g)].map((m) => attrs(m[1]))
    expect(cols.map((col) => [col.min, col.max, Number(col.width), col.customWidth])).toEqual([
      ['1', '1', 14.15625, '1'],
      ['2', '2', 14.60546875, '1'],
      ['3', '3', 14.71875, '1'],
      ['4', '4', 8.5390625, '1'],
      ['5', '5', 8.5390625, '1'],
      ['6', '6', 13.484375, '1'],
      ['7', '7', 8.5390625, '1'],
      ['8', '8', 87.765625, '1'],
    ])
  })

  it('AC-8601.3: 줄 1~13 모두 높이 16.5(customHeight) · H4:H13 합침 · 여백', () => {
    const rows = [...sheet.matchAll(/<row ([^>]*?)>/g)].map((m) => attrs(m[1]))
    expect(rows.map((row) => row.r)).toEqual(Array.from({ length: 13 }, (_, i) => String(i + 1)))
    expect(rows.every((row) => row.ht === '16.5' && row.customHeight === '1')).toBe(true)
    expect(sheet).toContain('<mergeCells count="1"><mergeCell ref="H4:H13"/></mergeCells>')
    expect(sheet).toContain('<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0" footer="0"/>')
  })

  it('AC-8601.3: 환자가 많으면 줄은 2 + N까지, 모두 높이 16.5', () => {
    const many = Array.from({ length: 20 }, (_, i) => [`환자${i + 1}`, `0100000${String(i).padStart(4, '0')}`, '', String(1000 + i), '', '진료', ''])
    const bytes20 = buildRevisitExcel(many)
    const sheet20 = partsOf(bytes20).text('xl/worksheets/sheet1.xml')
    const rows = [...sheet20.matchAll(/<row ([^>]*?)>/g)].map((m) => attrs(m[1]))
    expect(rows).toHaveLength(22)
    expect(rows.every((row) => row.ht === '16.5' && row.customHeight === '1')).toBe(true)
    const s = styleOf(sheet20)
    expect(s.A22).toBe(2)
    expect(s.E22).toBe(3)
    expect(s.G22).toBe(4)
    expect(s.H14).toBeUndefined()
    const { ws } = readBack(bytes20)
    expect(ws.A22.v).toBe('환자20')
    expect(ws['!ref']).toBe('A1:H22')
  })

  it('AC-8601.3: SheetJS가 바탕·글꼴을 읽어도 머리 줄은 살구색', () => {
    const book = XLSX.read(bytes, { type: 'array', cellStyles: true })
    const fill = (ref: string) => (book.Sheets.Sheet1[ref] as { s?: { fgColor?: { rgb?: string } } }).s?.fgColor?.rgb
    expect(fill('A1')).toBe('F7CAAC')
    expect(fill('H3')).toBe('F7CAAC')
  })
})

describe('AC-8601.4 틀린 줄이면 파일을 만들지 않는다', () => {
  it('AC-8601.4: 7칸이 아닌 줄 · 글이 아닌 칸 · 줄이 아닌 것이면 던진다', () => {
    expect(() => buildRevisitExcel([OK.slice(0, 6)])).toThrow(RangeError)
    expect(() => buildRevisitExcel([[...OK, '']])).toThrow(RangeError)
    expect(() => buildRevisitExcel([[1, 2, 3, 4, 5, 6, 7] as unknown as string[]])).toThrow(RangeError)
    expect(() => buildRevisitExcel([[...OK.slice(0, 6), null] as unknown as string[]])).toThrow(RangeError)
    expect(() => buildRevisitExcel([OK, null as unknown as string[]])).toThrow(RangeError)
  })

  it('AC-8601.4: 예약시간이 HH:MM도 빈칸도 아니면 던진다(앞 줄이 맞아도)', () => {
    for (const time of ['9:40', '24:00', '14:60', '오후 2시', '1430', '14:30:00']) {
      expect(() => buildRevisitExcel([OK, ['가', '01000000001', '', '1', time, '진료', '']]), time).toThrow(RangeError)
    }
  })
})
