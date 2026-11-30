// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveFile } from './saveFile'

// 환자 탭 엑셀 내려받기(spec patients-excel design.md 3-5, 청구 ClaimScreen.saveFile과 같은 길). Worker가 만든 바이트를 그 PC에 파일로만 내려받는다
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function stubDownload() {
  const blobs: Blob[] = []
  const createObjectURL = vi.fn((blob: Blob) => {
    blobs.push(blob)
    return 'blob:fake'
  })
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }))
  const clicked: { href: string; download: string; inPage: boolean }[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download, inPage: document.body.contains(this) })
  })
  const fetchSpy = vi.fn()
  vi.stubGlobal('fetch', fetchSpy)
  return { blobs, createObjectURL, revokeObjectURL, clicked, fetchSpy }
}

describe('saveFile — 그 PC에 파일로 내려받기 (AC-9606.1·AC-9606.6·AC-9608.1)', () => {
  it('AC-9606.1: 바이트를 엑셀 Blob으로 만들어 파일 이름 그대로 한 번 내려받는다', async () => {
    const d = stubDownload()
    const bytes = new Uint8Array([80, 75, 3, 4, 1, 2]).buffer
    saveFile(bytes, '리비짓캘린더_FU_2026-12-01.xlsx')
    expect(d.clicked).toEqual([{ href: 'blob:fake', download: '리비짓캘린더_FU_2026-12-01.xlsx', inPage: false }])
    expect(d.blobs).toHaveLength(1)
    expect(d.blobs[0]!.type).toBe(XLSX_TYPE)
    expect(new Uint8Array(await d.blobs[0]!.arrayBuffer())).toEqual(new Uint8Array([80, 75, 3, 4, 1, 2]))
  })

  it('AC-9606.1: 1초 뒤에 Blob 주소를 거둔다(그 전에는 거두지 않는다)', () => {
    vi.useFakeTimers()
    const d = stubDownload()
    saveFile(new ArrayBuffer(4), 'a.xlsx')
    expect(d.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(999)
    expect(d.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(d.revokeObjectURL).toHaveBeenCalledWith('blob:fake')
  })

  it('AC-9606.6: 같은 바이트로 두 번 부르면 같은 파일을 두 번 내려받는다(바이트를 써 버리지 않는다)', async () => {
    const d = stubDownload()
    const bytes = new Uint8Array([1, 2, 3]).buffer
    saveFile(bytes, 'x.xlsx')
    saveFile(bytes, 'x.xlsx')
    expect(d.clicked.map((c) => c.download)).toEqual(['x.xlsx', 'x.xlsx'])
    expect(new Uint8Array(await d.blobs[1]!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('AC-9608.1: 서버·브라우저 저장소로 보내지 않는다(fetch·localStorage·sessionStorage 없음)', () => {
    const d = stubDownload()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    saveFile(new ArrayBuffer(2), 'y.xlsx')
    expect(d.fetchSpy).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
  })
})
