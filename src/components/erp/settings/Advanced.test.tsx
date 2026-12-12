// @vitest-environment jsdom
import { cleanup, configure, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyBitSettings, readBitSettings, toGroups } from '@/lib/erp/settings'
import { EXCLUDE_KEYS, GROUP_NAMES } from '@/types/closing'
import type { BitErpSettings } from '@/types/erp'
import { Advanced } from './Advanced'
import type { FindAnswer } from './CodeLine'

// [자세한 규칙 열기]: 씨암 · SONO 매출로 셀 코드(앞글자 · 코드)와 건수 줄마다 읽지 않을 처방. 코드 · 이름은 모두 지어낸 값이다

// 여러 시험이 나란히 돌아 PC가 바쁠 때도 시간으로 떨어지지 않게 한다
vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 20_000 })

afterEach(cleanup)

const REGISTERED = [
  { code: 'LA358', name: '지어낸 시술' },
  { code: 'LA272', name: '지어낸 주사' },
  { code: 'CT101', name: 'CT 촬영' },
]
const ask = vi.fn(async (text: string): Promise<FindAnswer> => ({ codes: REGISTERED.filter((row) => row.code.includes(text.toUpperCase())) }))

let now: BitErpSettings
function Box({ start }: { start: Partial<BitErpSettings> }) {
  const [settings, setSettings] = useState<BitErpSettings>({ ...emptyBitSettings(), ...start })
  const [line, setLine] = useState<string | null>(null)
  now = settings
  return (
    <Advanced
      settings={settings}
      onChange={setSettings}
      source={{ kind: 'ask', ask, backup: null }}
      nameOf={(code) => REGISTERED.find((row) => row.code === code)?.name ?? null}
      line={line}
      onLine={setLine}
    />
  )
}

async function opened(start: Partial<BitErpSettings> = {}) {
  const user = userEvent.setup()
  render(<Box start={start} />)
  await user.click(screen.getByRole('button', { name: '자세한 규칙 열기' }))
  return user
}
const group = (name: string) => within(screen.getByRole('group', { name }))
const RULE = { code: 'CA101', with: ['CT101'], all: false }

describe('AC-11413.5 자세한 규칙 펴기', () => {
  it('AC-11413.5: 처음에는 접혀 있고, 누르면 펴지고 다시 누르면 접힌다', async () => {
    const user = userEvent.setup()
    render(<Box start={{}} />)
    expect(screen.getByText(/씨암 · SONO '매출로 셀 코드'와 '읽지 않을 처방' 규칙은 여기서 넣고 뺄 수 있어요\./)).toBeTruthy()
    const toggle = screen.getByRole('button', { name: '자세한 규칙 열기' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('heading', { name: '매출로 셀 코드' })).toBeNull()
    await user.click(toggle)
    expect(screen.getByRole('heading', { name: '매출로 셀 코드' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '읽지 않을 처방' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '자세한 규칙 닫기' }))
    expect(screen.queryByRole('heading', { name: '매출로 셀 코드' })).toBeNull()
  })

  it('AC-11413.5: 읽지 않을 처방은 건수를 세는 17줄(주사 · 물리치료내원 빼고)에 있다', async () => {
    await opened()
    const rows = screen
      .getAllByRole('group')
      .map((row) => row.getAttribute('aria-label'))
      .filter((name) => name?.endsWith('읽지 않을 처방'))
    expect(rows).toEqual(EXCLUDE_KEYS.map((key) => `${GROUP_NAMES[key]} 읽지 않을 처방`))
    expect(rows).toHaveLength(17)
  })
})

describe('AC-11413.5 매출로 셀 코드', () => {
  it('AC-11413.5: 앞글자를 적어 넣고 뺀다. 빈칸이 들었거나 10자를 넘으면 까닭을 보인다', async () => {
    const user = await opened({ picks: { carm: ['CA101'] } })
    const row = group('씨암 매출로 셀 코드')
    await user.click(row.getByRole('button', { name: '씨암 앞글자 넣기' }))
    await user.type(row.getByRole('textbox', { name: '씨암 앞글자 적어 넣기' }), 'la{Enter}')
    expect(now.amounts.carm).toEqual({ prefixes: ['LA'], codes: [] })
    expect(now.amounts.sono).toEqual({ prefixes: [], codes: [] })
    await user.type(row.getByRole('textbox', { name: '씨암 앞글자 적어 넣기' }), 'L A{Enter}')
    expect(row.getByRole('alert').textContent).toBe('앞글자는 빈칸 없이 10자까지 적을 수 있어요.')
    expect(now.amounts.carm.prefixes).toEqual(['LA'])
    await user.click(row.getByRole('button', { name: 'LA 빼기' }))
    expect(now.amounts.carm.prefixes).toEqual([])
  })

  it('AC-11413.5: 앞글자는 5개까지다', async () => {
    await opened({ amounts: { carm: { prefixes: ['A', 'B', 'C', 'D', 'E'], codes: [] }, sono: { prefixes: [], codes: [] } } })
    expect(screen.queryByRole('button', { name: '씨암 앞글자 넣기' })).toBeNull()
    expect(screen.getByText('5개까지 고를 수 있어요')).toBeTruthy()
  })

  it('AC-11413.5: 코드는 closing.findCodes로 찾아 넣고 뺀다', async () => {
    const user = await opened({ picks: { sono: ['US101'] } })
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

describe('AC-11413.5 읽지 않을 처방', () => {
  it('AC-11413.5: 코드를 고르지 않은 줄은 규칙을 넣을 수 없고 그 까닭을 보인다', async () => {
    await opened()
    const row = group('CT 읽지 않을 처방')
    expect(row.queryByRole('button')).toBeNull()
    expect(row.getByText('코드를 고르면 규칙을 넣을 수 있어요')).toBeTruthy()
  })

  it('AC-11413.5: [규칙 넣기]로 이 처방과 같이 있을 처방을 고르면 규칙이 되고, 이어서 더 넣을 수 있다', async () => {
    const user = await opened({ picks: { carm: ['CA101', 'CA102'] } })
    const row = group('씨암 읽지 않을 처방')
    await user.click(row.getByRole('button', { name: '씨암 규칙 넣기' }))
    // 아직 규칙이 아니다: 같이 있을 처방이 없는 규칙은 저장되지 않으므로 설정에 넣지 않는다
    expect(now.excludes).toEqual({})
    await user.selectOptions(row.getByRole('combobox', { name: '이 처방' }), 'CA102')
    await user.click(row.getByRole('button', { name: 'CA102 같이 있을 처방 코드 넣기' }))
    await user.type(row.getByRole('searchbox'), 'CT')
    await user.click(await row.findByRole('button', { name: 'CT101 넣기' }))
    expect(now.excludes).toEqual({ carm: [{ code: 'CA102', with: ['CT101'], all: false }] })
    expect(row.queryByRole('combobox')).toBeNull()
    // 찾기 칸이 열린 채라 이어서 넣는다
    await user.clear(row.getByRole('searchbox'))
    await user.type(row.getByRole('searchbox'), 'LA')
    await user.click(await row.findByRole('button', { name: 'LA272 넣기' }))
    await user.click(row.getByRole('checkbox', { name: '모두 있을 때만' }))
    expect(now.excludes).toEqual({ carm: [{ code: 'CA102', with: ['CT101', 'LA272'], all: true }] })
    expect(readBitSettings(now).excludes).toEqual(now.excludes)
  })

  it('AC-11413.5: 고른 코드가 하나뿐이면 이 처방은 저절로 골라져 있고, [빼기]로 그만둘 수 있다', async () => {
    const user = await opened({ picks: { ct: ['CT101'] } })
    const row = group('CT 읽지 않을 처방')
    await user.click(row.getByRole('button', { name: 'CT 규칙 넣기' }))
    expect((row.getByRole('combobox', { name: '이 처방' }) as HTMLSelectElement).value).toBe('CT101')
    await user.click(row.getByRole('button', { name: '새 규칙 빼기' }))
    expect(row.queryByRole('combobox')).toBeNull()
    expect(now.excludes).toEqual({})
  })

  it('AC-11413.5: 이 처방 자신은 같이 있을 처방으로 찾아지지 않는다', async () => {
    const user = await opened({ picks: { ct: ['CT101'] }, excludes: { ct: [{ code: 'CT101', with: ['LA358'], all: false }] } })
    const row = group('CT 읽지 않을 처방')
    await user.click(row.getByRole('button', { name: 'CT101 같이 있을 처방 코드 넣기' }))
    await user.type(row.getByRole('searchbox'), 'CT')
    expect(await row.findByText('맞는 코드가 없어요.')).toBeTruthy()
  })

  it('AC-11413.5: 규칙을 빼면 없어지고, 하나 남은 같이 있을 처방은 뺄 수 없다(규칙을 뺀다)', async () => {
    const user = await opened({ picks: { carm: ['CA101'] }, excludes: { carm: [RULE, { code: 'CA101', with: ['LA358', 'LA272'], all: true }] } })
    const row = group('씨암 읽지 않을 처방')
    expect(row.queryByRole('button', { name: 'CT101 빼기' })).toBeNull()
    await user.click(row.getByRole('button', { name: 'LA358 빼기' }))
    expect(now.excludes.carm).toEqual([RULE, { code: 'CA101', with: ['LA272'], all: true }])
    expect(row.queryByRole('button', { name: 'LA272 빼기' })).toBeNull()
    await user.click(row.getAllByRole('button', { name: 'CA101 규칙 빼기' })[0]!)
    expect(now.excludes.carm).toEqual([{ code: 'CA101', with: ['LA272'], all: true }])
  })

  it('AC-11413.5: 고른 코드에서 빠진 처방의 규칙은 보이지 않는다(저장 때 버려진다). 씨암은 매출로 셀 코드의 규칙도 보인다', async () => {
    const user = await opened({
      picks: { carm: ['CA102'] },
      amounts: { carm: { prefixes: [], codes: ['LA358'] }, sono: { prefixes: [], codes: [] } },
      excludes: { carm: [RULE, { code: 'LA358', with: ['CT101', 'LA272'], all: false }] },
    })
    const row = group('씨암 읽지 않을 처방')
    expect(row.queryByRole('button', { name: 'CA101 규칙 빼기' })).toBeNull()
    // 보이지 않는 줄이 앞에 있어도 제 규칙을 고친다
    await user.click(row.getByRole('button', { name: 'LA272 빼기' }))
    expect(now.excludes.carm).toEqual([RULE, { code: 'LA358', with: ['CT101'], all: false }])
    expect(readBitSettings(now).excludes.carm).toEqual([{ code: 'LA358', with: ['CT101'], all: false }])
  })
})
