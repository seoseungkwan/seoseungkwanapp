import { beforeEach, describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { createStaffStore, StaffStoreError, type LeaveDraft, type StaffClient, type StaffStore } from '@/lib/storage/staff'
import { openTestDemo, TEST_TODAY } from '../../helper/kit.test.data'
import { makeWorld } from '../../world'
import { pack } from './index'

// 체험판 휴가 고치기(spec leave-keep AC-20202.3): 화면이 쓰는 진짜 저장 함수로 부르고 운영 DB 함수와 같은 결과인지 본다
const world = makeWorld(TEST_TODAY)
let client: StaffClient
let store: StaffStore
beforeEach(() => {
  client = openTestDemo({ world, packs: [pack] }).client as unknown as StaffClient
  store = createStaffStore(client)
})

const ALL = { from: '2020-01-01', to: '2030-12-31' }
const D = (n: number) => addDays(TEST_TODAY, 200 + n) // 처음 자료에 휴가가 없는 먼 날
const leavesOf = async () => (await store.listLeaves(ALL)).sort((a, b) => (a.id < b.id ? -1 : 1))
async function offsOf() {
  const { data } = await client.from('calendar_allday').select('id, day, type, staff_id, leave_id').eq('type', 'off')
  return ((data ?? []) as { id: string; day: string; leave_id: string | null }[]).sort((a, b) => (a.id < b.id ? -1 : 1))
}
async function start() {
  const who = (await store.listMembers()).find((m) => m.leftOn === null)!
  const draft = (day: string, over: Partial<LeaveDraft> = {}): LeaveDraft => ({ staffId: who.id, day, kind: 'annual', part: null, paid: true, memo: null, ...over })
  const [trip] = await store.addLeaveGroup([draft(D(0)), draft(D(1))])
  await store.addLeaveGroup([draft(D(3))])
  return { group: trip!.groupId, draft }
}

describe('AC-20202.3 체험판 휴가 고치기', () => {
  it('AC-20202.3: 되면 그 묶음만 새 날로 바뀌고 달력 휴무 줄도 따라간다', async () => {
    const { group, draft } = await start()
    const rest = (await leavesOf()).filter((l) => l.groupId !== group)
    const saved = await store.replaceLeaveGroup(group, [draft(D(1)), draft(D(2), { memo: '바꿈' })])
    expect(saved.map((l) => [l.groupId, l.day, l.memo])).toEqual([[group, D(1), null], [group, D(2), '바꿈']])
    const now = await leavesOf()
    expect(now.filter((l) => l.groupId !== group)).toEqual(rest)
    expect(now.filter((l) => l.groupId === group).map((l) => l.day).sort()).toEqual([D(1), D(2)])
    expect((await offsOf()).filter((o) => o.day >= D(0)).map((o) => o.day).sort()).toEqual([D(1), D(2), D(3)])
  })

  it.each<[string, (draft: (day: string) => LeaveDraft) => LeaveDraft[]]>([
    ['그날 다른 휴가가 있음', (draft) => [draft(D(2)), draft(D(3))]],
    ['새 줄끼리 같은 날', (draft) => [draft(D(2)), draft(D(2))]],
  ])('AC-20202.3: %s이면 실패하고 원래 휴가와 달력 휴무 줄이 그대로다', async (_why, list) => {
    const { group, draft } = await start()
    const before = { leaves: await leavesOf(), offs: await offsOf() }
    await expect(store.replaceLeaveGroup(group, list(draft))).rejects.toBeInstanceOf(StaffStoreError)
    expect({ leaves: await leavesOf(), offs: await offsOf() }).toEqual(before)
  })
})
