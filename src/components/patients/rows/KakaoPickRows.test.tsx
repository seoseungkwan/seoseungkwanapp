// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import type { KakaoPickRow } from '@/lib/patients/kakaoPick'
import { KakaoPickPreview, KakaoPickRows } from './KakaoPickRows'

// 환자 탭 [카톡 보내기] 칸의 환자 줄과 미리 보기(spec kakao-alimtalk AC-11317.1 · 11317.2, 시안 ?s=fu · ?s=picksend, TASK-14 · 23). 이름 · 번호는 지어낸 것이다

afterEach(cleanup)

const row = (name: string, chart: string, over: Partial<KakaoPickRow> = {}): KakaoPickRow => ({
  chart,
  name,
  phone: `010-****-${chart.padStart(4, '0')}`,
  kind: 'F/U',
  template: 'fu',
  note: `${name} 재진`,
  why: null,
  ...over,
})
const ROWS = [
  row('김하늘', '1042', { why: { kind: 'appt', text: '예약 있음 · 예약 안내에 있어요' } }),
  row('박민서', '2204', { kind: '주사', template: 'inj' }),
  row('최유나', '3120', { why: { kind: 'made', text: '12월 12일 시험 · 환자에게 안 나감' } }),
  row('정민호', '76', { phone: '051-***-1105', why: { kind: 'phone', text: '휴대폰이 아니에요' } }),
  row('한가람', '77', { phone: '', why: { kind: 'phone', text: '휴대폰이 아니에요' } }),
]
const NAMES = { inj: '주사 예정일', fu: '진료 예정일' }

function setup(off: ReadonlySet<string> = new Set()) {
  const onPick = vi.fn()
  const view = render(<KakaoPickRows rows={ROWS} off={off} templateNames={NAMES} onPick={onPick} />)
  return { ...view, onPick }
}
const line = (name: string) => screen.getByText(name).closest('tr')!
const box = (name: string) => screen.getByRole('checkbox', { name: `${name} 고르기` }) as HTMLInputElement

describe('KakaoPickRows', () => {
  it('AC-11317.1 표 머리가 시안 글 그대로다', () => {
    setup()
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['고르기', '받는 분', '휴대폰', '구분', '문구', '원장님이 쓴 말'])
  })

  it('AC-11317.1 줄: 이름과 차트번호 · 가린 번호 · 구분 · 문구 이름 · 원장님이 쓴 말', () => {
    setup()
    const cells = within(line('박민서')).getAllByRole('cell')
    expect(cells.slice(1).map((td) => td.textContent)).toEqual(['박민서차트 2204', '010-****-2204', '주사', '주사 예정일', '박민서 재진'])
    expect(within(line('한가람')).getByText('번호 없음')).toBeTruthy()
  })

  it('AC-11317.2 까닭이 있는 줄은 문구 자리에 까닭 칩이 있고 골라지지 않으며 흐리다', () => {
    setup()
    for (const [name, why, chip] of [
      ['김하늘', '예약 있음 · 예약 안내에 있어요', 'bg-canvas'],
      ['최유나', '12월 12일 시험 · 환자에게 안 나감', 'bg-warning-soft'],
      ['정민호', '휴대폰이 아니에요', 'bg-negative-soft'],
    ] as const) {
      expect(within(line(name)).getByText(why).className).toContain(chip)
      expect([box(name).checked, box(name).disabled], name).toEqual([false, true])
      expect(line(name).className, name).toContain('text-muted')
    }
    expect(line('박민서').className).not.toContain('text-muted')
    expect(line('김하늘').textContent).not.toContain('진료 예정일')
  })

  it('AC-11317.2 나머지는 골라져 있고, 누르면 그 차트번호로 끄고 켠다', async () => {
    const user = userEvent.setup()
    const t = setup()
    expect([box('박민서').checked, box('박민서').disabled]).toEqual([true, false])
    await user.click(box('박민서'))
    expect(t.onPick.mock.calls).toEqual([['2204', false]])
    cleanup()
    const u = setup(new Set(['2204']))
    expect(box('박민서').checked).toBe(false)
    await user.click(box('박민서'))
    expect(u.onPick.mock.calls).toEqual([['2204', true]])
    await user.click(box('김하늘'))
    expect(u.onPick).toHaveBeenCalledTimes(1)
  })
})

describe('KakaoPickPreview', () => {
  it('AC-11321.4 같은 글을 받는 분이 둘 이상이면 제목 뒤에 `(같은 글 N명)`이다. 한 분이면 없다', () => {
    const template = DEFAULT_TEMPLATES.find((t) => t.id === 'late')!
    const preview = (count: number) => <KakaoPickPreview name="문지호" count={count} day="2026-10-08" template={template} clinic={{ name: '가나정형외과의원', tel: null }} />
    const { container, rerender } = render(preview(2))
    expect(container.querySelector('p')!.textContent).toBe('문지호님께 갈 카톡 (같은 글 2명)')
    rerender(preview(1))
    expect(container.querySelector('p')!.textContent).toBe('문지호님께 갈 카톡')
  })

  it('AC-11317.1 오른쪽 미리 보기: `{이름}님께 갈 카톡`과 채운 글(예정일은 시각 없이)', () => {
    const template = DEFAULT_TEMPLATES.find((t) => t.id === 'inj')!
    const { container } = render(<KakaoPickPreview name="박민서" day="2026-12-15" template={template} clinic={{ name: '가나정형외과의원', tel: '0510000000' }} />)
    expect(screen.getByText('박민서님께 갈 카톡')).toBeTruthy()
    expect(container.textContent).toContain('안녕하세요 박민서님, 가나정형외과의원입니다.\n\n주사 치료 예정일을 알려 드립니다.\n\n▶ 예정일: 12월 15일 (화)\n\n시간을 정하시려면 051-000-0000로 전화 주세요.')
  })
})
