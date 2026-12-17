// @vitest-environment jsdom
// 위험한 곳에 내가 볼 것 더하기(specs/audit-own REQ-15601 · REQ-15603). 환자와 건수는 모두 지어낸 것이다
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_OWN, MAX_ITEMS, NEW_ITEM } from '@/lib/audit/own'
import type { AuditGroup, AuditView } from '@/types/audit'
import type { AuditOwn, OwnItem } from '@/types/auditOwn'
import type { AuditState } from './useAudit'
import { RiskTab } from './RiskTab'

vi.mock('@/workers/auditClient', () => ({ createAuditClient: vi.fn() }))

const MONTHS = ['2026-12', '2026-11']
const NAMES = { MM131: '근막동통유발점 주사자극치료', MM102: '복합운동치료', HA280: '가상조영' }
const word: OwnItem = { ...NEW_ITEM, id: 'own-a1', kind: 'word', codes: [{ code: 'MM131', name: NAMES.MM131 }], words: ['스트레치', '스트레칭'], name: '유발점 주사 날 스트레치 기록 없음', memo: '스트레치운동을 안 한 날은 청구하지 않기.' }
const many: OwnItem = { ...NEW_ITEM, id: 'own-b1', kind: 'many', codes: [{ code: 'MM102', name: NAMES.MM102 }], max: 10, name: '복합운동치료 한 달 10번 넘음' }
const group = (more: Partial<AuditGroup>): AuditGroup => ({ ruleId: 'IJ-08', title: '가상 규칙', message: '', basis: [], grade: '확인필요', kind: 'self', total: 0, months: {}, last: '', rows: [], ...more })
const ownGroup = (item: OwnItem, total: number, unseen: string[] = []) =>
  group({ ruleId: item.id, title: item.name, message: item.memo, kind: 'own', total, unseen, months: { '2026-12': total }, last: total ? '2026-12' : '', rows: Array.from({ length: total }, (_, i) => ({ key: `${item.id}|가상${i}|2026-12-0${i + 1}`, date: `2026-12-0${i + 1}`, chart: `가상${i}`, name: i ? `가상환자${i}` : '', detail: `MM131 · 걸린 내용 ${i}` })) })
const viewOf = (groups: AuditGroup[]): AuditView => ({ months: MONTHS.map((month) => ({ month, state: 'done', visits: 10 })), ran: [], groups, drugs: [], purchase: { files: [], months: [], loose: 0 } })

const base = (): AuditState => ({
  today: '2026-12-18', period: { back: 6 }, setPeriod: vi.fn(), months: MONTHS, left: [], scan: null, start: vi.fn(), stop: vi.fn(), view: viewOf([group({ total: 5, last: '2026-12' })]), purchase: null, seenAt: 0,
  basic: false, readOnly: false, code: null, lost: false, marks: new Map(), mark: vi.fn(), dropped: 0, excel: vi.fn(), saving: false, excelCode: null, inputs: new Map(), setInput: vi.fn(),
  upload: { busy: false, notes: [], ask: null }, addFiles: vi.fn(), choose: vi.fn(), skip: vi.fn(), clearFiles: vi.fn(), rxNames: async () => NAMES,
})
let saved: AuditOwn
const retry = vi.fn()
function Screen({ start, audit = {}, code = null }: { start: AuditOwn | null; audit?: Partial<AuditState>; code?: 'E-AUDIT-OWN' | null }) {
  const [own, setOwn] = useState(start)
  const [rule, setRule] = useState<string | null>(null)
  if (own) saved = own
  return <RiskTab audit={{ ...base(), ...audit }} rule={rule} onRule={setRule} own={{ value: own, code, change: (next) => setOwn((now) => now && next(now)), retry, latest: async () => own }} />
}
beforeEach(() => {
  saved = EMPTY_OWN
  retry.mockClear()
})
afterEach(cleanup)

const mine = () => within(screen.getByRole('region', { name: '내가 더한 항목' }))
const detail = () => within(screen.getByRole('region', { name: '고른 항목' }))
const dialog = () => within(screen.getByRole('dialog'))
const openNew = async (user: ReturnType<typeof userEvent.setup>) => user.click(mine().getByRole('button', { name: '볼 것 더하기' }))

describe('볼 것 더하기', () => {
  it('AC-15601.1 · AC-15601.2: 조건을 고르고 처방을 이름으로 찾아 넣으면 무엇을 찾는지 한 문장으로 보이고, 저장하면 고른 항목이 된다', async () => {
    const user = userEvent.setup()
    render(<Screen start={EMPTY_OWN} />)
    await openNew(user)
    expect(dialog().getAllByRole('radio').map((radio) => radio.closest('label')!.textContent)).toEqual(['이 처방을 청구한 날 모두', '두 처방을 같은 날 함께 청구', '이 처방은 있는데 다른 처방이 없음', '이 처방은 있는데 상병이 없음', '이 처방은 있는데 차트에 말이 없음', '한 사람에게 한 달에 몇 번 넘음'])
    await user.click(dialog().getByRole('radio', { name: '이 처방은 있는데 차트에 말이 없음' }))
    await user.type(dialog().getByRole('searchbox', { name: '처방 찾기' }), '유발점')
    await user.click(await dialog().findByRole('button', { name: /MM131.*넣기/ }))
    await user.type(dialog().getByRole('textbox', { name: '차트에 없는 말' }), '스트레치, 스트레칭')
    expect(dialog().getByText("근막동통유발점 주사자극치료(MM131)를 청구했는데 차트에 '스트레치'나 '스트레칭'이 없는 날을 찾아요.")).toBeTruthy()
    expect(dialog().getByText('우리 의원에만 저장해요.')).toBeTruthy()
    await user.type(dialog().getByRole('textbox', { name: '이름' }), '스트레치 없음')
    await user.click(dialog().getByRole('button', { name: '더하기' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(saved.items).toEqual([{ ...word, id: expect.stringMatching(/^own-[0-9a-z]+$/), name: '스트레치 없음', memo: '' }])
    expect(mine().getByRole('button', { name: /스트레치 없음/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-15601.2: 살펴본 적이 없어 이름을 모르면 코드로 넣는다', async () => {
    const user = userEvent.setup()
    render(<Screen start={EMPTY_OWN} audit={{ rxNames: async () => ({}) }} />)
    await openNew(user)
    const find = dialog().getByRole('searchbox', { name: '처방 찾기' })
    await user.type(find, '유발점')
    expect(dialog().getByText(/한 번 살펴본 뒤에는 처방 이름으로 찾을 수 있어요/)).toBeTruthy()
    await user.clear(find)
    await user.type(find, 'mm131{Enter}')
    await user.click(dialog().getByRole('button', { name: '더하기' }))
    expect(saved.items).toMatchObject([{ kind: 'code', codes: [{ code: 'MM131', name: '' }], name: 'MM131 처방을 청구한 날' }])
  })

  it('AC-15601.3: 덜 적었으면 저장하지 않고 무엇이 모자라는지 알린다. 찾던 글이 남아 있어도 알린다', async () => {
    const user = userEvent.setup()
    render(<Screen start={EMPTY_OWN} />)
    await openNew(user)
    await user.click(dialog().getByRole('radio', { name: '한 사람에게 한 달에 몇 번 넘음' }))
    const add = dialog().getByRole('button', { name: '더하기' })
    await user.click(add)
    expect(dialog().getByRole('alert').textContent).toBe('처방을 하나 이상 넣어 주세요.')
    await user.type(dialog().getByRole('searchbox', { name: '처방 찾기' }), '복합')
    await user.click(add)
    expect(dialog().getByRole('alert').textContent).toBe('찾던 것을 [넣기]로 넣거나 지워 주세요.')
    await user.click(dialog().getByRole('button', { name: /MM102.*넣기/ }))
    await user.click(add)
    expect(dialog().getByRole('alert').textContent).toMatch(/한 달에 몇 번인지 1부터 30/)
    await user.type(dialog().getByRole('textbox', { name: '한 달에 몇 번' }), '10')
    await user.click(add)
    expect(saved.items).toMatchObject([{ kind: 'many', max: 10, name: '한 사람에게 한 달에 복합운동치료(MM102)를 10번 넘게 청구한 것' }])
  })

  it('AC-15606.2: 전화 · 주민번호 모양이 든 글은 저장하지 않고 알린다', async () => {
    const user = userEvent.setup()
    render(<Screen start={{ ...EMPTY_OWN, items: [word] }} />)
    await user.click(detail().getByRole('button', { name: '고치기' }))
    await user.type(dialog().getByRole('textbox', { name: '내 메모' }), ' 010-1234-5678')
    await user.click(dialog().getByRole('button', { name: '저장' }))
    expect(dialog().getByRole('alert').textContent).toMatch(/전화번호 · 주민번호 · 메일은 적을 수 없어요/)
    expect(saved.items).toEqual([word])
  })

  it('AC-15601.4: 이름만 고치면 번호가 그대로고, 조건을 고치면 새 번호로 그 자리에 남는다', async () => {
    const user = userEvent.setup()
    render(<Screen start={{ ...EMPTY_OWN, items: [word, many] }} audit={{ view: viewOf([ownGroup(word, 3), ownGroup(many, 0)]) }} />)
    await user.click(detail().getByRole('button', { name: '고치기' }))
    const name = dialog().getByRole('textbox', { name: '이름' })
    await user.clear(name)
    await user.type(name, '새 이름')
    await user.click(dialog().getByRole('button', { name: '저장' }))
    expect(saved.items).toEqual([{ ...word, name: '새 이름' }, many])
    expect(mine().getByRole('button', { name: /새 이름.*3건/ })).toBeTruthy()
    await user.click(detail().getByRole('button', { name: '고치기' }))
    await user.type(dialog().getByRole('textbox', { name: '차트에 없는 말' }), ', 운동')
    await user.click(dialog().getByRole('button', { name: '저장' }))
    expect(saved.items[0].words).toEqual(['스트레치', '스트레칭', '운동'])
    expect(saved.items[0].id).not.toBe('own-a1')
    expect(saved.items[1]).toEqual(many)
    expect(mine().getByRole('button', { name: /새 이름/ }).textContent).toMatch(/다시 살펴보면 건수가 나와요/)
  })

  it('AC-15601.4: [빼기]를 누르면 목록에서 빠지고 [되돌리기]로 같은 자리에 돌아온다', async () => {
    const user = userEvent.setup()
    render(<Screen start={{ ...EMPTY_OWN, items: [word, many] }} audit={{ view: viewOf([ownGroup(word, 3), ownGroup(many, 1)]) }} />)
    await user.click(detail().getByRole('button', { name: '빼기' }))
    expect(saved.items).toEqual([many])
    expect(mine().queryByRole('button', { name: /유발점 주사 날/ })).toBeNull()
    expect(screen.getByRole('status').textContent).toContain(`'${word.name}' 항목을 뺐어요.`)
    await user.click(screen.getByRole('button', { name: '되돌리기' }))
    expect(saved.items).toEqual([word, many])
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull()
  })

  it('AC-15601.5: 30개면 더할 수 없다고 알리고, 다른 의원을 보거나 아직 못 읽었으면 누를 수 없다', () => {
    const button = () => mine().getByRole<HTMLButtonElement>('button', { name: '볼 것 더하기' })
    render(<Screen start={{ ...EMPTY_OWN, items: Array.from({ length: MAX_ITEMS }, (_, i) => ({ ...word, id: `own-n${i}` })) }} />)
    expect(button().disabled).toBe(true)
    expect(mine().getByText('30개까지 더할 수 있어요. 더 넣으려면 안 쓰는 것을 빼 주세요.')).toBeTruthy()
    cleanup()
    render(<Screen start={{ ...EMPTY_OWN, items: [word] }} audit={{ readOnly: true }} />)
    expect(button().disabled).toBe(true)
    expect(detail().getByRole<HTMLButtonElement>('button', { name: '고치기' }).disabled).toBe(true)
    cleanup()
    render(<Screen start={null} />)
    expect(button().disabled).toBe(true)
  })
})

describe('더한 항목의 결과', () => {
  it("AC-15603.1 · AC-15603.2: 맨 위 묶음에 넣은 차례대로 건수가 있고, 오른쪽에 '찾는 것'과 '내 메모' · 환자 줄이 나온다", async () => {
    const user = userEvent.setup()
    const { container } = render(<Screen start={{ ...EMPTY_OWN, items: [many, word] }} audit={{ view: viewOf([ownGroup(many, 0), ownGroup(word, 3), group({ total: 5, last: '2026-12' })]) }} />)
    expect(container.querySelector('section[aria-label="내가 더한 항목"] + section')?.getAttribute('aria-label')).toBe('자율점검에서 걸렸던 항목')
    const rows = mine().getAllByRole('listitem').map((row) => row.textContent)
    expect(rows[0]).toMatch(/^복합운동치료 한 달 10번 넘음없음$/)
    expect(rows[1]).toMatch(/3건.*2026년 12월에도 있어요/)
    // 처음에는 걸린 것이 있는 항목이 골라져 있다
    expect(detail().getByText("근막동통유발점 주사자극치료(MM131)를 청구했는데 차트에 '스트레치'나 '스트레칭'이 없는 날")).toBeTruthy()
    expect(detail().getByText(word.memo)).toBeTruthy()
    expect(detail().getByText('이름 모름')).toBeTruthy() // AC-15604.2
    await user.click(mine().getByRole('button', { name: /복합운동치료/ }))
    expect(detail().queryByText('내 메모')).toBeNull()
    expect(detail().getByText('살펴본 달에서는 찾지 못했어요.')).toBeTruthy()
  })

  it("AC-15603.1 · AC-15603.2: 아직 이 항목으로 안 봤으면 '-'이고, 일부 달만 봤으면 빠진 달 수를 적는다", async () => {
    const user = userEvent.setup()
    render(<Screen start={{ ...EMPTY_OWN, items: [word, many] }} audit={{ view: viewOf([ownGroup(word, 0, MONTHS), ownGroup(many, 2, ['2026-11'])]) }} />)
    expect(mine().getByRole('button', { name: /유발점/ }).textContent).toMatch(/-다시 살펴보면 건수가 나와요$/)
    expect(mine().getByRole('button', { name: /복합운동/ }).textContent).toMatch(/2건1달은 아직 이 항목으로 못 봤어요$/)
    await user.click(mine().getByRole('button', { name: /유발점/ }))
    expect(detail().getByText('아직 이 항목으로 살펴보지 않았어요. 위의 [다시 살펴보기]를 누르면 건수와 환자가 나와요.')).toBeTruthy()
    expect(detail().queryByRole('list', { name: '달마다 걸린 수' })).toBeNull()
    await user.click(mine().getByRole('button', { name: /복합운동/ }))
    expect(detail().getByText('1달은 이 항목 없이 살펴봤어요. 위의 [다시 살펴보기]를 누르면 채워져요.')).toBeTruthy()
  })

  it('AC-15603.2: 안 읽은 달이 남아 있으면 그때 위에 있는 단추 이름으로 알린다', async () => {
    const user = userEvent.setup()
    render(<Screen start={{ ...EMPTY_OWN, items: [word, many] }} audit={{ left: ['2026-10'], view: viewOf([ownGroup(word, 0, MONTHS), ownGroup(many, 2, ['2026-11'])]) }} />)
    expect(screen.getByRole('button', { name: '이어서 살펴보기' })).toBeTruthy()
    await user.click(mine().getByRole('button', { name: /유발점/ }))
    expect(detail().getByText('아직 이 항목으로 살펴보지 않았어요. 위의 [이어서 살펴보기]를 누르면 건수와 환자가 나와요.')).toBeTruthy()
    await user.click(mine().getByRole('button', { name: /복합운동/ }))
    expect(detail().getByText('1달은 이 항목 없이 살펴봤어요. 남은 달을 마저 읽은 뒤 [다시 살펴보기]를 누르면 채워져요.')).toBeTruthy()
  })

  it('AC-15603.5: 살펴보기 전에도 함께 찾을 항목이 보이고 거기서 더하고 고치고 뺀다', async () => {
    const user = userEvent.setup()
    render(<Screen start={{ ...EMPTY_OWN, items: [word] }} audit={{ view: null, left: MONTHS, seenAt: null }} />)
    expect(mine().getByText('살펴볼 때 함께 찾아요.')).toBeTruthy()
    expect(mine().getByText(word.name)).toBeTruthy()
    await user.click(mine().getByRole('button', { name: `${word.name} 고치기` }))
    expect(dialog().getByRole('heading', { name: '볼 것 고치기' })).toBeTruthy()
    await user.click(dialog().getByRole('button', { name: '취소' }))
    await user.click(mine().getByRole('button', { name: `${word.name} 빼기` }))
    expect(saved.items).toEqual([])
    await openNew(user)
    expect(dialog().getByRole('heading', { name: '볼 것 더하기' })).toBeTruthy()
  })

  it('AC-15606.3: 못 읽거나 못 저장하면 알리고 다시 누를 수 있다. 다른 항목은 그대로 보인다', async () => {
    const user = userEvent.setup()
    render(<Screen start={null} code="E-AUDIT-OWN" />)
    expect(screen.getByRole('alert').textContent).toContain('E-AUDIT-OWN')
    expect(screen.getByRole('button', { name: /가상 규칙|관절 주사와 관절천자/ })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})

describe('차트 글이 없는 날', () => {
  it("AC-15604.1: '차트 확인' 묶음에 건수가 있고, 종이 차트면 문제 없음으로 두라는 글과 근거가 나온다. 0건이면 '없음'이다", async () => {
    const user = userEvent.setup()
    const blank = group({ ruleId: 'chart-blank', kind: 'blank', title: '청구는 했는데 차트 글이 없는 날', message: '종이 차트면 문제 없음', basis: [{ doc: '의료법', number: '제22조' }], total: 4, last: '2026-12', months: { '2026-12': 4 } })
    render(<Screen start={EMPTY_OWN} audit={{ view: viewOf([group({ total: 5, last: '2026-12' }), blank]) }} />)
    const part = within(screen.getByRole('region', { name: '차트 확인' }))
    await user.click(part.getByRole('button', { name: /청구는 했는데 차트 글이 없는 날.*4건/ }))
    expect(detail().getByText('종이 차트면 문제 없음')).toBeTruthy()
    expect(detail().getByText('의료법 · 제22조')).toBeTruthy()
    cleanup()
    render(<Screen start={EMPTY_OWN} audit={{ view: viewOf([group({ total: 5, last: '2026-12' }), { ...blank, total: 0, last: '' }]) }} />)
    await waitFor(() => expect(within(screen.getByRole('region', { name: '차트 확인' })).getByText('없음')).toBeTruthy())
  })
})
