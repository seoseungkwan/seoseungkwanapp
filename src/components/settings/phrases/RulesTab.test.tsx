// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { ourClinicPhrases, type Phrases } from '@/lib/precheck/memo'
import { RulesTab } from './RulesTab'

// 설정 '표기 규칙' 묶음(memo-settings AC-3007.2)

afterEach(cleanup)

let latest: Phrases
function Harness({ start = ourClinicPhrases() }: { start?: Phrases }) {
  const [draft, setDraft] = useState(start)
  latest = draft
  return <RulesTab draft={draft} errors={[]} onChange={setDraft} />
}

describe('AC-3007.2 표기 규칙', () => {
  it('AC-3007.2: 좌우 기본 표기·앞에 한 번 적힌 좌우를 고른다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    expect((screen.getByLabelText('좌우 기본 표기') as HTMLSelectElement).value).toBe('quantity')
    await user.selectOptions(screen.getByLabelText('좌우 기본 표기'), 'chart')
    expect(latest.TPL.sideMode).toBe('chart')
    await user.selectOptions(screen.getByLabelText('앞에 한 번 적힌 좌우'), 'adjacent')
    expect(latest.TPL.sideSpread).toBe('adjacent')
  })

  it.each([
    ['경추 CPB 따로 쓰기', true, (p: Phrases) => p.TPL.splitCpb, false],
    ['요추 SNB 따로 쓰기', true, (p: Phrases) => p.TPL.splitSnb, false],
    ['시술 줄 나누기', true, (p: Phrases) => p.TPL.splitEach, false],
    ['무릎 세트(FNB·SNB + IA)면 IA 줄 생략', true, (p: Phrases) => p.TPL.kneeSetSkipIa, false],
    ['무릎 세트 날에 트리암·덱사가 있으면 IA 줄 쓰기', false, (p: Phrases) => p.memoRules?.kneeSetIaWithDrug, true],
    ['IA·건초내주사 줄에 좌우 넣기', false, (p: Phrases) => p.memoRules?.iaSide, true],
  ])('AC-3007.2: 켜고 끄기: %s (처음 값은 지금 동작)', async (name, start, read, after) => {
    const user = userEvent.setup()
    render(<Harness />)
    const box = screen.getByRole('checkbox', { name }) as HTMLInputElement
    expect(box.checked).toBe(start)
    await user.click(box)
    expect(read(latest)).toBe(after)
    expect(box.checked).toBe(after)
  })

  it('AC-3007.2: 새 켜기 칸은 안내 글로 무엇이 바뀌는지 말한다', () => {
    render(<Harness />)
    const helpOf = (name: string) => document.getElementById(screen.getByRole('checkbox', { name }).getAttribute('aria-describedby') ?? '')?.textContent
    expect(helpOf('무릎 세트 날에 트리암·덱사가 있으면 IA 줄 쓰기')).toBe('끄면 지금처럼 IA 줄을 생략하고 [약 확인]을 남겨요')
    expect(helpOf('IA·건초내주사 줄에 좌우 넣기')).toBe('켜면 IA injection of - Rt knee(triam)')
  })

  it('AC-3007.2: 코드별 좌우를 더하고 고르고 지운다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(screen.getByLabelText('더할 코드'), 'la247')
    await user.selectOptions(screen.getByLabelText('더할 코드의 좌우'), 'omit')
    await user.click(screen.getByRole('button', { name: '+ 코드 더하기' }))
    expect(latest.TPL.sideByCode).toEqual({ LA247: 'omit' })
    const table = screen.getByRole('table', { name: '코드별 좌우' })
    await user.selectOptions(within(table).getByLabelText('LA247 좌우'), 'keep')
    expect(latest.TPL.sideByCode).toEqual({ LA247: 'keep' })
    await user.type(screen.getByLabelText('더할 코드'), 'LA247')
    await user.click(screen.getByRole('button', { name: '+ 코드 더하기' }))
    expect(screen.getByText('이미 있는 코드예요')).toBeTruthy()
    expect(latest.TPL.sideByCode).toEqual({ LA247: 'keep' })
    await user.click(within(table).getByRole('button', { name: 'LA247 지우기' }))
    expect(latest.TPL.sideByCode).toEqual({})
  })

  it('AC-16409.2: 좌우 기본 표기와 코드별 좌우에서 1이면 차트 좌우 · 1.5 이상 both를 고른다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const mode = screen.getByLabelText('좌우 기본 표기') as HTMLSelectElement
    expect([...mode.options].map((option) => option.textContent)).toContain('1이면 차트 Lt/Rt, 1.5 이상이면 both')
    await user.selectOptions(mode, 'quantityChart')
    expect(latest.TPL.sideMode).toBe('quantityChart')
    await user.type(screen.getByLabelText('더할 코드'), 'LA247')
    await user.selectOptions(screen.getByLabelText('더할 코드의 좌우'), 'quantityChart')
    await user.click(screen.getByRole('button', { name: '+ 코드 더하기' }))
    expect(latest.TPL.sideByCode).toEqual({ LA247: 'quantityChart' })
    const table = screen.getByRole('table', { name: '코드별 좌우' })
    const row = within(table).getByLabelText('LA247 좌우') as HTMLSelectElement
    expect(row.selectedOptions[0].textContent).toBe('1이면 차트 좌우 · 1.5 이상 both')
  })

  it('AC-3007.2: 부위 영어 표기 12칸은 지금 쓰는 값으로 보이고, 하나를 고치면 12칸이 모두 저장된다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const group = screen.getByRole('group', { name: '부위 영어 표기' })
    expect(within(group).getAllByRole('textbox')).toHaveLength(12)
    const knee = within(group).getByLabelText('무릎') as HTMLInputElement
    expect(knee.value).toBe('knee')
    await user.clear(knee)
    await user.type(knee, 'Knee')
    expect(latest.TPL.siteNames).toEqual({ cervical: 'C', lumbar: 'L', shoulder: 'shoulder', knee: 'Knee', ankle: 'ankle', elbow: 'elbow', wrist: 'wrist', hand: 'hand', hip: 'hip', chest: 'rib', foot: 'foot', upper: 'upper extremity' })
  })

  it('AC-3007.2: 표기 바꾸기를 고친다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const rename = screen.getByLabelText(/표기 바꾸기/) as HTMLTextAreaElement
    expect(rename.value).toBe('C-MBB > MBB C')
    await user.type(rename, '{Enter}L-MBB > MBB L')
    expect(latest.TPL.rename).toBe('C-MBB > MBB C\nL-MBB > MBB L')
  })

  it('AC-3007.2: 틀린 칸의 글을 보인다', () => {
    render(<RulesTab draft={ourClinicPhrases()} errors={[{ path: 'TPL.sideByCode.LA1', message: '처방코드 형식 또는 중복을 확인해 주세요.' }, { path: 'memoRules.iaSide', message: '켜기·끄기 값을 확인해 주세요.' }]} onChange={() => {}} />)
    expect(screen.getByText('처방코드 형식 또는 중복을 확인해 주세요.')).toBeTruthy()
    expect(screen.getByText('켜기·끄기 값을 확인해 주세요.')).toBeTruthy()
  })
})

// ── claim-memo-tune TASK-6: 레벨 글자 붙여 쓰기 칸(requirements.md '화면 글', 시안 ?s=rules) ─────────────
describe('AC-9402.5 레벨 글자 붙여 쓰기 칸', () => {
  const LEVEL_TIGHT = '레벨 글자를 숫자에 붙여 쓰기 (L 4,5 → L4,5)'

  it("AC-9402.5: 켜고 끄기 묶음 맨 끝에 '레벨 글자를 숫자에 붙여 쓰기 (L 4,5 → L4,5)' 칸이 있고, 칸이 없으면 꺼짐이며 풀이 글이 없다", () => {
    render(<Harness />)
    const boxes = within(screen.getByRole('group', { name: '켜고 끄기' })).getAllByRole('checkbox')
    const box = boxes.at(-1) as HTMLInputElement
    expect(box).toBe(screen.getByRole('checkbox', { name: LEVEL_TIGHT }))
    expect(Object.hasOwn(ourClinicPhrases().TPL, 'levelTight')).toBe(false)
    expect(box.checked).toBe(false)
    expect(box.getAttribute('aria-describedby')).toBeNull()
  })

  it('AC-9402.5: 누르면 TPL.levelTight를 켜고, 다시 누르면 끈다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const box = screen.getByRole('checkbox', { name: LEVEL_TIGHT }) as HTMLInputElement
    await user.click(box)
    expect(latest.TPL.levelTight).toBe(true)
    expect(box.checked).toBe(true)
    await user.click(box)
    expect(latest.TPL.levelTight).toBe(false)
    expect(box.checked).toBe(false)
  })

  it('AC-9402.5: TPL.levelTight가 켜져 있으면 켜진 칸으로 보이고, 틀린 값이면 그 칸 아래 글이 보인다', () => {
    const on = ourClinicPhrases()
    on.TPL.levelTight = true
    render(<Harness start={on} />)
    expect((screen.getByRole('checkbox', { name: LEVEL_TIGHT }) as HTMLInputElement).checked).toBe(true)
    cleanup()
    render(<RulesTab draft={ourClinicPhrases()} errors={[{ path: 'TPL.levelTight', message: '켜기·끄기 값을 확인해 주세요.' }]} onChange={() => {}} />)
    expect(screen.getByRole('checkbox', { name: LEVEL_TIGHT }).getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('켜기·끄기 값을 확인해 주세요.')).toBeTruthy()
  })
})

// ── claim-memo-tune TASK-17: 건초내주사 부위마다 한 줄 칸·부위로 알아볼 차트 말 묶음(requirements.md '화면 글', design.md 14-6, 시안 ?s=sitewords). 처방코드·차트 말은 지어낸 값이다 ─────────────
describe('AC-9420.12 건초내주사 부위마다 한 줄로 쓰기 칸', () => {
  const TS_EACH = '건초내주사 부위마다 한 줄로 쓰기'
  const TS_EACH_HELP = '켜면 건초내주사 부위가 둘 이상일 때 부위마다 한 줄로 써요.'

  it("AC-9420.12: 켜고 끄기에서 'IA·건초내주사 줄에 좌우 넣기' 바로 다음에 칸과 작은 글이 있고, 레벨 글자 칸은 여전히 맨 끝이며, 칸이 없으면 꺼짐이다", () => {
    render(<Harness />)
    const boxes = within(screen.getByRole('group', { name: '켜고 끄기' })).getAllByRole('checkbox')
    const box = screen.getByRole('checkbox', { name: TS_EACH }) as HTMLInputElement
    expect(boxes.indexOf(box)).toBe(boxes.indexOf(screen.getByRole('checkbox', { name: 'IA·건초내주사 줄에 좌우 넣기' })) + 1)
    expect(boxes.at(-1)).toBe(screen.getByRole('checkbox', { name: '레벨 글자를 숫자에 붙여 쓰기 (L 4,5 → L4,5)' }))
    expect(document.getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent).toBe(TS_EACH_HELP)
    expect(Object.hasOwn(ourClinicPhrases().TPL, 'tsEach')).toBe(false)
    expect(box.checked).toBe(false)
  })

  it('AC-9420.12: 누르면 TPL.tsEach가 true, 다시 누르면 false이고, true일 때만 체크된 채로 보인다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const box = screen.getByRole('checkbox', { name: TS_EACH }) as HTMLInputElement
    await user.click(box)
    expect(latest.TPL.tsEach).toBe(true)
    expect(box.checked).toBe(true)
    await user.click(box)
    expect(latest.TPL.tsEach).toBe(false)
    expect(box.checked).toBe(false)
    cleanup()
    const on = ourClinicPhrases()
    on.TPL.tsEach = true
    render(<Harness start={on} />)
    expect((screen.getByRole('checkbox', { name: TS_EACH }) as HTMLInputElement).checked).toBe(true)
  })

  it('AC-9420.13: TPL.tsEach 오류는 그 칸 아래 글이고 칸은 aria-invalid다', () => {
    render(<RulesTab draft={ourClinicPhrases()} errors={[{ path: 'TPL.tsEach', message: '켜기·끄기 값을 확인해 주세요.' }]} onChange={() => {}} />)
    expect(screen.getByRole('checkbox', { name: TS_EACH }).getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('켜기·끄기 값을 확인해 주세요.')).toBeTruthy()
  })
})

describe('AC-9420.12 부위로 알아볼 차트 말 묶음', () => {
  const TITLE = '부위로 알아볼 차트 말'
  const NOTE = '적은 처방코드의 메모 줄 부위를 찾을 때만 써요. 차트에 이 말이 있으면 그 부위로 보고, 메모에는 부위 이름만 써요. 처방코드는 쉼표로 여럿 적을 수 있어요.'
  const SITE_OPTIONS = ['부위 고르기', '어깨 (shoulder)', '목(경추) (neck)', '허리(요추) (lumbar)', '무릎 (knee)', '발목 (ankle)', '팔꿈치 (elbow)', '손목 (wrist)', '손 (hand)', '고관절 (hip)', '갈비뼈 (chest)', '발 (foot)', '팔(상지) (arm)']
  const TWO_ROWS = (): Phrases => {
    const value = ourClinicPhrases()
    value.TPL.siteWords = [
      { codes: ['KK062'], word: 'FNB', site: 'knee' },
      { codes: ['KK062', 'KK090'], word: 'SNB', site: 'knee', text: '무릎' },
    ]
    return value
  }
  const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement

  it("AC-9420.12: '부위 영어 표기' 다음('표기 바꾸기' 앞)에 묶음과 작은 글이 있고, 줄이 없으면 표 없이 '+ 줄 더하기'뿐이다", () => {
    render(<Harness />)
    const group = screen.getByRole('group', { name: TITLE })
    expect(screen.getByRole('group', { name: '부위 영어 표기' }).nextElementSibling).toBe(group)
    expect(group.nextElementSibling?.contains(screen.getByLabelText(/표기 바꾸기/))).toBe(true)
    expect(within(group).getByText(NOTE)).toBeTruthy()
    expect(within(group).queryByRole('table')).toBeNull()
    expect(within(group).getAllByRole('button').map((button) => button.textContent)).toEqual(['+ 줄 더하기'])
    expect(within(group).queryAllByRole('textbox')).toEqual([])
  })

  it("AC-9420.12: '+ 줄 더하기'를 누르면 빈 줄(빈 칸 셋, 부위 고르기)이 표 끝에 생기고, 표 머리는 넷 + 화면 읽기만의 '지우기'다", async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: '+ 줄 더하기' }))
    expect(latest.TPL.siteWords).toEqual([{ codes: [], word: '', site: '' }])
    const table = screen.getByRole('table', { name: TITLE })
    const heads = within(table).getAllByRole('columnheader')
    expect(heads.map((head) => head.textContent)).toEqual(['처방코드', '차트 말', '부위', '메모에 쓸 글', '지우기'])
    expect(within(heads[4]).getByText('지우기').className).toContain('sr-only')
    expect(input('1번째 줄 처방코드').value).toBe('')
    expect(input('1번째 줄 처방코드').placeholder).toBe('예 KK062')
    expect(input('1번째 줄 차트 말').value).toBe('')
    expect(input('1번째 줄 차트 말').placeholder).toBe('예 FNB')
    const site = screen.getByLabelText('1번째 줄 부위') as HTMLSelectElement
    expect(site.value).toBe('')
    expect(site.selectedOptions[0]?.textContent).toBe('부위 고르기')
    expect(input('1번째 줄 메모에 쓸 글').value).toBe('')
    expect(input('1번째 줄 메모에 쓸 글').placeholder).toBe('비우면 부위 영어 이름')
    expect(screen.getByRole('button', { name: '1번째 줄 지우기' }).textContent).toBe('지우기')
    await user.type(input('1번째 줄 차트 말'), 'FNB')
    await user.click(screen.getByRole('button', { name: '+ 줄 더하기' }))
    expect(latest.TPL.siteWords).toEqual([
      { codes: [], word: 'FNB', site: '' },
      { codes: [], word: '', site: '' },
    ])
    expect(input('2번째 줄 차트 말').value).toBe('')
  })

  it('AC-9420.12: 줄이 있으면 표에 그 값이 보이고, 처방코드는 쉼표로 잇고, 메모에 쓸 글 자리 글은 그 부위의 영어 이름이다', () => {
    render(<Harness start={TWO_ROWS()} />)
    expect(input('1번째 줄 처방코드').value).toBe('KK062')
    expect(input('1번째 줄 차트 말').value).toBe('FNB')
    expect((screen.getByLabelText('1번째 줄 부위') as HTMLSelectElement).value).toBe('knee')
    expect(input('1번째 줄 메모에 쓸 글').value).toBe('')
    expect(input('1번째 줄 메모에 쓸 글').placeholder).toBe('비우면 knee')
    expect(input('2번째 줄 처방코드').value).toBe('KK062, KK090')
    expect(input('2번째 줄 메모에 쓸 글').value).toBe('무릎')
  })

  it("AC-9420.12: 부위 고르기는 '부위 고르기'(빈 값) 다음 열두 부위 '{한글 이름} ({부위 영어 이름})'이다", async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: '+ 줄 더하기' }))
    const options = within(screen.getByLabelText('1번째 줄 부위')).getAllByRole('option') as HTMLOptionElement[]
    expect(options.map((option) => option.textContent)).toEqual(SITE_OPTIONS)
    expect(options.map((option) => option.value)).toEqual(['', 'shoulder', 'cervical', 'lumbar', 'knee', 'ankle', 'elbow', 'wrist', 'hand', 'hip', 'chest', 'foot', 'upper'])
  })

  it('AC-9420.12: 처방코드 칸은 쉼표·빈칸으로 나눈 코드를 대문자로 codes에 두고(빈 칸 → []), 고치는 동안 칸 글은 친 그대로다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: '+ 줄 더하기' }))
    const codes = input('1번째 줄 처방코드')
    await user.type(codes, 'kk062, KK090')
    expect(latest.TPL.siteWords?.[0]?.codes).toEqual(['KK062', 'KK090'])
    expect(codes.value).toBe('kk062, KK090')
    await user.tab()
    expect(codes.value).toBe('KK062, KK090')
    await user.clear(codes)
    expect(latest.TPL.siteWords?.[0]?.codes).toEqual([])
    await user.type(codes, ' kk062  x9001,')
    expect(latest.TPL.siteWords?.[0]?.codes).toEqual(['KK062', 'X9001'])
    expect(codes.value).toBe(' kk062  x9001,')
  })

  it('AC-9420.12: 차트 말은 친 글 그대로, 부위를 고르면 자리 글이 바뀌고, 메모에 쓸 글을 비우면 그 줄에 text 칸이 없다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: '+ 줄 더하기' }))
    await user.type(input('1번째 줄 차트 말'), 'Fnb ')
    expect(latest.TPL.siteWords?.[0]?.word).toBe('Fnb ')
    await user.selectOptions(screen.getByLabelText('1번째 줄 부위'), 'cervical')
    expect(latest.TPL.siteWords?.[0]?.site).toBe('cervical')
    expect(input('1번째 줄 메모에 쓸 글').placeholder).toBe('비우면 neck')
    await user.type(input('1번째 줄 메모에 쓸 글'), '목')
    expect(latest.TPL.siteWords?.[0]).toEqual({ codes: [], word: 'Fnb ', site: 'cervical', text: '목' })
    await user.clear(input('1번째 줄 메모에 쓸 글'))
    expect(Object.hasOwn(latest.TPL.siteWords?.[0] ?? {}, 'text')).toBe(false)
    expect(latest.TPL.siteWords?.[0]).toEqual({ codes: [], word: 'Fnb ', site: 'cervical' })
  })

  it("AC-9420.12: '지우기'는 그 줄만 빼고, 마지막 줄을 빼면 TPL.siteWords 칸이 없어지고 표가 사라진다", async () => {
    const user = userEvent.setup()
    render(<Harness start={TWO_ROWS()} />)
    await user.click(screen.getByRole('button', { name: '1번째 줄 지우기' }))
    expect(latest.TPL.siteWords).toEqual([{ codes: ['KK062', 'KK090'], word: 'SNB', site: 'knee', text: '무릎' }])
    expect(input('1번째 줄 처방코드').value).toBe('KK062, KK090')
    expect(screen.queryByLabelText('2번째 줄 처방코드')).toBeNull()
    await user.click(screen.getByRole('button', { name: '1번째 줄 지우기' }))
    expect(Object.hasOwn(latest.TPL, 'siteWords')).toBe(false)
    expect(screen.queryByRole('table', { name: TITLE })).toBeNull()
    expect(screen.getByRole('button', { name: '+ 줄 더하기' })).toBeTruthy()
  })

  it('AC-9420.13: 칸 오류는 그 칸 아래 글이고 칸은 aria-invalid다. 줄 전체·표 전체 오류는 표 아래에 있다', () => {
    const errors = [
      { path: 'TPL.siteWords.0.codes', message: '처방코드를 적어 주세요.' },
      { path: 'TPL.siteWords.0.site', message: '부위를 골라 주세요.' },
      { path: 'TPL.siteWords.0.text', message: '메모에 쓸 글은 앞뒤 빈칸 없이 한 줄로 30자까지 적고 { }는 쓰지 마세요.' },
      { path: 'TPL.siteWords.1.word', message: '같은 처방코드에 같은 차트 말이 이미 있어요: KK062 · SNB' },
      { path: 'TPL.siteWords.1', message: '부위로 알아볼 차트 말 형식을 확인해 주세요.' },
      { path: 'TPL.siteWords', message: '부위로 알아볼 차트 말은 100줄까지 적어 주세요.' },
    ]
    render(<RulesTab draft={TWO_ROWS()} errors={errors} onChange={() => {}} />)
    const cellOf = (label: string) => screen.getByLabelText(label).closest('td') as HTMLElement
    const invalid = (label: string) => screen.getByLabelText(label).getAttribute('aria-invalid')
    expect(invalid('1번째 줄 처방코드')).toBe('true')
    expect(within(cellOf('1번째 줄 처방코드')).getByText('처방코드를 적어 주세요.')).toBeTruthy()
    expect(invalid('1번째 줄 부위')).toBe('true')
    expect(within(cellOf('1번째 줄 부위')).getByText('부위를 골라 주세요.')).toBeTruthy()
    expect(invalid('1번째 줄 메모에 쓸 글')).toBe('true')
    expect(within(cellOf('1번째 줄 메모에 쓸 글')).getByText(errors[2].message)).toBeTruthy()
    expect(invalid('2번째 줄 차트 말')).toBe('true')
    expect(within(cellOf('2번째 줄 차트 말')).getByText(errors[3].message)).toBeTruthy()
    expect(invalid('1번째 줄 차트 말')).toBeNull()
    expect(invalid('2번째 줄 처방코드')).toBeNull()
    const table = screen.getByRole('table', { name: TITLE })
    for (const message of [errors[4].message, errors[5].message]) {
      const line = screen.getByText(message)
      expect(table.contains(line)).toBe(false)
      expect(table.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(screen.getByRole('group', { name: TITLE }).contains(line)).toBe(true)
    }
  })

  it('AC-9420.13: 줄이 없어도 표 전체 오류는 묶음 안에 보인다', () => {
    render(<RulesTab draft={ourClinicPhrases()} errors={[{ path: 'TPL.siteWords', message: '부위로 알아볼 차트 말 형식을 확인해 주세요.' }]} onChange={() => {}} />)
    expect(within(screen.getByRole('group', { name: TITLE })).getByText('부위로 알아볼 차트 말 형식을 확인해 주세요.')).toBeTruthy()
  })
})
