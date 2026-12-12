import { strToU8, zipSync } from 'fflate'
import type { CellObject, WorkBook, WorkSheet } from 'xlsx'
import { tableBlocks, type GridCell } from './table'
import { ReadError, withEdges, type Block } from './types'
import type { Zip } from './xml'

// 엑셀(xlsx · 옛 xls) 읽기(specs/mediai design 4절). 시트 이름이 제목, 첫 채운 줄이 머리 줄이다. 숨긴 시트는 읽지 않는다

type Xlsx = typeof import('xlsx')

/** xlsx는 크기와 검사 값을 본 속 파일만 다시 묶어 넘긴다(그림은 뺀다). SheetJS가 거짓 크기를 믿고 풀지 않게 */
export function repack(zip: Zip): Uint8Array {
  const files: Record<string, Uint8Array> = {}
  for (const name of zip.names) {
    if (/\.(xml|rels|bin)$/i.test(name)) files[name] = zip.bytes(name) ?? strToU8('')
  }
  return zipSync(files, { level: 0 })
}

function sheetBlocks(XLSX: Xlsx, sheet: WorkSheet): Block[] {
  const spans = new Map((sheet['!merges'] ?? []).map(({ s, e }) => [XLSX.utils.encode_cell(s), { rows: e.r - s.r + 1, cols: e.c - s.c + 1 }]))
  const cells: GridCell[] = []
  for (const [at, value] of Object.entries(sheet)) {
    if (at.startsWith('!')) continue
    const cell = value as CellObject
    const text = cell.w ?? (cell.v === undefined || cell.v === null ? '' : String(cell.v))
    if (text.trim() === '') continue
    const { r, c } = XLSX.utils.decode_cell(at)
    const blocks = text.split('\n').map((line): Block => ({ kind: 'para', text: line }))
    cells.push({ row: r, col: c, ...(spans.get(at) ?? { rows: 1, cols: 1 }), blocks })
  }
  return tableBlocks(cells, { firstIsHead: true })
}

export function readXlsx(XLSX: Xlsx, bytes: Uint8Array): Block[] {
  let book: WorkBook
  try {
    book = XLSX.read(bytes, { type: 'array', cellHTML: false, cellFormula: false })
  } catch (e) {
    throw new ReadError(/password/i.test(String(e)) ? 'locked' : 'kind')
  }
  const hidden = new Set((book.Workbook?.Sheets ?? []).flatMap((s, i) => (s.Hidden ? [s.name ?? book.SheetNames[i]] : [])))
  const body = book.SheetNames.filter((name) => !hidden.has(name)).flatMap((name): Block[] => {
    const blocks = sheetBlocks(XLSX, book.Sheets[name])
    return blocks.length === 0 ? [] : [{ kind: 'head', text: name, level: 0 }, ...blocks]
  })
  return withEdges(body, [])
}
