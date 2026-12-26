// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RevisitCounts, RevisitPlan, RevisitRun } from '@/types/revisit'
import { withoutFolds } from '@/components/ui/folds.test.data'
import { ErrorBox, OldBox } from './ErrorBox'
import { FirstBlock } from './FirstBlock'
import { KeySteps } from './KeySteps'
import { PrivacyNote } from './PrivacyNote'
import { RunActions } from './RunActions'
import { RunRecords } from './RunRecords'
import { LastRun, RunTiles } from './RunTiles'
import { NoKeyBand, OldBand, StatusBand } from './StatusBand'
import { WhenCard } from './WhenCard'

// 넣기 화면 조각(spec revisit-sync REQ-9702~9707, design.md 3-8 · 9절, 시안 docs/mockups/revisit-sync ?s=nokey|helper|first|on|err-key|err-ip|err-helper).
// 조각은 받은 숫자 · 날짜 · 번호만 그린다(환자 값 없음, AC-9719.2). 글은 명세 글자 그대로다. 날짜 · 번호 · 숫자는 모두 지어낸 값이다

afterEach(cleanup)

const T = '2026-12-01'
const PC = 'a1b2c3d4e5f60718'
const ZERO: RevisitCounts = { picked: 0, created: 0, updated: 0, same: 0, noPhone: 0, rejected: 0, duplicate: 0, tagOnly: 0 }

function plan(over: Partial<RevisitPlan> = {}): RevisitPlan {
  return {
    enabled: true,
    autoOn: true,
    firstOpenOn: true,
    eveningOn: true,
    eveningAt: '19:30',
    pcTag: PC,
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
    today: T,
    tags: [],
    ...over,
  }
}

let seq = 0
function run(over: Partial<RevisitRun> = {}): RevisitRun {
  seq += 1
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    kind: 'open',
    from: '2026-11-30',
    to: '2026-11-30',
    startedAt: '2026-12-01T08:46:00+09:00',
    beatAt: '2026-12-01T08:47:00+09:00',
    finishedAt: '2026-12-01T08:47:00+09:00',
    stopped: false,
    error: null,
    planned: 64,
    plannedVisit: 43,
    plannedTagOnly: 21,
    batchesTotal: 1,
    batchesDone: 1,
    counts: { ...ZERO, picked: 64, created: 9, updated: 52, noPhone: 2, rejected: 1, tagOnly: 21 },
    tagCounts: {},
    ...over,
  }
}

// 보이는 글: 칸(span · p · 단추 …) 사이는 띄우고, 글 안의 굵게 · 단추 모양 글 · 작은 글(b · kbd · small)은 붙여 읽는다
const INLINE = new Set(['B', 'KBD', 'SMALL', 'STRONG', 'EM'])
function words(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (!(node instanceof Element)) return ''
  const inner = [...node.childNodes].map(words).join('')
  return INLINE.has(node.tagName) ? inner : ` ${inner} `
}
const text = (el: Element | null) => (el ? words(el) : '').replace(/\s+/g, ' ').trim()
const bolds = (el: Element) => [...el.querySelectorAll('b')].map((b) => b.textContent)
const noop = () => undefined

describe('띠 — NoKeyBand · OldBand · StatusBand (AC-9703.1 · AC-9704.1 · AC-9704.2 · AC-9704.3 · AC-9704.4 · AC-9704.7 · 9절)', () => {
  it('AC-9703.1: 열쇠 아직 — 빨간 띠 "아직 이어지지 않았어요"(굵게) · 리비짓 열쇠를 넣어야 해요 + 오른쪽 처음 한 번만 해요 …', () => {
    const { container } = render(<NoKeyBand />)
    const band = container.firstElementChild as HTMLElement
    expect(text(band)).toBe('아직 이어지지 않았어요 · 리비짓 열쇠를 넣어야 해요 처음 한 번만 해요 · 원장 계정으로 비트 PC에서')
    expect(bolds(band)).toEqual(['아직 이어지지 않았어요'])
    expect(band.className).toContain('bg-negative-soft')
  })

  it('AC-9704.4: 옛 판 — 안 됨(굵게) · 도우미 업데이트 필요 + 넣는 PC: 이 PC (비트 도우미 {판})', () => {
    const { container } = render(<OldBand helperVersion="0.15.0" />)
    expect(text(container)).toBe('안 됨 · 도우미 업데이트 필요 넣는 PC: 이 PC (비트 도우미 0.15.0)')
    expect(bolds(container)).toEqual(['안 됨', '이 PC'])
  })

  it('AC-9704.1: 이 PC · 오류 없음 — 연결됨 · 리비짓 병원 번호 · 마지막 연결 시험 · 넣는 PC: 이 PC · [연결 시험] · [열쇠 바꾸기](열쇠 그림)', async () => {
    const onPing = vi.fn()
    const onLink = vi.fn()
    const { container } = render(<StatusBand plan={plan()} side="this" firstRunning={false} actionsOn onPing={onPing} onLink={onLink} />)
    expect(text(container)).toBe('연결됨 리비짓 병원 번호 123 마지막 연결 시험 12월 1일 08:46 넣는 PC: 이 PC · 열쇠는 이 PC에만 있어요 연결 시험 열쇠 바꾸기')
    expect(bolds(container)).toEqual(['연결됨', '123', '이 PC'])
    const relink = screen.getByRole('button', { name: '열쇠 바꾸기' })
    expect(relink.querySelector('svg')).not.toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '연결 시험' }))
    await userEvent.click(relink)
    expect(onPing).toHaveBeenCalledTimes(1)
    expect(onLink).toHaveBeenCalledTimes(1)
  })

  it('AC-9704.1: 처음 1년 넣는 중이면 연결됨 뒤 " · 처음 1년 넣는 중", 연결 시험한 때가 없으면 그 칸이 없다', () => {
    const { container } = render(<StatusBand plan={plan({ testedAt: null })} side="this" firstRunning actionsOn onPing={noop} onLink={noop} />)
    expect(text(container)).toContain('연결됨 · 처음 1년 넣는 중 리비짓 병원 번호 123 넣는 PC')
    expect(text(container)).not.toContain('마지막 연결 시험')
  })

  it('AC-9704.7: 넣는 PC가 아니면 넣는 PC: 다른 PC이고 [연결 시험] · [열쇠 바꾸기]는 aria-disabled(눌러도 부르지 않음)', async () => {
    const onPing = vi.fn()
    const { container } = render(<StatusBand plan={plan()} side="other" firstRunning={false} actionsOn={false} onPing={onPing} onLink={noop} />)
    expect(text(container)).toContain('넣는 PC: 다른 PC')
    expect(text(container)).not.toContain('열쇠는 이 PC에만 있어요')
    for (const name of ['연결 시험', '열쇠 바꾸기']) expect(screen.getByRole('button', { name }).getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(screen.getByRole('button', { name: '연결 시험' }))
    expect(onPing).not.toHaveBeenCalled()
  })

  it('AC-9704.1: 이 PC인지 아직 묻는 중이면 넣는 PC 칸을 그리지 않는다', () => {
    const { container } = render(<StatusBand plan={plan()} side={null} firstRunning={false} actionsOn={false} onPing={noop} onLink={noop} />)
    expect(text(container)).not.toContain('넣는 PC')
  })

  it.each([
    ['E-REVISIT-KEY', '안 됨 · 열쇠를 받지 않음 · 08:47 리비짓 병원 번호 123 넣는 PC: 이 PC · 열쇠는 이 PC에만 있어요'],
    ['E-REVISIT-IP', '안 됨 · 인터넷 주소가 막힘 · 08:47 리비짓 병원 번호 123 넣는 PC: 이 PC · 열쇠는 이 PC에만 있어요'],
    ['E-REVISIT-HOSPITAL', '안 됨 · 병원 번호가 맞지 않음 · 08:47 리비짓 병원 번호 123 넣는 PC: 이 PC · 열쇠는 이 PC에만 있어요'],
  ] as const)('AC-9704.2 · AC-9704.3 · 9절: 멈춤 %s — 빨간 띠, 단추는 띠에 없고 오류 상자에 있다', (code, want) => {
    const { container } = render(
      <StatusBand plan={plan({ stopError: code, stopAt: '2026-12-01T08:47:00+09:00' })} side="this" firstRunning={false} actionsOn onPing={noop} onLink={noop} />,
    )
    const band = container.firstElementChild as HTMLElement
    expect(text(band)).toBe(want)
    expect(bolds(band)).toEqual(['안 됨', '123', '이 PC'])
    expect(band.className).toContain('bg-negative-soft')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('오류 상자 — ErrorBox · OldBox (AC-9704.2 · AC-9704.3 · AC-9704.4 · AC-9704.6 · 9절)', () => {
  const STOP = '2026-12-01T08:47:00+09:00'

  it('AC-9704.2: E-REVISIT-KEY 상자 — 제목 · 넣기 멈춤 · 글 · 차례 둘 · 이어 넣는 글(through_day) · [열쇠 다시 넣기] [연결 시험] · 번호', async () => {
    const onPing = vi.fn()
    const onLink = vi.fn()
    const { container } = render(<ErrorBox plan={plan({ stopError: 'E-REVISIT-KEY', stopAt: STOP })} actionsOn onPing={onPing} onLink={onLink} />)
    expect(screen.getByRole('heading', { name: '리비짓이 열쇠를 받지 않았어요' })).toBeTruthy()
    expect(text(container)).toContain('넣기 멈춤')
    expect(text(container)).toContain('오늘 08:47에 넣으려 했는데 리비짓이 이 열쇠를 받지 않았어요. 리비짓 원장 계정에서 열쇠를 지웠거나 새로 만들었을 때 그래요.')
    expect([...container.querySelectorAll('ol > li')].map(text)).toEqual([
      '리비짓 원장 계정의 Open API 화면에서 열쇠가 있는지 봐요. 없으면 새로 만들어요.',
      '비트 PC에서 [열쇠 다시 넣기] → 뜬 창에 새 Client ID · Client Secret을 넣고 [연결 시험] → [저장].',
    ])
    expect(text(container)).toContain('11월 29일(일)까지 온 분은 리비짓에 그대로 있어요. 열쇠를 고치면 멈춘 날부터 이어 넣어요.')
    expect(text(container)).toContain('번호 E-REVISIT-KEY')
    const relink = screen.getByRole('button', { name: '열쇠 다시 넣기' })
    expect(relink.querySelector('svg')).not.toBeNull()
    await userEvent.click(relink)
    await userEvent.click(screen.getByRole('button', { name: '연결 시험' }))
    expect(onLink).toHaveBeenCalledTimes(1)
    expect(onPing).toHaveBeenCalledTimes(1)
  })

  it('AC-9704.2: 멈춘 때가 오늘이 아니면 "오늘" 대신 그 날 · 시각, through_day가 없으면 이어 넣는 글이 없다', () => {
    const { container } = render(
      <ErrorBox plan={plan({ stopError: 'E-REVISIT-KEY', stopAt: '2026-11-30T19:30:00+09:00', throughDay: null })} actionsOn onPing={noop} onLink={noop} />,
    )
    expect(text(container)).toContain('11월 30일 19:30에 넣으려 했는데')
    expect(text(container)).not.toContain('까지 온 분은')
  })

  it('AC-9704.3: E-REVISIT-IP 상자 — 제목 · 넣기 멈춤 · 글 · 차례 셋 · [연결 시험] · 번호(열쇠 단추 없음)', () => {
    const { container } = render(<ErrorBox plan={plan({ stopError: 'E-REVISIT-IP', stopAt: STOP })} actionsOn onPing={noop} onLink={noop} />)
    expect(screen.getByRole('heading', { name: '리비짓이 이 의원 인터넷 주소(IP)를 막았어요' })).toBeTruthy()
    expect(text(container)).toContain('리비짓 열쇠에는 들어올 수 있는 인터넷 주소(허용 IP)가 정해져 있어요. 인터넷 회사가 의원 주소를 바꾸면 이럴 수 있어요.')
    expect([...container.querySelectorAll('ol > li')].map(text)).toEqual([
      '비트 PC 인터넷 창에서 네이버에 ‘내 IP’를 찾아 나온 숫자를 적어요.',
      '리비짓 원장 계정의 Open API 화면 › 허용 IP에 그 숫자를 더해요.',
      '여기서 [연결 시험]을 눌러요. 되면 멈춘 날부터 이어 넣어요.',
    ])
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['연결 시험'])
    expect(text(container)).toContain('번호 E-REVISIT-IP')
  })

  it('9절: E-REVISIT-HOSPITAL 상자 — 제목 · 글 · 차례 하나 · [열쇠 다시 넣기] [연결 시험] · 번호', () => {
    const { container } = render(<ErrorBox plan={plan({ stopError: 'E-REVISIT-HOSPITAL', stopAt: STOP })} actionsOn onPing={noop} onLink={noop} />)
    expect(screen.getByRole('heading', { name: '리비짓이 이 열쇠로 넣는 것을 막았어요' })).toBeTruthy()
    expect(text(container)).toContain('넣기 멈춤')
    expect(text(container)).toContain('열쇠에서 읽은 리비짓 병원 번호가 이 의원 리비짓과 다를 때 그래요.')
    expect([...container.querySelectorAll('ol > li')].map(text)).toEqual(['[열쇠 바꾸기] → 뜬 창에서 리비짓 병원 번호를 고치고 [연결 시험] → [저장].'])
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['열쇠 다시 넣기', '연결 시험'])
    expect(text(container)).toContain('번호 E-REVISIT-HOSPITAL')
  })

  it('AC-9704.7: 넣는 PC가 아니면 상자 단추가 aria-disabled이고 눌러도 부르지 않는다', async () => {
    const onLink = vi.fn()
    render(<ErrorBox plan={plan({ stopError: 'E-REVISIT-KEY', stopAt: STOP })} actionsOn={false} onPing={noop} onLink={onLink} />)
    for (const button of screen.getAllByRole('button')) expect(button.getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(screen.getByRole('button', { name: '열쇠 다시 넣기' }))
    expect(onLink).not.toHaveBeenCalled()
  })

  it('AC-9704.4: 옛 판 상자 — 노란 상자 · 칩 · 판 글(굵게 0.16.0 · 0.6.0) · 차례 셋 · [자료실 열기](/library) · [열쇠 넣기](aria-disabled) · 도우미가 옛 판이면 E-HELPER-OLD', () => {
    const { container } = render(<OldBox pc={{ state: 'old', helper: true, extension: true, helperVersion: '0.15.0', extensionVersion: '0.5.0' }} />)
    const box = container.firstElementChild as HTMLElement
    expect(box.className).toContain('bg-warning-soft')
    expect(screen.getByRole('heading', { name: '비트 PC 도우미가 옛 판이에요' })).toBeTruthy()
    expect(text(box)).toContain('도우미 업데이트 필요')
    expect(text(box)).toContain('리비짓 넣기는 도우미 0.16.0 · 확장 0.6.0부터 돼요. 이 PC는 도우미 0.15.0 · 확장 0.5.0이에요. 업데이트하기 전에는 열쇠를 넣을 수 없어요.')
    expect(bolds(box)).toContain('도우미 0.16.0 · 확장 0.6.0')
    expect([...box.querySelectorAll('ol > li')].map(text)).toEqual([
      '[자료실 열기]에서 새 도우미와 확장 zip을 받아요.',
      '설치 안내대로 설치하고 크롬을 다시 켜요.',
      '이 화면으로 돌아와 [열쇠 넣기]를 눌러요.',
    ])
    const library = screen.getByRole('link', { name: '자료실 열기' })
    expect(library.getAttribute('href')).toBe('/library')
    expect(library.querySelector('svg')).not.toBeNull()
    expect(screen.getByRole('button', { name: '열쇠 넣기' }).getAttribute('aria-disabled')).toBe('true')
    expect(text(box)).toContain('번호 E-HELPER-OLD')
  })

  it('AC-9704.4: 확장만 옛 판이면 번호 E-EXT-OLD, 판 글자를 모르면 —', () => {
    const { container } = render(<OldBox pc={{ state: 'old', helper: false, extension: true, helperVersion: '0.16.0', extensionVersion: null }} />)
    expect(text(container)).toContain('이 PC는 도우미 0.16.0 · 확장 —이에요.')
    expect(text(container)).toContain('번호 E-EXT-OLD')
    expect(text(container)).not.toContain('E-HELPER-OLD')
  })
})

describe('열쇠 차례 — KeySteps (AC-9703.1 · AC-9703.2 · AC-9703.4)', () => {
  it('AC-9703.1: 차례 넷 제목 · 글 그대로, 1의 "열쇠 만들기"는 단추 모양 글(kbd)', () => {
    const { container } = render(<KeySteps canLink waiting={false} onLink={noop} />)
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['리비짓에서 열쇠 만들기', '비트 PC에 열쇠 넣기', '꼬리표 보기', '처음 1년 넣기'])
    expect([...container.querySelectorAll('ol > li')].map(text)).toEqual([
      '리비짓에 원장 계정으로 로그인해 Open API 화면을 열어요.',
      '열쇠 만들기를 누르면 Client ID와 Client Secret 두 개가 나와요. Client Secret은 한 번만 보이니 창을 닫지 말고 2번으로 가요.',
      '허용 IP에 이 의원 인터넷 주소를 넣어요. 주소는 비트 PC 인터넷 창에서 네이버에 ‘내 IP’를 찾으면 나와요.',
    ])
    expect(container.querySelector('kbd')?.textContent).toBe('열쇠 만들기')
    expect(text(container)).toContain(
      '[열쇠 넣기]를 누르면 비트 PC 화면에 도우미 창이 떠요. 두 개를 붙여 넣고 [연결 시험] → [저장]을 눌러요. 열쇠는 그 PC에만 잠가 두고 웹앱 · 서버로는 보내지 않아요.',
    )
    expect(text(container)).toContain('처음 꼬리표 3개(F/U · 정기주사 · 장기미방문)가 있어요. 위 [꼬리표]에서 더하고 고치고 지울 수 있어요.')
    expect(text(container)).toContain(
      '열쇠를 저장하면 처음 1년 넣기가 바로 시작돼요. 지난 1년 동안 온 분을 500명씩 나눠 넣어요(20분쯤). 그 뒤로는 날마다 그날 온 분만 넣어요.',
    )
    expect(text(container)).toContain('비트 도우미가 있는 이 PC에서만 할 수 있어요')
  })

  it('AC-9703.1: "열쇠 만들기" 단추 모양 글(kbd)은 고정폭이 아니라 앱 글꼴(font-sans)이다', () => {
    const { container } = render(<KeySteps canLink waiting={false} onLink={noop} />)
    const kbd = container.querySelector('kbd')!
    expect(kbd.className.split(' ')).toContain('font-sans')
    expect(kbd.className).not.toMatch(/font-mono/)
  })

  it('AC-9703.1: [열쇠 넣기]는 열쇠 그림이고 누르면 부른다', async () => {
    const onLink = vi.fn()
    render(<KeySteps canLink waiting={false} onLink={onLink} />)
    const button = screen.getByRole('button', { name: '열쇠 넣기' })
    expect(button.querySelector('svg')).not.toBeNull()
    expect(button.getAttribute('aria-disabled')).not.toBe('true')
    await userEvent.click(button)
    expect(onLink).toHaveBeenCalledTimes(1)
  })

  it('AC-9703.4: 도우미가 없으면 [열쇠 넣기]는 aria-disabled이고 옆 글은 그대로', async () => {
    const onLink = vi.fn()
    const { container } = render(<KeySteps canLink={false} waiting={false} onLink={onLink} />)
    const button = screen.getByRole('button', { name: '열쇠 넣기' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(button)
    expect(onLink).not.toHaveBeenCalled()
    expect(text(container)).toContain('비트 도우미가 있는 이 PC에서만 할 수 있어요')
  })

  it('AC-9703.2: 도우미 창을 기다리는 동안 [열쇠 넣기]는 aria-disabled, 옆 글은 도는 그림 + 띄웠어요 글', () => {
    const { container } = render(<KeySteps canLink waiting onLink={noop} />)
    expect(screen.getByRole('button', { name: '열쇠 넣기' }).getAttribute('aria-disabled')).toBe('true')
    expect(text(container)).toContain('비트 PC 화면에 도우미 창을 띄웠어요. 창에서 열쇠를 넣고 [저장]을 눌러 주세요.')
    expect(container.querySelector('.bit-read-spin')).not.toBeNull()
    expect(text(container)).not.toContain('비트 도우미가 있는 이 PC에서만 할 수 있어요')
  })
})

describe('마지막 넣기 · 네 칸 — LastRun · RunTiles (AC-9705.1 · AC-9705.2 · AC-9705.6)', () => {
  it('AC-9705.1: 마지막 넣기 줄 — 때 · 온 날 굵게', () => {
    const { container } = render(<LastRun runs={[run()]} />)
    expect(text(container)).toBe('마지막으로 넣은 때 12월 1일 08:47 · 그날 처음 열 때 · 11월 30일 (월)에 온 분')
    expect(bolds(container)).toEqual(['12월 1일 08:47', '11월 30일 (월)'])
  })

  it('AC-9705.1: 그 뒤 오류로 끝난 넣기가 있으면 끝에 칩 "그 뒤로 못 넣음"', () => {
    const ok = run({ kind: 'evening', from: '2026-11-29', to: '2026-11-29', finishedAt: '2026-11-29T19:30:00+09:00' })
    const { container } = render(<LastRun runs={[run({ error: 'E-REVISIT-KEY' }), ok]} />)
    expect(text(container)).toBe('마지막으로 넣은 때 11월 29일 19:30 · 저녁 넣기 · 11월 29일 (일)에 온 분 그 뒤로 못 넣음')
  })

  it('AC-9705.1: 끝난 기록이 없으면 "아직 넣지 않았어요."', () => {
    const { container } = render(<LastRun runs={[run({ finishedAt: null })]} />)
    expect(text(container)).toBe('아직 넣지 않았어요.')
  })

  it('AC-9705.2 · AC-9705.6: 네 칸 — 이름 · 숫자(쉼표) + 명 · 아래 글, 뺀 분 칸은 살펴볼 칸(주황 테두리)', () => {
    const counts = { ...ZERO, created: 5961, updated: 1200, same: 3, noPhone: 250, rejected: 3, tagOnly: 1021 }
    const { container } = render(<RunTiles counts={counts} />)
    const tiles = [...container.firstElementChild!.children]
    expect(tiles.map(text)).toEqual([
      '보낸 분 7,417명 그 가운데 꼬리표만 바뀐 분 1,021',
      '넣은 분 (새로) 5,961명 리비짓에 처음 생긴 분',
      '고친 분 1,200명 마지막 내원일 · 꼬리표 등을 고침',
      '뺀 분 253명 휴대폰 없음 250 · 리비짓이 안 받음 3',
    ])
    // 시안 B 숫자 카드(ui-mockb AC-17208.1): 살펴볼 칸은 주황 테두리(ds.edge.attention)
    expect(tiles[3].className).toContain('border-warning-edge')
    expect(tiles[0].className).not.toContain('border-warning-edge')
  })
})

describe('처음 1년 — FirstBlock (AC-9706.2 · AC-9706.3 · AC-9706.5 · 9절)', () => {
  const NOW = new Date('2026-12-01T14:12:00+09:00')
  const numbers = {
    planned: 6214,
    sent: 2500,
    batchesDone: 5,
    batchesTotal: 13,
    startedAt: '2026-12-01T14:02:00+09:00',
    counts: { ...ZERO, created: 2431, noPhone: 66, rejected: 3 },
  }

  it('AC-9706.2: 넣는 중 — 제목 · 기간 글(수 굵게) · 진행 막대 aria · 보냄/미리 센 수(굵게) · 묶음 · 남은 시간 · 숫자 · 글 · [멈추기]', async () => {
    const onStop = vi.fn()
    const { container } = render(
      <FirstBlock
        view={{ state: 'running', from: '2025-12-02', to: T, numbers, reading: false, stopping: false }}
        now={NOW}
        canStop
        canResume={false}
        onStop={onStop}
        onResume={noop}
      />,
    )
    expect(screen.getByRole('heading', { name: '처음 1년 넣는 중' })).toBeTruthy()
    expect(text(container)).toContain('2025년 12월 2일 ~ 2026년 12월 1일에 온 분 6,214명을 500명씩 넣고 있어요')
    const bar = screen.getByRole('progressbar')
    expect(bar.getAttribute('aria-valuemin')).toBe('0')
    expect(bar.getAttribute('aria-valuemax')).toBe('6214')
    expect(bar.getAttribute('aria-valuenow')).toBe('2500')
    expect(bolds(container)).toEqual(['6,214명', '2,500 / 6,214명'])
    // 10분에 5묶음 → 남은 8묶음은 16분
    expect(text(container)).toContain('묶음 5 / 13 · 남은 시간 16분쯤')
    expect(text(container)).toContain('새로 2,431 · 고침 0 · 뺀 분 69 (휴대폰 번호 없음 66 · 리비짓이 받지 않음 3)')
    expect(text(container)).toContain('비트 PC에서 웹앱을 닫으면 멈추고, 다시 열면 멈춘 묶음부터 이어 넣어요. 진료 중에도 넣을 수 있지만 비트가 조금 느려질 수 있어요.')
    await userEvent.click(screen.getByRole('button', { name: '멈추기' }))
    expect(onStop).toHaveBeenCalledTimes(1)
  })

  it('9절: 끝낸 묶음이 0이면 남은 시간 세는 중', () => {
    const { container } = render(
      <FirstBlock
        view={{ state: 'running', from: '2025-12-02', to: T, numbers: { ...numbers, batchesDone: 0, sent: 0 }, reading: false, stopping: false }}
        now={NOW}
        canStop
        canResume={false}
        onStop={noop}
        onResume={noop}
      />,
    )
    expect(text(container)).toContain('묶음 0 / 13 · 남은 시간 세는 중')
  })

  it('AC-9706.2: 미리 세기 전(이 화면이 막 시작)이면 숫자 대신 도는 그림 + 넣는 중… 비트에서 읽는 중', () => {
    const { container } = render(
      <FirstBlock view={{ state: 'running', from: '2025-12-02', to: T, numbers: null, reading: true, stopping: false }} now={NOW} canStop canResume={false} onStop={noop} onResume={noop} />,
    )
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(text(container)).toContain('넣는 중… 비트에서 읽는 중')
    expect(container.querySelector('.bit-read-spin')).not.toBeNull()
  })

  it('AC-9706.3 · AC-9704.7: [멈추기]는 멈추는 중이거나 넣는 PC가 아니면 aria-disabled(눌러도 부르지 않음)', async () => {
    const onStop = vi.fn()
    render(
      <FirstBlock view={{ state: 'running', from: '2025-12-02', to: T, numbers, reading: false, stopping: true }} now={NOW} canStop={false} canResume={false} onStop={onStop} onResume={noop} />,
    )
    const stop = screen.getByRole('button', { name: '멈추기' })
    expect(stop.getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(stop)
    expect(onStop).not.toHaveBeenCalled()
  })

  it('AC-9706.3 · 9절: 멈춤 — 제목 처음 1년 넣기 멈춤 · 글 · [이어 넣기](남은 시간 없음)', async () => {
    const onResume = vi.fn()
    const { container } = render(
      <FirstBlock
        view={{ state: 'paused', from: '2025-12-02', to: T, numbers: { ...numbers, batchesDone: 6, sent: 3000 }, reading: false, stopping: false }}
        now={NOW}
        canStop={false}
        canResume
        onStop={noop}
        onResume={onResume}
      />,
    )
    expect(screen.getByRole('heading', { name: '처음 1년 넣기 멈춤' })).toBeTruthy()
    expect(text(container)).toContain('[이어 넣기]를 누르거나 내일 처음 열 때 이어 넣어요.')
    expect(text(container)).toContain('묶음 6 / 13')
    expect(text(container)).not.toContain('남은 시간')
    expect(screen.queryByRole('button', { name: '멈추기' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '이어 넣기' }))
    expect(onResume).toHaveBeenCalledTimes(1)
  })

  it('AC-9706.2 · AC-9706.3 · 9절: 오류로 멈춤 — 제목 처음 1년 넣기 멈춤 · 넣지 못했어요 — 까닭 (번호) 글 · [이어 넣기] · [멈추기] 없음', async () => {
    const onResume = vi.fn()
    const { container } = render(
      <FirstBlock
        view={{ state: 'failed', code: 'E-REVISIT-NET', from: '2025-12-02', to: T, numbers: null, reading: false, stopping: false }}
        now={NOW}
        canStop
        canResume
        onStop={noop}
        onResume={onResume}
      />,
    )
    expect(screen.getByRole('heading', { name: '처음 1년 넣기 멈춤' })).toBeTruthy()
    expect(text(container)).toBe('처음 1년 넣기 멈춤 넣지 못했어요 — 리비짓에 닿지 못함 (E-REVISIT-NET). [이어 넣기]를 누르거나 30분 뒤 저절로 이어 넣어요. 이어 넣기')
    expect(screen.queryByRole('button', { name: '멈추기' })).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '이어 넣기' }))
    expect(onResume).toHaveBeenCalledTimes(1)
  })

  it('AC-9706.2 · 9절: 오류 멈춤의 그 밖 번호는 까닭 "오류"', () => {
    const { container } = render(
      <FirstBlock
        view={{ state: 'failed', code: 'E-BRIDGE-REJECTED', from: '2025-12-02', to: T, numbers: null, reading: false, stopping: false }}
        now={NOW}
        canStop={false}
        canResume
        onStop={noop}
        onResume={noop}
      />,
    )
    expect(text(container)).toContain('넣지 못했어요 — 오류 (E-BRIDGE-REJECTED). [이어 넣기]를 누르거나 30분 뒤 저절로 이어 넣어요.')
  })

  it('AC-9706.2 · 9절: 한 번도 시작하지 못함 — 제목 처음 1년 넣기 기다림 · 글 · [이어 넣기](넣는 PC가 아니면 aria-disabled) · [멈추기] 없음', async () => {
    const onResume = vi.fn()
    const { container, rerender } = render(
      <FirstBlock view={{ state: 'waiting', from: '2025-12-02', to: T, numbers: null, reading: false, stopping: false }} now={NOW} canStop canResume onStop={noop} onResume={onResume} />,
    )
    expect(screen.getByRole('heading', { name: '처음 1년 넣기 기다림' })).toBeTruthy()
    expect(text(container)).toBe('처음 1년 넣기 기다림 잠시 뒤 저절로 시작해요. 바로 하려면 [이어 넣기]를 눌러 주세요. 이어 넣기')
    expect(screen.queryByRole('button', { name: '멈추기' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '이어 넣기' }))
    expect(onResume).toHaveBeenCalledTimes(1)
    rerender(
      <FirstBlock
        view={{ state: 'waiting', from: '2025-12-02', to: T, numbers: null, reading: false, stopping: false }}
        now={NOW}
        canStop={false}
        canResume={false}
        onStop={noop}
        onResume={onResume}
      />,
    )
    const resume = screen.getByRole('button', { name: '이어 넣기' })
    expect(resume.getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(resume)
    expect(onResume).toHaveBeenCalledTimes(1)
  })

  it('AC-9706.2: 기다림인데 앞서 넣던 숫자가 있으면(소식이 끊긴 기록) 막대 · 묶음 수를 두고 남은 시간은 없다', () => {
    const { container } = render(
      <FirstBlock view={{ state: 'waiting', from: '2025-12-02', to: T, numbers, reading: false, stopping: false }} now={NOW} canStop={false} canResume onStop={noop} onResume={noop} />,
    )
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2500')
    expect(text(container)).toContain('묶음 5 / 13')
    expect(text(container)).not.toContain('남은 시간')
  })

  it('AC-9706.5: 끝 — 상자 대신 한 줄 "처음 1년 넣기 끝"(체크 그림) · 때(요일, 굵게) · 보냄 (새로 · 뺀 분)', () => {
    const { container } = render(
      <FirstBlock
        view={{ state: 'done', finishedAt: '2026-11-28T13:10:00+09:00', counts: { ...ZERO, created: 5961, noPhone: 250, rejected: 3 } }}
        now={NOW}
        canStop={false}
        canResume={false}
        onStop={noop}
        onResume={noop}
      />,
    )
    expect(text(container)).toBe('처음 1년 넣기 끝 11월 28일 (토) 13:10 · 6,214명 (새로 5,961 · 뺀 분 253)')
    expect(bolds(container)).toEqual(['11월 28일 (토) 13:10'])
    expect(container.querySelector('svg')).not.toBeNull()
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('AC-9706.5: 처음 1년 기록이 최근 기록 밖이면 때만', () => {
    const { container } = render(
      <FirstBlock view={{ state: 'done', finishedAt: '2026-11-28T13:10:00+09:00', counts: null }} now={NOW} canStop={false} canResume={false} onStop={noop} onResume={noop} />,
    )
    expect(text(container)).toBe('처음 1년 넣기 끝 11월 28일 (토) 13:10')
  })
})

describe('[지금 넣기] — RunActions (AC-9705.3 · AC-9705.4 · 9절)', () => {
  const counts = { ...ZERO, created: 7, updated: 44, noPhone: 1 }

  it('AC-9705.3: 누를 수 있으면 올리기 그림 단추 · 옆 글, 오른쪽 끝 리비짓 환자 목록 열기(새 창 · noopener)', async () => {
    const onRun = vi.fn()
    const { container } = render(<RunActions can hint="오늘 지금까지 온 분 + 꼬리표가 바뀐 분을 바로 넣어요" running={null} line={null} onRun={onRun} />)
    const button = screen.getByRole('button', { name: '지금 넣기' })
    expect(button.querySelector('svg')).not.toBeNull()
    expect(text(container)).toContain('오늘 지금까지 온 분 + 꼬리표가 바뀐 분을 바로 넣어요')
    const link = screen.getByRole('link', { name: '리비짓 환자 목록 열기' })
    expect(link.getAttribute('href')).toBe('https://re-visit.kr')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    await userEvent.click(button)
    expect(onRun).toHaveBeenCalledTimes(1)
  })

  it('AC-9705.3: 막히면 aria-disabled · 그 글이고 눌러도 부르지 않는다', async () => {
    const onRun = vi.fn()
    const { container } = render(<RunActions can={false} hint="처음 1년 넣기가 끝나면 쓸 수 있어요" running={null} line={null} onRun={onRun} />)
    const button = screen.getByRole('button', { name: '지금 넣기' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(button)
    expect(onRun).not.toHaveBeenCalled()
    expect(text(container)).toContain('처음 1년 넣기가 끝나면 쓸 수 있어요')
  })

  it('AC-9705.4: 넣는 동안 단추는 aria-disabled이고 도는 그림 + 미리 세기 숫자 줄, 그 전에는 9절 글', () => {
    const progress = { phase: 'push' as const, visit: 37, tagOnly: 15, planned: 52, batchesDone: 0, batchesTotal: 1, counts: ZERO }
    const { container, rerender } = render(<RunActions can hint="오늘" running={{ progress }} line={null} onRun={noop} />)
    expect(screen.getByRole('button', { name: '지금 넣기' }).getAttribute('aria-disabled')).toBe('true')
    expect(text(container)).toContain('넣는 중… 오늘 온 분 37명 + 꼬리표가 바뀐 분 15명 · 묶음 1 / 1')
    expect(container.querySelector('.bit-read-spin')).not.toBeNull()
    rerender(<RunActions can hint="오늘" running={{ progress: null }} line={null} onRun={noop} />)
    expect(text(container)).toContain('넣는 중… 비트에서 읽는 중')
    rerender(<RunActions can hint="오늘" running={{ progress: { ...progress, phase: 'read' } }} line={null} onRun={noop} />)
    expect(text(container)).toContain('넣는 중… 비트에서 읽는 중')
  })

  it('AC-9705.4 · 9절: 끝 줄 — 넣었어요(체크 그림) — 시각 · 보낸 분 (새로 · 고침 · 뺀 분: 까닭)', () => {
    const { container } = render(<RunActions can hint="오늘" running={null} line={{ kind: 'done', at: '2026-12-01T14:21:00+09:00', counts }} onRun={noop} />)
    expect(text(container)).toContain('넣었어요 — 14:21 · 보낸 분 52 (새로 7 · 고침 44 · 뺀 분 1: 휴대폰 번호 없음)')
  })

  it('9절: 실패 줄 · 다른 넣기가 돌고 있음 줄', () => {
    const { container, rerender } = render(<RunActions can hint="오늘" running={null} line={{ kind: 'fail', code: 'E-REVISIT-NET' }} onRun={noop} />)
    expect(text(container)).toContain('넣지 못했어요 — 리비짓에 닿지 못함 (E-REVISIT-NET)')
    rerender(<RunActions can hint="오늘" running={null} line={{ kind: 'busy' }} onRun={noop} />)
    expect(text(container)).toContain('지금 다른 넣기가 돌고 있어요. 잠시 뒤 다시 눌러 주세요.')
  })
})

describe('최근 기록 — RunRecords (AC-9705.5 · AC-9705.6)', () => {
  it('AC-9705.5: 표 머리 아홉 칸 · 새것부터 · 숫자 칸 오른쪽 맞춤(쉼표) · 표 아래 글', () => {
    const first = run({ kind: 'first', from: '2025-11-29', to: '2026-11-28', finishedAt: '2026-11-28T13:10:00+09:00', counts: { ...ZERO, created: 5961, noPhone: 250, rejected: 3 } })
    const { container } = render(<RunRecords runs={[run(), first]} today={T} />)
    expect(screen.getByRole('heading', { name: '최근 기록' })).toBeTruthy()
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['온 날', '넣은 때', '어떻게', '보낸 분', '새로', '고침', '그대로', '뺀 분', '꼬리표만 바뀜'])
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      ['11월 30일 (월)', '12월 1일 08:47', '그날 처음 열 때', '64', '9', '52', '0', '3', '21'],
      ['지난 1년', '11월 28일 13:10', '처음 1년 넣기', '6,214', '5,961', '0', '0', '253', '—'],
    ])
    const numCell = within(rows[1]).getAllByRole('cell')[3]
    expect(numCell.className).toContain('text-right')
    expect(text(container)).toContain('기록은 숫자만 남아요. 누가 빠졌는지는 리비짓이 알려 주지 않아요 — 휴대폰 번호가 없는 분은 비트에서 번호를 넣으면 다음 넣기 때 들어가요.')
    expect(container.querySelector('table')?.parentElement?.className).toContain('overflow-x-auto')
  })

  it('AC-9705.5: 오류로 끝난 줄은 앞 세 칸 + 여섯 칸 합친 칸(빨강), 멈춘 줄은 어떻게 뒤 (멈춤), 넣는 중인 처음 1년 줄은 오늘 HH:MM ~ · 보냄 / 미리 센 수', () => {
    const failed = run({ error: 'E-REVISIT-KEY' })
    const stopped = run({ kind: 'evening', stopped: true, finishedAt: '2026-11-30T19:40:00+09:00' })
    const live = run({ kind: 'first', from: '2025-12-02', to: T, startedAt: '2026-12-01T14:02:00+09:00', finishedAt: null, planned: 6214, counts: { ...ZERO, created: 2431, noPhone: 66, rejected: 3 } })
    render(<RunRecords runs={[live, failed, stopped]} today={T} />)
    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['지난 1년', '오늘 14:02 ~', '처음 1년 넣기', '2,500 / 6,214', '2,431', '0', '0', '69', '—'])
    const failCells = within(rows[1]).getAllByRole('cell')
    expect(failCells.map((c) => c.textContent)).toEqual(['11월 30일 (월)', '12월 1일 08:47', '그날 처음 열 때', '넣지 못함 —열쇠를 받지 않음 (E-REVISIT-KEY)'])
    expect(failCells[3].getAttribute('colspan')).toBe('6')
    expect(rows[1].className).toContain('text-negative')
    expect(within(rows[2]).getAllByRole('cell')[2].textContent).toBe('저녁 넣기 (멈춤)')
  })
})

describe("'언제 · 무엇을 넣나요' — WhenCard (AC-9707.1 · AC-9707.2 · AC-9707.3 · 9절)", () => {
  it('AC-9707.1: 접힘 머리 — 제목 + 켜진 것 요약, open이 아니면 접혀 있다', () => {
    const { container } = render(<WhenCard plan={plan()} open={false} readOnly={false} onSave={vi.fn()} />)
    const details = container.querySelector('details')!
    expect(details.open).toBe(false)
    expect(text(details.querySelector('summary'))).toBe('언제 · 무엇을 넣나요 저절로 넣기 켜짐 · 그날 처음 열 때 · 저녁 19:30 · 보내는 칸 9개')
  })

  it('9절: 꺼진 것은 요약에서 빠지고, 저절로 넣기가 꺼지면 "저절로 넣기 꺼짐 · 보내는 칸 9개"', () => {
    const { container, rerender } = render(<WhenCard plan={plan({ eveningOn: false })} open={false} readOnly={false} onSave={vi.fn()} />)
    expect(text(container.querySelector('summary'))).toBe('언제 · 무엇을 넣나요 저절로 넣기 켜짐 · 그날 처음 열 때 · 보내는 칸 9개')
    rerender(<WhenCard plan={plan({ autoOn: false })} open={false} readOnly={false} onSave={vi.fn()} />)
    expect(text(container.querySelector('summary'))).toBe('언제 · 무엇을 넣나요 저절로 넣기 꺼짐 · 보내는 칸 9개')
  })

  it('AC-9707.2: 펼친 카드의 줄 · 글 · 칩 아홉 · 아래 단추 · 글', () => {
    const { container } = render(<WhenCard plan={plan()} open readOnly={false} onSave={vi.fn()} />)
    expect(container.querySelector('details')!.open).toBe(true)
    const body = text(container)
    for (const want of [
      '저절로 넣기 켜기 비트 PC에서 웹앱이 열려 있을 때만 넣어요. 화면에는 아무것도 뜨지 않아요.',
      '넣는 때 그날 처음 웹앱을 열 때 지난번 넣은 다음 날부터 어제까지 온 분',
      '저녁 오늘 온 분 · 그때 웹앱이 열려 있어야 해요(못 넣으면 다음 날 처음 열 때 넣어요)',
      '[지금 넣기] 오늘 지금까지 온 분 · 언제든 눌러요',
      '같이 넣는 분 그날 오지 않았어도 꼬리표가 바뀐 분(예: 오늘로 6달이 된 장기 미방문, F/U 날짜가 지난 분)도 같이 넣어요.',
      '보내지 않는 칸: 주민번호 뒤 6자리 · 주소 · 집 전화 · 차트 메모 · 진단 · 금액 · 마케팅 동의일(비트에 없어요)',
      '보험 맞춤 비트 마지막 내원의 보험 → 리비짓: 일반 → 일반 · 국민건강보험 → 건강보험 · 보호1종 → 1종 · 보호2종 → 2종 · 자보 → 자보 · 산재 → 산재 · 공상 · 행려 → 없음',
      '빼는 분 휴대폰 번호(010 · 011 · 016~019)가 없는 분은 리비짓이 받지 않아 넣지 않고 ‘뺀 분’으로 세요.',
      '저장 취소 바꾼 것은 [저장]을 눌러야 들어가요',
    ])
      expect(body).toContain(want)
    expect(bolds(container)).toContain('꼬리표가 바뀐 분')
    const chips = [...container.querySelectorAll('[data-chip]')].map((c) => c.textContent)
    expect(chips).toEqual(['이름', '휴대폰 번호', '주민번호 앞 7자리 (900101-1******)', '성별', '생일', '차트번호', '마지막 내원일', '보험 종류', '꼬리표'])
    expect((screen.getByRole('checkbox', { name: '켜기' }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('checkbox', { name: '그날 처음 웹앱을 열 때' }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('checkbox', { name: '저녁' }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('textbox', { name: '저녁 넣기 시각' }) as HTMLInputElement).value).toBe('19:30')
  })

  it('AC-9707.3: 셋 · 시각을 바꾸고 [저장]하면 네 값만 넘기고(저장 중 aria-disabled) 되면 "저장했어요"', async () => {
    let finish!: (ok: boolean) => void
    const onSave = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)))
    const { container } = render(<WhenCard plan={plan()} open readOnly={false} onSave={onSave} />)
    await userEvent.click(screen.getByRole('checkbox', { name: '그날 처음 웹앱을 열 때' }))
    const time = screen.getByRole('textbox', { name: '저녁 넣기 시각' })
    await userEvent.clear(time)
    await userEvent.type(time, '20:05')
    const save = screen.getByRole('button', { name: '저장' })
    await userEvent.click(save)
    expect(onSave).toHaveBeenCalledWith({ autoOn: true, firstOpenOn: false, eveningOn: true, eveningAt: '20:05' })
    expect(save.getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(save)
    expect(onSave).toHaveBeenCalledTimes(1)
    finish(true)
    expect(await screen.findByText('저장했어요')).toBeTruthy()
    expect(text(container)).not.toContain('E-REVISIT-SAVE')
  })

  it('AC-9707.2 · 9절: 저장하는 동안 체크 상자 셋 · 시각 칸 · [저장]이 aria-disabled이고, 그동안 바꿔도 바뀌지 않는다', async () => {
    let finish!: (ok: boolean) => void
    const onSave = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)))
    render(<WhenCard plan={plan()} open readOnly={false} onSave={onSave} />)
    const boxes = ['켜기', '그날 처음 웹앱을 열 때', '저녁'].map((name) => screen.getByRole('checkbox', { name }) as HTMLInputElement)
    const time = screen.getByRole('textbox', { name: '저녁 넣기 시각' }) as HTMLInputElement
    for (const el of [...boxes, time]) expect(el.getAttribute('aria-disabled')).toBeNull()
    await userEvent.click(boxes[2]!)
    await userEvent.click(screen.getByRole('button', { name: '저장' }))
    for (const el of [...boxes, time, screen.getByRole('button', { name: '저장' })]) expect(el.getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(boxes[0]!)
    await userEvent.type(time, '1')
    expect(boxes.map((b) => b.checked)).toEqual([true, true, false])
    expect(time.value).toBe('19:30')
    finish(true)
    expect(await screen.findByText('저장했어요')).toBeTruthy()
    for (const el of [...boxes, time]) expect(el.getAttribute('aria-disabled')).toBeNull()
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('AC-9707.3: 저장이 안 되면 바꾼 값을 두고 오류 줄 E-REVISIT-SAVE', async () => {
    const onSave = vi.fn(async () => false)
    const { container } = render(<WhenCard plan={plan()} open readOnly={false} onSave={onSave} />)
    await userEvent.click(screen.getByRole('checkbox', { name: '저녁' }))
    await userEvent.click(screen.getByRole('button', { name: '저장' }))
    expect((await screen.findByRole('alert')).textContent).toContain('E-REVISIT-SAVE')
    expect((screen.getByRole('checkbox', { name: '저녁' }) as HTMLInputElement).checked).toBe(false)
    expect(text(container)).not.toContain('저장했어요')
  })

  it('AC-9707.3: 시각이 HH:MM(00:00~23:59)이 아니면 [저장]은 aria-disabled(누르지 않음)', async () => {
    const onSave = vi.fn(async () => true)
    render(<WhenCard plan={plan()} open readOnly={false} onSave={onSave} />)
    const time = screen.getByRole('textbox', { name: '저녁 넣기 시각' })
    for (const bad of ['24:00', '7:30', '19:3', '']) {
      await userEvent.clear(time)
      if (bad) await userEvent.type(time, bad)
      expect(screen.getByRole('button', { name: '저장' }).getAttribute('aria-disabled')).toBe('true')
      expect(time.getAttribute('aria-invalid')).toBe('true')
    }
    await userEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(onSave).not.toHaveBeenCalled()
    await userEvent.type(time, '00:00')
    expect(screen.getByRole('button', { name: '저장' }).getAttribute('aria-disabled')).not.toBe('true')
  })

  it('AC-9707.3: [취소]는 저장된 값으로 되돌린다', async () => {
    render(<WhenCard plan={plan()} open readOnly={false} onSave={vi.fn()} />)
    await userEvent.click(screen.getByRole('checkbox', { name: '켜기' }))
    const time = screen.getByRole('textbox', { name: '저녁 넣기 시각' })
    await userEvent.clear(time)
    await userEvent.type(time, '21:00')
    await userEvent.click(screen.getByRole('button', { name: '취소' }))
    expect((screen.getByRole('checkbox', { name: '켜기' }) as HTMLInputElement).checked).toBe(true)
    expect((time as HTMLInputElement).value).toBe('19:30')
  })

  it('AC-9701.3: 보는 중이면 체크 상자 · 시각 · 단추가 aria-disabled이고 바뀌지 않으며 저장하지 않는다', async () => {
    const onSave = vi.fn(async () => true)
    render(<WhenCard plan={plan()} open readOnly onSave={onSave} />)
    const box = screen.getByRole('checkbox', { name: '켜기' })
    for (const el of [box, screen.getByRole('textbox', { name: '저녁 넣기 시각' }), screen.getByRole('button', { name: '저장' }), screen.getByRole('button', { name: '취소' })])
      expect(el.getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(box)
    expect((box as HTMLInputElement).checked).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(onSave).not.toHaveBeenCalled()
  })
})

describe('알림 줄 — PrivacyNote (AC-9702.2)', () => {
  it('AC-9702.2: 자물쇠 그림 + 글, 칸 이름 목록은 굵게', () => {
    const { container } = render(<PrivacyNote />)
    expect(text(container)).toBe(
      '환자 이름 · 휴대폰 번호 · 주민번호 앞 7자리(예: 900101-1******) · 성별 · 생일 · 차트번호 · 마지막 내원일 · 보험 종류 · 꼬리표가 이 병원 리비짓으로 가요. 주민번호 뒤 6자리 · 주소 · 집 전화 · 차트 메모는 보내지 않아요. 리비짓 원장 계정 비밀번호를 잘 지켜 주세요.',
    )
    expect(bolds(container)).toEqual(['이름 · 휴대폰 번호 · 주민번호 앞 7자리(예: 900101-1******) · 성별 · 생일 · 차트번호 · 마지막 내원일 · 보험 종류 · 꼬리표'])
    expect(container.querySelector('svg')).not.toBeNull()
  })
})

describe('조각 파일 울타리 (AC-9705.6 · AC-9719.2 · PC 모양만)', () => {
  const dir = join(process.cwd(), 'src/components/revisit/settings/push')
  const sources = readdirSync(dir)
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => [f, readFileSync(join(dir, f), 'utf8')] as const)

  it('AC-9705.6: 휴대폰 전용 모양(max-md: · sm: · md:)을 만들지 않는다 — 표는 칸만 옆으로 밀린다', () => {
    expect(sources.length).toBeGreaterThan(5)
    for (const [file, src] of sources) expect(withoutFolds(src), file).not.toMatch(/\b(?:max-md|max-sm|sm|md):/)
  })

  it('AC-9719.2: 조각은 브라우저 저장소 · console · 네트워크를 쓰지 않는다', () => {
    for (const [file, src] of sources) expect(src, file).not.toMatch(/localStorage|sessionStorage|indexedDB|console\.|fetch\(|XMLHttpRequest/)
  })
})
