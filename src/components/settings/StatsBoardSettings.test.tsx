// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RoleProvider } from '@/components/shell/role'
import { ViewingProvider } from '@/components/shell/viewing'
import { groupKey } from '@/components/stats/treatmentView'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { StatsRxGroup } from '@/types/rxGroups'
import { StatsBoardSettings } from './StatsBoardSettings'

// 설정 '통계 목표·광고비' 칸 (spec stats-board REQ-10020 AC-10020.1~10020.3, TASK-18).
// 읽기·저장은 lib/storage/boardTables.ts를 가짜로 바꾼다(그 모듈의 칸·번호는 boardTables.test.ts가 본다).
// 원장님 목록은 저장본(최근 90일 bit 칸)의 원장님 이름, 묶음 목록은 통계 처방 묶음(stats_rx_groups)이다 — 둘 다 가짜. 이름·숫자는 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })

const store = vi.hoisted(() => ({
  ads: vi.fn(),
  saveAd: vi.fn(),
  docs: vi.fn(),
  saveDoc: vi.fn(),
  groups: vi.fn(),
  saveGroup: vi.fn(),
}))
vi.mock('@/lib/storage/boardTables', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/boardTables')>()),
  loadAdCosts: store.ads,
  saveAdCost: store.saveAd,
  loadDoctorGoals: store.docs,
  saveDoctorGoal: store.saveDoc,
  loadGroupGoals: store.groups,
  saveGroupGoal: store.saveGroup,
}))
const lists = vi.hoisted(() => ({ snapshots: vi.fn(), rxGroups: vi.fn() }))
vi.mock('@/lib/storage/snapshots', () => ({ readSnapshots: lists.snapshots }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: lists.rxGroups }))
const client = vi.hoisted(() => ({ client: 'browser' }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => client }))

const TITLE = '통계 목표·광고비'
const DESCRIPTION = "통계 탭 '광고비 대비 신환' · '원장님별 목표' · '묶음·주 단위 목표' 카드가 이 값을 써요. 칸을 비우고 저장하면 그 값은 지워져요."

const GROUPS: StatsRxGroup[] = [
  { id: 'g2', name: '체외충격파', codes: ['MM301'], sortOrder: 2 },
  { id: 'g1', name: '도수치료', codes: ['MM101', 'MM102'], sortOrder: 1 },
  { id: 'g3', name: '빈 묶음', codes: [], sortOrder: 3 },
]
const KEY_MANUAL = groupKey(['MM101', 'MM102'], GROUPS[1])
const KEY_ESWT = groupKey(['MM301'], GROUPS[0])

const doctorRow = (label: string, patients: number) => ({ label, patients, newPatients: 0, visits: patients, amount: 0, perVisit: null, share: null })
/** 저장본 q90d bit 줄 하나(원장님 표만 쓴다) */
function bitRow(labels: string[]): SavedSnapshotRow {
  return {
    key: 'q90d',
    part: 'bit',
    asOf: '2026-12-04',
    span: { from: '2026-09-06', to: '2026-12-04', prevFrom: '2026-06-08', prevTo: '2026-09-05' },
    sig: 's0123456789abcdef',
    updatedAt: '2026-12-05T08:55:00+09:00',
    body: {
      v: 1,
      doctors: labels.length < 2 ? { kind: 'single' } : { kind: 'table', rows: labels.map((l, i) => doctorRow(l, 100 - i)), total: doctorRow('합계', 300) },
    },
  } as unknown as SavedSnapshotRow
}

const saveButton = () => screen.getByRole('button', { name: /^(다시 )?저장$/ })
const input = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement
const monthSelect = () => screen.getByRole('combobox', { name: '달' }) as HTMLSelectElement

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-05T03:00:00Z')) // 한국 2026-12-05 (토) 12:00
  store.ads.mockReset().mockResolvedValue([
    { month: '2026-11', amount: 2_500_000 },
    { month: '2026-12', amount: 3_000_000 },
  ])
  store.docs.mockReset().mockResolvedValue([
    { month: '2026-12', doctor: '원장 A', visits: 1200, newPatients: 60, revenue: 45_000_000 },
    { month: '2026-11', doctor: '원장 C', visits: 300, newPatients: null, revenue: null },
  ])
  store.groups.mockReset().mockResolvedValue([{ grp: KEY_MANUAL, weekly: 120 }])
  store.saveAd.mockReset().mockResolvedValue(undefined)
  store.saveDoc.mockReset().mockResolvedValue(undefined)
  store.saveGroup.mockReset().mockResolvedValue(undefined)
  lists.snapshots.mockReset().mockResolvedValue([bitRow(['원장 A', '원장 B', '진료의 미지정'])])
  lists.rxGroups.mockReset().mockResolvedValue(GROUPS)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function shown() {
  render(<StatsBoardSettings />)
  await screen.findByRole('textbox', { name: '광고비 (원)' })
}

describe('AC-10020.1 설정 통계 목표·광고비 칸', () => {
  it('AC-10020.1: 제목 · 설명 · 달 고르기 · [달마다 광고비] · [원장님별 달 목표] · [묶음별 주 목표] 세 칸 · [저장]이 있고 읽기는 한 번씩이다', async () => {
    await shown()
    const region = screen.getByRole('region', { name: TITLE })
    expect(within(region).getByText(DESCRIPTION)).toBeTruthy()
    expect(within(region).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['달마다 광고비', '원장님별 달 목표', '묶음별 주 목표'])
    expect(saveButton().textContent).toBe('저장')
    for (const fn of [store.ads, store.docs, store.groups]) {
      expect(fn).toHaveBeenCalledTimes(1)
      expect(fn).toHaveBeenCalledWith(client)
    }
    expect(lists.snapshots).toHaveBeenCalledWith(['q90d'])
    expect(lists.rxGroups).toHaveBeenCalledTimes(1)
    for (const fn of [store.saveAd, store.saveDoc, store.saveGroup]) expect(fn).not.toHaveBeenCalled()
  })

  it('AC-10020.1: 달 고르기는 다음 달부터 12달 전까지(14개)이고 처음은 이번 달이다', async () => {
    await shown()
    const options = [...monthSelect().options]
    expect(options).toHaveLength(14)
    expect(options[0]!.value).toBe('2027-01')
    expect(options[0]!.textContent).toBe('2027년 1월')
    expect(options.at(-1)!.value).toBe('2025-12')
    expect(monthSelect().value).toBe('2026-12')
    expect(screen.getByRole('option', { name: '2026년 12월' })).toBeTruthy()
  })

  it('AC-10020.1: 고른 달의 광고비 · 원장님 목표(매출은 만 원)와 묶음별 주 목표가 칸에 보인다', async () => {
    await shown()
    expect(input('광고비 (원)').value).toBe('3,000,000')
    expect(input('원장 A 내원 (건)').value).toBe('1200')
    expect(input('원장 A 신환 (명)').value).toBe('60')
    expect(input('원장 A 매출 (만 원)').value).toBe('4500')
    expect(input('원장 B 내원 (건)').value).toBe('')
    expect(input('도수치료 주 목표 (건)').value).toBe('120')
    expect(input('체외충격파 주 목표 (건)').value).toBe('')
  })

  it('AC-10020.1: 원장님 줄은 저장본 이름(진료의 미지정 · 합계 빼고) 다음 그 달 목표만 있는 원장님이고, 묶음 줄은 처방 든 통계 묶음 차례다', async () => {
    const user = userEvent.setup()
    await shown()
    const docTable = screen.getByRole('table', { name: '원장님별 달 목표' })
    expect(within(docTable).getAllByRole('rowheader').map((c) => c.textContent)).toEqual(['원장 A', '원장 B'])
    expect(within(docTable).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['원장님', '내원 (건)', '신환 (명)', '매출 (만 원)'])
    const grpTable = screen.getByRole('table', { name: '묶음별 주 목표' })
    expect(within(grpTable).getAllByRole('rowheader').map((c) => c.textContent)).toEqual(['도수치료', '체외충격파'])
    await user.selectOptions(monthSelect(), '2026-11')
    expect(within(screen.getByRole('table', { name: '원장님별 달 목표' })).getAllByRole('rowheader').map((c) => c.textContent)).toEqual(['원장 A', '원장 B', '원장 C'])
    expect(input('광고비 (원)').value).toBe('2,500,000')
    expect(input('원장 C 내원 (건)').value).toBe('300')
    expect(input('원장 A 내원 (건)').value).toBe('')
  })

  it('AC-10020.1: 적은 값을 [저장]하면 바뀐 줄만 새 표에 저장한다(광고비 원 · 매출 만 원 → 원 · 주 목표 건)', async () => {
    const user = userEvent.setup()
    await shown()
    await user.clear(input('광고비 (원)'))
    await user.type(input('광고비 (원)'), '3,500,000')
    await user.type(input('원장 B 신환 (명)'), '40')
    await user.type(input('원장 B 매출 (만 원)'), '2000')
    await user.type(input('체외충격파 주 목표 (건)'), '80')
    await user.click(saveButton())
    expect(await screen.findByText('저장했어요')).toBeTruthy()
    expect(store.saveAd).toHaveBeenCalledTimes(1)
    expect(store.saveAd).toHaveBeenCalledWith(client, '2026-12', 3_500_000)
    expect(store.saveDoc).toHaveBeenCalledTimes(1)
    expect(store.saveDoc).toHaveBeenCalledWith(client, { month: '2026-12', doctor: '원장 B', visits: null, newPatients: 40, revenue: 20_000_000 })
    expect(store.saveGroup).toHaveBeenCalledTimes(1)
    expect(store.saveGroup).toHaveBeenCalledWith(client, KEY_ESWT, 80)
    expect(input('광고비 (원)').value).toBe('3,500,000')
  })

  it('AC-10020.1: 빈 칸 = 없음 — 칸을 비우고 저장하면 그 줄을 지우게 null로 보낸다', async () => {
    const user = userEvent.setup()
    await shown()
    await user.clear(input('광고비 (원)'))
    for (const name of ['원장 A 내원 (건)', '원장 A 신환 (명)', '원장 A 매출 (만 원)', '도수치료 주 목표 (건)']) await user.clear(input(name))
    await user.click(saveButton())
    await screen.findByText('저장했어요')
    expect(store.saveAd).toHaveBeenCalledWith(client, '2026-12', null)
    expect(store.saveDoc).toHaveBeenCalledWith(client, { month: '2026-12', doctor: '원장 A', visits: null, newPatients: null, revenue: null })
    expect(store.saveGroup).toHaveBeenCalledWith(client, KEY_MANUAL, null)
  })

  it('AC-10020.1: 다른 달로 옮겨도 적던 값은 남고 [저장]하면 두 달 것을 다 보낸다', async () => {
    const user = userEvent.setup()
    await shown()
    await user.type(input('원장 B 내원 (건)'), '900')
    await user.selectOptions(monthSelect(), '2027-01')
    expect(input('광고비 (원)').value).toBe('')
    await user.type(input('광고비 (원)'), '1000000')
    await user.selectOptions(monthSelect(), '2026-12')
    expect(input('원장 B 내원 (건)').value).toBe('900')
    await user.click(saveButton())
    await screen.findByText('저장했어요')
    expect(store.saveAd).toHaveBeenCalledWith(client, '2027-01', 1_000_000)
    expect(store.saveDoc).toHaveBeenCalledWith(client, { month: '2026-12', doctor: '원장 B', visits: 900, newPatients: null, revenue: null })
  })

  it('AC-10020.1: 아무것도 바꾸지 않고 [저장]하면 보내지 않는다', async () => {
    const user = userEvent.setup()
    await shown()
    await user.click(saveButton())
    expect(await screen.findByText('바뀐 값이 없어요')).toBeTruthy()
    for (const fn of [store.saveAd, store.saveDoc, store.saveGroup]) expect(fn).not.toHaveBeenCalled()
  })

  it.each<[string, string, string]>([
    ['광고비 (원)', '12만', '0~100,000,000,000 사이의 정수로 적어 주세요'],
    ['원장 A 내원 (건)', '-3', '0~1,000,000 사이의 정수로 적어 주세요'],
    ['원장 A 매출 (만 원)', '10000001', '0~10,000,000 사이의 정수로 적어 주세요'],
    ['도수치료 주 목표 (건)', '100001', '0~100,000 사이의 정수로 적어 주세요'],
  ])('AC-10020.1: 틀린 값(%s = %s)이면 칸 아래 안내만 보이고 아무것도 보내지 않는다', async (name, text, message) => {
    const user = userEvent.setup()
    await shown()
    await user.clear(input(name))
    await user.type(input(name), text)
    await user.click(saveButton())
    expect(await screen.findByText(message)).toBeTruthy()
    expect(input(name).getAttribute('aria-invalid')).toBe('true')
    for (const fn of [store.saveAd, store.saveDoc, store.saveGroup]) expect(fn).not.toHaveBeenCalled()
  })

  it('AC-10020.1: 틀린 값이 다른 달에 있으면 그 달로 옮겨 안내를 보인다', async () => {
    const user = userEvent.setup()
    await shown()
    await user.selectOptions(monthSelect(), '2026-10')
    await user.type(input('광고비 (원)'), 'abc')
    await user.selectOptions(monthSelect(), '2026-12')
    await user.click(saveButton())
    await waitFor(() => expect(monthSelect().value).toBe('2026-10'))
    expect(screen.getByText('0~100,000,000,000 사이의 정수로 적어 주세요')).toBeTruthy()
    expect(store.saveAd).not.toHaveBeenCalled()
  })

  it('AC-10020.1: 저장본에 원장님이 한 분뿐이고 그 달 목표도 없으면 원장님 줄 대신 안내다', async () => {
    lists.snapshots.mockResolvedValue([bitRow(['원장 A'])])
    store.docs.mockResolvedValue([])
    await shown()
    expect(screen.queryByRole('table', { name: '원장님별 달 목표' })).toBeNull()
    expect(screen.getByText('비트 PC 저장본(최근 90일)에 원장님이 두 분 이상 있으면 원장님마다 적을 수 있어요.')).toBeTruthy()
  })

  it('AC-10020.1: 처방 든 통계 묶음이 없으면 묶음 줄 대신 안내다', async () => {
    lists.rxGroups.mockResolvedValue([])
    await shown()
    expect(screen.queryByRole('table', { name: '묶음별 주 목표' })).toBeNull()
    expect(screen.getByText('통계 탭에서 처방 묶음을 저장하면 묶음마다 적을 수 있어요.')).toBeTruthy()
  })

  it('AC-10020.1: 읽기에 실패하면 E-STATS-READ-FAILED 카드와 [다시 읽기]이고, 누르면 다시 읽는다', async () => {
    const user = userEvent.setup()
    store.docs.mockRejectedValueOnce(new Error('relation does not exist'))
    render(<StatsBoardSettings />)
    expect(await screen.findByText('오류 번호 E-STATS-READ-FAILED')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: '광고비 (원)' })).toBeNull()
    expect(document.body.textContent).not.toContain('relation')
    await user.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(await screen.findByRole('textbox', { name: '광고비 (원)' })).toBeTruthy()
    expect(store.docs).toHaveBeenCalledTimes(2)
  })
})

describe('AC-10020.2 저장 실패', () => {
  it('AC-10020.2: 저장이 실패하면 목표 저장 실패 문구(E-STATS-SAVE-FAILED)이고 적은 값은 칸에 그대로다', async () => {
    const user = userEvent.setup()
    store.saveDoc.mockRejectedValue(new Error('E-STATS-SAVE-FAILED'))
    await shown()
    await user.clear(input('원장 A 내원 (건)'))
    await user.type(input('원장 A 내원 (건)'), '1500')
    await user.click(saveButton())
    expect(await screen.findByText('오류 번호 E-STATS-SAVE-FAILED')).toBeTruthy()
    expect(screen.getByText('통계 숫자를 저장하지 못했어요')).toBeTruthy()
    expect(input('원장 A 내원 (건)').value).toBe('1500')
    expect(screen.queryByText('저장했어요')).toBeNull()
    expect(saveButton().textContent).toBe('다시 저장')
  })

  it('AC-10020.2: 앞 줄이 저장된 뒤 실패하면 남은 값은 칸에 그대로이고 [다시 저장]은 못 한 것만 다시 보낸다', async () => {
    const user = userEvent.setup()
    store.saveGroup.mockRejectedValueOnce(new Error('E-STATS-SAVE-FAILED'))
    await shown()
    await user.clear(input('광고비 (원)'))
    await user.type(input('광고비 (원)'), '100')
    await user.type(input('체외충격파 주 목표 (건)'), '50')
    await user.click(saveButton())
    await screen.findByText('오류 번호 E-STATS-SAVE-FAILED')
    expect(input('체외충격파 주 목표 (건)').value).toBe('50')
    expect(store.saveAd).toHaveBeenCalledTimes(1)
    await user.click(saveButton())
    await screen.findByText('저장했어요')
    expect(store.saveAd).toHaveBeenCalledTimes(1)
    expect(store.saveGroup).toHaveBeenCalledTimes(2)
    expect(store.saveGroup).toHaveBeenLastCalledWith(client, KEY_ESWT, 50)
    expect(screen.queryByText('오류 번호 E-STATS-SAVE-FAILED')).toBeNull()
  })
})

describe('AC-10020.3 관리자 보는 중 · 데스크', () => {
  it('AC-10020.3: 관리자 보는 중에는 값만 보이고 칸은 읽기 전용이며 [저장]이 없다', async () => {
    const user = userEvent.setup()
    render(
      <ViewingProvider viewing={{ hospitalId: 'h-1', name: '가짜정형외과의원' }}>
        <StatsBoardSettings />
      </ViewingProvider>,
    )
    const ad = (await screen.findByRole('textbox', { name: '광고비 (원)' })) as HTMLInputElement
    expect(ad.value).toBe('3,000,000')
    for (const box of screen.getAllByRole('textbox')) expect((box as HTMLInputElement).readOnly).toBe(true)
    expect(screen.queryByRole('button', { name: /저장/ })).toBeNull()
    await user.type(input('원장 B 내원 (건)'), '900{Enter}')
    expect(input('원장 B 내원 (건)').value).toBe('')
    for (const fn of [store.saveAd, store.saveDoc, store.saveGroup]) expect(fn).not.toHaveBeenCalled()
  })

  it('AC-10020.1: 데스크에게는 칸이 없고 아무것도 읽지 않는다(원장만)', () => {
    render(
      <RoleProvider desk>
        <StatsBoardSettings />
      </RoleProvider>,
    )
    expect(screen.queryByRole('heading', { name: TITLE })).toBeNull()
    for (const fn of [store.ads, store.docs, store.groups, lists.snapshots, lists.rxGroups]) expect(fn).not.toHaveBeenCalled()
  })
})
