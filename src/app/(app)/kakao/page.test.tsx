// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import KakaoPage, { metadata } from './page'

// /kakao 카톡알림 페이지(spec kakao-alimtalk AC-11301.2). 화면과, 원장을 환자 탭으로 보내는 갈림길(KakaoGate)은 components/kakao 시험이 본다.
// 여기서는 제목과, 주소 ?s=(안 탭) · ?p=today([오늘 목록 보기])를 정해 둔 값으로만 바꿔 넘기는지 본다
const { KakaoGate } = vi.hoisted(() => ({ KakaoGate: vi.fn<(props: Record<string, unknown>) => null>(() => null) }))
vi.mock('@/components/kakao/KakaoGate', () => ({ KakaoGate }))

const propsAt = async (search: { s?: string | string[]; p?: string | string[] }) => {
  render(await KakaoPage({ searchParams: Promise.resolve(search) }))
  return KakaoGate.mock.calls.at(-1)![0]
}

beforeEach(() => KakaoGate.mockClear())
afterEach(cleanup)

describe('/kakao 페이지', () => {
  it('AC-11301.2: 제목은 카톡알림이다', () => {
    expect(metadata.title).toBe('카톡알림')
  })

  it.each([
    [{ s: 'wait' }, 'wait'],
    [{ s: 'log' }, 'log'],
    [{ s: 'tmpl' }, 'tmpl'],
    [{ s: 'set' }, 'set'],
    [{}, 'wait'],
    [{ s: '' }, 'wait'],
    [{ s: 'limit' }, 'wait'],
    [{ s: 'LOG' }, 'wait'],
    [{ s: ['log', 'set'] }, 'wait'],
  ])('AC-11301.2: 주소 %j면 안 탭은 %s다(없거나 틀리면 보낼 카톡)', async (search, tab) => {
    expect(await propsAt(search)).toEqual({ tab, logToday: false })
  })

  it('AC-11303.2: ?s=log&p=today면 보낸 기록을 오늘로 연다. 다른 값은 무시한다', async () => {
    expect(await propsAt({ s: 'log', p: 'today' })).toEqual({ tab: 'log', logToday: true })
    expect(await propsAt({ s: 'log', p: 'month' })).toEqual({ tab: 'log', logToday: false })
  })

  it('AC-11301.2: 병원 id를 넘기지 않는다(읽기는 RLS가 내 병원으로 한다)', () => {
    expect(readFileSync(join(process.cwd(), 'src/app/(app)/kakao/page.tsx'), 'utf8')).not.toMatch(/hospitalId|currentMe/)
  })
})
