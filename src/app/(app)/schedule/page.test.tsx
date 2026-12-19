// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SchedulePage, { dynamic, metadata } from './page'

// /schedule 일정 페이지 (spec schedule AC-10111.5, design.md 6절 page.tsx). 화면 자체는 components/schedule 시험이 본다.
// 여기서는 탭 이름이 '내 일정'(tab-tidy AC-16903.2 — 옛 이름 '일정')인지, 일정 화면(ScheduleScreen)을 그리는지, 화면에 아무 값도(병원 id 등) 넘기지 않는지 본다.
// 문지기·앱 틀은 (app)/layout이 준다(데스크는 DeskGate, 관리자 보는 중은 ViewGate가 막는다)
const { ScheduleScreen } = vi.hoisted(() => ({
  ScheduleScreen: vi.fn<(props: Record<string, unknown>) => null>(() => null),
}))
vi.mock('@/components/schedule/ScheduleScreen', () => ({ ScheduleScreen }))

const SOURCE = readFileSync(join(process.cwd(), 'src/app/(app)/schedule/page.tsx'), 'utf8')

beforeEach(() => ScheduleScreen.mockClear())
afterEach(() => cleanup())

describe('/schedule 페이지 (AC-10111.5)', () => {
  it('AC-10111.5·AC-16903.2: 탭 이름(metadata.title)은 내 일정이고, 요청마다 그린다(force-dynamic — 화면이 그릴 때의 한국 날짜로 연다)', () => {
    expect(metadata.title).toBe('내 일정')
    expect(dynamic).toBe('force-dynamic')
  })

  it('AC-10111.5: 일정 화면(ScheduleScreen)을 그리고 넘기는 값이 없다(병원 id·서버 읽기 없음)', () => {
    render(<SchedulePage />)
    expect(ScheduleScreen).toHaveBeenCalledTimes(1)
    expect(ScheduleScreen.mock.calls[0]![0]).toEqual({})
    expect(SOURCE).toMatch(/from '@\/components\/schedule\/ScheduleScreen'/)
    expect(SOURCE).not.toMatch(/NotReadyScreen|notReadyFeature|supabase|currentMe|guardPage|hospital/i)
  })
})
