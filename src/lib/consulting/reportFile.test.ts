import { unzlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fileNames, pdfFile, squeeze, zipName } from './reportFile'

// PDF 파일 · 이름(spec consult-report-all REQ-21602 · REQ-21603)

const ascii = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('')
/** PNG 윗줄 견줌(2번)을 푼다 */
const undo = (packed: Uint8Array, width: number, height: number) => {
  const raw = unzlibSync(packed)
  const line = width * 3
  expect(raw.length).toBe((line + 1) * height)
  const out = new Uint8Array(line * height)
  for (let y = 0; y < height; y++) {
    expect(raw[y * (line + 1)]).toBe(2)
    for (let x = 0; x < line; x++) out[y * line + x] = (raw[y * (line + 1) + 1 + x]! + (y > 0 ? out[(y - 1) * line + x]! : 0)) & 255
  }
  return out
}

describe('PDF 파일', () => {
  it('AC-21603.3: 그림 점이 하나도 달라지지 않게 압축한다(투명도는 버린다)', () => {
    const rgba = Uint8ClampedArray.from({ length: 4 * 4 * 3 }, (_, i) => (i * 37) % 256)
    const back = undo(squeeze(rgba, 4), 4, 3)
    for (let p = 0; p < 12; p++) for (let c = 0; c < 3; c++) expect(back[p * 3 + c]).toBe(rgba[p * 4 + c])
  })
  it('AC-21603.3: A4 세로 쪽과 보고서 제목이 있고, 물건 자리 표가 실제 자리와 같다', () => {
    const image = squeeze(new Uint8ClampedArray(4 * 2 * 2).fill(255), 2)
    const file = pdfFile({ title: '가나 (11월) 보고서', pages: [{ width: 2, height: 2, data: image }, { width: 2, height: 2, data: image }] })
    const text = ascii(file)
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(2)
    expect(text.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g)).toHaveLength(2)
    expect(text).toContain('/Count 2')
    // 제목은 두 바이트 글자(앞에 FEFF)로 적는다
    const hex = [...'가나 (11월) 보고서'].map((c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join('')
    expect(text).toContain(`/Title <FEFF${hex}>`)
    const start = Number(/startxref\n(\d+)/.exec(text)![1])
    expect(text.slice(start, start + 4)).toBe('xref')
    const rows = [...text.slice(start).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]))
    expect(rows.length).toBeGreaterThan(5)
    rows.forEach((at, i) => expect(text.slice(at, at + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`))
    for (const [, length, at] of [...text.matchAll(/\/Length (\d+)[^>]*>>\nstream\n()/g)].map((m) => [m[0], Number(m[1]), m.index + m[0].length] as const)) expect(text.slice(at + length, at + length + 10)).toBe('\nendstream')
  })
})

describe('파일 이름', () => {
  it('AC-21602.1: 부장용은 이름 끝에 붙고, 못 쓰는 글자는 빈칸으로, 같은 이름은 번호로 가른다', () => {
    expect(fileNames(['가나의원 2026년 11월 경영 보고서', '가/나:의원 보고서', '같은 의원 보고서', '같은 의원 보고서', ' .. '], 'owner')).toEqual(['가나의원 2026년 11월 경영 보고서.pdf', '가 나 의원 보고서.pdf', '같은 의원 보고서.pdf', '같은 의원 보고서 (2).pdf', '보고서.pdf'])
    expect(fileNames(['가나의원 보고서', '가나의원 보고서'], 'internal')).toEqual(['가나의원 보고서 (부장용).pdf', '가나의원 보고서 (부장용) (2).pdf'])
    expect(fileNames(['A 보고서', 'a 보고서'], 'owner')).toEqual(['A 보고서.pdf', 'a 보고서 (2).pdf'])
  })
  it('AC-21602.1: 압축 파일 이름에 달 · 몇 곳 · 종류가 있다', () => {
    expect(zipName('2026-11', 5, 'owner')).toBe('2026년 11월 경영 보고서 5곳 (원장님용).zip')
    expect(zipName('2026-01', 2, 'internal')).toBe('2026년 1월 경영 보고서 2곳 (부장용).zip')
  })
})
