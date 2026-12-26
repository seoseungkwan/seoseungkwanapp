import { strToU8, zlibSync } from 'fflate'

// 보고서 파일 만들기(spec consult-report-all REQ-21602 · REQ-21603): 쪽 그림 → A4 PDF, 파일 이름. 순수 함수다.
// 쪽마다 그림 하나를 온 종이에 깐다. 그림은 점을 하나도 바꾸지 않는 압축(PNG 윗줄 견줌 + zlib)이라 PDF가 그대로 푼다

/** 투명도를 버리고 빨강 · 초록 · 파랑만, 윗줄과의 차이로 바꿔 압축한다(종이는 흰 줄이 많아 아주 작아진다) */
export function squeeze(rgba: Uint8ClampedArray, width: number): Uint8Array {
  const height = rgba.length / 4 / width
  const line = width * 3 + 1
  const raw = new Uint8Array(line * height)
  for (let row = 0; row < height; row += 1) {
    let to = row * line
    raw[to++] = 2 // PNG 줄 종류 2 = 윗줄과의 차이
    for (let from = row * width * 4, end = from + width * 4; from < end; from += 4)
      for (let c = 0; c < 3; c += 1) raw[to++] = rgba[from + c]! - (row === 0 ? 0 : rgba[from + c - width * 4]!)
  }
  return zlibSync(raw, { level: 6 })
}

/** 쪽 그림: data = squeeze가 준 것 */
export type PageImage = { width: number; height: number; data: Uint8Array }
const A4 = { width: '595.28', height: '841.89' } as const
/** PDF 글: 두 바이트 글자(앞에 FEFF)를 16진수로 */
const hexText = (text: string) => `<FEFF${Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join('')}>`

export function pdfFile({ title, pages }: { title: string; pages: readonly PageImage[] }): Uint8Array {
  const parts: Uint8Array[] = []
  const starts: number[] = []
  let size = 0
  const add = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? strToU8(part, true) : part
    parts.push(bytes)
    size += bytes.length
  }
  /** 물건 하나. 번호는 부른 차례(1부터) */
  const put = (dict: string, stream?: Uint8Array) => {
    starts.push(size)
    add(`${starts.length} 0 obj\n${stream === undefined ? dict : `<< ${dict} /Length ${stream.length} >>`}\n`)
    if (stream !== undefined) {
      add('stream\n')
      add(stream)
      add('\nendstream\n')
    }
    add('endobj\n')
  }
  // 1 목록 · 2 쪽 묶음 · 3 정보 · 쪽마다 셋(쪽 · 그리기 · 그림)
  const pageNo = (i: number) => 4 + i * 3
  add('%PDF-1.4\n')
  add(Uint8Array.of(0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a)) // 글자 파일이 아니라는 표시
  put('<< /Type /Catalog /Pages 2 0 R >>')
  put(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageNo(i)} 0 R`).join(' ')}] >>`)
  put(`<< /Title ${hexText(title)} >>`)
  pages.forEach(({ width, height, data }, i) => {
    put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources << /XObject << /Im ${pageNo(i) + 2} 0 R >> >> /Contents ${pageNo(i) + 1} 0 R >>`)
    put('', strToU8(`q ${A4.width} 0 0 ${A4.height} 0 0 cm /Im Do Q`, true))
    put(
      `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${width} >>`,
      data,
    )
  })
  const table = size
  add(`xref\n0 ${starts.length + 1}\n0000000000 65535 f \n${starts.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`)
  add(`trailer\n<< /Size ${starts.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${table}\n%%EOF\n`)
  const file = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    file.set(part, at)
    at += part.length
  }
  return file
}

/** 윈도우 파일 이름에 못 쓰는 글자는 빈칸으로. 끝의 점 · 빈칸도 뺀다 */
const safeName = (text: string) => text.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '') || '보고서'

/** 보고서 제목들 → 파일 이름. 같은 이름(대소문자 무시)은 ' (2)'로 가른다 */
export function fileNames(titles: readonly string[]): string[] {
  const used = new Set<string>()
  return titles.map((title) => {
    const base = safeName(title)
    let name = base
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base} (${n})`
    used.add(name.toLowerCase())
    return `${name}.pdf`
  })
}

/** 압축 파일 이름. month = 'YYYY-MM' */
export const zipName = (month: string, count: number) => `${month.slice(0, 4)}년 ${Number(month.slice(5))}월 경영 보고서 ${count}곳.zip`
