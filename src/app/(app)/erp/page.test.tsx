// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ErpPage, { dynamic, metadata } from './page'

// /erp ERP 마감 페이지 (specs/erp-tab AC-11420.1). 화면 자체는 components/erp 시험이 본다.
// 문지기 · 앱 틀은 (app)/layout이 준다(데스크는 DeskGate, 관리자 보는 중은 ViewGate가 막는다)
const { ErpScreen } = vi.hoisted(() => ({ ErpScreen: vi.fn<(props: Record<string, unknown>) => null>(() => null) }))
vi.mock('@/components/erp/ErpScreen', () => ({ ErpScreen }))

const SOURCE = readFileSync(join(process.cwd(), 'src/app/(app)/erp/page.tsx'), 'utf8')

beforeEach(() => ErpScreen.mockClear())
afterEach(() => cleanup())

describe('/erp 페이지 (AC-11420.1)', () => {
  it('AC-11420.1: 탭 이름(metadata.title)은 ERP 마감이고, 요청마다 그린다', () => {
    expect(metadata.title).toBe('ERP 마감')
    expect(dynamic).toBe('force-dynamic')
  })

  it('AC-11420.1: ERP 마감 화면(ErpScreen)을 그리고 넘기는 값이 없다(병원 id · 서버 읽기 없음)', () => {
    render(<ErpPage />)
    expect(ErpScreen).toHaveBeenCalledTimes(1)
    expect(ErpScreen.mock.calls[0]![0]).toEqual({})
    expect(SOURCE).not.toMatch(/NotReadyScreen|notReadyFeature|supabase|currentMe|guardPage|hospital/i)
  })
})
