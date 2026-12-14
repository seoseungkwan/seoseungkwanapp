// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { loadCalendarSettings } from '@/lib/storage/calendar'
import { deleteKakaoTemplate, saveKakaoSettings, saveKakaoTemplate } from '@/lib/storage/kakao'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import { nestedBoxes } from '@/testing/boxes'
import type { KakaoSettings, KakaoTemplate, SolapiTemplate } from '@/types/kakao'
import type { Solapi } from '../useSolapi'
import { TemplatePane } from './TemplatePane'

// 안 탭 '문구'(spec kakao-alimtalk REQ-11305 · AC-11306.1 · REQ-11324, 시안 docs/mockups/kakao-alimtalk ?s=tmpl|kat|katno, TASK-12 · TASK-29).
// 저장 층 · 예약 설정 읽기 · 솔라피 읽기(useSolapi)는 흉내 낸다. 이름 · 전화 · 병원 이름 · 솔라피 문구는 모두 지어낸 것이다

vi.mock('@/lib/storage/kakao', () => ({ KAKAO_TEMPLATES_MAX: 20, deleteKakaoTemplate: vi.fn(), saveKakaoTemplate: vi.fn(), saveKakaoSettings: vi.fn() }))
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
  pcTag: '00112233445566aa',
  seenAt: null,
  pausedDay: null,
  resumedDay: null,
  liveDay: null,
  channelId: 'KA01PF1',
  channelName: '가나정형외과의원',
}
const MORE: KakaoTemplate = { id: 'more1', name: '도수 전날 안내', body: '{환자명}님 내일 도수예요.', solapiId: null, talk: null, builtin: false, sort: 5 }

const solapiOf = (over: Partial<SolapiTemplate> = {}): SolapiTemplate => ({
  id: 'KA01TP1',
  channelId: 'KA01PF1',
  name: '내원 예정일 안내',
  state: 'ok',
  content: '안녕하세요 #{환자명}님, ○○정형외과의원입니다.\n\n▶ 예정일: #{예약일시}\n\n감사합니다.',
  title: '내원 예정일 안내',
  sub: '○○정형외과의원',
  ...over,
})
const OK = solapiOf()
/** 빈칸 이름이 우리 칸과 다른 글. 작은 제목에만 있는 빈칸도 있다 */
const ODD = solapiOf({ id: 'KA01TP2', name: '다른 이름 안내', content: '#{이름}님 #{예약일시}에 오세요.', title: '#{이름}님 안내', sub: '#{병원}' })
const PLAIN = solapiOf({ id: 'KA01TP3', name: '빈칸 없는 안내', content: '안녕하세요 김하늘님, 12월 2일은 내원 예정일입니다.', title: null, sub: null })
const WAIT = solapiOf({ id: 'KA01TP4', name: '예약 전날 안내', state: 'wait' })
const ALL = [OK, ODD, PLAIN, WAIT, solapiOf({ id: 'KA01TP5', name: '돌려받은 글', state: 'reject' }), solapiOf({ id: 'KA01TP6', name: '그림 글', state: 'off' })]

const reload = vi.fn()
const CHANNEL = { id: 'KA01PF1', name: '가나정형외과의원', searchId: '@gana' }
const READY: Solapi = { who: 'me', status: 'ready', code: null, channels: [CHANNEL], templates: [OK], picking: false, pickFailed: false, reload, pick: vi.fn() }
/** 솔라피를 아직 · 못 읽음 */
const CANT = { status: 'idle', channels: [], templates: [] } as const
/** OK에 이어 둔 진료 예정일 안내 */
const LINKED: KakaoTemplate = {
  ...DEFAULT_TEMPLATES.find(({ id }) => id === 'fu')!,
  body: '안녕하세요 {환자명}님, ○○정형외과의원입니다.\n\n▶ 예정일: {예약일시}\n\n감사합니다.',
  solapiId: OK.id,
  talk: { channelId: OK.channelId, vars: { 환자명: '환자명', 예약일시: '예약일시' }, title: OK.title, sub: OK.sub },
}
const withFu = (fu: KakaoTemplate) => DEFAULT_TEMPLATES.map((one) => (one.id === 'fu' ? fu : one))

const onTemplate = vi.fn()
const onDrop = vi.fn()
const onSettings = vi.fn()

/** 화면(KakaoScreen)처럼 저장한 값을 다시 내려 준다 */
function Host({ templates, settings, solapi }: { templates: KakaoTemplate[]; settings: KakaoSettings; solapi: Solapi }) {
  const [list, setList] = useState(templates)
  const [now, setNow] = useState(settings)
  return (
    <TemplatePane
      templates={list}
      settings={now}
      clinic={CLINIC}
      now={NOW}
      solapi={solapi}
      onTemplate={(next) => {
        onTemplate(next)
        setList((before) => [...before.filter(({ id }) => id !== next.id), next].sort((a, b) => a.sort - b.sort))
      }}
      onDrop={(id) => {
        onDrop(id)
        setList((before) => before.filter((one) => one.id !== id))
      }}
      onSettings={(next) => {
        onSettings(next)
        setNow(next)
      }}
    />
  )
}
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))
type Given = { templates?: KakaoTemplate[]; settings?: Partial<KakaoSettings>; solapi?: Partial<Solapi> }
const host = ({ templates = [...DEFAULT_TEMPLATES], settings = {}, solapi = {} }: Given = {}) => (
  <Host templates={templates} settings={{ ...SETTINGS, ...settings }} solapi={{ ...READY, ...solapi }} />
)
async function draw(given?: Given) {
  const view = render(host(given))
  await settle()
  return view
}
const list = () => screen.getByRole('group', { name: '문구 목록' })
const item = (name: string) => within(list()).getByRole('button', { name: new RegExp(`^${name}`) })
const nameBox = () => screen.getByRole<HTMLInputElement>('textbox', { name: '이름' })
const bodyBox = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: '문구' })
const solapiPick = () => screen.getByRole<HTMLSelectElement>('combobox', { name: '솔라피 문구' })
const slotPick = (blank: string) => screen.getByRole<HTMLSelectElement>('combobox', { name: `${blank}에 넣을 것` })
const choose = (box: HTMLSelectElement, value: string) => fireEvent.change(box, { target: { value } })
const shownOf = (box: HTMLSelectElement) => box.selectedOptions[0]?.textContent
const READ_ONLY = '심사를 통과한 글이라 여기서는 고칠 수 없어요'
/** 읽기만 되는 솔라피 글 */
const readOnly = () => screen.getByRole('group', { name: new RegExp(READ_ONLY) }).lastElementChild!
const blankTable = () => screen.queryByRole('table', { name: /빈칸에 들어갈 것/ })
/** 줄마다 [빈칸, 고른 칸, 예시] */
const blankRows = () =>
  within(blankTable()!)
    .getAllByRole('row')
    .map((row) => [row.firstElementChild!.textContent, shownOf(within(row).getByRole('combobox')), row.lastElementChild!.textContent])
const bubble = () => screen.getByText('알림톡 도착').parentElement!
const savedCall = () => vi.mocked(saveKakaoTemplate).mock.calls[0]![0]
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
  vi.mocked(deleteKakaoTemplate).mockResolvedValue(true)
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
  it('AC-11305.2: 처음에는 시안처럼 예약 전날 안내가 골라져 있고, 이름 · 솔라피 문구(잇지 않음) · 문구 · 칸 다섯 칩 · [저장] · 미리 보기가 있다', async () => {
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
    expect(shownOf(solapiPick())).toBe('잇지 않음')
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
    await press('저장')
    expect(saveKakaoTemplate).toHaveBeenCalledExactlyOnceWith({ id: 'pre', name: '전날 알림', body: '{환자명}님 내일 오세요.', solapiId: null, talk: null, sort: 1 })
    expect(onTemplate).toHaveBeenCalledExactlyOnceWith({ id: 'pre', name: '전날 알림', body: '{환자명}님 내일 오세요.', solapiId: null, talk: null, sort: 1, builtin: true })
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
    expect(saveKakaoTemplate).toHaveBeenCalledExactlyOnceWith({ id: null, name: '도수 전날', body: '{환자명}님', solapiId: null, talk: null, sort: 5 })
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

describe('AC-11324.1 솔라피 문구 고르기', () => {
  it('AC-11324.1: 고른 채널의 문구가 이름 — 통과 · 심사 중 · 반려 · 쓸 수 없음으로 나오고 통과와 잇지 않음만 고를 수 있다. 손으로 적는 번호 칸은 없다', async () => {
    await draw({ solapi: { templates: ALL } })
    expect([...solapiPick().options].map((o) => [o.textContent, o.disabled])).toEqual([
      ['내원 예정일 안내 — 통과', false],
      ['다른 이름 안내 — 통과', false],
      ['빈칸 없는 안내 — 통과', false],
      ['예약 전날 안내 — 심사 중', true],
      ['돌려받은 글 — 반려', true],
      ['그림 글 — 쓸 수 없음', true],
      ['잇지 않음', false],
    ])
    expect(shownOf(solapiPick())).toBe('잇지 않음')
    expect(screen.getAllByRole('textbox')).toHaveLength(2)
    expect(screen.queryByText(/솔라피 문구 번호/)).toBeNull()
    for (const { id, state } of ALL) if (state !== 'ok') choose(solapiPick(), id)
    expect(shownOf(solapiPick())).toBe('잇지 않음')
    expect(bodyBox().value).toBe(DEFAULT_TEMPLATES[1]!.body)
  })

  it('AC-11324.1: [다시 찾기]는 솔라피를 다시 읽고, 읽는 동안에는 다시 부르지 않는다', async () => {
    const view = await draw()
    await press('다시 찾기')
    expect(reload).toHaveBeenCalledTimes(1)
    view.rerender(host({ solapi: { ...CANT, status: 'reading' } }))
    expect(screen.getByRole('button', { name: '다시 찾기' }).getAttribute('aria-busy')).toBe('true')
    await press('다시 찾기')
    expect(reload).toHaveBeenCalledTimes(1)
    expect(solapiPick().disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe('솔라피 문구를 찾는 중이에요')
  })

  it.each([
    ['낮은 도우미', { ...CANT, who: 'old' }, {}, '도우미 0.23.0 이상이면 쓸 수 있어요'],
    ['보내는 PC가 아님', { ...CANT, who: 'other' }, {}, '보내는 PC에서 고를 수 있어요'],
    ['열쇠를 아직 안 넣음', { ...CANT, who: 'other' }, { pcTag: null }, '설정에서 솔라피를 연결하면 고를 수 있어요'],
  ] as const)('AC-11324.1: 솔라피를 읽을 수 없는 기기(%s)는 까닭을 보이고 고르기가 잠기며 [다시 찾기]가 없다. 글은 그대로 고칠 수 있다', async (_, solapi, settings, why) => {
    await draw({ solapi, settings })
    expect(screen.getByText(why)).toBeTruthy()
    expect(solapiPick().disabled).toBe(true)
    expect(screen.queryByRole('button', { name: '다시 찾기' })).toBeNull()
    type(bodyBox(), '새 글')
    await press('저장')
    expect(savedCall()).toMatchObject({ body: '새 글', solapiId: null, talk: null })
  })

  it('AC-11324.1: 읽기가 실패하면 오류 카드와 [다시 찾기]가 있다', async () => {
    await draw({ solapi: { ...CANT, status: 'failed', code: 'E-KAKAO-KEY' } })
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-KEY')
    await press('다시 찾기')
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['이어 둔 채널이 없음', { channels: [], templates: [] }, {}, '솔라피에 이어 둔 채널이 없어요'],
    ['채널을 아직 안 고름', { channels: [CHANNEL, { ...CHANNEL, id: 'KA01PF2' }], templates: [] }, { channelId: null }, '설정에서 카톡 채널을 먼저 골라 주세요'],
    ['올린 문구가 없음', { templates: [] }, {}, '이 채널에 올린 솔라피 문구가 아직 없어요'],
  ] as const)('AC-11324.1: 읽었는데 고를 것이 없으면(%s) 까닭을 보인다', async (_, solapi, settings, why) => {
    await draw({ solapi, settings })
    expect(screen.getByText(why)).toBeTruthy()
    expect([...solapiPick().options].map((o) => o.textContent)).toEqual(['잇지 않음'])
  })
})

describe('AC-11324.1 이름이 같은 솔라피 문구', () => {
  it('AC-11324.1: 이름이 같은 둘만 뒤에 서로 다른 첫 줄이 붙고, 고르면 그 글이 그대로 이어진다', async () => {
    const visit = solapiOf({ id: 'KA01TP7', name: '진료 예정', content: '안녕하세요 #{환자명}님\n진료 예정일을 알려 드립니다.\n#{예약일시}' })
    const appt = solapiOf({ id: 'KA01TP8', name: '진료 예정', content: '안녕하세요 #{환자명}님\n내원 예정일을 알려 드립니다.\n#{예약일시}' })
    await draw({ solapi: { templates: [OK, visit, appt] } })
    expect([...solapiPick().options].map((o) => o.textContent)).toEqual([
      '내원 예정일 안내 — 통과',
      '진료 예정 — 통과 · 진료 예정일을 알려 드립니다.',
      '진료 예정 — 통과 · 내원 예정일을 알려 드립니다.',
      '잇지 않음',
    ])
    choose(solapiPick(), visit.id)
    await press('저장')
    expect(savedCall()).toMatchObject({ id: 'pre', solapiId: visit.id })
  })
})

describe('REQ-11328 더한 문구 지우기', () => {
  const MINE = { templates: [...DEFAULT_TEMPLATES, MORE] }
  const KIND = DEFAULT_CAL_SETTINGS.kinds[0]!.id
  const button = () => screen.queryByRole('button', { name: '문구 지우기' })
  const dialog = () => screen.queryByRole('alertdialog')
  const ask = async () => {
    fireEvent.click(item(MORE.name))
    await press('문구 지우기')
  }
  const yes = async () => {
    fireEvent.click(within(dialog()!).getByRole('button', { name: '지우기' }))
    await settle()
  }

  it('AC-11328.1: 더한 문구에만 [문구 지우기]가 있다. 기본 문구 여섯과 저장하지 않은 새 문구에는 없다', async () => {
    await draw(MINE)
    for (const { name } of DEFAULT_TEMPLATES) {
      fireEvent.click(item(name))
      expect(button(), name).toBeNull()
    }
    await press('문구 더하기')
    expect(button()).toBeNull()
    fireEvent.click(item(MORE.name))
    expect(button()).not.toBeNull()
  })

  it('AC-11328.2: 물음 창에서 [지우기]를 눌러야 지워진다. [취소]면 그대로다', async () => {
    await draw(MINE)
    await ask()
    expect(within(dialog()!).getByRole('heading').textContent).toBe('도수 전날 안내 문구를 지울까요?')
    expect(within(dialog()!).getByText('웹앱에서만 지워져요. 솔라피에 올린 문구와 보낸 기록은 그대로예요.')).toBeTruthy()
    fireEvent.click(within(dialog()!).getByRole('button', { name: '취소' }))
    expect(dialog()).toBeNull()
    expect(deleteKakaoTemplate).not.toHaveBeenCalled()
    expect(item(MORE.name)).toBeTruthy()
  })

  it('AC-11328.2: 지우면 목록 · 종류 고르기에서 사라지고 첫 문구가 골라진다', async () => {
    await draw(MINE)
    expect(screen.getAllByRole('option', { name: MORE.name }).length).toBeGreaterThan(0)
    await ask()
    await yes()
    expect(deleteKakaoTemplate).toHaveBeenCalledExactlyOnceWith('more1')
    expect(onDrop).toHaveBeenCalledExactlyOnceWith('more1')
    expect(dialog()).toBeNull()
    expect(within(list()).queryByText(MORE.name)).toBeNull()
    expect(screen.queryByRole('option', { name: MORE.name })).toBeNull()
    expect(item('예약 전날 안내').getAttribute('aria-pressed')).toBe('true')
    expect(nameBox().value).toBe('예약 전날 안내')
  })

  it('AC-11328.2: 지우지 못하면 창을 둔 채 까닭을 보이고 문구는 그대로다', async () => {
    vi.mocked(deleteKakaoTemplate).mockRejectedValue(new Error('failed'))
    await draw(MINE)
    await ask()
    await yes()
    expect(within(dialog()!).getByRole('alert').textContent).toBe('지우지 못했어요. 다시 눌러 주세요')
    expect(onDrop).not.toHaveBeenCalled()
    expect(within(list()).getByText(MORE.name)).toBeTruthy()
  })

  it.each(['pre', 'day'])('AC-11328.3: 진료 종류의 %s 칸에 고른 문구면 창 없이 까닭을 보이고 보내지 않는다', async (stage) => {
    await draw({ ...MINE, settings: { kindMap: { [KIND]: { pre: null, day: null, [stage]: 'more1' } } } })
    await ask()
    expect(dialog()).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe('진료 종류에서 쓰고 있어요. 아래 표에서 다른 문구로 바꾼 뒤 지워 주세요')
    expect(deleteKakaoTemplate).not.toHaveBeenCalled()
  })

  it('AC-11328.3: 예약 설정에서 없앤 종류만 쓰면 막지 않고, 그 칸만 처음 문구로 바꿔 저장한 뒤 지운다(보내지 않음은 그대로)', async () => {
    const kindMap = { gone1: { pre: 'more1', day: null }, gone2: { pre: null, day: 'more1' }, [KIND]: { pre: 'pre', day: null } }
    await draw({ ...MINE, settings: { kindMap } })
    await ask()
    expect(saveKakaoSettings).not.toHaveBeenCalled() // 물음 창에서 [지우기]를 눌러야 바뀐다
    await yes()
    const next = { gone1: { pre: 'pre', day: null }, gone2: { pre: null, day: 'day' }, [KIND]: { pre: 'pre', day: null } }
    expect(saveKakaoSettings).toHaveBeenCalledExactlyOnceWith({ kindMap: next })
    expect(onSettings).toHaveBeenCalledExactlyOnceWith({ ...SETTINGS, kindMap: next })
    expect(vi.mocked(saveKakaoSettings).mock.invocationCallOrder[0]!).toBeLessThan(vi.mocked(deleteKakaoTemplate).mock.invocationCallOrder[0]!)
    expect(onDrop).toHaveBeenCalledExactlyOnceWith('more1')
  })

  it('AC-11328.3: 없앤 종류와 있는 종류가 함께 쓰면, 또 종류를 아직 못 읽었으면 쓰는 중이라고 알린다', async () => {
    await draw({ ...MINE, settings: { kindMap: { gone1: { pre: 'more1', day: null }, [KIND]: { pre: 'more1', day: null } } } })
    await ask()
    expect(dialog()).toBeNull()
    cleanup()
    vi.mocked(loadCalendarSettings).mockRejectedValue(new Error('x'))
    await draw({ ...MINE, settings: { kindMap: { gone1: { pre: 'more1', day: null } } } })
    await ask()
    expect(dialog()).toBeNull()
    expect(saveKakaoSettings).not.toHaveBeenCalled()
    expect(deleteKakaoTemplate).not.toHaveBeenCalled()
  })

  it('AC-11328.3: 대기 중인 카톡이 써서 서버가 지우지 않았으면 창을 닫고 까닭을 보인다', async () => {
    vi.mocked(deleteKakaoTemplate).mockResolvedValue(false)
    await draw(MINE)
    await ask()
    await yes()
    expect(dialog()).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe('보낼 카톡에서 쓰고 있어요. 그 카톡이 끝난 뒤 지워 주세요')
    expect(onDrop).not.toHaveBeenCalled()
    expect(item(MORE.name).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('AC-11324.2 통과한 문구를 고르면', () => {
  it('AC-11324.2: 글은 솔라피 글 그대로 읽기만이고, 이름이 같은 빈칸은 저절로 맞아 예시가 보인다. 글은 시안 글 그대로다', async () => {
    const { container } = await draw()
    fireEvent.click(item('진료 예정일 안내'))
    choose(solapiPick(), OK.id)
    expect(shownOf(solapiPick())).toBe('내원 예정일 안내 — 통과')
    expect(screen.queryByRole('textbox', { name: '문구' })).toBeNull()
    expect(screen.queryByRole('button', { name: '{환자명}' })).toBeNull()
    expect(readOnly().textContent).toBe(OK.content)
    expect([...readOnly().children].map((chip) => chip.textContent)).toEqual(['#{환자명}', '#{예약일시}'])
    expect(blankRows()).toEqual([
      ['#{환자명}', '환자 이름', '김하늘'],
      ['#{예약일시}', '예약 날짜와 시간', '12월 15일 (화)'],
    ])
    expect([...slotPick('환자명').options].filter((o) => !o.disabled).map((o) => o.textContent)).toEqual(['환자 이름', '병원 이름', '예약 날짜와 시간', '진료 항목', '병원 전화'])
    const words = ['솔라피에 올린 글을 저절로 찾아와요', READ_ONLY, '빈칸에 들어갈 것', '이름이 같으면 저절로 맞춰요', '글을 바꾸려면 솔라피에서 새 글로 심사를 받고 여기서 골라 주세요']
    for (const text of words) {
      expect(MOCKUP, text).toContain(text)
      expect(container.textContent, text).toContain(text)
    }
    expect(screen.queryByText('이벤트 · 할인 같은 광고 글은 카카오가 받아 주지 않아요')).toBeNull()
    expect(screen.queryByText(/이 글에는 빈칸이 없어/)).toBeNull()
    expect(nestedBoxes(container)).toEqual([])
    expect(saveKakaoTemplate).not.toHaveBeenCalled()
  })

  it('AC-11324.2: 이름이 다른 빈칸은 고르세요이고, 다 맞추기 전에는 저장하지 않고 까닭을 보인다. 제목에만 있는 빈칸도 함께 맞춘다', async () => {
    await draw({ solapi: { templates: [ODD] } })
    choose(solapiPick(), ODD.id)
    expect(blankRows()).toEqual([
      ['#{이름}', '고르세요', ''],
      ['#{예약일시}', '예약 날짜와 시간', '12월 15일 (화) 10:00'],
      ['#{병원}', '고르세요', ''],
    ])
    expect(bubble().textContent).toContain('#{이름}님 12월 15일 (화) 10:00에 오세요.')
    await press('저장')
    expect(screen.getByRole('alert').textContent).toBe('빈칸에 들어갈 것을 모두 골라 주세요: #{이름} #{병원}')
    choose(slotPick('이름'), '환자명')
    expect(screen.queryByRole('alert')).toBeNull()
    await press('저장')
    expect(screen.getByRole('alert').textContent).toBe('빈칸에 들어갈 것을 모두 골라 주세요: #{병원}')
    expect(saveKakaoTemplate).not.toHaveBeenCalled()
    choose(slotPick('병원'), '병원명')
    expect(bubble().textContent).toBe('알림톡 도착가나정형외과의원김하늘님 안내김하늘님 12월 15일 (화) 10:00에 오세요.')
    await press('저장')
    expect(saveKakaoTemplate).toHaveBeenCalledExactlyOnceWith({
      id: 'pre',
      name: '예약 전날 안내',
      body: '{환자명}님 {예약일시}에 오세요.',
      solapiId: ODD.id,
      talk: { channelId: ODD.channelId, vars: { 이름: '환자명', 예약일시: '예약일시', 병원: '병원명' }, title: '#{이름}님 안내', sub: '#{병원}' },
      sort: 1,
    })
  })

  it('AC-11324.2: 병원 전화를 모르면 예시도 실제로 나가는 글(병원 전화)이다', async () => {
    const call = solapiOf({ content: '문의 #{병원전화}', title: null, sub: null })
    render(<TemplatePane templates={[...DEFAULT_TEMPLATES]} settings={SETTINGS} clinic={{ ...CLINIC, tel: null }} now={NOW} solapi={{ ...READY, templates: [call] }} onTemplate={onTemplate} onDrop={onDrop} onSettings={onSettings} />)
    await settle()
    choose(solapiPick(), call.id)
    expect(blankRows()).toEqual([['#{병원전화}', '병원 전화', '병원 전화']])
    expect(bubble().textContent).toBe('알림톡 도착문의 병원 전화')
  })

  it('AC-11324.2: 솔라피 글에 # 없이 적은 {환자명}이 있으면 저장하지 않고 까닭을 보인다(카톡에는 그 글자 그대로 나간다)', async () => {
    await draw({ solapi: { templates: [solapiOf({ content: '{환자명}님 #{예약일시}' })] } })
    choose(solapiPick(), OK.id)
    await press('저장')
    expect(screen.getByRole('alert').textContent).toBe('솔라피 글에 # 없이 적은 칸이 있어 채워지지 않아요: {환자명}')
    expect(saveKakaoTemplate).not.toHaveBeenCalled()
  })

  it('AC-11324.2 · AC-11324.5: 글 · 제목 · 빈칸 이름은 글자로만 그린다(HTML로 풀지 않음)', async () => {
    const { container } = await draw({ solapi: { templates: [solapiOf({ content: '<b>굵게</b> #{<i>칸</i>}', title: '<u>제목</u>', sub: '<s>작은</s>' })] } })
    choose(solapiPick(), OK.id)
    expect(readOnly().textContent).toBe('<b>굵게</b> #{<i>칸</i>}')
    expect(bubble().textContent).toContain('<s>작은</s><u>제목</u><b>굵게</b>')
    expect(container.querySelector('b, i, u, s')).toBeNull()
  })

  it('AC-11324.2: 고르던 것은 다른 문구를 보고 와도 남고, 문구끼리 섞이지 않는다', async () => {
    await draw({ solapi: { templates: [ODD] } })
    choose(solapiPick(), ODD.id)
    choose(slotPick('이름'), '환자명')
    fireEvent.click(item('예약 당일 안내'))
    expect(shownOf(solapiPick())).toBe('잇지 않음')
    expect(bodyBox().value).toBe(DEFAULT_TEMPLATES[2]!.body)
    fireEvent.click(item('예약 전날 안내'))
    expect([shownOf(solapiPick()), shownOf(slotPick('이름')), shownOf(slotPick('병원'))]).toEqual(['다른 이름 안내 — 통과', '환자 이름', '고르세요'])
  })
})

describe('AC-11324.3 빈칸이 없는 글', () => {
  it('AC-11324.3: 환자에게 쓸 수 없다는 시안 글이 나오고 표는 없다. 저장은 되고 목록 표시는 빈칸 없음이다', async () => {
    const { container } = await draw({ solapi: { templates: [PLAIN] } })
    choose(solapiPick(), PLAIN.id)
    const box = screen.getByText('이 글에는 빈칸이 없어 환자에게 쓸 수 없어요').closest('div')!.textContent!
    expect(box).toBe(
      '이 글에는 빈칸이 없어 환자에게 쓸 수 없어요모든 분께 같은 이름 · 같은 날짜로 나가요. 솔라피에서 이름 자리는 #{환자명}, 날짜 자리는 #{예약일시}로 바꿔 새로 등록해 주세요. 내 번호로 시험하는 것은 이대로도 돼요.',
    )
    expect(MOCKUP.replace(/<[^>]+>/g, '')).toContain(box)
    expect(blankTable()).toBeNull()
    expect(readOnly().textContent).toBe(PLAIN.content)
    expect(nestedBoxes(container)).toEqual([])
    await press('저장')
    expect(savedCall()).toMatchObject({ body: PLAIN.content, solapiId: PLAIN.id, talk: { channelId: PLAIN.channelId, vars: {}, title: null, sub: null } })
    expect(within(item('예약 전날 안내')).getByText('빈칸 없음')).toBeTruthy()
  })
})

describe('AC-11324.4 문구 목록 표시', () => {
  it('AC-11324.4: 이은 문구는 카톡 가능, 같은 이름이 심사 중이면 심사 중, 그 밖은 심사 전이다. 칩 글은 시안 글이다', async () => {
    await draw({ templates: withFu(LINKED), solapi: { templates: ALL } })
    const chips = within(list()).getAllByRole('button').map((one) => one.querySelector('span > span')!.textContent)
    expect(chips).toEqual(['심사 전', '심사 중', '심사 전', '심사 전', '심사 전', '카톡 가능'])
    for (const chip of [...chips, '빈칸 없음']) expect(MOCKUP).toContain(`'${chip}'`)
  })
})

describe('AC-11324.5 이은 문구의 미리 보기', () => {
  it('AC-11324.5: 작은 제목과 강조 제목이 말풍선 위에 있고 글은 채운 솔라피 글이다', async () => {
    await draw({ templates: withFu(LINKED) })
    fireEvent.click(item('진료 예정일 안내'))
    expect(bubble().textContent).toBe('알림톡 도착○○정형외과의원내원 예정일 안내안녕하세요 김하늘님, ○○정형외과의원입니다.\n\n▶ 예정일: 12월 15일 (화)\n\n감사합니다.')
    expect([...bubble().querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['김하늘', '12월 15일 (화)'])
  })
})

describe('AC-11324.6 저장하는 것', () => {
  it('AC-11324.6: 솔라피 문구 번호 · 채널 번호 · 빈칸 짝 · 제목 둘 · 우리 칸으로 바꾼 글만 보낸다', async () => {
    await draw()
    fireEvent.click(item('진료 예정일 안내'))
    choose(solapiPick(), OK.id)
    await press('저장')
    const { body, solapiId, talk } = LINKED
    expect(saveKakaoTemplate).toHaveBeenCalledExactlyOnceWith({ id: 'fu', name: '진료 예정일 안내', body, solapiId, talk, sort: 4 })
    expect(screen.getByRole('status').textContent).toBe('저장했어요')
    expect(within(item('진료 예정일 안내')).getByText('카톡 가능')).toBeTruthy()
    expect(shownOf(solapiPick())).toBe('내원 예정일 안내 — 통과')
  })

  it('AC-11324.6: 잇지 않음으로 돌아가면 적던 글을 다시 고칠 수 있고, 저장하면 번호와 이음이 둘 다 빈다', async () => {
    await draw({ templates: withFu(LINKED) })
    type(bodyBox(), '적던 글')
    choose(solapiPick(), OK.id)
    choose(solapiPick(), '')
    expect(bodyBox().value).toBe('적던 글')
    fireEvent.click(item('진료 예정일 안내'))
    choose(solapiPick(), '')
    expect(bodyBox().value).toBe(LINKED.body)
    type(bodyBox(), '{환자명}님 새 글')
    await press('저장')
    expect(saveKakaoTemplate).toHaveBeenCalledExactlyOnceWith({ id: 'fu', name: '진료 예정일 안내', body: '{환자명}님 새 글', solapiId: null, talk: null, sort: 4 })
    expect(shownOf(solapiPick())).toBe('잇지 않음')
  })

  /** ODD에 이어 둔 문구. DB(jsonb)는 짝의 차례를 지키지 않는다 */
  const CUSTOM: KakaoTemplate = {
    ...LINKED,
    body: '{환자명}님 {예약일시}에 오세요.',
    solapiId: ODD.id,
    talk: { channelId: ODD.channelId, vars: { 병원: '병원명', 이름: '환자명', 예약일시: '예약일시' }, title: ODD.title, sub: ODD.sub },
  }
  it.each([
    ['보내는 PC가 아니', { ...CANT, who: 'other' }, '이어 둔 솔라피 문구'],
    ['도우미가 낮', { ...CANT, who: 'old' }, '이어 둔 솔라피 문구'],
    ['아직 읽는 중이', { ...CANT, status: 'reading' }, '이어 둔 솔라피 문구'],
    ['읽기가 실패했', { ...CANT, status: 'failed', code: 'E-KAKAO-NET' }, '이어 둔 솔라피 문구'],
    ['그 번호가 목록에 없', { templates: [OK] }, '이어 둔 솔라피 문구 — 목록에 없음'],
  ] as const)('AC-11324.6: %s어도 이어 둔 것이 보이고, 이름만 고쳐 저장하면 이음이 그대로 남는다', async (_, solapi, label) => {
    await draw({ templates: withFu(CUSTOM), solapi })
    fireEvent.click(item('진료 예정일 안내'))
    expect(solapiPick().value).toBe(ODD.id)
    expect(shownOf(solapiPick())).toBe(label)
    expect(readOnly().textContent).toBe(ODD.content)
    expect(blankRows().map((row) => row.slice(0, 2))).toEqual([
      ['#{이름}', '환자 이름'],
      ['#{예약일시}', '예약 날짜와 시간'],
      ['#{병원}', '병원 이름'],
    ])
    for (const blank of ['이름', '예약일시', '병원']) expect(slotPick(blank).disabled).toBe(true)
    type(nameBox(), '새 이름')
    await press('저장')
    const { body, solapiId, talk } = CUSTOM
    expect(saveKakaoTemplate).toHaveBeenCalledExactlyOnceWith({ id: 'fu', name: '새 이름', body, solapiId, talk, sort: 4 })
    expect(within(item('새 이름')).getByText('카톡 가능')).toBeTruthy()
  })

  it('AC-11324.6: 읽는 동안 이름을 고치기 시작해도 저장된 짝 그대로이고, 다 읽으면 짝을 바꿀 수 있다. 다시 찾는 동안에도 고르던 것이 남는다', async () => {
    const templates = withFu(CUSTOM)
    const view = await draw({ templates, solapi: { ...CANT, status: 'reading' } })
    fireEvent.click(item('진료 예정일 안내'))
    type(nameBox(), '새 이름')
    view.rerender(host({ templates, solapi: { templates: [ODD] } }))
    expect(nameBox().value).toBe('새 이름')
    expect(shownOf(solapiPick())).toBe('다른 이름 안내 — 통과')
    expect(shownOf(slotPick('병원'))).toBe('병원 이름')
    choose(slotPick('병원'), '병원전화')
    view.rerender(host({ templates, solapi: { ...CANT, status: 'reading' } }))
    expect(shownOf(slotPick('병원'))).toBe('병원 전화')
    view.rerender(host({ templates, solapi: { templates: [ODD] } }))
    await press('저장')
    expect(savedCall()).toMatchObject({ name: '새 이름', solapiId: ODD.id, talk: { vars: { 이름: '환자명', 예약일시: '예약일시', 병원: '병원전화' } } })
  })

  it('AC-11324.6: 두 빈칸에 같은 칸을 넣은 문구도 저장된 짝이 모두 보이고, 그중 하나만 바꿀 수 있다', async () => {
    const twice = solapiOf({ content: '#{이름}님(#{성함})', title: null, sub: null })
    const templates = withFu({ ...LINKED, body: '{환자명}님({환자명})', talk: { channelId: twice.channelId, vars: { 이름: '환자명', 성함: '환자명' }, title: null, sub: null } })
    const view = await draw({ templates, solapi: { ...CANT, who: 'other' } })
    fireEvent.click(item('진료 예정일 안내'))
    expect(blankRows().map((row) => row[0])).toEqual(['#{이름}', '#{성함}'])
    view.rerender(host({ templates, solapi: { templates: [twice] } }))
    choose(slotPick('성함'), '병원명')
    await press('저장')
    expect(savedCall()).toMatchObject({ body: '{환자명}님({병원명})', talk: { vars: { 이름: '환자명', 성함: '병원명' } } })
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
