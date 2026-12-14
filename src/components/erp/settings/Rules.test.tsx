// @vitest-environment jsdom
import { cleanup, configure, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyBitSettings, readBitSettings, toGroups } from '@/lib/erp/settings'
import type { AmountKey, GroupKey } from '@/types/closing'
import type { BitErpSettings } from '@/types/erp'
import type { FindAnswer } from './CodeLine'
import { AmountLines, ExcludeLines } from './Rules'

// 코드 줄 밑에 늘 보이는 두 가지: 씨암 · SONO 매출로 셀 코드(앞글자) · 건수 줄마다 읽지 않을 처방. 코드 · 이름은 모두 지어낸 값이다

// 여러 시험이 나란히 돌아 PC가 바쁠 때도 시간으로 떨어지지 않게 한다
vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 20_000 })

afterEach(cleanup)

const REGISTERED = [
  { code: 'LA358', name: '지어낸 시술' },
  { code: 'LA272', name: '지어낸 주사' },
  { code: 'LA274', name: '지어낸 차단술' },
  { code: 'CT101', name: 'CT 촬영' },
]
const ask = vi.fn(async (text: string): Promise<FindAnswer> => ({ codes: REGISTERED.filter((row) => row.code.includes(text.toUpperCase())) }))
const nameOf = (code: string) => REGISTERED.find((row) => row.code === code)?.name ?? null

let now: BitErpSettings
function Box({ start, group, listed }: { start: Partial<BitErpSettings>; group: GroupKey; listed: readonly string[] }) {
  const [settings, setSettings] = useState<BitErpSettings>({ ...emptyBitSettings(), ...start })
  const [line, setLine] = useState<string | null>(null)
  now = settings
  const shared = { settings, onChange: setSettings, source: { kind: 'ask', ask, backup: null } as const, nameOf, line, onLine: setLine }
  return (
    <>
      {(group === 'carm' || group === 'sono') && <AmountLines group={group as AmountKey} {...shared} />}
      <ExcludeLines group={group} listed={listed} {...shared} />
    </>
  )
}

function shown(group: GroupKey, start: Partial<BitErpSettings> = {}, listed: readonly string[] = []) {
  render(<Box start={start} group={group} listed={listed} />)
  return userEvent.setup()
}
const group = (name: string) => within(screen.getByRole('group', { name }))
const amountsOf = (prefixes: string[], codes: string[]) => ({ carm: { prefixes, codes }, sono: { prefixes: [], codes: [] } })
const RULE = { code: 'CA101', with: ['CT101'], all: false }
const FIRST = "'이 처방'을 먼저 골라 주세요."

describe('AC-11413.5 매출로 셀 코드 · 매출 앞글자', () => {
  it('AC-11413.5: 앞글자를 적어 넣고 뺀다. 빈칸이 들었거나 10자를 넘으면 까닭을 보인다', async () => {
    const user = shown('carm', { picks: { carm: ['CA101'] } })
    const row = group('씨암 매출 앞글자')
    await user.click(row.getByRole('button', { name: '씨암 매출 앞글자 넣기' }))
    await user.type(row.getByRole('textbox', { name: '씨암 매출 앞글자 적어 넣기' }), 'la{Enter}')
    expect(now.amounts.carm).toEqual({ prefixes: ['LA'], codes: [] })
    expect(now.amounts.sono).toEqual({ prefixes: [], codes: [] })
    await user.type(row.getByRole('textbox', { name: '씨암 매출 앞글자 적어 넣기' }), 'L A{Enter}')
    expect(row.getByRole('alert').textContent).toBe('앞글자는 빈칸 없이 10자까지 적을 수 있어요.')
    expect(now.amounts.carm.prefixes).toEqual(['LA'])
    await user.click(row.getByRole('button', { name: 'LA 빼기' }))
    expect(now.amounts.carm.prefixes).toEqual([])
  })

  it('AC-11413.5: 앞글자는 5개까지다', () => {
    shown('carm', { amounts: amountsOf(['A', 'B', 'C', 'D', 'E'], []) })
    expect(screen.queryByRole('button', { name: '씨암 매출 앞글자 넣기' })).toBeNull()
    expect(screen.getByText('5개까지 고를 수 있어요')).toBeTruthy()
  })

  it('AC-11413.5: 코드는 closing.findCodes로 찾아 넣고 뺀다', async () => {
    const user = shown('sono', { picks: { sono: ['US101'] } })
    const row = group('SONO 매출로 셀 코드')
    await user.click(row.getByRole('button', { name: 'SONO 매출로 셀 코드 넣기' }))
    await user.type(row.getByRole('searchbox'), 'LA')
    await user.click(await row.findByRole('button', { name: 'LA358 넣기' }))
    expect(ask).toHaveBeenCalledWith('LA')
    expect(now.amounts.sono.codes).toEqual(['LA358'])
    expect(toGroups(now)).toEqual([{ key: 'sono', codes: ['US101'], amountPrefixes: [], amountCodes: ['LA358'] }])
    await user.click(row.getByRole('button', { name: 'LA358 빼기' }))
    expect(now.amounts.sono.codes).toEqual([])
  })
})

describe('AC-11413.5 · AC-11413.6 읽지 않을 처방 넣기', () => {
  it('AC-11413.5: 코드를 고르지 않은 줄은 규칙을 넣을 수 없고 그 까닭을 보인다', () => {
    shown('ct')
    const row = group('CT 읽지 않을 처방')
    expect(row.queryByRole('button')).toBeNull()
    expect(row.getByText('코드를 고르면 규칙을 넣을 수 있어요')).toBeTruthy()
  })

  it('AC-11413.6: LA272는 LA274와 같이 있으면 씨암에 안 세기 — [규칙 넣기] → 이 처방 → 같이 있을 처방이면 규칙이 되고, 도우미에 그대로 간다', async () => {
    const user = shown('carm', { picks: { carm: ['CA101', 'LA272'] } })
    const row = group('씨암 읽지 않을 처방')
    expect(row.getByText('규칙이 없으면 모두 세요')).toBeTruthy()
    await user.click(row.getByRole('button', { name: '씨암 규칙 넣기' }))
    // 설명과 고르는 칸, 찾기 칸이 한꺼번에 열린다
    expect(row.getByText(/^고른 처방은 같이 있을 처방이 한 진료에 있으면 씨암에 세지 않아요\./)).toBeTruthy()
    const pick = row.getByRole('combobox', { name: '이 처방' }) as HTMLSelectElement
    expect([...pick.options].map((option) => option.textContent)).toEqual(['고르세요', 'CA101', 'LA272 지어낸 주사'])
    expect(pick.value).toBe('')
    expect(document.activeElement).toBe(pick)
    await user.selectOptions(pick, 'LA272')
    expect(now.excludes).toEqual({})
    await user.type(row.getByRole('searchbox'), 'LA274')
    await user.click(await row.findByRole('button', { name: 'LA274 넣기' }))
    expect(now.excludes).toEqual({ carm: [{ code: 'LA272', with: ['LA274'], all: false }] })
    expect(row.queryByRole('combobox')).toBeNull()
    expect(toGroups(readBitSettings(now))).toEqual([{ key: 'carm', codes: ['CA101', 'LA272'], exclude: [{ code: 'LA272', with: ['LA274'], all: false }] }])
    // 찾기 칸이 열린 채라 이어서 넣는다
    await user.clear(row.getByRole('searchbox'))
    await user.type(row.getByRole('searchbox'), 'CT')
    await user.click(await row.findByRole('button', { name: 'CT101 넣기' }))
    expect(now.excludes).toEqual({ carm: [{ code: 'LA272', with: ['LA274', 'CT101'], all: false }] })
  })

  it("AC-11413.6: '이 처방'을 고르지 않고 같이 있을 처방을 넣으면 먼저 고르라고 알리고 그 칸으로 간다", async () => {
    const user = shown('carm', { picks: { carm: ['CA101', 'CA102'] } })
    const row = group('씨암 읽지 않을 처방')
    await user.click(row.getByRole('button', { name: '씨암 규칙 넣기' }))
    await user.type(row.getByRole('searchbox'), 'CT')
    await user.click(await row.findByRole('button', { name: 'CT101 넣기' }))
    expect(now.excludes).toEqual({})
    expect(row.getByRole('alert').textContent).toBe(FIRST)
    const pick = row.getByRole('combobox', { name: '이 처방' })
    expect(document.activeElement).toBe(pick)
    await user.selectOptions(pick, 'CA102')
    expect(row.queryByRole('alert')).toBeNull()
    await user.click(row.getByRole('button', { name: 'CT101 넣기' }))
    expect(now.excludes).toEqual({ carm: [{ code: 'CA102', with: ['CT101'], all: false }] })
  })

  it("AC-11413.6: '이 처방' 없이 [넣기]를 거듭 눌러도 그때마다 그 칸으로 가고, 그 뒤 다른 칸에 적는 글자를 가로채지 않는다", async () => {
    const user = shown('carm', { picks: { carm: ['CA101', 'CA102'] } })
    const row = group('씨암 읽지 않을 처방')
    await user.click(row.getByRole('button', { name: '씨암 규칙 넣기' }))
    await user.type(row.getByRole('searchbox'), 'CT')
    const put = await row.findByRole('button', { name: 'CT101 넣기' })
    for (let turn = 1; turn <= 3; turn++) {
      await user.click(put)
      expect(document.activeElement, `${turn}번째`).toBe(row.getByRole('combobox', { name: '이 처방' }))
    }
    const codes = group('씨암 매출로 셀 코드')
    await user.click(codes.getByRole('button', { name: '씨암 매출로 셀 코드 넣기' }))
    await user.type(codes.getByRole('searchbox'), 'LA358')
    expect((codes.getByRole('searchbox') as HTMLInputElement).value).toBe('LA358')
    await user.click(await codes.findByRole('button', { name: 'LA358 넣기' }))
    expect(document.activeElement).toBe(codes.getByRole('searchbox'))
  })

  it('AC-11413.6: 새 규칙을 적다가 그 줄 코드를 모두 뺐으면 그만둔 것으로 본다(코드를 다시 넣어도 저절로 열리지 않는다)', async () => {
    const user = shown('carm', { picks: {}, amounts: amountsOf([], ['LA358']) })
    const rules = () => group('씨암 읽지 않을 처방')
    const codes = group('씨암 매출로 셀 코드')
    await user.click(rules().getByRole('button', { name: '씨암 규칙 넣기' }))
    expect(rules().getByRole('combobox', { name: '이 처방' })).toBeTruthy()
    await user.click(codes.getByRole('button', { name: 'LA358 빼기' }))
    expect(rules().getByText('코드를 고르면 규칙을 넣을 수 있어요')).toBeTruthy()
    await user.click(codes.getByRole('button', { name: '씨암 매출로 셀 코드 넣기' }))
    await user.type(codes.getByRole('searchbox'), 'LA272')
    await user.click(await codes.findByRole('button', { name: 'LA272 넣기' }))
    expect(rules().queryByRole('combobox')).toBeNull()
    expect(document.activeElement).toBe(codes.getByRole('searchbox'))
  })

  it('AC-11413.6: 고를 코드가 하나뿐이면 저절로 골라져 있고, [빼기]로 그만둘 수 있다', async () => {
    const user = shown('ct', { picks: { ct: ['CT101'] } })
    const row = group('CT 읽지 않을 처방')
    await user.click(row.getByRole('button', { name: 'CT 규칙 넣기' }))
    expect((row.getByRole('combobox', { name: '이 처방' }) as HTMLSelectElement).value).toBe('CT101')
    await user.click(row.getByRole('button', { name: '새 규칙 빼기' }))
    expect(row.queryByRole('combobox')).toBeNull()
    expect(row.queryByRole('searchbox')).toBeNull()
    expect(now.excludes).toEqual({})
    expect(document.activeElement).toBe(row.getByRole('button', { name: 'CT 규칙 넣기' }))
  })

  it('AC-11413.6: 씨암은 매출로 셀 코드와, 매출 앞글자에 드는 지난 1년 코드도 이 처방으로 고른다(앞글자 바로 뒤가 숫자인 것만)', async () => {
    const user = shown('carm', { picks: { carm: ['CA101'] }, amounts: amountsOf(['LA'], ['LB9']) }, ['LA272', 'LAYLA', 'CT101', 'la274'])
    const row = group('씨암 읽지 않을 처방')
    await user.click(row.getByRole('button', { name: '씨암 규칙 넣기' }))
    const pick = row.getByRole('combobox', { name: '이 처방' }) as HTMLSelectElement
    expect([...pick.options].map((option) => option.value)).toEqual(['', 'CA101', 'LB9', 'LA272', 'la274'])
    await user.selectOptions(pick, 'LA272')
    await user.type(row.getByRole('searchbox'), 'LA274')
    await user.click(await row.findByRole('button', { name: 'LA274 넣기' }))
    expect(readBitSettings(now).excludes).toEqual({ carm: [{ code: 'LA272', with: ['LA274'], all: false }] })
  })

  it('AC-11413.6: 이 처방 자신은 같이 있을 처방으로 찾아지지 않는다', async () => {
    const user = shown('ct', { picks: { ct: ['CT101'] }, excludes: { ct: [{ code: 'CT101', with: ['LA358'], all: false }] } })
    const row = group('CT 읽지 않을 처방')
    await user.click(row.getByRole('button', { name: 'CT101 같이 있을 처방 코드 넣기' }))
    await user.type(row.getByRole('searchbox'), 'CT')
    expect(await row.findByText('맞는 코드가 없어요.')).toBeTruthy()
  })
})

describe('AC-11413.7 넣은 규칙 읽기 · 고치기', () => {
  it('AC-11413.7: 한 줄 글로 읽히고, 둘 이상일 때만 [모두 있을 때만]을 고른다', async () => {
    const user = shown('carm', { picks: { carm: ['LA272'] }, excludes: { carm: [{ code: 'LA272', with: ['LA274'], all: false }] } })
    const row = group('씨암 읽지 않을 처방')
    const said = () => row.getByText(/안 셈$/).textContent
    expect(said()).toBe('LA272 — LA274 같이 있으면 안 셈')
    expect(row.queryByText('규칙이 없으면 모두 세요')).toBeNull()
    expect(row.queryByRole('checkbox')).toBeNull()
    await user.click(row.getByRole('button', { name: 'LA272 같이 있을 처방 코드 넣기' }))
    await user.type(row.getByRole('searchbox'), 'CT')
    await user.click(await row.findByRole('button', { name: 'CT101 넣기' }))
    expect(said()).toBe('LA272 — LA274 · CT101 하나라도 있으면 안 셈')
    await user.click(row.getByRole('checkbox', { name: '모두 있을 때만' }))
    expect(said()).toBe('LA272 — LA274 · CT101 모두 있으면 안 셈')
    expect(readBitSettings(now).excludes).toEqual({ carm: [{ code: 'LA272', with: ['LA274', 'CT101'], all: true }] })
  })

  it('AC-11413.7: 규칙을 빼면 없어지고, 하나 남은 같이 있을 처방은 뺄 수 없다(규칙을 뺀다)', async () => {
    const user = shown('carm', { picks: { carm: ['CA101'] }, excludes: { carm: [RULE, { code: 'CA101', with: ['LA358', 'LA272'], all: true }] } })
    const row = group('씨암 읽지 않을 처방')
    expect(row.queryByRole('button', { name: 'CT101 빼기' })).toBeNull()
    await user.click(row.getByRole('button', { name: 'LA358 빼기' }))
    expect(now.excludes.carm).toEqual([RULE, { code: 'CA101', with: ['LA272'], all: true }])
    expect(row.queryByRole('button', { name: 'LA272 빼기' })).toBeNull()
    await user.click(row.getAllByRole('button', { name: 'CA101 규칙 빼기' })[0]!)
    expect(now.excludes.carm).toEqual([{ code: 'CA101', with: ['LA272'], all: true }])
  })

  it('AC-11413.5: 고른 코드에서 빠진 처방의 규칙은 보이지 않는다(저장 때 버려진다). 씨암은 매출로 셀 코드 · 앞글자에 드는 코드의 규칙도 보인다', async () => {
    const user = shown('carm', {
      picks: { carm: ['CA102'] },
      amounts: amountsOf(['LB'], ['LA358']),
      excludes: { carm: [RULE, { code: 'LA358', with: ['CT101', 'LA272'], all: false }, { code: 'LB7', with: ['CT101'], all: false }] },
    })
    const row = group('씨암 읽지 않을 처방')
    expect(row.queryByRole('button', { name: 'CA101 규칙 빼기' })).toBeNull()
    // 지난 1년 목록이 없어도(도우미 없음) 저장한 앞글자 규칙은 보이고 남는다
    expect(row.getByRole('button', { name: 'LB7 규칙 빼기' })).toBeTruthy()
    // 보이지 않는 줄이 앞에 있어도 제 규칙을 고친다
    await user.click(row.getByRole('button', { name: 'LA272 빼기' }))
    expect(now.excludes.carm).toEqual([RULE, { code: 'LA358', with: ['CT101'], all: false }, { code: 'LB7', with: ['CT101'], all: false }])
    expect(readBitSettings(now).excludes.carm).toEqual([{ code: 'LA358', with: ['CT101'], all: false }, { code: 'LB7', with: ['CT101'], all: false }])
  })
})
