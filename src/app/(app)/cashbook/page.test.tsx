// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CashbookPage, { dynamic, metadata } from './page'

// /cashbook 수입지출 페이지 (specs/cashbook AC-13501.1). 화면 자체는 components/cashbook 시험이 본다.
// 문지기 · 앱 틀은 (app)/layout이 준다(데스크는 DeskGate, 관리자 보는 중은 ViewGate가 막는다)
const { CashbookScreen } = vi.hoisted(() => ({ CashbookScreen: vi.fn<(props: Record<string, unknown>) => null>(() => null) }))
vi.mock('@/components/cashbook/CashbookScreen', () => ({ CashbookScreen }))

const SOURCE = readFileSync(join(process.cwd(), 'src/app/(app)/cashbook/page.tsx'), 'utf8')

beforeEach(() => CashbookScreen.mockClear())
afterEach(() => cleanup())

describe('/cashbook 페이지 (AC-13501.1)', () => {
  it('AC-13501.1: 탭 이름(metadata.title)은 수입지출이고, 요청마다 그린다', () => {
    expect(metadata.title).toBe('수입지출')
    expect(dynamic).toBe('force-dynamic')
  })

  it('AC-13501.1: 수입지출 화면(CashbookScreen)을 그리고 넘기는 값이 없다(병원 id · 서버 읽기 없음)', () => {
    render(<CashbookPage />)
    expect(CashbookScreen).toHaveBeenCalledTimes(1)
    expect(CashbookScreen.mock.calls[0]![0]).toEqual({})
    expect(SOURCE).not.toMatch(/NotReadyScreen|notReadyFeature|supabase|currentMe|guardPage|hospital/i)
  })
})
