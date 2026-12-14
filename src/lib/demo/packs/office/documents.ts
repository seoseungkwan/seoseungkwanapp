import * as XLSX from 'xlsx'

// 체험에서 받아 보는 작은 문서를 그 자리에서 만든다: PDF 한 쪽, 엑셀 한 장. 저장소에 파일을 두지 않는다

const ascii = (text: string) => Uint8Array.from(text, (ch) => ch.charCodeAt(0))
/** 한글을 PDF 글자표(UCS-2)의 16진 글로 */
const hex = (text: string) => Array.from(text, (ch) => ch.charCodeAt(0).toString(16).padStart(4, '0')).join('')

/** 제목 한 줄과 본문 몇 줄짜리 A4 한 쪽. 글꼴은 넣지 않고 PDF가 정해 둔 한국어 글꼴 이름을 쓴다(보는 프로그램이 제 글꼴로 그린다) */
export function pdf(title: string, lines: readonly string[]): Uint8Array {
  const text = [`BT /F1 20 Tf 64 760 Td <${hex(title)}> Tj ET`, ...lines.map((line, i) => `BT /F1 12 Tf 64 ${716 - i * 24} Td <${hex(line)}> Tj ET`)].join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 7 0 R >>',
    '<< /Type /Font /Subtype /Type0 /BaseFont /HYGoThic-Medium /Encoding /UniKS-UCS2-H /DescendantFonts [5 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HYGoThic-Medium /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 1 >> /FontDescriptor 6 0 R /DW 1000 /W [1 [333] 2 94 560] >>',
    '<< /Type /FontDescriptor /FontName /HYGoThic-Medium /Flags 4 /FontBBox [-6 -145 1003 880] /ItalicAngle 0 /Ascent 880 /Descent -145 /CapHeight 737 /StemV 58 >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ]
  let out = '%PDF-1.4\n'
  const starts = objects.map((body, i) => {
    const start = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return start
  })
  const table = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((start) => `${String(start).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return ascii(out)
}

/** 첫 줄이 머리인 엑셀 한 장 */
export function sheet(name: string, rows: readonly (readonly (string | number)[])[]): Uint8Array {
  const page = XLSX.utils.aoa_to_sheet(rows.map((row) => [...row]))
  page['!cols'] = (rows[0] ?? []).map((_, i) => ({ wch: Math.min(40, Math.max(...rows.map((row) => String(row[i] ?? '').length * 2), 8)) }))
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, page, name)
  return new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
}
