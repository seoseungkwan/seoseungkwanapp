import { strToU8, zipSync } from 'fflate'
import { REVISIT_COLUMNS, isRevisitTime, phoneDigits } from './revisit'

// 리비짓 '엑셀 업로드(날짜 지정)' 양식 파일(spec revisit-day REQ-8601, design 3절) [환자 자료 구역].
// Worker 안에서만 불러와 바이트만 화면에 넘기고, 화면이 그 PC에 내려받는다. 서버로 보내지 않는다.
// SheetJS 무료판은 바탕·글꼴·테두리를 쓰지 못해, 엑셀이 만드는 것과 같은 모양의 xlsx 부품(XML 글)을 직접 만들어 fflate로 묶는다.
// 모양은 리비짓 양식(excel_upload_specificdate_v1.2.xlsx)을 따른다: 1번째 줄 칸 이름 · 2번째 줄 예시 · 3번째 줄부터 환자 · H3·H4 안내 글

/** 양식 2번째 줄 예시(리비짓 양식 그대로, AC-8601.1). 예약시간 15:00은 시간 칸으로 쓴다 */
export const REVISIT_EXAMPLE: readonly string[] = Object.freeze(['홍길동', '000-0000-0000', '930710-1', '0001', '15:00', '일반 진료, 건강검진', '홍길동'])

/** H4 안내 글(리비짓 양식 그대로, 줄 끝마다 줄바꿈, design 3-3) */
export const REVISIT_GUIDE = [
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

const GUIDE_HEAD = '안내사항'

// ── 부품 머리·관계(design 3-1) ──────────────────────────────

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const NS_DOC_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

const CONTENT_TYPES =
  `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  `<Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/>` +
  `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CT}.worksheet+xml"/>` +
  `<Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>` +
  `<Override PartName="/xl/sharedStrings.xml" ContentType="${CT}.sharedStrings+xml"/>` +
  '</Types>'

const ROOT_RELS = `${XML_HEAD}<Relationships xmlns="${NS_PKG_REL}"><Relationship Id="rId1" Type="${NS_DOC_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`

const WORKBOOK =
  `${XML_HEAD}<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_DOC_REL}">` +
  '<bookViews><workbookView/></bookViews>' +
  '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>' +
  '</workbook>'

const WORKBOOK_RELS =
  `${XML_HEAD}<Relationships xmlns="${NS_PKG_REL}">` +
  `<Relationship Id="rId1" Type="${NS_DOC_REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
  `<Relationship Id="rId2" Type="${NS_DOC_REL}/styles" Target="styles.xml"/>` +
  `<Relationship Id="rId3" Type="${NS_DOC_REL}/sharedStrings" Target="sharedStrings.xml"/>` +
  '</Relationships>'

// ── 서식(design 3-2) ────────────────────────────────────────

const font = (bold: boolean) => `<font>${bold ? '<b/>' : ''}<sz val="12"/><color rgb="FF000000"/><name val="Malgun Gothic"/><family val="3"/><charset val="129"/></font>`
const solid = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`
const thin = (side: string) => `<${side} style="thin"><color rgb="FFAAAAAA"/></${side}>`
const CENTER = '<alignment horizontal="center" vertical="center"/>'
/** cellXfs 한 줄: 서식 번호(0 일반 · 20 h:mm · 49 @) · 글꼴 · 바탕 · 테두리 · 맞춤 */
const xf = (numFmtId: number, fontId: number, fillId: number, borderId: number, alignment: string) =>
  `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"` +
  `${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${borderId ? ' applyBorder="1"' : ''}` +
  ` applyAlignment="1">${alignment}</xf>`

const STYLES =
  `${XML_HEAD}<styleSheet xmlns="${NS_MAIN}">` +
  `<fonts count="2">${font(false)}${font(true)}</fonts>` +
  '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  `${solid('FFF7CAAC')}${solid('FFFFFFFF')}</fills>` +
  '<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border>' +
  `<border><left/><right/>${thin('top')}<bottom/><diagonal/></border>` +
  `<border>${thin('left')}${thin('right')}${thin('top')}${thin('bottom')}<diagonal/></border></borders>` +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="7">' +
  xf(0, 0, 0, 0, '<alignment vertical="center"/>') +
  xf(49, 1, 2, 1, CENTER) +
  xf(49, 0, 3, 2, CENTER) +
  xf(20, 0, 0, 2, CENTER) +
  xf(0, 0, 0, 2, CENTER) +
  xf(49, 1, 2, 2, CENTER) +
  xf(49, 0, 2, 2, '<alignment horizontal="left" vertical="center" wrapText="1"/>') +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>'

/** cellXfs 번호(위 차례) */
const S = { head: 1, text: 2, time: 3, plain: 4, guideHead: 5, guide: 6 } as const

// ── 시트(design 3-1·3-3) ────────────────────────────────────

const LETTERS = 'ABCDEFGH'
const COLUMN_STYLE: readonly number[] = [S.text, S.text, S.text, S.text, S.time, S.plain, S.plain] // A~G
const WIDTHS = [14.15625, 14.60546875, 14.71875, 8.5390625, 8.5390625, 13.484375, 8.5390625, 87.765625] // A~H
const PHONE = REVISIT_COLUMNS.indexOf('전화번호')
const TIME = REVISIT_COLUMNS.indexOf('예약시간')
const FIRST_PATIENT_ROW = 3
const GUIDE_HEAD_ROW = 3
const GUIDE_FROM = 4
const GUIDE_TO = 13
const ROW_ATTRS = 'ht="16.5" customHeight="1"'

const COLS = `<cols>${WIDTHS.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>`

// XML 1.0에 못 쓰는 제어 글자(줄바꿈 U+000A·탭·CR은 둔다)
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g
const ENTITY: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }
const escapeXml = (text: string) => text.replace(/[&<>"']/g, (ch) => ENTITY[ch])

/** 같은 글은 한 번만 두는 공유 글 목록(엑셀이 만드는 파일과 같은 모양) */
function sharedStrings() {
  const index = new Map<string, number>()
  let count = 0
  const id = (text: string) => {
    count += 1
    const known = index.get(text)
    if (known !== undefined) return known
    index.set(text, index.size)
    return index.size - 1
  }
  const xml = () =>
    `${XML_HEAD}<sst xmlns="${NS_MAIN}" count="${count}" uniqueCount="${index.size}">` +
    [...index.keys()].map((text) => `<si><t xml:space="preserve">${escapeXml(text)}</t></si>`).join('') +
    '</sst>'
  return { id, xml }
}

/** HH:MM → 하루의 몫(15:00 → 0.625) */
const dayFraction = (hhmm: string) => (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))) / 1440

/** 줄 하나 검사·정리: 7칸 글, 제어 글자를 빼고 앞뒤 빈칸을 뺀다. 전화번호는 줄표·빈칸을 뺀다. 예약시간은 빈칸 또는 HH:MM(AC-8601.2·8601.4) */
function cleanRow(row: unknown): string[] {
  if (!Array.isArray(row) || row.length !== REVISIT_COLUMNS.length || !row.every((value) => typeof value === 'string')) {
    throw new RangeError('리비짓 줄은 7칸 글이어야 한다')
  }
  const cells = (row as string[]).map((value, c) => {
    const text = value.replace(CONTROL, '').trim()
    return c === PHONE ? phoneDigits(text) : text
  })
  if (!isRevisitTime(cells[TIME])) throw new RangeError('리비짓 예약시간은 빈칸이나 HH:MM이어야 한다')
  return cells
}

/**
 * 리비짓 '엑셀 업로드(날짜 지정)' 양식 그대로의 파일(AC-8601.1~8601.4). 줄마다 7칸 글(REVISIT_COLUMNS 차례).
 * 환자명·전화번호·주민등록번호·차트번호는 글자 칸(@), 예약시간은 시간 칸(h:mm), 진료항목·담당자는 일반 글. 빈 값은 서식만 있는 칸.
 * 틀린 줄이 하나라도 있으면 RangeError로 던지고 파일을 만들지 않는다
 */
export function buildRevisitExcel(rows: readonly (readonly string[])[]): ArrayBuffer {
  const patients = rows.map(cleanRow)
  const strings = sharedStrings()
  const textCell = (ref: string, style: number, text: string) => (text === '' ? `<c r="${ref}" s="${style}"/>` : `<c r="${ref}" s="${style}" t="s"><v>${strings.id(text)}</v></c>`)
  const timeCell = (ref: string, text: string) => (text === '' ? `<c r="${ref}" s="${S.time}"/>` : `<c r="${ref}" s="${S.time}"><v>${dayFraction(text)}</v></c>`)
  const dataCells = (r: number, values: readonly string[]) => values.map((value, c) => (c === TIME ? timeCell(`E${r}`, value) : textCell(`${LETTERS[c]}${r}`, COLUMN_STYLE[c], value))).join('')
  const guideCell = (r: number) =>
    r === GUIDE_HEAD_ROW
      ? textCell(`H${r}`, S.guideHead, GUIDE_HEAD)
      : r === GUIDE_FROM
        ? textCell(`H${r}`, S.guide, REVISIT_GUIDE)
        : r > GUIDE_FROM && r <= GUIDE_TO
          ? `<c r="H${r}" s="${S.guide}"/>`
          : ''

  const last = Math.max(GUIDE_TO, FIRST_PATIENT_ROW - 1 + patients.length)
  const sheetRows: string[] = []
  for (let r = 1; r <= last; r += 1) {
    const patient = patients[r - FIRST_PATIENT_ROW]
    const cells =
      r === 1
        ? REVISIT_COLUMNS.map((name, c) => textCell(`${LETTERS[c]}1`, S.head, name)).join('')
        : r === 2
          ? dataCells(2, REVISIT_EXAMPLE)
          : patient
            ? dataCells(r, patient)
            : ''
    sheetRows.push(`<row r="${r}" ${ROW_ATTRS}>${cells}${guideCell(r)}</row>`)
  }

  const sheet =
    `${XML_HEAD}<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_DOC_REL}">` +
    `<dimension ref="A1:H${last}"/>` +
    '<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    COLS +
    `<sheetData>${sheetRows.join('')}</sheetData>` +
    `<mergeCells count="1"><mergeCell ref="H${GUIDE_FROM}:H${GUIDE_TO}"/></mergeCells>` +
    '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0" footer="0"/>' +
    '</worksheet>'

  const zipped = zipSync({
    '[Content_Types].xml': strToU8(CONTENT_TYPES),
    '_rels/.rels': strToU8(ROOT_RELS),
    'xl/workbook.xml': strToU8(WORKBOOK),
    'xl/_rels/workbook.xml.rels': strToU8(WORKBOOK_RELS),
    'xl/styles.xml': strToU8(STYLES),
    'xl/sharedStrings.xml': strToU8(strings.xml()),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  })
  const out = new ArrayBuffer(zipped.byteLength)
  new Uint8Array(out).set(zipped)
  return out
}
