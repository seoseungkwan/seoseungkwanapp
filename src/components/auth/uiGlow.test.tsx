// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { PAPER_PARTS } from '@/components/ui/paperRoots'
import { LoginCard } from './LoginCard'

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// jsdom은 Tailwind의 폭 조건을 적용하지 않는다. 해당 폭에서 숨는 부분을 복사본에서만 덜어 낸다.
function visibleCard(hidden: 'lg:hidden' | 'max-lg:hidden') {
  render(<LoginCard failed={false} />)
  const card = screen.getByRole('region', { name: '로그인' }).cloneNode(true) as HTMLElement
  for (const el of card.querySelectorAll('*')) if (el.classList.contains(hidden)) el.remove()
  return card
}

it('AC-17116.1: PC 머리말 위 글과 읽는 이름, 가림 칸 두 줄과 둘째 줄 예약까지. 강조가 정확하다', () => {
  const card = visibleCard('lg:hidden')
  const heading = within(card).getByRole('heading', { level: 1, name: '오늘의 마감과 내일의 예약까지.' })
  const label = within(card).getByText('의원 운영 한눈에 보기')
  expect(label.textContent).toBe('의원 운영 한눈에 보기')
  expect(label.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  const masks = [...heading.querySelectorAll('[data-reveal]')]
  expect(masks.map((mask) => mask.textContent)).toEqual(['오늘의 마감과', '내일의 예약까지.'])
  // globals.css에서 가림 칸의 직계 자식이 움직이고 이웃한 둘째 칸에 지연을 준다.
  expect(masks[0].nextElementSibling).toBe(masks[1])
  for (const mask of masks) expect(mask.firstElementChild?.textContent).toBe(mask.textContent)
  const accents = heading.querySelectorAll('span.text-accent.whitespace-nowrap.tabular-nums')
  expect(accents).toHaveLength(1)
  expect(masks[1].contains(accents[0])).toBe(true)
  expect(accents[0].textContent).toBe('예약까지.')
})

it('AC-17116.1: PC 설명 두 줄과 구글·체험 단추, 승인·체험 안내를 그대로 보인다', () => {
  const card = visibleCard('lg:hidden')
  const lead = [
    '환자 수와 재방문 흐름을 원장님께 한 장으로 보고하세요.',
    '확인한 청구메모는 차트에 바로 입력할 수 있어요.',
  ]
  expect(lead.map((line) => within(card).getByText(line).textContent)).toEqual(lead)
  expect(within(card).getAllByRole('button').map((el) => el.textContent)).toEqual(['구글로 시작하기', '로그인 없이 체험해 보기'])
  for (const text of ['처음 가입하면 관리자 승인 후 이용할 수 있어요.', '지어낸 자료로 모든 화면을 눌러 볼 수 있어요. 설치도 필요 없어요.']) {
    expect(within(card).getByText(text).textContent).toBe(text)
  }
})

it('AC-17116.7: 좁은 창은 기존 제목과 안내·두 단추를 보이고 PC 머리말은 숨긴다', () => {
  const card = visibleCard('max-lg:hidden')
  expect(within(card).getByRole('heading', { level: 1 }).textContent).toBe('로그인')
  expect(card.textContent).not.toContain('의원 운영 한눈에 보기')
  expect(card.querySelector('[data-reveal]')).toBeNull()
  expect(within(card).getByText('구글 계정으로 로그인해요. 처음이면 가입 신청으로 이어져요.')).toBeTruthy()
  expect(within(card).getAllByRole('button').map((el) => el.textContent)).toEqual(['구글로 시작하기', '로그인 없이 체험해 보기'])
  expect(within(card).getByText('처음 가입하면 관리자가 승인한 뒤부터 쓸 수 있어요.')).toBeTruthy()
})

it('AC-17116.7: 좁은 앱 안 브라우저에서는 외부 브라우저 안내와 주소 복사·체험 단추가 남는다', () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Test KAKAOTALK')
  const card = visibleCard('max-lg:hidden')
  expect(within(card).getByText('크롬·엣지에서 열어 주세요')).toBeTruthy()
  expect(card.textContent).toContain('구글은 앱 안에서 여는 로그인을 막아요. 주소를 복사해 크롬·엣지 주소창에 붙여 넣어 주세요.')
  expect(within(card).getByText(window.location.origin + '/login')).toBeTruthy()
  expect(within(card).getAllByRole('button').map((el) => el.textContent)).toEqual(['주소 복사', '로그인 없이 체험해 보기'])
})

it('AC-17118.2: 로그인과 인증 화면 전체에서 밝은 울타리 밖의 뒤집힌 색과 overflow-hidden을 쓰지 않는다', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--', 'src/app/login', 'src/components/auth'], { encoding: 'utf8' })
    .split('\0')
    .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.') && !file.includes('/.env'))
  expect(files).toEqual(expect.arrayContaining(['src/app/login/page.tsx', 'src/components/auth/LoginCard.tsx', 'src/components/auth/numbers/Slides.tsx']))
  const problems = files.flatMap((file) =>
    classTextsOf(readFileSync(file, 'utf8'), file, PAPER_PARTS).flatMap((text) => {
      const reasons = darkBreaks(text)
      if (/(?:^|\s|:)!?overflow-hidden!?(?:\s|$)/.test(text)) reasons.push('overflow-hidden 대신 overflow-clip')
      return reasons.map((reason) => file + ' — ' + reason)
    }),
  )
  expect(problems).toEqual([])
})
