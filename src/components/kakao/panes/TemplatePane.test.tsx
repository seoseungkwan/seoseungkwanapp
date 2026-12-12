// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { loadCalendarSettings } from '@/lib/storage/calendar'
import { saveKakaoSettings, saveKakaoTemplate } from '@/lib/storage/kakao'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { KakaoSettings, KakaoTemplate } from '@/types/kakao'
import { TemplatePane } from './TemplatePane'

// 안 탭 '문구'(spec kakao-alimtalk REQ-11305 · AC-11306.1, 시안 docs/mockups/kakao-alimtalk ?s=tmpl, TASK-12).
// 저장 층 · 예약 설정 읽기는 흉내 낸다. 이름 · 전화 · 병원 이름은 모두 지어낸 것이다

vi.mock('@/lib/storage/kakao', () => ({ KAKAO_TEMPLATES_MAX: 20, saveKakaoTemplate: vi.fn(), saveKakaoSettings: vi.fn() }))
vi.mock('@/lib/storage/calendar', () => ({ loadCalendarSettings: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ fake: 'client' }) }))

const MOCKUP = readFileSync(join(process.cwd(), 'docs/mockups/kakao-alimtalk/index.html'), 'utf8')
const NOW = new Date('2026-12-14T14:20:00+09:00')
const CLINIC = { name: '가나정형외과의원', tel: '0510000000' }
const SETTINGS: KakaoSettings = {
  enabled: true,
  mode: 'rec',
  preAt: '20:00',
  dayAt: '08:00',
  confirmDefault: true,
  dayLimit: 300,
  kindMap: {},
  pcTag: null,
  seenAt: null,
  pausedDay: null,
  resumedDay: null,
  channelId: null,
  channelName: null,
}
const MORE: KakaoTemplate = { id: 'more1', name: '도수 전날 안내', body: '{환자명}님 내일 도수예요.', solapiId: 'KA01', builtin: false, sort: 5 }

const onTemplate = vi.fn()
const onSettings = vi.fn()

/** 화면(KakaoScreen)처럼 저장한 값을 다시 내려 준다 */
function Host({ templates, settings }: { templates: KakaoTemplate[]; settings: KakaoSettings }) {
  const [list, setList] = useState(templates)
  const [now, setNow] = useState(settings)
  return (
    <TemplatePane
      templates={list}
      settings={now}
      clinic={CLINIC}
      now={NOW}
      onTemplate={(next) => {
        onTemplate(next)
        setList((before) => [...before.filter(({ id }) => id !== next.id), next].sort((a, b) => a.sort - b.sort))
      }}
      onSettings={(next) => {
        onSettings(next)
        setNow(next)
      }}
    />
  )
}
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))
async function draw({ templates = [...DEFAULT_TEMPLATES], settings = {} }: { templates?: KakaoTemplate[]; settings?: Partial<KakaoSettings> } = {}) {
  const view = render(<Host templates={templates} settings={{ ...SETTINGS, ...settings }} />)
  await settle()
  return view
}
const list = () => screen.getByRole('group', { name: '문구 목록' })
const item = (name: string) => within(list()).getByRole('button', { name: new RegExp(`^${name}`) })
const nameBox = () => screen.getByRole<HTMLInputElement>('textbox', { name: '이름' })
const bodyBox = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: '문구' })
const solapiBox = () => screen.getByRole<HTMLInputElement>('textbox', { name: /솔라피 문구 번호/ })
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(loadCalendarSettings).mockResolvedValue(DEFAULT_CAL_SETTINGS)
  vi.mocked(saveKakaoTemplate).mockImplementation(async ({ id, ...rest }) => ({ id: id ?? 'fresh', builtin: id !== null && id !== 'more1', ...rest }))
  vi.mocked(saveKakaoSettings).mockImplementation(async (patch) => ({ ...SETTINGS, ...patch }))
})
afterEach(cleanup)

describe('AC-11305.1 문구 목록', () => {
  it('AC-11305.1: 여섯 문구가 이름 · 보낼 때 · 심사 전 칩으로 차례대로 있고 [문구 더하기]가 있다. 전날 · 당일 시각은 설정을 따른다', async () => {
    await draw({ settings: { preAt: '19:30', dayAt: '07:00' } })
    expect(within(list()).getAllByRole('button').map((b) => [...b.children].map((line) => line.textContent))).toEqual([
      ['예약 확정 안내심사 전', '예약을 넣을 때'],
      ['예약 전날 안내심사 전', '전날 19:30'],
      ['예약 당일 안내심사 전', '당일 07:00'],
      ['주사 예정일 안내심사 전', '환자 탭에서 보낼 때'],
      ['지난 예정일 안내심사 전', '환자 탭에서 보낼 때'],
      ['진료 예정일 안내심사 전', '환자 탭에서 보낼 때'],
    ])
    expect(screen.getByRole('button', { name: '문구 더하기' })).toBeTruthy()
  })

  it('AC-11305.1: 더한 문구도 심사 전 칩과 함께 목록에 있다', async () => {
    await draw({ templates: [...DEFAULT_TEMPLATES, MORE] })
    expect(within(list()).getAllByRole('button')).toHaveLength(7)
    expect(item('도수 전날 안내').textContent).toBe('도수 전날 안내심사 전')
  })

  it('AC-11305.1: 화면의 글은 모두 시안 글이거나(문구 · 종류 이름 · 채운 칸 빼고) 시안이 조각으로 만든 글이다', async () => {
    const { container } = await draw()
    const own = new Set(['{환자명}', '{병원명}', '{예약일시}', '{진료항목}', '{병원전화}', CLINIC.name, '051-000-0000', '12월 15일 (화) 10:00'])
    const nodes = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
    const odd: string[] = []
    while (nodes.nextNode()) {
      const text = nodes.currentNode.textContent!
      if (nodes.currentNode.parentElement!.tagName === 'TEXTAREA') continue
      for (const line of text.split('\n').map((one) => one.trim())) if (line !== '' && !own.has(line) && !MOCKUP.includes(line)) odd.push(line)
    }
    expect(odd).toEqual([])
  })
})

describe('AC-11305.2 고치기', () => {
  it('AC-11305.2: 처음에는 시안처럼 예약 전날 안내가 골라져 있고, 이름 · 문구 · 칸 다섯 칩 · 솔라피 문구 번호(비움) · [저장] · 미리 보기가 있다', async () => {
    await draw()
    expect(item('예약 전날 안내').getAttribute('aria-pressed')).toBe('true')
    expect(nameBox().value).toBe('예약 전날 안내')
    expect(bodyBox().value).toBe(DEFAULT_TEMPLATES[1]!.body)
    expect(within(screen.getByRole('group', { name: /넣을 수 있는 칸/ })).getAllByRole('button').map((b) => b.textContent)).toEqual([
      '{환자명}',
      '{병원명}',
      '{예약일시}',
      '{진료항목}',
      '{병원전화}',
    ])
    expect(solapiBox().value).toBe('')
    expect(solapiBox().placeholder).toBe('지금은 비워 두세요')
    expect(screen.getByText('이벤트 · 할인 같은 광고 글은 카카오가 받아 주지 않아요')).toBeTruthy()
    expect(screen.getByText('이렇게 보여요')).toBeTruthy()
  })

  it('AC-11305.2: 미리 보기는 시안 예시 값(김하늘 · 내일 10:00 · 도수)과 병원 이름 · 전화로 채우고, 예정일 문구는 날짜만이다. 고치는 글을 바로 따라간다', async () => {
    const { container } = await draw()
    const marks = () => [...container.querySelectorAll('mark')].map((m) => m.textContent)
    expect(marks()).toEqual(['김하늘', '가나정형외과의원', '12월 15일 (화) 10:00', '도수', '051-000-0000'])
    fireEvent.click(item('주사 예정일 안내'))
    expect(marks()).toEqual(['김하늘', '가나정형외과의원', '12월 15일 (화)', '051-000-0000'])
    fireEvent.click(item('지난 예정일 안내'))
    expect(marks()).toEqual(['김하늘', '가나정형외과의원', '12월 4일 (금)', '051-000-0000'])
    type(bodyBox(), '{환자명}님 <b>안녕</b>')
    expect(marks()).toEqual(['김하늘'])
    expect(container.querySelector('mark')!.parentElement!.textContent).toBe('김하늘님 <b>안녕</b>')
  })

  it('AC-11305.2: 칸 칩을 누르면 커서 자리(고른 글이 있으면 그 글 대신)에 들어가고 커서는 그 뒤다. 글을 누른 적이 없으면 맨 뒤다', async () => {
    await draw()
    type(bodyBox(), '가나다')
    const chip = (name: string) => screen.getByRole('button', { name: `{${name}}` })
    fireEvent.click(chip('환자명'))
    expect(bodyBox().value).toBe('가나다{환자명}')
    bodyBox().focus()
    bodyBox().setSelectionRange(1, 2)
    fireEvent.click(chip('병원명'))
    expect(bodyBox().value).toBe('가{병원명}다{환자명}')
    expect([bodyBox().selectionStart, bodyBox().selectionEnd]).toEqual([6, 6])
    expect(document.activeElement).toBe(bodyBox())
  })

  it('AC-11305.2: [저장]은 그 문구만 id · 차례와 함께 저장하고 저장한 값을 화면에 준다', async () => {
    await draw()
    type(nameBox(), '전날 알림')
    type(bodyBox(), '{환자명}님 내일 오세요.')
    type(solapiBox(), 'KA01TP')
    await press('저장')
    expect(saveKakaoTemplate).toHaveBeenCalledExactlyOnceWith({ id: 'pre', name: '전날 알림', body: '{환자명}님 내일 오세요.', solapiId: 'KA01TP', sort: 1 })
    expect(onTemplate).toHaveBeenCalledExactlyOnceWith({ id: 'pre', name: '전날 알림', body: '{환자명}님 내일 오세요.', solapiId: 'KA01TP', sort: 1, builtin: true })
    expect(screen.getByRole('status').textContent).toBe('저장했어요')
    expect(item('전날 알림').getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-11305.2: 고치다 다른 문구를 보고 와도 고치던 글이 남아 있고, 고치던 문구끼리 섞이지 않는다', async () => {
    await draw()
    type(bodyBox(), '고치던 글')
    fireEvent.click(item('예약 당일 안내'))
    expect(bodyBox().value).toBe(DEFAULT_TEMPLATES[2]!.body)
    fireEvent.click(item('예약 전날 안내'))
    expect(bodyBox().value).toBe('고치던 글')
    expect(saveKakaoTemplate).not.toHaveBeenCalled()
  })

  it('AC-11305.2: 저장이 안 되면 E-KAKAO-SAVE를 보이고 적은 글은 그대로다. 저장하는 동안 또 눌러도 한 번이다', async () => {
    vi.mocked(saveKakaoTemplate).mockRejectedValue(new Error('x'))
    await draw()
    type(bodyBox(), '새 글')
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await settle()
    expect(saveKakaoTemplate).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-SAVE')
    expect(bodyBox().value).toBe('새 글')
    expect(onTemplate).not.toHaveBeenCalled()
  })

  it('AC-11305.1: [문구 더하기]는 빈 칸을 열고, 저장하면 새 문구(id 없음 · 맨 뒤 차례)로 넣은 뒤 그 문구를 골라 둔다', async () => {
    await draw()
    await press('문구 더하기')
    expect([nameBox().value, bodyBox().value]).toEqual(['', ''])
    expect(within(list()).queryByRole('button', { pressed: true })).toBeNull()
    type(nameBox(), '도수 전날')
    type(bodyBox(), '{환자명}님')
    await press('저장')
    expect(saveKakaoTemplate).toHaveBeenCalledExactlyOnceWith({ id: null, name: '도수 전날', body: '{환자명}님', solapiId: null, sort: 5 })
    expect(item('도수 전날').getAttribute('aria-pressed')).toBe('true')
    expect(nameBox().value).toBe('도수 전날')
  })

  it('AC-11305.1: 문구가 20개면 [문구 더하기]는 눌리지 않는다(DB 한도)', async () => {
    const many = Array.from({ length: 15 }, (_, at) => ({ ...MORE, id: `m${at}`, name: `더한 문구 ${at}`, sort: 5 + at }))
    await draw({ templates: [...DEFAULT_TEMPLATES, ...many] })
    const add = screen.getByRole('button', { name: '문구 더하기' })
    expect(add.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(add)
    expect(nameBox().value).toBe('예약 전날 안내')
  })
})

describe('AC-11305.3 저장 전 검사', () => {
  const LENGTH = '이름은 1~20자, 글은 1~1,000자로 적어 주세요'
  it.each([
    ['빈 이름', ' ', '글', LENGTH],
    ['21자 이름', '가'.repeat(21), '글', LENGTH],
    ['빈 글', '이름', ' ', LENGTH],
    ['1,001자 글', '이름', '가'.repeat(1_001), LENGTH],
    ['모르는 칸', '이름', '{환자명} {주민번호} {생일}', '쓸 수 없는 칸이 있어요: {주민번호} {생일}'],
  ])('AC-11305.3: %s이면 저장하지 않고 까닭을 보이고, 고치면 까닭이 없어진다', async (_, name, body, why) => {
    await draw()
    type(nameBox(), name)
    type(bodyBox(), body)
    await press('저장')
    expect(screen.getByRole('alert').textContent).toBe(why)
    expect(saveKakaoTemplate).not.toHaveBeenCalled()
    type(bodyBox(), '고친 글')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('AC-11306.1 진료 종류마다 보낼 문구', () => {
  const table = () => screen.getByRole('table')
  const rows = () => within(table()).getAllByRole('row').slice(1)
  const pick = (kind: string, when: string) => within(table()).getByRole<HTMLSelectElement>('combobox', { name: `${kind} ${when}` })
  const shown = (kind: string, when: string) => pick(kind, when).selectedOptions[0]!.textContent

  it('AC-11306.1: 예약 설정의 종류마다 한 줄이고 머리는 전날 · 당일 시각이며, 고르기는 예약 문구 셋 + 더한 문구 + 보내지 않음이다. 처음은 전날 안내 · 당일 안내', async () => {
    await draw({ templates: [...DEFAULT_TEMPLATES, MORE], settings: { preAt: '19:00' } })
    expect(within(table()).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['종류', '전날 19:00', '당일 08:00'])
    expect(rows().map((row) => row.firstElementChild!.textContent)).toEqual(['도수', '자보도수', '충격파', '주사', '진료'])
    expect([...pick('도수', '전날').options].map((o) => o.textContent)).toEqual(['예약 확정 안내', '예약 전날 안내', '예약 당일 안내', '도수 전날 안내', '보내지 않음'])
    for (const kind of ['도수', '자보도수', '충격파', '주사', '진료']) expect([shown(kind, '전날'), shown(kind, '당일')]).toEqual(['예약 전날 안내', '예약 당일 안내'])
  })

  it('AC-11306.1: 고르면 [저장] 없이 바로 저장된다 — 그 종류 두 칸과 다른 종류의 저장된 값이 함께 간다. 보내지 않음은 null', async () => {
    await draw({ templates: [...DEFAULT_TEMPLATES, MORE], settings: { kindMap: { shock: { pre: null, day: 'day' } } } })
    expect(shown('충격파', '전날')).toBe('보내지 않음')
    fireEvent.change(pick('도수', '전날'), { target: { value: 'more1' } })
    await settle()
    expect(saveKakaoSettings).toHaveBeenCalledExactlyOnceWith({ kindMap: { shock: { pre: null, day: 'day' }, dosu: { pre: 'more1', day: 'day' } } })
    expect(onSettings).toHaveBeenCalledTimes(1)
    const none = [...pick('진료', '당일').options].at(-1)!
    expect(none.textContent).toBe('보내지 않음')
    fireEvent.change(pick('진료', '당일'), { target: { value: none.value } })
    await settle()
    expect(vi.mocked(saveKakaoSettings).mock.calls.at(-1)![0].kindMap).toMatchObject({ visit: { pre: 'pre', day: null }, dosu: { pre: 'more1', day: 'day' } })
    expect(shown('진료', '당일')).toBe('보내지 않음')
  })

  it('AC-11306.1: 앞 저장이 끝나기 전에 또 골라도 둘 다 남는다', async () => {
    let finish: (value: KakaoSettings) => void = () => {}
    vi.mocked(saveKakaoSettings).mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    await draw()
    const none = [...pick('도수', '전날').options].at(-1)!.value
    fireEvent.change(pick('도수', '전날'), { target: { value: none } })
    await settle()
    fireEvent.change(pick('주사', '당일'), { target: { value: none } })
    await settle()
    expect(saveKakaoSettings).toHaveBeenCalledTimes(1)
    finish({ ...SETTINGS, kindMap: { dosu: { pre: null, day: 'day' } } })
    await settle()
    expect(saveKakaoSettings).toHaveBeenLastCalledWith({ kindMap: { dosu: { pre: null, day: 'day' }, inj: { pre: 'pre', day: null } } })
    expect([shown('도수', '전날'), shown('주사', '당일')]).toEqual(['보내지 않음', '보내지 않음'])
  })

  it('AC-11306.1: 저장이 안 되면 앞 값으로 돌아가고 E-KAKAO-SAVE다', async () => {
    vi.mocked(saveKakaoSettings).mockRejectedValue(new Error('x'))
    await draw()
    fireEvent.change(pick('도수', '전날'), { target: { value: 'ok' } })
    await settle()
    expect(shown('도수', '전날')).toBe('예약 전날 안내')
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-SAVE')
    expect(onSettings).not.toHaveBeenCalled()
  })

  it('AC-11306.1: 예약 종류를 못 읽으면 문구 고치기는 그대로 되고 E-KAKAO-READ와 [다시 불러오기]가 있다', async () => {
    vi.mocked(loadCalendarSettings).mockRejectedValueOnce(new Error('x'))
    await draw()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-READ')
    expect(nameBox().value).toBe('예약 전날 안내')
    await press('다시 불러오기')
    expect(rows()).toHaveLength(5)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
