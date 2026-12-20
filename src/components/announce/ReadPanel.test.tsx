// @vitest-environment jsdom
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { readInfo, type ReadClinic } from '@/lib/announce/announce'
import { AJA, BASA, before, classes, DARA, GANA, N1_CLINICS, SAMPLE } from './announce.test.data'
import { ReadPanel } from './ReadPanel'

// 읽은 의원 칸 (spec announce REQ-2757 AC-2757.2, design.md 6절, 승인 시안 ?s=admin-read의 readPanelHtml).
// 관리자 자기 로그인의 글 읽기에서 날짜 줄 바로 아래, 처음부터 펼침, 머리를 누르면 접힘. 두 묶음은 readInfo 차례(안 읽은 의원 가나다 · 읽은 의원 읽은 때 이른 것 먼저).
// 의원 이름·시각은 모두 지어낸 값이다

afterEach(cleanup)

const FOOT = '의원마다 원장님 한 분이라도 [확인]을 누르거나 글을 열면 읽은 의원이에요. [다음에 보기]는 세지 않아요. 글을 올린 뒤 가입한 의원과 데스크 계정은 세지 않아요.'
const show = (clinics: ReadClinic[]) => render(<ReadPanel info={readInfo(clinics)} />)
const names = (group: HTMLElement) => Array.from(group.querySelectorAll('li')).map((li) => li.textContent)

describe('AC-2757.2: 읽은 의원 칸', () => {
  it('AC-2757.2: 머리 "읽은 의원 3 / 5" + 주황 "안 읽은 의원 2곳"이고 처음부터 펼쳐져 있다', () => {
    const { container } = show(N1_CLINICS)
    const details = container.querySelector('details')!
    expect(details.open).toBe(true)
    expect(classes(details)).toEqual(expect.arrayContaining(['rounded-card', 'border', 'border-line', 'mt-4'])) // ds.panel(ui-glow AC-17106.3)
    const summary = details.querySelector('summary')!
    expect(summary.textContent).toBe('읽은 의원 3 / 5안 읽은 의원 2곳')
    expect(classes(within(summary).getByText('3 / 5'))).toContain('font-semibold')
    expect(classes(within(summary).getByText('안 읽은 의원 2곳'))).toContain('text-warning')
  })

  it('AC-2757.2: 왼쪽 안 읽은 의원(가나다) · 오른쪽 읽은 의원(읽은 때 이른 것 먼저, 글쓴이는 올린 의원 칩) · 칸 아래 한 줄이다', () => {
    const { container } = show(N1_CLINICS)
    const [left, right] = Array.from(container.querySelectorAll<HTMLElement>('h3')).map((h) => h.parentElement!)
    expect(left!.querySelector('h3')!.textContent).toBe('안 읽은 의원 2')
    expect(names(left!)).toEqual([DARA, BASA])
    expect(right!.querySelector('h3')!.textContent).toBe('읽은 의원 3')
    expect(names(right!)).toEqual([`${SAMPLE}올린 의원12월 4일 (금) 17:50`, `${GANA}12월 4일 (금) 18:02`, `${AJA}12월 5일 (토) 08:47`])
    expect(classes(within(right!).getByText('올린 의원'))).toEqual(expect.arrayContaining(['bg-canvas', 'text-ink-2']))
    expect(before(left!, right!)).toBe(true)
    const foot = within(container).getByText(FOOT)
    expect(before(right!, foot)).toBe(true)
    expect(classes(foot)).toEqual(expect.arrayContaining(['text-caption', 'text-muted']))
  })

  it('AC-2757.2: 머리를 누르면 접히고(두 묶음·아래 줄 없음) 다시 누르면 펼쳐진다', () => {
    const { container } = show(N1_CLINICS)
    const details = container.querySelector('details')!
    fireEvent.click(details.querySelector('summary')!)
    expect(details.open).toBe(false)
    expect(container.querySelector('h3')).toBeNull()
    expect(within(container).queryByText(FOOT)).toBeNull()
    expect(details.querySelector('summary')!.textContent).toBe('읽은 의원 3 / 5안 읽은 의원 2곳')
    fireEvent.click(details.querySelector('summary')!)
    expect(details.open).toBe(true)
    expect(container.querySelectorAll('h3')).toHaveLength(2)
  })

  it('AC-2757.2: 모두 읽으면 "모든 의원이 읽었어요."이고 머리에 안 읽은 의원 수가 없다', () => {
    const { container } = show(N1_CLINICS.map((c) => ({ ...c, readAt: c.readAt ?? '2026-12-05T00:00:00Z' })))
    expect(container.querySelector('summary')!.textContent).toBe('읽은 의원 5 / 5')
    expect(within(container).getByText('모든 의원이 읽었어요.')).toBeTruthy()
    expect(container.querySelector('h3')!.textContent).toBe('안 읽은 의원 0')
  })

  it('AC-2757.2: 읽은 의원이 없으면 "아직 읽은 의원이 없어요."다', () => {
    const { container } = show([
      { hospitalId: 'c3', name: DARA, readAt: null, author: false },
      { hospitalId: 'c2', name: BASA, readAt: null, author: false },
    ])
    expect(container.querySelector('summary')!.textContent).toBe('읽은 의원 0 / 2안 읽은 의원 2곳')
    expect(within(container).getByText('아직 읽은 의원이 없어요.')).toBeTruthy()
    expect(within(container).queryByText('모든 의원이 읽었어요.')).toBeNull()
  })
})
