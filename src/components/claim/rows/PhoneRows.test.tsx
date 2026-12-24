// @vitest-environment jsdom
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PhoneDoneLine, PhoneItem } from '@/types/phoneMemo'
import type { VisitExtra } from '@/types/precheck'
import { pickByCode } from '@/lib/phoneMemo/codes'
import { PhoneCodes } from './PhoneCodes'
import { DayLine, PhoneCard, PhoneDoneRow, PhoneEdit } from './PhoneRows'

afterEach(cleanup)

// 시안 p-list-full · p-edit-full 꼴의 가상 진료. 증상 · 상병 · 처방내역은 늘 펼쳐 보인다.
const extra: VisitExtra = {
  medicaid: false,
  notes: [{ code: 'MM421', name: '체외충격파', text: 'Rt shoulder calcific tendinitis' }],
  picks: [
    { code: 'M7531', name: '어깨의 석회성 건염', n: 41, on: true },
    { code: 'M7510', name: '회전근개 증후군', n: 17, on: false },
  ],
}
const item: PhoneItem = {
  id: 'a'.repeat(64), c: 'b'.repeat(64), name: '이가영', date: '2025-12-22',
  rx: [{ name: '체외충격파', qty: 1, benefit: false }, { name: '표층열치료', qty: 2, benefit: true }, { name: '가상주사제', qty: null, benefit: true }],
  dx: [{ c: 'M7511', n: '어깨의 회전근개 증후군', m: true }, { c: 'M7531', n: '어깨의 석회성 건염', m: false }, { c: 'M1700', n: '가상 배제 상병', m: 'x' }, { c: 'M2550', n: '구분 모름', m: null }],
  memo: 'Rt shoulder ESWT 시행\n석회성건염 F/U',
  only: false, on: false, today: false, manual: false, extra,
  warns: ['충격파는 같은 부위 한 달에 3번째예요. 메모에 까닭을 적어 주세요.'],
  chart: [{ kind: 'subj', text: '가상 오른쪽 어깨 통증' }, { kind: 'plan', text: '가상 재진 계획' }],
}

const button = (name: string) => screen.getByRole('button', { name })
/** 증상 · 상병 · 처방내역 칸: 제목 → 줄마다 글 */
const sections = () => Object.fromEntries([...document.querySelectorAll('[data-lines]')].map((el) => [el.firstElementChild!.textContent, [...el.children].slice(1).map((row) => row.textContent)]))
function edit(over: Partial<PhoneItem> = {}) {
  const actions = { onSave: vi.fn(), onCancel: vi.fn() }
  render(<PhoneEdit item={{ ...item, ...over }} {...actions} />)
  return actions
}

describe('④ 메모 카드', () => {
  it('AC-19107.2 이름 전체 · 월일 · 증상 · 상병 · 처방내역 · 메모를 접지 않고 보이고 메모를 누르면 고치기를 알린다', () => {
    const onEdit = vi.fn()
    const onToggle = vi.fn()
    const { container } = render(<PhoneCard item={item} on={false} onEdit={onEdit} onToggle={onToggle} />)
    expect(screen.getByText('이가영')).toBeTruthy()
    expect(screen.getByText('12/22')).toBeTruthy()
    expect(sections()).toEqual({
      증상: ['가상 오른쪽 어깨 통증', '가상 재진 계획'],
      '상병4개': ['주M7511 어깨의 회전근개 증후군', '부M7531 어깨의 석회성 건염', '배제M1700 가상 배제 상병', 'M2550 구분 모름'],
      '처방내역3개': ['체외충격파×1 · 비급여', '표층열치료×2', '가상주사제×?'],
    })
    const memo = screen.getByText(item.memo, { normalizer: (text) => text })
    for (const hidden of [item.id, item.c, '비트에 있는 메모', '넣을 메모']) {
      expect(container.textContent).not.toContain(hidden)
    }
    fireEvent.click(memo)
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('AC-19121.8 처방내역 줄에 처방코드가 있으면 이름 앞에 보인다', () => {
    render(<PhoneCard item={{ ...item, rx: [{ code: 'LA358', name: '신경차단술', qty: 1, benefit: true }, item.rx[0]] }} on onEdit={vi.fn()} onToggle={vi.fn()} />)
    expect(sections()['처방내역2개']).toEqual(['LA358 신경차단술×1', '체외충격파×1 · 비급여'])
  })

  it('AC-19120.4 날 줄은 "{M}월 {D}일({요일})"과 "{n}명"이다', () => {
    render(<DayLine day="2025-12-15" count={9} />)
    expect(screen.getByText('12월 15일(월)').parentElement?.textContent).toBe('12월 15일(월)9명')
  })

  it('AC-19107.2 없는 칸은 제목째 그리지 않는다', () => {
    const { container } = render(<PhoneCard item={{ ...item, rx: [], dx: [], chart: [] }} on onEdit={vi.fn()} onToggle={vi.fn()} />)
    expect(sections()).toEqual({})
    for (const title of ['증상', '상병0', '처방내역']) expect(container.textContent).not.toContain(title)
  })

  it('AC-19107.7 비트에 다른 메모가 있으면 지울 글(줄 그음)과 넣을 메모를 나눠 보이고, 뒤에 붙이는 사람은 줄을 긋지 않는다', () => {
    const card = (how: 'replace' | 'append') => <PhoneCard item={{ ...item, old: { how, text: '직원이 넣은\n다른 메모' } }} on onEdit={vi.fn()} onToggle={vi.fn()} />
    const { rerender } = render(card('replace'))
    const old = () => screen.getByText('직원이 넣은\n다른 메모', { normalizer: (text) => text })
    const order = (a: Node, b: Node) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
    expect(screen.getByText('비트에 있는 메모 — 넣으면 지우고 아래 메모로 바꿔요')).toBeTruthy()
    expect(old().className).toContain('line-through')
    expect(order(old(), screen.getByText('넣을 메모'))).toBeTruthy()
    expect(order(screen.getByText('넣을 메모'), screen.getByText(item.memo, { normalizer: (text) => text }))).toBeTruthy()
    rerender(card('append'))
    expect(screen.getByText('비트에 있는 메모 — 이 글 뒤에 아래 메모를 붙여요')).toBeTruthy()
    expect(screen.queryByText('비트에 있는 메모 — 넣으면 지우고 아래 메모로 바꿔요')).toBeNull()
    expect(old().className).not.toContain('line-through')
    expect(screen.getByText('넣을 메모')).toBeTruthy()
  })

  it('AC-19107.3 경고 줄의 스위치는 고치기를 열지 않고 부모가 준 켜짐 값을 따른다', () => {
    const actions = { onToggle: vi.fn(), onEdit: vi.fn() }
    const card = (on: boolean) => <PhoneCard item={item} on={on} {...actions} />
    const { rerender } = render(card(false))
    expect(screen.getByText('⚠ 규칙 경고가 있어 꺼 두었어요. 눌러서 경고를 보고 고쳐 주세요.')).toBeTruthy()
    fireEvent.click(screen.getByRole('switch', { name: /이가영/, checked: false }))
    expect(actions.onToggle).toHaveBeenCalledTimes(1)
    expect(actions.onEdit).not.toHaveBeenCalled()
    rerender(card(true))
    expect(screen.getByRole('switch', { name: /이가영/, checked: true })).toBeTruthy()
  })

  it('AC-19107.4 특정내역과 고른 상병은 있는 것만 센다. 청구메모를 이미 넣은 줄에는 별도 안내가 있다', () => {
    const card = (fields: VisitExtra, only = false) => (
      <PhoneCard item={{ ...item, dx: [], extra: fields, only, memo: only ? '' : item.memo }} on={false} onEdit={vi.fn()} onToggle={vi.fn()} />
    )
    const { rerender } = render(card(extra))
    expect(screen.getByText('특정내역 1 · 상병 1')).toBeTruthy()
    rerender(card({ ...extra, picks: [extra.picks[1]] }, true))
    expect(screen.getByText('특정내역 1')).toBeTruthy()
    expect(screen.getByText('청구메모는 비트에 넣었어요 · 특정내역 · 상병만 넣어요')).toBeTruthy()
    rerender(card({ ...extra, notes: [] }))
    expect(screen.getByText('상병 1')).toBeTruthy()
    rerender(card({ medicaid: false, notes: [], picks: [] }))
    expect(screen.queryByText(/특정내역|상병/)).toBeNull()
  })
})

describe('처방코드로 고르기', () => {
  const name = (code: string) => `가상 ${code}`
  /** 코드마다 n명 */
  const people = (counts: Record<string, number>) => Object.entries(counts).flatMap(([code, n]) => Array.from({ length: n }, () => ({ rx: [{ code, name: name(code), qty: 1, benefit: true }] })))
  function codes(items: { rx: PhoneItem['rx'] }[], pick: { code?: string; typed?: string } = {}) {
    const actions = { onType: vi.fn(), onCode: vi.fn() }
    const { code = null, typed = '' } = pick
    render(<PhoneCodes total={items.length} typed={typed} found={pickByCode(items, { code, typed })} {...actions} />)
    return actions
  }
  const chips = () => screen.getAllByRole('button').map((chip) => chip.textContent)
  const six = { A1: 6, A2: 5, A3: 4, A4: 3, A5: 2, A6: 1 }

  it('AC-19121.1 제목 · 안내 · 글 칸과 "모두 {n}명" · "{코드} {짧은 이름} {n}명" 칩이 있다', () => {
    const { onCode } = codes(people({ LA358: 2, MM015: 3 }))
    const box = within(screen.getByRole('group', { name: '처방코드로 고르기' }))
    expect(box.getByText('코드를 적거나 단추를 누르면 그 처방이 있는 사람만 보여요')).toBeTruthy()
    expect(box.getByPlaceholderText('처방코드나 이름 입력 (예: LA358)')).toBeTruthy()
    expect(chips()).toEqual(['모두 5명', 'MM015 가상 MM015 3명', 'LA358 가상 LA358 2명'])
    expect(button('모두 5명').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(button('LA358 가상 LA358 2명'))
    expect(onCode).toHaveBeenLastCalledWith('LA358')
    fireEvent.click(button('모두 5명'))
    expect(onCode).toHaveBeenLastCalledWith(null)
  })

  it('AC-19121.1 칩이 6개까지는 다 보이고, 넘으면 앞 6개와 [코드 더 보기]다. 누르면 다 보인다', () => {
    codes(people({ A1: 6, A2: 5, A3: 4, A4: 3, A5: 2 }))
    expect(chips()).toHaveLength(6)
    expect(screen.queryByRole('button', { name: '코드 더 보기' })).toBeNull()
    cleanup()
    codes(people(six))
    expect(chips()).toEqual(['모두 21명', 'A1 가상 A1 6명', 'A2 가상 A2 5명', 'A3 가상 A3 4명', 'A4 가상 A4 3명', 'A5 가상 A5 2명', '코드 더 보기'])
    fireEvent.click(button('코드 더 보기'))
    expect(chips()).toHaveLength(7)
    expect(chips().at(-1)).toBe('A6 가상 A6 1명')
  })

  it('AC-19121.3 고른 칩이 뒤쪽이면 접지 않고 보인다', () => {
    codes(people(six), { code: 'A6' })
    expect(button('A6 가상 A6 1명').getAttribute('aria-pressed')).toBe('true')
    expect(button('모두 21명').getAttribute('aria-pressed')).toBe('false')
  })

  it('AC-19121.2 글을 적으면 그 글이 든 칩과 [지우기]만 있고, 맞는 처방이 없으면 까닭을 보인다', () => {
    const { onType } = codes(people({ LA358: 2, LA357: 1, MM015: 3 }), { typed: 'la35' })
    expect(chips()).toEqual(['지우기', 'LA358 가상 LA358 2명', 'LA357 가상 LA357 1명'])
    fireEvent.click(button('지우기'))
    expect(onType).toHaveBeenLastCalledWith('')
    fireEvent.change(screen.getByRole('textbox', { name: '처방코드로 고르기' }), { target: { value: 'la358' } })
    expect(onType).toHaveBeenLastCalledWith('la358')
    cleanup()
    codes(people({ LA358: 2 }), { typed: '도수 ' })
    expect(screen.getByRole('status').textContent).toBe("'도수' 처방이 있는 사람이 없어요")
    expect(chips()).toEqual(['지우기'])
  })

  it('AC-19121.8 코드 칸이 없는 옛 PC의 목록은 이름으로 거를 글 칸이 있고 칩은 "모두"뿐이다. 처방이 하나도 없으면 칸이 없다', () => {
    codes([{ rx: item.rx }])
    expect(chips()).toEqual(['모두 1명'])
    cleanup()
    codes([{ rx: item.rx }], { typed: '충격파' })
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('④-2 메모 고치기', () => {
  it('AC-19108.1 경고 · 청구메모 · PC의 특정내역 메모와 넣을 상병 칸과 증상 · 상병 · 처방내역을 접지 않고 보인다', () => {
    edit()
    expect(screen.getByText('이가영 · 12월 22일')).toBeTruthy()
    expect(screen.getByText('⚠ 규칙 경고')).toBeTruthy()
    expect(screen.getByText('충격파는 같은 부위 한 달에 3번째예요. 메모에 까닭을 적어 주세요.')).toBeTruthy()
    expect(screen.getByText('청구메모')).toBeTruthy()
    expect((screen.getByRole('textbox', { name: '청구메모' }) as HTMLTextAreaElement).value).toBe(item.memo)
    const notes = within(screen.getByRole('group', { name: '특정내역 메모' }))
    expect(notes.getByText('특정내역 메모')).toBeTruthy()
    expect(notes.getByText('MM421').closest('label')?.textContent).toBe('MM421 체외충격파')
    expect((notes.getByRole('textbox', { name: 'MM421 특정내역 메모' }) as HTMLTextAreaElement).value).toBe('Rt shoulder calcific tendinitis')
    const picks = within(screen.getByRole('group', { name: '넣을 상병' }))
    expect(picks.getByText('넣을 상병')).toBeTruthy()
    expect(picks.getByText('환자에게 실제로 있는 상병일 때만 고르세요.')).toBeTruthy()
    expect(picks.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      'M7531 어깨의 석회성 건염 · 우리 의원 41번',
      'M7510 회전근개 증후군 · 우리 의원 17번',
    ])
    expect(picks.getByRole('checkbox', { name: 'M7531 어깨의 석회성 건염', checked: true })).toBeTruthy()
    expect(picks.getByRole('checkbox', { name: 'M7510 회전근개 증후군', checked: false })).toBeTruthy()
    expect(picks.getByPlaceholderText('예: M5456')).toBeTruthy()
    expect(button('코드 넣기')).toBeTruthy()
    expect(screen.getByText('고친 글은 그 PC에 저장돼요. PC 청구 탭에도 그대로 보여요.')).toBeTruthy()
    expect(button('저장')).toBeTruthy()
    expect(button('취소')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /차트 보기/ })).toBeNull()
    expect(Object.keys(sections())).toEqual(['증상', '상병4개', '처방내역3개'])
    for (const line of item.chart) expect(screen.getByText(line.text)).toBeTruthy()
    const save = button('저장')
    expect(screen.getByText('가상 재진 계획').compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-19108.2 특정내역을 고치고 상병을 빼면 저장할 때 바뀐 두 칸만 알린다', () => {
    const { onSave } = edit({ warns: [] })
    expect(screen.queryByText('⚠ 규칙 경고')).toBeNull()
    const note = screen.getByRole('textbox', { name: 'MM421 특정내역 메모' })
    fireEvent.change(note, { target: { value: 'Rt shoulder' } })
    fireEvent.blur(note)
    fireEvent.click(screen.getByRole('checkbox', { name: /^M7531 / }))
    expect(onSave).not.toHaveBeenCalled()
    fireEvent.click(button('저장'))
    expect(onSave.mock.calls).toStrictEqual([[{
      notes: [{ code: 'MM421', text: 'Rt shoulder' }],
      picks: [{ code: 'M7531', on: false }],
    }]])
  })

  it('AC-19108.3 보호환자에게는 특정내역만 고치게 하고 상병 칸 대신 PC와 같은 안내를 보인다', () => {
    edit({ extra: { ...extra, medicaid: true, picks: [] } })
    expect(screen.getByText('보호환자라 상병은 앱이 넣지 않아요. 비트에서 직접 넣어 주세요.')).toBeTruthy()
    expect((screen.getByRole('textbox', { name: 'MM421 특정내역 메모' }) as HTMLTextAreaElement).readOnly).toBe(false)
    expect(screen.queryByRole('group', { name: '넣을 상병' })).toBeNull()
    expect(screen.queryByRole('button', { name: '코드 넣기' })).toBeNull()
  })

  it('AC-19108.3 오늘 진료는 상병을 직접 넣으라는 안내가 나온다', () => {
    edit({ today: true })
    expect(screen.getByText('오늘 진료라 상병은 앱이 넣지 않아요. 비트에서 직접 넣어 주세요.')).toBeTruthy()
  })

  it('AC-19108.3 같은 날 진료가 여럿이면 특정내역과 상병 모두 직접 넣으라고 한다', () => {
    edit({ manual: true })
    expect(screen.getByText('같은 날 진료가 여럿이라 특정내역 · 상병은 앱이 넣지 않아요. 비트에서 직접 넣어 주세요.')).toBeTruthy()
  })

  it('AC-19108.4 고치다가 취소하면 저장 콜백을 부르지 않는다', () => {
    const { onSave, onCancel } = edit()
    fireEvent.change(screen.getByRole('textbox', { name: '청구메모' }), { target: { value: item.memo + ', 통증 지속(VAS 6)' } })
    fireEvent.click(button('취소'))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onSave).not.toHaveBeenCalled()
  })
})

it('AC-19109.6 끝 줄은 받은 이름 · 월일과 그 사람의 까닭을 보인다', () => {
  const line: PhoneDoneLine = { id: item.id, name: '정하미', date: '2025-12-22', reason: '비트에 다른 메모가 있어 건너뜀' }
  const { container, rerender } = render(<PhoneDoneRow line={line} />)
  expect(screen.getByText('정하미 · 12/22')).toBeTruthy()
  expect(screen.getByText('비트에 다른 메모가 있어 건너뜀')).toBeTruthy()
  expect(container.textContent).not.toContain(line.id)
  rerender(<PhoneDoneRow line={{ ...line, name: '한지우', date: '2025-02-03', reason: '차트를 열지 못함 · PC에서 확인' }} />)
  expect(screen.getByText('한지우 · 02/03')).toBeTruthy()
  expect(screen.getByText('차트를 열지 못함 · PC에서 확인')).toBeTruthy()
  expect(screen.queryByText('비트에 다른 메모가 있어 건너뜀')).toBeNull()
})

it('AC-19114.2 Phone 줄은 props로만 받으며 서버 · 저장소 · 인증 · 통로 · Worker를 가져오지 않는다', () => {
  const dir = join(process.cwd(), 'src/components/claim/rows')
  const files = readdirSync(dir).filter((file) => /^Phone.*\.tsx$/.test(file) && !file.endsWith('.test.tsx'))
  expect(files).toContain('PhoneRows.tsx')
  for (const file of files) {
    const source = readFileSync(join(dir, file), 'utf8')
    const imports = ts.preProcessFile(source, true, true).importedFiles.map((ref) => ref.fileName)
    expect(imports.filter((path) => /^@supabase\/|(^|\/)(supabase|services|storage|auth|phoneLink|bridge|workers)(\/|$)/.test(path)), file).toEqual([])
  }
})
