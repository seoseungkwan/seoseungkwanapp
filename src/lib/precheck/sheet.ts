import * as XLSX from 'xlsx'

// 올린 표 열기(심사 통보서 · 산 약 엑셀이 함께 씀) [환자 자료 구역]

/** 엑셀(xlsx · xls)이나 글자 파일(CSV)을 연다. 못 열면 null */
export function openBook(bytes: Uint8Array): XLSX.WorkBook | null {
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
