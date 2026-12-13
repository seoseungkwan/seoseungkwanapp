import * as XLSX from 'xlsx'
import type { NoticeCols, NoticeColumn, NoticePick, NoticeResult, NoticeRow, SamClaim, SamCut } from '@/types/sam'

// 심사 통보서(엑셀 · CSV) 읽기(REQ-13003) [환자 자료 구역]. 파일마다 칸 이름이 달라 머리글에서 찾고, 못 찾으면 사람이 고른다.
// 이름 · 번호는 청구 파일의 같은 명세서를 찾고 화면에 보이는 데만 쓴다. 저장할 것(toCuts)에는 없다

const HEADS: [NoticeColumn, RegExp, RegExp?][] = [
  ['amt', /조정(?:금?액|차액)|삭감(?:금?액)|감액|불인정(?:금?액)|^조정$|^삭감$/],
  ['reason', /사유|조정내역|삭감내역/, /금액/],
  ['dx', /상병/, /명칭|상병명|구분/],
  ['no', /명세서.*번호|명일련|명세서일련|^일련번호$/, /접수|청구번호/],
  ['name', /수진자|성명|환자명|^이름$/, /주민|번호|생년/],
  ['code', /^(?:(?:진료|처방|수가|행위|청구|심사|EDI|보험|품목|약품)(?:내역)?)?(?:코드|CODE)$/i],
]
const SCAN_ROWS = 40
const CODE = /^(?:[A-Z]{1,2}\d{3,}[A-Z0-9]*|\d{9})$/

const clean = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').trim()
const squash = (value: string) => value.replace(/[\s()[\]·./_-]/g, '')
const money = (value: string) => Math.abs(Math.trunc(Number(value.replace(/[,원\s]/g, '').replace(/^\((.*)\)$/, '$1')))) || 0

function open(bytes: Uint8Array): XLSX.WorkBook | null {
  if (!bytes.length) return null
  try {
    // zip(xlsx) · 옛 엑셀(xls)이 아니면 글자 파일이다: UTF-8로 안 풀리면 EUC-KR
    if ((bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) return XLSX.read(bytes, { type: 'array' })
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      text = new TextDecoder('euc-kr').decode(bytes)
    }
    return XLSX.read(text, { type: 'string', raw: true })
  } catch {
    return null
  }
}

function findCols(row: readonly string[]): NoticeCols {
  const cols: NoticeCols = {}
  row.forEach((cell, index) => {
    const head = squash(cell)
    if (!head) return
    const hit = HEADS.find(([name, yes, no]) => cols[name] === undefined && yes.test(head) && !no?.test(head))
    if (hit) cols[hit[0]] = index
  })
  return cols
}

const ready = (cols: NoticeCols) => cols.code !== undefined && cols.amt !== undefined

/** 엑셀로 열 수 없거나 자료가 없으면 null. claims: 같은 창에서 점검한 명세서(상병을 채우는 데만 쓴다) */
export function readNotice(bytes: Uint8Array, pick: NoticePick | null, claims: readonly SamClaim[], nameOf: (code: string) => string = () => ''): NoticeResult | null {
  const book = open(bytes)
  const sheets = (book?.SheetNames ?? []).map((name) => XLSX.utils.sheet_to_json<unknown[]>(book!.Sheets[name], { header: 1, raw: false, defval: '' }).map((row) => row.map(clean)))
  if (!sheets.some((rows) => rows.some((row) => row.some(Boolean)))) return null

  let place = pick
  if (!place) {
    let best: { sheet: number; header: number; filled: number } | null = null
    for (const [sheet, rows] of sheets.entries()) {
      for (const [header, row] of rows.slice(0, SCAN_ROWS).entries()) {
        const cols = findCols(row)
        if (ready(cols)) {
          place = { sheet, header, cols }
          break
        }
        const filled = row.filter(Boolean).length
        if (!best || filled > best.filled) best = { sheet, header, filled }
      }
      if (place) break
    }
    if (!place) return { state: 'pick', sheet: best!.sheet, header: best!.header, heads: sheets[best!.sheet][best!.header], found: findCols(sheets[best!.sheet][best!.header]) }
  }

  const { cols } = place
  const mains = new Map<string, string | null>()
  for (const claim of claims) {
    const key = `${Number(claim.no)}|${claim.name}`
    const main = claim.dx.find((dx) => dx.pos === '주')?.code ?? ''
    // 같은 번호 · 같은 이름이 여러 파일에 있으면 어느 것인지 몰라 쓰지 않는다
    mains.set(key, mains.has(key) && mains.get(key) !== main ? null : main)
  }
  const groups = new Map<string, NoticeRow>()
  let person = { no: '', name: '', dx: '' }
  let lines = 0
  let total = 0
  for (const row of (sheets[place.sheet] ?? []).slice(place.header + 1)) {
    const at = (column: NoticeColumn) => (cols[column] === undefined ? '' : (row[cols[column]] ?? ''))
    // 한 명세서의 여러 줄 가운데 첫 줄에만 이름 · 번호가 적힌 파일이 있다
    if (at('no') || at('name')) person = { no: at('no'), name: at('name'), dx: at('dx') }
    else if (at('dx')) person = { ...person, dx: at('dx') }
    const raw = at('code').toUpperCase().replace(/[\s-]/g, '')
    const amt = money(at('amt'))
    if (!CODE.test(raw) || !amt) continue
    const code = /^\d{9}$/.test(raw) ? raw : raw.slice(0, 5)
    const dx = (person.dx || mains.get(`${Number(person.no)}|${person.name}`) || '').toUpperCase().replace(/[.\s]/g, '')
    const dx3 = /^[A-Z]\d\d/.exec(dx)?.[0] ?? ''
    const reason = at('reason') === person.name ? '' : at('reason').slice(0, 80)
    const key = `${code}|${reason}|${dx3}`
    const group = groups.get(key) ?? { code, codeName: nameOf(code), reason, dx3, n: 0, amt: 0, who: [] }
    groups.set(key, group)
    group.n++
    group.amt += amt
    if (person.no || person.name) group.who.push({ no: person.no, name: person.name })
    lines++
    total += amt
  }
  return { state: 'ok', rows: [...groups.values()].sort((a, b) => b.amt - a.amt || a.code.localeCompare(b.code)), lines, amt: total }
}

const PRIVATE = /\d{6}\s*-?\s*[1-8]\d{6}|01\d[\s-]?\d{3,4}[\s-]?\d{4}|\S+@\S+\.\S+|\d{7,}/
const REASON_WORD = /착오|기준|초과|횟수|산정|누락|중복|상병|범위|불인|인정|조정|급여|검사|투여|약제|재료|행위|증빙|사유|기타|과다|불일치/
/** 까닭 칸을 잘못 골라 사람 이름이 들어올 수 있다: 한글 두세 자에서 다섯 자뿐이고 심사 낱말이 없으면 이름으로 보고 비운다 */
const safeReason = (reason: string) => (PRIVATE.test(reason) || (/^[가-힣]{2,5}\d{0,2}$/.test(reason) && !REASON_WORD.test(reason)) ? '' : reason)

/** [다음 점검에 넣기]로 저장할 것. 이름 · 번호 · 날짜는 싣지 않는다. 까닭을 비워 같아진 줄은 하나로 합친다 */
export function toCuts(rows: readonly NoticeRow[], day: string): SamCut[] {
  const out = new Map<string, SamCut>()
  for (const { code, dx3, n, amt, ...row } of rows) {
    const reason = safeReason(row.reason)
    const key = `${code}|${reason}|${dx3}`
    const known = out.get(key)
    out.set(key, known ? { ...known, n: known.n + n, amt: known.amt + amt } : { code, reason, dx3, n, amt, day })
  }
  return [...out.values()]
}
