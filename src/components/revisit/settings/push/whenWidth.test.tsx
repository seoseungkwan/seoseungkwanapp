// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { RevisitPlan } from '@/types/revisit'
import { WhenCard } from './WhenCard'

// 폰 폭에서 카드가 화면 밖으로 나가지 않는 짜임(specs/phone-app REQ-19313). jsdom은 폭을 재지 못해 짜임만 본다 — 실제 폭은 크롬으로 360 · 412 · 1440에서 잰다

afterEach(cleanup)

const PLAN: RevisitPlan = {
  enabled: true,
  autoOn: true,
  firstOpenOn: true,
  eveningOn: true,
  eveningAt: '19:30',
  pcTag: 'a1b2c3d4e5f60718',
  revisitHospital: 123,
  testedAt: '2026-12-01T08:46:00+09:00',
  stopError: null,
  stopAt: null,
  throughDay: '2026-11-29',
  firstFrom: '2025-11-29',
  firstTo: '2026-11-28',
  firstState: 'done',
  firstPausedOn: null,
  firstFinishedAt: '2026-11-28T13:10:00+09:00',
  today: '2026-12-01',
  tags: [],
}

// px로 적는다: rem이면 글자를 크게 해 둔 폰에서 이름 칸까지 커져 다시 넘친다
it('AC-19313.1 · AC-19313.2: 여섯 줄 모두 이름 200px + 남는 폭이고, 자리가 모자라면 내용이 이름 아래로 감긴다', () => {
  const { getByText } = render(<WhenCard plan={PLAN} open readOnly={false} onSave={vi.fn()} />)
  for (const name of ['저절로 넣기', '넣는 때', '같이 넣는 분', '보내는 칸', '보험 맞춤', '빼는 분']) {
    const key = getByText(name)
    const row = key.parentElement!
    const value = key.nextElementSibling!
    expect(row.className.split(' '), name).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'items-start']))
    expect(row.className, name).not.toContain('grid-cols')
    expect(key.className.split(' '), name).toEqual(expect.arrayContaining(['w-[200px]', 'shrink-0']))
    expect(value.className.split(' '), name).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'basis-[320px]']))
  }
})
