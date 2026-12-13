// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { errorInfo } from '@/lib/errors'
import { DEFAULT_TEMPLATES, SLOTS, templateValues } from '@/lib/kakao/template'
import { nestedBoxes } from '@/testing/boxes'
import type { KakaoTemplate } from '@/types/kakao'
import { TalkPreview, type SaveBody } from './TalkPreview'

// 미리 보기에서 [문구 고치기](spec kakao-alimtalk REQ-11322, 시안 ?s=pickedit, TASK-22). 이름 · 번호는 지어낸 것이다

const MOCKUP = readFileSync(join(process.cwd(), 'docs/mockups/kakao-alimtalk/index.html'), 'utf8')
const of = (id: string): KakaoTemplate => DEFAULT_TEMPLATES.find((t) => t.id === id)!
const LATE: KakaoTemplate = of('late')
/** 통과한 솔라피 문구와 이은 문구(제목에도 빈칸이 있다) */
const LINKED: KakaoTemplate = {
  ...LATE,
  body: '{환자명}님 {진료항목} 예정일이에요. 문의 {병원전화}',
  solapiId: 'KA01TP1',
  talk: { channelId: 'KA01PF1', vars: { 이름: '환자명', 항목: '진료항목', 전화: '병원전화', 날짜: '예약일시' }, title: '#{날짜} 내원 안내', sub: '○○의원 <b>안내</b>' },
}
const valuesOf = (name: string) => templateValues({ name, hospital: '가나정형외과의원', tel: '0510000000', day: '2026-10-08', start: null, kinds: null })
const HELP = '누르면 글에 들어가고, 보낼 때 저절로 채워져요. 저장하면 다음부터 모든 분께 이 글로 나가요.'

const saveBody = vi.fn<SaveBody>()
const preview = (template = LATE, name = '문지호', save: SaveBody | undefined = saveBody) => (
  <TalkPreview title={`${name}님께 갈 카톡`} clinic="가나정형외과의원" template={template} values={valuesOf(name)} saveBody={save} />
)
const button = (name: string) => screen.getByRole('button', { name })
const box = () => screen.getByRole<HTMLTextAreaElement>('textbox')
const closed = () => screen.queryByRole('textbox') === null
const bubble = () => screen.getByText('알림톡 도착').parentElement!.textContent
const type = (value: string) => fireEvent.change(box(), { target: { value } })
const press = async (name: string) => {
  fireEvent.click(button(name))
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))
}

beforeEach(() => {
  vi.clearAllMocks()
  saveBody.mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('AC-11322.1 열기', () => {
  it('AC-11322.1: 제목 오른쪽 [문구 고치기]를 누르면 말풍선 위에 문구 이름 · 글 칸 · 칩 다섯 · 안내 · [저장] · [취소]가 시안 글 그대로 열린다', () => {
    const { container } = render(preview())
    expect(closed()).toBe(true)
    expect(button('문구 고치기').parentElement!.textContent).toBe('문지호님께 갈 카톡문구 고치기')
    fireEvent.click(button('문구 고치기'))
    expect(screen.queryByRole('button', { name: '문구 고치기' })).toBeNull()
    expect(screen.getByRole('textbox', { name: '지난 예정일 안내' })).toBe(box())
    expect(box().value).toBe(LATE.body)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([...SLOTS.map((slot) => `{${slot}}`), '저장', '취소'])
    expect(screen.getByText(HELP)).toBeTruthy()
    for (const text of ['문구 고치기', HELP]) expect(MOCKUP).toContain(text)
    expect(box().compareDocumentPosition(screen.getByText('알림톡 도착')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(nestedBoxes(container)).toEqual([])
  })

  it('AC-11322.1: 적는 대로 아래 말풍선이 그분 값으로 바뀌고, 칩은 커서 자리에 들어간다(글 칸에 들어간 적이 없으면 맨 뒤)', () => {
    render(preview())
    fireEvent.click(button('문구 고치기'))
    type('오세요 ')
    expect(bubble()).toBe('알림톡 도착오세요 ')
    fireEvent.click(button('{환자명}'))
    expect(box().value).toBe('오세요 {환자명}')
    expect(bubble()).toBe('알림톡 도착오세요 문지호')
    box().focus()
    box().setSelectionRange(0, 3)
    fireEvent.click(button('{예약일시}'))
    expect(box().value).toBe('{예약일시} {환자명}')
    expect(bubble()).toBe('알림톡 도착10월 8일 (목) 문지호')
    expect(document.activeElement).toBe(box())
  })

  it('AC-11322.1: 저장할 길을 주지 않으면(데스크) [문구 고치기]가 없다', () => {
    render(<TalkPreview title="문지호님께 갈 카톡" clinic="가나정형외과의원" template={LATE} values={valuesOf('문지호')} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(bubble()).toContain('안녕하세요 문지호님')
  })
})

describe('AC-11324.5 이은 문구', () => {
  it('AC-11324.5: 작은 제목 · 강조 제목이 말풍선 위에 채운 글로 있고 [문구 고치기]가 없다. 글은 글자로만 그린다', () => {
    const { container } = render(preview(LINKED))
    expect(bubble()).toBe('알림톡 도착○○의원 <b>안내</b>10월 8일 (목) 내원 안내문지호님 진료 예정일이에요. 문의 051-000-0000')
    expect([...container.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual(['10월 8일 (목)', '문지호', '진료', '051-000-0000'])
    expect(container.querySelector('b')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('AC-11324.5 · AC-11326.2: 빈 종류 · 빈 병원 전화는 실제로 나가는 카톡처럼 진료 · 병원 전화로 보인다. 안 이은 문구(문자)는 빈 글 그대로다', () => {
    const values = { ...valuesOf('문지호'), 병원전화: '' }
    const draw = (template: KakaoTemplate) => <TalkPreview title="문지호님께 갈 카톡" clinic="가나정형외과의원" template={template} values={values} />
    const { rerender } = render(draw(LINKED))
    expect(bubble()).toContain('문지호님 진료 예정일이에요. 문의 병원 전화')
    rerender(draw({ ...LINKED, solapiId: null, talk: null }))
    expect(bubble()).toBe('알림톡 도착문지호님  예정일이에요. 문의 ')
  })

  it('AC-11324.5: 고치는 사이 솔라피 문구와 이어지면 고치던 칸이 닫히고 이은 글이 보인다', () => {
    const { rerender } = render(preview())
    fireEvent.click(button('문구 고치기'))
    type('고치던 글')
    rerender(preview(LINKED))
    expect(closed()).toBe(true)
    expect(screen.queryByRole('button')).toBeNull()
    expect(bubble()).toContain('문지호님 진료 예정일이에요.')
  })
})

describe('AC-11322.2 저장 · 취소', () => {
  it('AC-11322.2: [저장]은 그 문구와 새 글만 넘기고(두 번 눌러도 한 번) 칸이 닫힌다', async () => {
    let done = () => {}
    saveBody.mockReturnValue(new Promise<void>((resolve) => void (done = resolve)))
    render(preview())
    fireEvent.click(button('문구 고치기'))
    type('{환자명}님, 전화 주세요.')
    await press('저장')
    await press('저장')
    expect(saveBody).toHaveBeenCalledExactlyOnceWith(LATE, '{환자명}님, 전화 주세요.')
    expect(button('저장').getAttribute('aria-busy')).toBe('true')
    // 저장하는 동안 고친 글 · 칩 · 취소는 받지 않는다(저장한 글과 달라진다)
    type('다른 글')
    fireEvent.click(button('{환자명}'))
    fireEvent.click(button('취소'))
    expect(box().value).toBe('{환자명}님, 전화 주세요.')
    await act(async () => done())
    expect(closed()).toBe(true)
  })

  it('AC-11322.2: 틀린 글이면 까닭만 보이고 저장하지 않는다. 다시 적으면 까닭이 사라진다', async () => {
    render(preview())
    fireEvent.click(button('문구 고치기'))
    type('  ')
    await press('저장')
    expect(screen.getByRole('alert').textContent).toBe('이름은 1~20자, 글은 1~1,000자로 적어 주세요')
    type('{나이} 오세요')
    expect(screen.queryByRole('alert')).toBeNull()
    await press('저장')
    expect(screen.getByRole('alert').textContent).toBe('쓸 수 없는 칸이 있어요: {나이}')
    expect(saveBody).not.toHaveBeenCalled()
  })

  it('AC-11322.2: 저장이 안 되면 E-KAKAO-SAVE를 보이고 적던 글은 남아 다시 누를 수 있다', async () => {
    saveBody.mockRejectedValueOnce(new Error('secret'))
    const { container } = render(preview())
    fireEvent.click(button('문구 고치기'))
    type('새 글')
    await press('저장')
    expect(within(screen.getByRole('alert')).getByText(errorInfo('E-KAKAO-SAVE').what)).toBeTruthy()
    expect(container.textContent).not.toContain('secret')
    expect(box().value).toBe('새 글')
    await press('저장')
    expect(saveBody).toHaveBeenCalledTimes(2)
    expect(closed()).toBe(true)
  })

  it('AC-11322.2: [취소]는 저장된 글로 돌아가고, 다시 열어도 적던 글이 없다', async () => {
    render(preview())
    fireEvent.click(button('문구 고치기'))
    type('버릴 글')
    await press('취소')
    expect(closed()).toBe(true)
    expect(bubble()).toContain('안녕하세요 문지호님')
    fireEvent.click(button('문구 고치기'))
    expect(box().value).toBe(LATE.body)
    expect(saveBody).not.toHaveBeenCalled()
  })
})

describe('AC-11322.3 다른 줄', () => {
  it('AC-11322.3: 같은 문구의 다른 분이면 고치던 글이 그분 값으로 보이고, 다른 문구로 바뀌면 닫힌다. 돌아와도 닫혀 있다', () => {
    const { rerender } = render(preview())
    fireEvent.click(button('문구 고치기'))
    type('{환자명}님 새 글')
    rerender(preview(LATE, '배수아'))
    expect(box().value).toBe('{환자명}님 새 글')
    expect(bubble()).toBe('알림톡 도착배수아님 새 글')
    rerender(preview(of('inj'), '오지환'))
    expect(closed()).toBe(true)
    expect(bubble()).toContain('주사 치료 예정일을 알려 드립니다.')
    rerender(preview())
    expect(closed()).toBe(true)
    expect(bubble()).toContain('안녕하세요 문지호님')
  })
})
