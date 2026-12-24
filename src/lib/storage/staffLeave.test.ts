import { describe, expect, it } from 'vitest'
import type { Leave } from '@/types/staff'
import { createStaffStore, StaffStoreError, type LeaveDraft, type StaffClient } from './staff'

// 휴가 고치기를 한 번에 (spec leave-keep REQ-20202). 값은 모두 지어낸 것이다
const GROUP = '10000000-0000-4000-8000-000000000071'
const PERSON = '10000000-0000-4000-8000-0000000000a1'
const SECRET = '밖으로 나가면 안 되는 오류 글'
const ROW = { id: '10000000-0000-4000-8000-0000000000b1', hospital_id: 'h', group_id: GROUP, staff_id: PERSON, day: '2026-12-30', kind: 'half', part: 'pm', paid: true, memo: '검진' }
const LEAVE: Leave = { id: ROW.id, groupId: GROUP, staffId: PERSON, day: '2026-12-30', kind: 'half', part: 'pm', paid: true, memo: '검진' }
const DRAFT: LeaveDraft = { staffId: PERSON, day: '2026-12-30', kind: 'half', part: 'pm', paid: true, memo: '검진' }

function open(reply: { data?: unknown; error?: unknown } | 'throw') {
  const sent: unknown[][] = []
  const client = {
    from(table: string) {
      sent.push(['from', table])
      throw new Error('표를 따로 부르지 않는다')
    },
    async rpc(name: string, args: unknown) {
      sent.push(['rpc', name, args])
      if (reply === 'throw') throw new Error(SECRET)
      return { data: null, error: null, ...reply }
    },
  }
  return { store: createStaffStore(client as unknown as StaffClient), sent }
}
async function fails(run: Promise<unknown>) {
  const error = await run.then(() => null, (reason: unknown) => reason)
  expect(error).toBeInstanceOf(StaffStoreError)
  expect((error as StaffStoreError).code).toBe('E-STAFF-SAVE-FAILED')
  expect(JSON.stringify(error) + String(error)).not.toContain(SECRET)
}

describe('AC-20202.1 휴가 고치기는 함수 하나로', () => {
  it('AC-20202.1: replace_staff_leaves를 한 번만 부르고(여섯 칸만) 돌려받은 줄을 휴가 모양으로 준다', async () => {
    const { store, sent } = open({ data: [ROW] })
    await expect(store.replaceLeaveGroup(GROUP, [{ ...DRAFT, id: 'x', hospital_id: 'h' } as LeaveDraft])).resolves.toEqual([LEAVE])
    expect(sent).toEqual([
      ['rpc', 'replace_staff_leaves', { p_group: GROUP, p_rows: [{ staff_id: PERSON, day: '2026-12-30', kind: 'half', part: 'pm', paid: true, memo: '검진' }] }],
    ])
  })
})

describe('AC-20202.2 틀린 값 · 실패', () => {
  it.each<[string, string, unknown]>([
    ['빈 목록', GROUP, []],
    ['빈 묶음 번호', '', [DRAFT]],
    ['반차인데 오전 · 오후 없음', GROUP, [DRAFT, { ...DRAFT, day: '2026-12-31', part: null }]],
    ['날짜 모양', GROUP, [{ ...DRAFT, day: '2026-12-32' }]],
  ])('AC-20202.2: %s이면 아무것도 보내지 않는다', async (_why, group, list) => {
    const { store, sent } = open({ data: [ROW] })
    await fails(store.replaceLeaveGroup(group, list as LeaveDraft[]))
    expect(sent).toEqual([])
  })

  it.each<[string, Parameters<typeof open>[0]]>([
    ['그날 이미 휴가가 있음(23505)', { error: { code: '23505', message: SECRET, details: SECRET } }],
    ['연결이 끊김', 'throw'],
    ['답이 목록이 아님', { data: { ok: true } }],
  ])('AC-20202.2: %s이면 번호만 알리고 더 보내지 않는다', async (_why, reply) => {
    const { store, sent } = open(reply)
    await fails(store.replaceLeaveGroup(GROUP, [DRAFT]))
    expect(sent).toHaveLength(1)
  })
})
