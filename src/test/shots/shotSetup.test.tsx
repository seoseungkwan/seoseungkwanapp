import { execFileSync } from 'node:child_process'
import { join, resolve, sep } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { e2eConfig } from '../../../e2e/config'

// 브라우저를 띄우지 않고 사진 시험을 등록할 때의 건너뛰기 조건만 본다.
const { skip } = vi.hoisted(() => ({ skip: vi.fn() }))
vi.mock('@playwright/test', () => ({ test: Object.assign(vi.fn(), { use: vi.fn(), skip }) }))

afterEach(() => {
  vi.unstubAllEnvs()
  skip.mockReset()
  vi.resetModules()
})

it.each([undefined, '0', '1'])('AC-17119.1 사진 틀은 UI_GLOW_SHOTS=1일 때만 실행한다 (값 %s)', async (flag) => {
  vi.stubEnv('UI_GLOW_SHOTS', flag)
  await import('../../../e2e/uiGlowShots.spec')
  expect(skip).toHaveBeenCalledWith(flag !== '1', expect.any(String))
})

it('AC-17119.1 사진 틀의 HTML은 Playwright가 비우는 폴더 밖에 두고 Git에서 제외한다', () => {
  const input = join('e2e', '.ui-glow-shots', 'admin-pending.html')
  expect(resolve(input).startsWith(resolve(e2eConfig.outputDir!) + sep)).toBe(false)
  expect(execFileSync('git', ['check-ignore', '--', input], { encoding: 'utf8' }).trim()).not.toBe('')
})
