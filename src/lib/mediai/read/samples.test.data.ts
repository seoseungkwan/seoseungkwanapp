import { strToU8, zipSync, deflateSync, type Zippable } from 'fflate'
import * as XLSX from 'xlsx'

// 파일 읽기 시험(read · hwp · pdf.test.ts)이 쓰는 지어낸 파일. 모두 코드로 만들고 실제 문서는 저장소에 넣지 않는다.
// 병원 · 사람 · 금액은 지어낸 값이다

export const join = (parts: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
export const u16 = (...values: number[]) => Uint8Array.from(values.flatMap((v) => [v & 255, (v >>> 8) & 255]))
export const u32 = (...values: number[]) => Uint8Array.from(values.flatMap((v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]))
const wide = (text: string) => u16(...Array.from({ length: text.length }, (_, i) => text.charCodeAt(i)))
const worded = (text: string) => join([u16(text.length), wide(text)])
const zeros = (n: number) => new Uint8Array(n)

// ── zip ──────────────────────────────────────────────
export const zip = (files: Record<string, string | Uint8Array>): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, v]) => [name, typeof v === 'string' ? strToU8(v) : v])) as Zippable, { level: 1 })

/** zip 중앙 목록의 첫 항목에 적힌 '풀린 크기'만 바꾼다(거짓 크기) */
export function lieSize(bytes: Uint8Array, name: string, size: number): Uint8Array {
  const out = bytes.slice()
  const key = strToU8(name)
  for (let i = out.length - 46; i >= 0; i--) {
    if (out[i] !== 0x50 || out[i + 1] !== 0x4b || out[i + 2] !== 1 || out[i + 3] !== 2) continue
    if (!key.every((b, k) => out[i + 46 + k] === b)) continue
    out.set(u32(size), i + 24)
    return out
  }
  throw new Error('항목이 없다')
}

// ── docx ─────────────────────────────────────────────
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
export const run = (text: string, props = '') => `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`
export const wp = (inner: string, props = '') => `<w:p w:rsidR="00A1">${props && `<w:pPr>${props}</w:pPr>`}${inner}</w:p>`
export const wtc = (inner: string, props = '') => `<w:tc>${props && `<w:tcPr>${props}</w:tcPr>`}${inner}</w:tc>`
export const wtable = (rows: readonly (readonly string[])[]) =>
  `<w:tbl><w:tblPr/><w:tblGrid/>${rows.map((r) => `<w:tr>${r.join('')}</w:tr>`).join('')}</w:tbl>`
export const wcells = (rows: readonly (readonly string[])[]) => wtable(rows.map((r) => r.map((t) => wtc(wp(run(t))))))
const STYLES = `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>
<w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="a3"><w:name w:val="Title"/></w:style>
<w:style w:type="paragraph" w:styleId="my"><w:name w:val="우리 큰제목"/><w:basedOn w:val="1"/></w:style>
<w:style w:type="paragraph" w:styleId="10"><w:name w:val="toc 1"/></w:style>
</w:styles>`
const NUMBERING = `<w:numbering ${W}>
<w:abstractNum w:abstractNumId="4"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="ganada"/><w:lvlText w:val="%2)"/></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="5"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="\uf0b7"/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="4"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="5"/></w:num>
<w:num w:numId="3"><w:abstractNumId w:val="4"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num></w:numbering>`
export const docxFiles = (body: string, extra: Record<string, string | Uint8Array> = {}) => ({
  '[Content_Types].xml': '<Types/>',
  '_rels/.rels':
    '<Relationships><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`,
  'word/styles.xml': STYLES,
  'word/numbering.xml': NUMBERING,
  ...extra,
})
export const docx = (body: string, extra?: Record<string, string | Uint8Array>) => zip(docxFiles(body, extra))
export const wpart = (name: 'hdr' | 'ftr' | 'footnotes', inner: string) => `<w:${name} ${W}>${inner}</w:${name}>`

// ── hwpx ─────────────────────────────────────────────
const HP = 'xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph"'
export const hp = (inner: string, shape = 0, style = 0) =>
  `<hp:p id="0" paraPrIDRef="${shape}" styleIDRef="${style}" pageBreak="0"><hp:run charPrIDRef="0">${inner}</hp:run><hp:linesegarray><hp:lineseg textpos="0"/></hp:linesegarray></hp:p>`
export const ht = (text: string) => `<hp:t>${text}</hp:t>`
export type BoxCell = { at: [row: number, col: number]; span?: [rows: number, cols: number]; inner: string; head?: boolean; fill?: number }
export const htable = (cells: readonly BoxCell[], caption = '') => {
  const rows = [...new Set(cells.map((c) => c.at[0]))]
  const tc = ({ at, span = [1, 1], inner, head, fill = 1 }: BoxCell) =>
    `<hp:tc name="" header="${head ? 1 : 0}" borderFillIDRef="${fill}"><hp:subList id="" vertAlign="CENTER">${inner}</hp:subList><hp:cellAddr colAddr="${at[1]}" rowAddr="${at[0]}"/><hp:cellSpan colSpan="${span[1]}" rowSpan="${span[0]}"/><hp:cellSz width="1" height="1"/></hp:tc>`
  return `<hp:tbl id="1" rowCnt="${rows.length}" colCnt="3"><hp:sz width="1"/>${caption && `<hp:caption side="TOP"><hp:subList>${caption}</hp:subList></hp:caption>`}${rows
    .map((r) => `<hp:tr>${cells.filter((c) => c.at[0] === r).map(tc).join('')}</hp:tr>`)
    .join('')}</hp:tbl>`
}
const HEADER = `<hh:head xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head"><hh:refList>
<hh:borderFills><hh:borderFill id="1"/><hh:borderFill id="2"><hc:fillBrush><hc:winBrush faceColor="#${'D'.repeat(6)}"/></hc:fillBrush></hh:borderFill></hh:borderFills>
<hh:numberings><hh:numbering id="1" start="0"><hh:paraHead start="1" level="1" numFormat="DIGIT">^1.</hh:paraHead><hh:paraHead start="1" level="2" numFormat="HANGUL_SYLLABLE">^2.</hh:paraHead></hh:numbering></hh:numberings>
<hh:bullets><hh:bullet id="1" char="■"/></hh:bullets>
<hh:paraProperties>
<hh:paraPr id="0"><hh:heading type="NONE" idRef="0" level="0"/></hh:paraPr>
<hh:paraPr id="1"><hh:heading type="OUTLINE" idRef="0" level="0"/></hh:paraPr>
<hh:paraPr id="2"><hh:heading type="NUMBER" idRef="1" level="0"/></hh:paraPr>
<hh:paraPr id="3"><hh:heading type="NUMBER" idRef="1" level="1"/></hh:paraPr>
<hh:paraPr id="4"><hh:heading type="BULLET" idRef="1" level="0"/></hh:paraPr>
</hh:paraProperties>
<hh:styles><hh:style id="0" type="PARA" name="바탕글" engName="Normal"/><hh:style id="1" type="PARA" name="개요 1" engName="Outline 1"/><hh:style id="2" type="PARA" name="큰 제목" engName=""/></hh:styles>
</hh:refList></hh:head>`
export const hwpxFiles = (sections: readonly string[], extra: Record<string, string | Uint8Array> = {}) => ({
  mimetype: 'application/hwp+zip',
  ...Object.fromEntries(
    // 구역은 일부러 거꾸로 넣는다(번호 차례로 읽는지)
    sections.map((inner, i) => [`Contents/section${i}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><hs:sec ${HP}>${inner}</hs:sec>`]).reverse(),
  ),
  'Contents/header.xml': HEADER,
  'META-INF/manifest.xml': '<odf:manifest/>',
  ...extra,
})
export const hwpx = (sections: readonly string[], extra?: Record<string, string | Uint8Array>) => zip(hwpxFiles(sections, extra))

// ── hwp 5.x ──────────────────────────────────────────
/** 단계(level)를 받아 레코드들을 만든다 */
export type Node = (level: number) => Uint8Array[]
export function rec(tag: number, level: number, data: Uint8Array): Uint8Array {
  const long = data.length >= 0xfff
  return join([u32(((tag | (level << 10)) >>> 0) + (long ? 0xfff : data.length) * 0x100000), ...(long ? [u32(data.length)] : []), data])
}
export type Control = { code: number; id?: string; data?: Uint8Array; kids?: readonly Node[] }
const ctrlId = (id: string) => Uint8Array.from([3, 2, 1, 0].map((i) => id.charCodeAt(i)))
const NARROW = new Set([0, 10, 13, 24, 30, 31])
/** 문단 하나. 글 사이에 제어 글자를 섞는다. 넓은 제어 글자 속은 'X'로 채워 폭을 틀리면 드러나게 한다 */
export function para(parts: readonly (string | Control)[], { shape = 0, style = 0 } = {}): Node {
  return (level) => {
    const controls = parts.filter((p): p is Control => typeof p !== 'string')
    const text = join([
      ...parts.map((p) => {
        if (typeof p === 'string') return wide(p)
        if (NARROW.has(p.code)) return u16(p.code)
        return join([u16(p.code), p.id ? ctrlId(p.id) : wide('XX'), wide('XXXX'), u16(p.code)])
      }),
      u16(13),
    ])
    return [
      rec(66, level, join([u32(text.length / 2, 0), u16(shape), Uint8Array.from([style, 0]), u16(1, 0, 1), u32(0), u16(0)])),
      rec(67, level + 1, text),
      rec(68, level + 1, zeros(8)),
      rec(69, level + 1, zeros(36)),
      ...controls
        .filter((c) => c.id !== undefined)
        .flatMap((c) => [rec(71, level + 1, join([ctrlId(c.id!), c.data ?? zeros(20)])), ...(c.kids ?? []).flatMap((k) => k(level + 2))]),
    ]
  }
}
/** 문단 목록 머리 + 문단들(글상자 · 각주 · 머리말 · 칸). 문단은 머리와 같은 단계다 */
export const list = (paras: readonly Node[], tail: Uint8Array = zeros(25)): Node => (level) => [
  rec(72, level, join([u16(paras.length, 0), u32(0x20), tail])),
  ...paras.flatMap((p) => p(level)),
]
export type Cell = { at: [row: number, col: number]; span?: [rows: number, cols: number]; paras: readonly Node[]; head?: boolean; fill?: number }
export const table = (cells: readonly Cell[], caption: readonly Node[] = []): Control => ({
  code: 11,
  id: 'tbl ',
  data: zeros(40),
  kids: [
    ...(caption.length > 0 ? [list(caption)] : []),
    (level) => [rec(77, level, join([u32(4), u16(Math.max(...cells.map((c) => c.at[0])) + 1, Math.max(...cells.map((c) => c.at[1])) + 1), zeros(14)]))],
    ...cells.map(
      ({ at: [row, col], span: [rows, cols] = [1, 1], paras, head = false, fill = 1 }): Node =>
        (level) => [
          rec(72, level, join([u16(paras.length, 0), u32(0x20 | (head ? 1 << 18 : 0)), u16(col, row, cols, rows), u32(100, 100), u16(0, 0, 0, 0, fill), zeros(13)])),
          ...paras.flatMap((p) => p(level)),
        ],
    ),
  ],
})
/** 줄마다 칸 글 하나씩인 표 */
export const plainTable = (rows: readonly (readonly string[])[]): Control =>
  table(rows.flatMap((r, row) => r.map((text, col): Cell => ({ at: [row, col], paras: [para([text])] }))))
/** 글상자: 그리기 개체 속 목록은 모양 레코드(76) 아래 한 단계 더 깊다 */
export const textBox = (paras: readonly Node[]): Control => ({
  code: 11,
  id: 'gso ',
  kids: [(level) => [rec(76, level, zeros(252)), ...list(paras)(level + 1), rec(79, level + 1, zeros(33))]],
})
/** 구역 첫 문단에 늘 있는 구역 · 단 정의 */
export const sectionStart = (kids: readonly Node[] = [], outline = 1): Control[] => [
  { code: 2, id: 'secd', data: join([zeros(14), u16(outline), zeros(20)]), kids: [(level) => [rec(73, level, zeros(40)), rec(74, level, zeros(28))], ...kids] },
  { code: 2, id: 'cold', data: zeros(12) },
]

const NUMBER_STEPS: [format: number, text: string][] = [
  [0, '^1.'],
  [8, '^2.'],
  [0, '^3)'],
  [8, '^4)'],
  [0, '(^5)'],
  [8, '(^6)'],
  [1, '^7'],
]
const paraShape = (kind: 0 | 1 | 2 | 3, level = 0, id = 0) => rec(25, 1, join([u32((kind << 23) | (level << 25)), zeros(26), u16(id, 0), zeros(20)]))
const style = (name: string, shape = 0) => rec(26, 1, join([worded(name), worded(''), Uint8Array.from([0, 0]), u16(1042, shape, 0)]))
/** 문단 모양: 0 보통 · 1 개요 1단계 · 2 번호 1단계 · 3 번호 2단계 · 4 글머리표 · 5 개요 2단계 / 스타일: 0 바탕글 · 1 개요 1 · 2 차례 1 · 3 큰 제목 */
export const docInfo = (sections: number) =>
  join([
    rec(16, 0, join([u16(sections, 1, 1, 1, 1, 1, 1), u32(0, 0, 0)])),
    rec(17, 0, zeros(72)),
    rec(20, 1, join([u16(0), zeros(30), u32(0)])),
    rec(20, 1, join([u16(0), zeros(30), u32(1, 0xdddddd, 0, 0xffffffff)])),
    rec(23, 1, join([...NUMBER_STEPS.flatMap(([format, text]) => [u32(0xc | (format << 5)), u16(0, 50), u32(0xffffffff), worded(text)]), u16(0), u32(1, 1, 1, 1, 1, 1, 1)])),
    rec(24, 1, join([u32(8), u16(0, 50), u32(0xffffffff), u16(0x25a0), zeros(10)])),
    paraShape(0),
    paraShape(1, 0),
    paraShape(2, 0, 1),
    paraShape(2, 1, 1),
    paraShape(3, 0, 1),
    paraShape(1, 1),
    style('바탕글'),
    style('개요 1', 1),
    style('차례 1'),
    style('큰 제목'),
  ])
export type HwpOptions = { flags?: number; info?: Uint8Array; names?: readonly string[]; tail?: Uint8Array }
export const sectionBytes = (paras: readonly Node[]) => join(paras.flatMap((p) => p(0)))
/** flags: 1 압축 · 2 암호 · 4 배포용 */
export function hwp(sections: readonly (readonly Node[])[], { flags = 1, info = docInfo(sections.length), tail = zeros(0) }: HwpOptions = {}): Uint8Array {
  const cfb = XLSX.CFB.utils.cfb_new()
  const pack = (bytes: Uint8Array) => (flags & 1 ? deflateSync(bytes) : bytes)
  const add = (name: string, bytes: Uint8Array) => XLSX.CFB.utils.cfb_add(cfb, name, bytes)
  const signature = new Uint8Array(32)
  signature.set(strToU8('HWP Document File'))
  add('/FileHeader', join([signature, Uint8Array.from([0, 0, 1, 5]), u32(flags), zeros(216)]))
  add('/DocInfo', pack(info))
  sections.forEach((paras, i) => add(`/BodyText/Section${i}`, join([pack(sectionBytes(paras)), tail])))
  return Uint8Array.from(XLSX.CFB.write(cfb, { type: 'array' }) as ArrayLike<number>)
}
/** 이름과 내용만 있는 묶음 파일(옛 오피스 · 암호 걸린 오피스) */
export function cfbOf(files: Record<string, Uint8Array>): Uint8Array {
  const cfb = XLSX.CFB.utils.cfb_new()
  for (const [name, bytes] of Object.entries(files)) XLSX.CFB.utils.cfb_add(cfb, name, bytes)
  return Uint8Array.from(XLSX.CFB.write(cfb, { type: 'array' }) as ArrayLike<number>)
}

// ── xlsx ─────────────────────────────────────────────
export type Sheet = { name: string; rows: readonly (readonly (string | number | null)[])[]; merges?: readonly string[]; hidden?: boolean }
export function workbook(sheets: readonly Sheet[], bookType: 'xlsx' | 'xls' = 'xlsx'): Uint8Array {
  const book = XLSX.utils.book_new()
  for (const { name, rows, merges = [] } of sheets) {
    const sheet = XLSX.utils.aoa_to_sheet(rows as unknown[][])
    sheet['!merges'] = merges.map((m) => XLSX.utils.decode_range(m))
    XLSX.utils.book_append_sheet(book, sheet, name)
  }
  book.Workbook = { Sheets: sheets.map(({ name, hidden }) => ({ name, Hidden: hidden ? 1 : 0 })) }
  return new Uint8Array(XLSX.write(book, { type: 'array', bookType }) as ArrayBuffer)
}

// ── pdf ──────────────────────────────────────────────
export type Line = { text: string; y: number; x?: number; size?: number; /** 글자표가 파일 밖에 있는 글꼴 */ outer?: boolean; /** 글자를 알 수 없는 자리로 옮기는 글꼴 */ junk?: boolean }
const hex = (text: string) => Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, '0')).join('')
const toUnicode = (to: string) =>
  `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0020> <FFFE> <${to}> endbfrange endcmap end end`
/**
 * 한글이 든 PDF. 보통 글꼴(F1)은 두 바이트 코드 = 유니코드이고 글자표가 파일 안에 있다.
 * outer 글꼴(F2)은 글자표 이름(UniKS-UCS2-H)만 적혀 있어 글자표 없이는 글자를 알 수 없다
 */
export function pdf(pages: readonly (readonly Line[])[], { trailer = '' } = {}): Uint8Array {
  const stream = (text: string) => `<< /Length ${text.length} >>\nstream\n${text}\nendstream`
  const font = (encoding: string, cid: number, ordering: string, map: string) => [
    `<< /Type /Font /Subtype /Type0 /BaseFont /Batang /Encoding /${encoding} /DescendantFonts [${cid} 0 R]${map} >>`,
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Batang /CIDSystemInfo << /Registry (Adobe) /Ordering (${ordering}) /Supplement 0 >> /DW 1000 /FontDescriptor 9 0 R >>`,
  ]
  const objs: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${13 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    ...font('Identity-H', 4, 'Identity', ' /ToUnicode 5 0 R'),
    stream(toUnicode('0020')),
    ...font('UniKS-UCS2-H', 7, 'Korea1', ''),
    stream(toUnicode('E020')),
    '<< /Type /FontDescriptor /FontName /Batang /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 >>',
    ...font('Identity-H', 11, 'Identity', ' /ToUnicode 8 0 R'),
    '<< >>',
  ]
  pages.forEach((lines, i) => {
    const content = lines
      .map(({ text, y, x = 60, size = 10, outer, junk }) => `BT /${outer ? 'F2' : junk ? 'F3' : 'F1'} ${size} Tf ${x} ${y} Td <${hex(text)}> Tj ET`)
      .join('\n')
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R /F2 6 0 R /F3 10 0 R >> >> /Contents ${14 + i * 2} 0 R >>`,
      stream(content),
    )
  })
  let out = '%PDF-1.5\n'
  const offsets = objs.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R ${trailer} >>\nstartxref\n${xref}\n%%EOF\n`
  return strToU8(out, true)
}
/** 암호를 물어야 열리는 PDF의 꼬리(열쇠가 맞지 않는 값) */
export const PDF_LOCK = `/ID [<${'ab'.repeat(16)}> <${'ab'.repeat(16)}>] /Encrypt << /Filter /Standard /V 1 /R 2 /O <${'11'.repeat(32)}> /U <${'22'.repeat(32)}> /P -4 >>`
