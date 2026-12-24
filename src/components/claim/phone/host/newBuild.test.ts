import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILD_CHECK_MS, buildNames, createBuildWatch } from './newBuild'

// 사이트가 새 판이 됐나(specs/phone-always AC-19702.5). 제 주소를 다시 읽어 묶음 파일 이름만 본다

const page = (...names: string[]) => `<!DOCTYPE html><html><head>${names.map((name) => `<script src="/_next/static/chunks/${name}.js" async=""></script>`).join('')}</head><body>본문</body></html>`

describe('AC-19702.5 새 판 알아채기', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('AC-19702.5: 묶음 파일 이름은 차례 · 겹침 · 물음표 뒤와 상관없이 같은 것으로 본다. 없으면(오류 화면 등) 모름', () => {
    expect(buildNames(page('a-1', 'b-2'))).toBe(buildNames(`${page('b-2', 'a-1', 'a-1')}`.replaceAll('.js"', '.js?dpl=x"')))
    expect(buildNames(page('a-1', 'b-2'))).not.toBe(buildNames(page('a-1', 'b-3')))
    expect(buildNames('<html><body>점검 중</body></html>')).toBeNull()
  })

  it('AC-19702.5: 열 때의 이름과 5분마다 견주고, 달라지면 새 판이다', async () => {
    const read = vi.fn(async (): Promise<string | null> => page('a-1'))
    const watch = createBuildWatch(read)
    watch.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(BUILD_CHECK_MS).toBe(5 * 60_000)
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
    expect(read).toHaveBeenCalledTimes(2)
    expect(watch.changed()).toBe(false)
    read.mockResolvedValue(page('a-2'))
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
    expect(watch.changed()).toBe(true)
    watch.stop()
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS * 3)
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('AC-19702.5: 못 읽었거나 묶음 이름이 없는 답은 새 판으로 보지 않고 다음에 다시 본다', async () => {
    const read = vi.fn(async (): Promise<string | null> => page('a-1'))
    read.mockRejectedValueOnce(new Error('끊김'))
    const watch = createBuildWatch(read)
    watch.start()
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
    for (const answer of [null, '<html></html>']) {
      read.mockResolvedValueOnce(answer)
      await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
      expect(watch.changed()).toBe(false)
    }
    read.mockResolvedValue(page('a-9'))
    await vi.advanceTimersByTimeAsync(BUILD_CHECK_MS)
    expect(watch.changed()).toBe(true)
    watch.stop()
  })
})
