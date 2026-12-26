import type { ReactElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '@/lib/auth/hospital.server'

// 환자분께 보여 드리는 화면의 페이지(spec dx-course AC-21804.1 · AC-21804.4): 문지기가 읽은 의원 이름과 주소의 상병만 넘긴다

const { currentMe } = vi.hoisted(() => ({ currentMe: vi.fn<() => Promise<Partial<Me>>>() }))
vi.mock('../../currentMe.server', () => ({ currentMe }))
vi.mock('@/components/stats/deep/course/ExplainScreen', () => ({ ExplainScreen: () => null }))

const { default: ExplainPage, dynamic, metadata } = await import('./page')
const ask = async (dx?: string | string[]) => (await ExplainPage({ searchParams: Promise.resolve({ dx }) })) as ReactElement | null

describe('/stats/explain', () => {
  beforeEach(() => currentMe.mockReset().mockResolvedValue({ hospital: { id: 'h-1', name: '가짜정형외과' } as Me['hospital'] }))

  it('AC-21804.1, AC-21804.4: 의원 이름과 주소의 상병을 넘긴다. 상병이 없거나 여럿이면 비운다', async () => {
    expect((await ask('M75'))!.props).toEqual({ hospitalId: 'h-1', hospitalName: '가짜정형외과', code: 'M75' })
    expect((await ask())!.props).toEqual({ hospitalId: 'h-1', hospitalName: '가짜정형외과', code: undefined })
    expect((await ask(['M75', 'M54']))!.props).toEqual({ hospitalId: 'h-1', hospitalName: '가짜정형외과', code: undefined })
    expect([dynamic, metadata.title]).toEqual(['force-dynamic', '우리 의원 경험'])
  })
  it('AC-21804.1: 데스크는 앱 틀이 막은 화면을 그리고, 승인된 의원이 없으면 던진다', async () => {
    currentMe.mockResolvedValue({ hospital: null, desk: { hospitalName: '가짜' } as Me['desk'] })
    expect(await ask('M75')).toBeNull()
    currentMe.mockResolvedValue({ hospital: null })
    await expect(ask('M75')).rejects.toThrow('승인된 병원 줄이 없어요')
  })
})
