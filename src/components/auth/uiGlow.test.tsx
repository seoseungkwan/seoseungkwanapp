// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import LoginPage from '@/app/login/page'
import { classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { PAPER_PARTS } from '@/components/ui/paperRoots'
import { LoginCard } from './LoginCard'

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const loginPage = (error?: string) => LoginPage({ searchParams: Promise.resolve({ error }) })

// FOLLOWING만 있으면 두 영역이 겹치지 않고 이 순서대로 놓인다.
function expectOrder(...parts: Element[]) {
  for (let i = 1; i < parts.length; i++) {
    const labels = parts.slice(i - 1, i + 1).map((el) => el.textContent?.slice(0, 24))
    expect(parts[i - 1].compareDocumentPosition(parts[i]), labels.join(' → ')).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  }
}

it('AC-17203.1 로그인 한 바탕에 위 줄 → 왼쪽 글과 오른쪽 미리보기 → 기능 세 장 → Q 띠가 놓인다', async () => {
  const { container } = render(await loginPage())
  const pc = container.cloneNode(true) as HTMLElement
  for (const el of pc.querySelectorAll('[class~="lg:hidden"]')) el.remove()
  const page = within(pc)
  const banner = page.getByRole('banner')
  const intro = page.getByRole('region', { name: '로그인' })
  const preview = page.getByRole('complementary', { name: '미리보기' })
  const features = page.getByRole('list', { name: '함께 쓰는 기능' })
  const band = page.getByText('환자 정보는 안전한가요?').closest('[data-qband]')

  // 단추를 나란히 놓는 격자는 허용한다. 화면을 반으로 가르는 조상만 본다.
  const split = intro.closest('[class~="grid-cols-2"], [class~="lg:grid-cols-2"]')
  expect.soft(split?.className, '반반 나눔').toBeUndefined()
  expect(within(banner).getByRole('link', { name: '처음 화면으로 가기' }).getAttribute('href')).toBe('/')
  expect.soft(banner.textContent).toContain('통증 의원 관리자를 위한 AI 업무 도구')
  // 왼쪽과 오른쪽을 함께 담는 가장 안쪽 줄 바깥에 머리·기능 카드·Q 띠가 있어야 한다.
  let middle = intro.parentElement!
  while (!middle.contains(preview) && middle.parentElement) middle = middle.parentElement
  expect.soft(middle.className).toMatch(/(?:^|\s)(?:lg:)?grid-cols-\[45%_49%\](?:\s|$)/)
  expectOrder(intro, preview)
  expect(band).not.toBeNull()
  expectOrder(banner, middle, features, band!)
  expect(band?.textContent).toContain('환자 정보는 안전한가요?')
  expect(band?.textContent).toContain('환자 개인정보는 병원 PC 밖으로 나가지 않아요')
  expect(band?.textContent).toContain('환자 파일은 이 브라우저 안에서만 읽고, 서버에는 집계 숫자만 저장해요.')
  expect(band?.querySelector('svg')).toBeTruthy()
})

it('AC-17203.1 왼쪽 제목과 설명 아래에 구글과 체험 단추가 나란히 있고 그 아래에 승인 안내가 있다', async () => {
  render(await loginPage())
  const intro = within(screen.getByRole('region', { name: '로그인' }))
  const google = intro.getByRole('button', { name: '구글로 시작하기' })
  const demo = intro.getByRole('button', { name: '로그인 없이 체험해 보기' })
  const row = google.parentElement!
  const heading = intro.getByRole('heading', { level: 1 })
  expect(heading.textContent).toContain('오늘의 마감과 내일의 예약까지.')
  expectOrder(
    intro.getByText('의원 운영 한눈에 보기'),
    heading,
    intro.getByText('환자 수와 재방문 흐름을 원장님께 한 장으로 보고하세요.'),
    intro.getByText('확인한 청구메모는 차트에 바로 입력할 수 있어요.'),
    google,
    demo,
    intro.getByText('처음 가입하면 관리자 승인 후 이용할 수 있어요.'),
  )
  expect(demo.parentElement).toBe(row)
  expect(row.className).toMatch(/(?:^|\s)(?:lg:)?(?:flex|inline-flex|grid-cols-2)(?:\s|$)/)
  if (row.classList.contains('flex-col')) expect(row.classList).toContain('lg:flex-row')
  expect(row.classList).not.toContain('lg:flex-col')
  expect(google.hasAttribute('data-sheen')).toBe(true)
})

it('AC-17203.1 기능 카드 세 장에 차례대로 체험 안내와 시안의 청구메모·알림톡 설명이 있다', async () => {
  render(await loginPage())
  const list = screen.getByRole('list', { name: '함께 쓰는 기능' })
  const cards = within(list).getAllByRole('listitem')
  expect(cards).toHaveLength(3)
  expect(list.className).toMatch(/(?:^|\s)(?:lg:)?grid-cols-3(?:\s|$)/)
  const copy = [
    ['체험판 둘러보기', '지어낸 자료로 모든 화면을 눌러 볼 수 있어요. 설치도 필요 없어요.'],
    ['청구메모 자동입력', '고칠 곳을 먼저 확인하고 확인한 메모만 차트에 입력하세요.'],
    ['환자 알림톡', '연동 예정', '예약 전날 환자에게 내원 시간을 알려드려요.'],
  ]
  // 시안의 줄바꿈(<br>)은 textContent에 공백을 남기지 않는다.
  cards.forEach((card, i) => {
    expect(card.matches('[data-track]') || !!card.querySelector('[data-track]'), copy[i][0]).toBe(true)
    for (const text of copy[i]) expect(card.textContent?.replace(/\s/g, '')).toContain(text.replace(/\s/g, ''))
  })
})

it('AC-17203.1 처음 화면 링크와 미리보기 탭·앞 장·멈추기·다시 재생·다음 장 이름을 유지한다', async () => {
  render(await loginPage())
  expect(screen.getByRole('link', { name: '처음 화면으로 가기' }).getAttribute('href')).toBe('/')
  const preview = within(screen.getByRole('complementary', { name: '미리보기' }))
  for (const name of ['의원 통계', '원장님 보고 예시']) expect(preview.getByRole('tab', { name })).toBeTruthy()
  for (const name of ['앞 장', '다음 장']) expect(preview.getByRole('button', { name })).toBeTruthy()
  fireEvent.click(preview.getByRole('button', { name: '멈추기' }))
  expect(preview.getByRole('button', { name: '다시 재생' })).toBeTruthy()
})

it('AC-17203.1 콜백 실패 때 다시 시작, 앱 안에서는 주소 복사, 두 경우 모두 체험 단추가 남는다', async () => {
  const failed = render(await loginPage('1'))
  expect(screen.getByRole('button', { name: '다시 구글로 시작하기' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '로그인 없이 체험해 보기' })).toBeTruthy()
  failed.unmount()
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Test KAKAOTALK')
  render(await loginPage())
  expect(screen.getByRole('button', { name: '주소 복사' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '로그인 없이 체험해 보기' })).toBeTruthy()
})

it('AC-17203.2 빛 무대와 숨쉬는 빛이 있고 먼지 72개의 style은 서버와 브라우저에서 같다', async () => {
  const server = document.createElement('div')
  server.innerHTML = renderToStaticMarkup(await loginPage())
  const { container } = render(await loginPage())
  expect.soft(container.querySelector('[data-roam]'), '빛 무대').not.toBeNull()
  expect(container.querySelector('[data-login-glow]'), '숨쉬는 빛').not.toBeNull()
  const dust = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-drift]')].map((el) => el.style)
  const particles = dust(container)
  expect(particles).toHaveLength(72)
  expect(particles.every(({ left, top }) => left && top)).toBe(true)
  expect(new Set(particles.map(({ left, top }) => `${left},${top}`)).size).toBe(72)
  expect(particles.map((style) => style.cssText)).toEqual(dust(server).map((style) => style.cssText))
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
