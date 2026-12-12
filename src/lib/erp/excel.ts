import type { CellObject, WorkSheet } from 'xlsx'
import type { ErpList, ErpRow } from '@/types/erp'
import { dayHead, shortDay, WHY_ORDER, WHY_TEXT } from './text'

// [엑셀로 받기] 파일(specs/erp-tab AC-11408.1, 본 확장 extension-erp-list xlsx.ts sheetRows). 값은 숫자 칸, 빈 칸은 비우고 까닭은 끝 열에 적는다.
// 파일은 화면 메모리에서만 만들고 어디로도 보내지 않는다. xlsx는 여기서만 늦게 불러 첫 화면 JS에 싣지 않는다

type Xlsx = typeof import('xlsx')

export const ERP_SHEET = 'ERP 마감일지 입력 목록'
const FIRST_WIDTH = 34
const DAY_WIDTH = 11
const WHY_WIDTH = 44
const SHEET_PATH = '/xl/worksheets/sheet1.xml'
const PANE = '<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>'

/** 글 칸. 무슨 글이든 수식이 되지 않게 글자로만 넣는다 */
const text = (v: string): CellObject => ({ t: 's', v, z: '@' })
const number = (v: string): CellObject => ({ t: 'n', v: Number(v) })

/** 끝 열: 모든 날이면 까닭만, 어떤 날만이면 날짜를 붙인다 */
function whyText({ cells }: ErpRow, dates: readonly string[]): string {
  return WHY_ORDER.flatMap((why) => {
    const days = dates.filter((_, i) => {
      const cell = cells[i]
      return 'why' in cell && cell.why === why
    })
    if (days.length === 0) return []
    return [days.length === dates.length ? WHY_TEXT[why].tag : `${WHY_TEXT[why].tag} (${days.map(shortDay).join(' · ')})`]
  }).join(', ')
}

function sheetOf(XLSX: Xlsx, list: ErpList): WorkSheet {
  const dates = list.days.map(({ date }) => date)
  const whyCol = dates.length + 1
  const sheet: WorkSheet = {}
  const put = (r: number, c: number, cell: CellObject) => {
    sheet[XLSX.utils.encode_cell({ r, c })] = cell
  }
  put(0, 0, text('항목'))
  list.days.forEach(({ date, zero }, i) => put(0, i + 1, text(`${dayHead(date)}${zero ? ' 진료 0건' : ''}`)))
  put(0, whyCol, text('빈 칸 까닭'))

  list.lines.forEach((line, i) => {
    const r = i + 1
    if (line.kind !== 'row') {
      const sub = line.kind === 'section' && line.sub !== undefined ? ` ${line.sub}` : ''
      return put(r, 0, text(`${line.text}${sub}`))
    }
    put(r, 0, text(line.col === null ? line.name : `${line.name} ${line.col}`))
    line.cells.forEach((cell, c) => {
      if ('value' in cell) put(r, c + 1, number(cell.value))
    })
    const why = whyText(line, dates)
    if (why !== '') put(r, whyCol, text(why))
  })
  sheet['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: list.lines.length, c: whyCol } })
  sheet['!cols'] = [{ wch: FIRST_WIDTH }, ...dates.map(() => ({ wch: DAY_WIDTH })), { wch: WHY_WIDTH }]
  return sheet
}

/** A열과 첫 줄 고정. 쓰는 xlsx 판에는 틀 고정을 적는 기능이 없어 만든 파일 안의 시트 글에 한 줄을 끼운다 */
function freeze(XLSX: Xlsx, bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const zip = XLSX.CFB.read(bytes, { type: 'array' })
  const entry = XLSX.CFB.find(zip, SHEET_PATH)
  const xml = new TextDecoder().decode(Uint8Array.from(entry.content as ArrayLike<number>))
  const content = new TextEncoder().encode(xml.replace(/<sheetView ([^>]*)\/>/, `<sheetView $1>${PANE}</sheetView>`))
  entry.content = content
  entry.size = content.length
  return Uint8Array.from(XLSX.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }) as ArrayLike<number>)
}

/** 목록 하나 → 파일 이름과 내용. 날이 하나 이상 있어야 한다 */
export async function erpListWorkbook(list: ErpList): Promise<{ name: string; bytes: Uint8Array<ArrayBuffer> }> {
  const XLSX: Xlsx = await import('xlsx')
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheetOf(XLSX, list), ERP_SHEET)
  const bytes = new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
  const dates = list.days.map(({ date }) => date)
  return { name: `ERP마감일지_입력목록_${dates[0]}_${dates[dates.length - 1]}.xlsx`, bytes: freeze(XLSX, bytes) }
}
