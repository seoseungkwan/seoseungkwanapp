import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { ClinicInfo, CostRow, MeetingState, ReportBody, TaskDraft, VisitDraft } from '@/types/consulting'
import { ConsultStoreError } from './consulting'
import {
  addTaskNote,
  ConsultPrivacyError,
  deleteCost,
  deleteReport,
  deleteSaving,
  deleteScenario,
  deleteTask,
  deleteVisit,
  readNotes,
  readReport,
  saveCost,
  saveInfo,
  saveReport,
  saveSaving,
  saveScenario,
  saveTask,
  saveVisit,
} from './consultingNotes'

// 컨설팅 기록 읽기 · 저장(spec consulting REQ-13204 AC-13204.3 · AC-13204.4). 실제 Supabase에 붙지 않는다 — 가짜 클라이언트가 어느 표에 무엇이
// 나갔는지 적어 둔다. 권한 · 제약 · 바뀜 기록 트리거는 supabase/consulting.rls.test.ts가 증명한다. 이름 · 숫자는 모두 지어낸 값이다

type Reply = { data: unknown; error: unknown }
type Row = Record<string, unknown>
type Call = {
  table: string
  op: 'select' | 'insert' | 'upsert' | 'update' | 'delete'
  body?: unknown
  onConflict?: string
  columns?: string
  filters: [string, unknown][]
  orders: [string, boolean][]
  range?: [number, number]
  one?: true
}

const RAW = 'new row violates check constraint (secret detail)'
const H1 = '11111111-1111-4111-8111-111111111111'
const V1 = '22222222-2222-4222-8222-222222222222'
const T1 = '33333333-3333-4333-8333-333333333333'
const S1 = '44444444-4444-4444-8444-444444444444'
const R1 = '55555555-5555-4555-8555-555555555555'
const F1 = '66666666-6666-4666-8666-666666666666'
const AT = '2026-12-13T01:02:03.000001+00:00'
const fails = (code = '23514'): Reply => ({ data: null, error: { code, message: RAW } })

/** 진짜 빌더처럼 await할 때 나간다 */
function fake(answer: (call: Call) => Reply | Promise<Reply>) {
  const calls: Call[] = []
  const builder = (call: Call) => {
    const self = {
      select: (columns: string) => Object.assign(call, { columns }) && self,
      eq: (column: string, value: unknown) => call.filters.push([column, value]) && self,
      order: (column: string, { ascending }: { ascending: boolean }) => call.orders.push([column, ascending]) && self,
      range: (first: number, last: number) => Object.assign(call, { range: [first, last] }) && self,
      single: () => Object.assign(call, { one: true }) && self,
      maybeSingle: () => Object.assign(call, { one: true }) && self,
      then(ok: (value: Reply) => unknown, no: (reason: unknown) => unknown) {
        calls.push(call)
        return Promise.resolve()
          .then(() => answer(call))
          .then(ok, no)
      },
    }
    return self
  }
  const start = (table: string, op: Call['op'], body?: unknown, onConflict?: string) =>
    builder({ table, op, filters: [], orders: [], ...(body === undefined ? {} : { body }), ...(onConflict === undefined ? {} : { onConflict }) })
  const from = (table: string) => ({
    select: (columns: string) => start(table, 'select').select(columns),
    insert: (body: unknown) => start(table, 'insert', body),
    upsert: (body: unknown, options: { onConflict: string }) => start(table, 'upsert', body, options.onConflict),
    update: (body: unknown) => start(table, 'update', body),
    delete: () => start(table, 'delete'),
  })
  return { calls, client: { from } as unknown as Pick<SupabaseClient, 'from'> }
}
const gives = (data: unknown) => fake(() => ({ data, error: null }))
const without = (row: Row, ...keys: string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)))

async function caught(work: Promise<unknown>): Promise<ConsultStoreError> {
  try {
    await work
  } catch (error) {
    expect(error).toBeInstanceOf(ConsultStoreError)
    return error as ConsultStoreError
  }
  throw new Error('실패해야 하는데 답이 왔다')
}

// ── 서버 줄과 앱 모양 ────────────────────────────────────

const infoRow = { hospital_id: H1, manager: '김부장', opened_on: '2020-03-02', district: '역 앞', doctors: 2, beds: 12, rooms: 3, memo: null }
const info: ClinicInfo = { id: H1, manager: '김부장', openedOn: '2020-03-02', district: '역 앞', doctors: 2, beds: 12, rooms: 3, memo: null }

const costRow = { hospital_id: H1, month: '2026-11', rent: 5_000_000, mgmt: null, interest: 0, lease: null, material: 3_000_000, outsourcing: null, other: null, doctor_pay: 20_000_000, staff_pay: null, note: '임대료 오름' }
const cost: CostRow = { id: H1, month: '2026-11', rent: 5_000_000, mgmt: null, interest: 0, lease: null, material: 3_000_000, outsourcing: null, other: null, doctorPay: 20_000_000, staffPay: null, note: '임대료 오름' }

const state: MeetingState = {
  v: 1,
  from: '2026-11-01',
  to: '2026-11-30',
  compare: 'custom',
  customFrom: '2026-09-01',
  customTo: '2026-09-30',
  doctors: [{ key: 'd:01', name: '가원장' }],
  skipped: [],
  rx: ['t0123456789abcdef'],
  issues: ['신환이 줄었어요'],
  tips: ['접수 순서를 바꿔요'],
  answers: [{ ask: '휴무가 있었나요?', answer: '사흘 쉼' }],
}
const visitRow = { id: V1, hospital_id: H1, kind: 'meeting', status: 'done', day: '2026-12-10', next_day: '2026-12-24', title: '12월 미팅', attendee: '원장님', summary: '신환 이야기', requests: null, state, created_at: AT }
const visitDraft: VisitDraft = { clinicId: H1, kind: 'meeting', status: 'done', day: '2026-12-10', nextDay: '2026-12-24', title: '12월 미팅', attendee: '원장님', summary: '신환 이야기', requests: null, state }
const visit = { ...visitDraft, id: V1, createdAt: AT }

const taskRow = {
  id: T1, hospital_id: H1, visit_id: V1, kind: 'task', category: 'fresh', title: '예약 문자 보내기', detail: null, owner: '원무', priority: 'high', due: '2026-12-31', status: 'doing', done_on: null,
  metric: 'fresh', target: 45.5, started_on: '2026-12-01', verdict: null, verdict_note: null, shared: false, created_at: AT, updated_at: AT,
}
const taskDraft: TaskDraft = {
  clinicId: H1, visitId: V1, kind: 'task', category: 'fresh', title: '예약 문자 보내기', detail: null, owner: '원무', priority: 'high', due: '2026-12-31', status: 'doing', doneOn: null,
  metric: 'fresh', target: 45.5, startedOn: '2026-12-01', verdict: null, verdictNote: null, shared: false,
}
const task = { ...taskDraft, id: T1, createdAt: AT, updatedAt: AT }

const logRow = { id: 7, hospital_id: H1, task_id: T1, kind: 'note', before: null, after: null, note: '전화함', at: AT }
const log = { id: 7, clinicId: H1, taskId: T1, kind: 'note', before: null, after: null, note: '전화함', at: AT }
const savingRow = { task_id: T1, hospital_id: H1, month: '2026-11', amount: 300_000, note: null }
const saving = { taskId: T1, clinicId: H1, month: '2026-11', amount: 300_000, note: null }
const fileRow = { id: F1, hospital_id: H1, task_id: T1, visit_id: null, name: '견적서.pdf', mime: 'application/pdf', size: 1234, created_at: AT }
const file = { id: F1, clinicId: H1, taskId: T1, visitId: null, name: '견적서.pdf', mime: 'application/pdf', size: 1234, createdAt: AT }
const scenarioRow = { id: S1, hospital_id: H1, name: '토요일 열기', body: { days: 1 }, result: { won: 2 }, created_at: AT, updated_at: AT }
const scenario = { id: S1, clinicId: H1, name: '토요일 열기', body: { days: 1 }, result: { won: 2 }, createdAt: AT, updatedAt: AT }

const body: ReportBody = {
  v: 1,
  title: '11월 보고서',
  clinicName: '가짜의원',
  month: '2026-11',
  audience: 'owner',
  madeOn: '2026-12-13',
  sections: [{ id: 's1', title: '요약', kind: 'summary', items: [{ id: 'i1', text: '매출이 줄었어요', refs: ['E1'] }, { id: 'i2', text: '신환이 줄었어요', sub: '3주 이어', refs: [] }] }],
  evidence: [{ id: 'E1', label: '하루 평균 매출', value: '3,214,000원', basis: 'actual' }],
  trend: [{ month: '2026-10', revenue: null, visits: null }, { month: '2026-11', revenue: 80_000_000, visits: 2000 }],
  ai: false,
}
const reportHeadRow = { id: R1, hospital_id: H1, month: '2026-11', audience: 'owner', title: '11월 보고서', ai: false, created_at: AT }
const reportHead = { id: R1, clinicId: H1, month: '2026-11', audience: 'owner', title: '11월 보고서', ai: false, createdAt: AT }

const TABLES: Record<string, Row[]> = {
  consulting_clinics: [infoRow],
  consulting_costs: [costRow],
  consulting_visits: [visitRow],
  consulting_tasks: [taskRow],
  consulting_logs: [logRow],
  consulting_savings: [savingRow],
  consulting_files: [fileRow],
  consulting_scenarios: [scenarioRow],
  consulting_reports: [reportHeadRow],
}

describe('AC-13204.1 · AC-13204.3 readNotes(): 기록 표 한꺼번에 읽기', () => {
  it('AC-13204.3: 표 아홉을 함께 읽어 앱 모양으로 바꾸고, 보고서 몸은 읽지 않는다', async () => {
    const { client, calls } = fake(({ table }) => ({ data: TABLES[table], error: null }))
    expect(await readNotes(client)).toEqual({
      infos: [info], costs: [cost], visits: [visit], tasks: [task], logs: [log], savings: [saving], files: [file], scenarios: [scenario], reports: [reportHead],
    })
    expect(calls.map(({ table }) => table).sort()).toEqual(Object.keys(TABLES).sort())
    expect(calls.every(({ op, range, orders }) => op === 'select' && range?.join() === '0,999' && orders.length > 0)).toBe(true)
    expect(calls.find(({ table }) => table === 'consulting_reports')!.columns!.split(',').map((column) => column.trim())).not.toContain('body')
  })

  it('AC-13204.3: 1000줄이 넘으면 짧은 쪽이 올 때까지 나눠 읽는다', async () => {
    const all = Array.from({ length: 1001 }, (_, i) => ({ ...logRow, id: i + 1 }))
    const { client, calls } = fake(({ table, range }) => ({ data: table === 'consulting_logs' ? all.slice(range![0], range![1] + 1) : [], error: null }))
    expect((await readNotes(client)).logs).toHaveLength(1001)
    expect(calls.filter(({ table }) => table === 'consulting_logs').map(({ range }) => range)).toEqual([[0, 999], [1000, 1999]])
  })

  it('AC-13204.3: 모양이 틀린 줄은 그 줄만 빼고, 모르는 기준 지표와 틀린 미팅 상태는 null이다', async () => {
    const rows: Record<string, unknown[]> = {
      consulting_tasks: [{ ...taskRow, metric: 'unknown' }, { ...taskRow, status: 'lost' }, null],
      consulting_visits: [{ ...visitRow, state: { v: 2 } }, { ...visitRow, day: 'x' }],
      consulting_savings: [{ ...savingRow, amount: null }],
    }
    const notes = await readNotes(fake(({ table }) => ({ data: rows[table] ?? [], error: null })).client)
    expect(notes.tasks).toEqual([{ ...task, metric: null }])
    expect(notes.visits).toEqual([{ ...visit, state: null }])
    expect(notes.savings).toEqual([])
  })

  it('AC-13204.3: 하나라도 실패하면 E-CONSULT-READ다(표가 없으면 missing, 원래 오류는 cause에만)', async () => {
    const broken = (reply: () => Reply | Promise<Reply>) => fake(({ table }) => (table === 'consulting_files' ? reply() : { data: [], error: null })).client
    const error = await caught(readNotes(broken(() => fails('42501'))))
    expect(error).toMatchObject({ code: 'E-CONSULT-READ', missing: false, cause: { message: RAW } })
    expect(String(error)).not.toContain('secret')
    expect(await caught(readNotes(broken(() => fails('PGRST205'))))).toMatchObject({ code: 'E-CONSULT-READ', missing: true })
    expect((await caught(readNotes(broken(() => ({ data: null, error: null }))))).code).toBe('E-CONSULT-READ')
    expect((await caught(readNotes(broken(() => Promise.reject(new TypeError(RAW)))))).code).toBe('E-CONSULT-READ')
  })
})

describe('AC-13204.3 저장: 정해 둔 칸만 보내고 바뀐 줄을 돌려받는다', () => {
  it('AC-13204.3: saveInfo · saveCost는 열쇠로 덮어쓴다(빈 글은 null)', async () => {
    const first = gives(infoRow)
    expect(await saveInfo(first.client, { ...info, manager: ' 김부장 ', memo: '   ', extra: 1 } as ClinicInfo)).toEqual(info)
    expect(first.calls[0]).toMatchObject({ table: 'consulting_clinics', op: 'upsert', onConflict: 'hospital_id', one: true })
    expect(first.calls[0]!.body).toEqual(infoRow)

    const second = gives(costRow)
    expect(await saveCost(second.client, cost)).toEqual(cost)
    expect(second.calls[0]).toMatchObject({ table: 'consulting_costs', op: 'upsert', onConflict: 'hospital_id,month' })
    expect(second.calls[0]!.body).toEqual(costRow)
  })

  it('AC-13204.3: saveVisit은 새 방문이면 넣고, id가 있으면 그 줄만 고친다(의원 · 만든 때 칸은 보내지 않음)', async () => {
    const sent = without(visitRow, 'id', 'created_at')
    const added = gives(visitRow)
    expect(await saveVisit(added.client, visitDraft)).toEqual(visit)
    expect(added.calls[0]).toMatchObject({ table: 'consulting_visits', op: 'insert' })
    expect(added.calls[0]!.body).toEqual(sent)

    const fields = without(sent, 'hospital_id')
    const edited = gives(visitRow)
    expect(await saveVisit(edited.client, { ...visitDraft, id: V1 })).toEqual(visit)
    expect(edited.calls[0]).toMatchObject({ table: 'consulting_visits', op: 'update', filters: [['id', V1], ['hospital_id', H1]] })
    expect(edited.calls[0]!.body).toEqual(fields)
  })

  it('AC-13204.3: 미팅 상태도 정해 둔 칸만 보낸다', async () => {
    const { client, calls } = gives(visitRow)
    await saveVisit(client, { ...visitDraft, state: { ...state, patient: 'x' } as MeetingState })
    expect((calls[0]!.body as Row).state).toEqual(state)
  })

  it('AC-13204.3: saveTask도 새 과제는 넣고 id가 있으면 고친다', async () => {
    const sent = without(taskRow, 'id', 'created_at', 'updated_at')
    const added = gives(taskRow)
    expect(await saveTask(added.client, taskDraft)).toEqual(task)
    expect(added.calls[0]).toMatchObject({ table: 'consulting_tasks', op: 'insert' })
    expect(added.calls[0]!.body).toEqual(sent)

    const fields = without(sent, 'hospital_id')
    const edited = gives(taskRow)
    await saveTask(edited.client, { ...taskDraft, id: T1 })
    expect(edited.calls[0]).toMatchObject({ op: 'update', filters: [['id', T1], ['hospital_id', H1]] })
    expect(edited.calls[0]!.body).toEqual(fields)
  })

  it('AC-13204.3: 끝낸 과제는 끝낸 날이 있어야 보내고, 끝나지 않은 과제의 끝낸 날은 비워 보낸다', async () => {
    const { client, calls } = gives(taskRow)
    expect((await caught(saveTask(client, { ...taskDraft, status: 'done', doneOn: null }))).code).toBe('E-CONSULT-SAVE')
    expect(calls).toEqual([])
    await saveTask(client, { ...taskDraft, status: 'done', doneOn: '2026-12-12' })
    await saveTask(client, { ...taskDraft, status: 'doing', doneOn: '2026-12-12' })
    expect(calls.map(({ body: sent }) => [(sent as Row).status, (sent as Row).done_on])).toEqual([
      ['done', '2026-12-12'],
      ['doing', null],
    ])
  })

  it('AC-13204.3: addTaskNote는 메모 한 줄만 넣는다(빈 메모는 보내지 않음)', async () => {
    const { client, calls } = gives(logRow)
    expect(await addTaskNote(client, { clinicId: H1, taskId: T1, note: ' 전화함 ' })).toEqual(log)
    expect(calls[0]).toMatchObject({ table: 'consulting_logs', op: 'insert', body: { hospital_id: H1, task_id: T1, kind: 'note', note: '전화함' } })
    expect((await caught(addTaskNote(client, { clinicId: H1, taskId: T1, note: ' ' }))).code).toBe('E-CONSULT-SAVE')
    expect(calls).toHaveLength(1)
  })

  it('AC-13204.3: 절감은 과제 · 달로 덮어쓰고, 시뮬레이션은 넣거나 고치고, 보고서는 넣기만 한다', async () => {
    const saved = gives(savingRow)
    expect(await saveSaving(saved.client, saving)).toEqual(saving)
    expect(saved.calls[0]).toMatchObject({ table: 'consulting_savings', op: 'upsert', onConflict: 'task_id,month', body: savingRow })

    const draft = { clinicId: H1, name: '토요일 열기', body: { days: 1 }, result: { won: 2 } }
    const added = gives(scenarioRow)
    expect(await saveScenario(added.client, draft)).toEqual(scenario)
    expect(added.calls[0]).toMatchObject({ table: 'consulting_scenarios', op: 'insert', body: { hospital_id: H1, name: '토요일 열기', body: { days: 1 }, result: { won: 2 } } })
    const edited = gives(scenarioRow)
    await saveScenario(edited.client, { ...draft, id: S1 })
    expect(edited.calls[0]).toMatchObject({ op: 'update', filters: [['id', S1], ['hospital_id', H1]], body: { name: '토요일 열기', body: { days: 1 }, result: { won: 2 } } })
    expect(edited.calls[0]!.body).not.toHaveProperty('hospital_id')

    const report = gives({ ...reportHeadRow, body })
    expect(await saveReport(report.client, { clinicId: H1, month: '2026-11', audience: 'owner', title: '11월 보고서', ai: false, body })).toEqual({ ...reportHead, body })
    expect(report.calls[0]).toMatchObject({ table: 'consulting_reports', op: 'insert' })
    expect(report.calls[0]!.body).toEqual({ hospital_id: H1, month: '2026-11', audience: 'owner', title: '11월 보고서', ai: false, body })
  })

  it('AC-13204.3: readReport는 하나만 몸까지 읽고, 없거나 모양이 틀리면 E-CONSULT-READ다', async () => {
    const { client, calls } = gives({ ...reportHeadRow, body })
    expect(await readReport(client, R1)).toEqual({ ...reportHead, body })
    expect(calls[0]).toMatchObject({ table: 'consulting_reports', op: 'select', filters: [['id', R1]], one: true })
    expect((await caught(readReport(gives(null).client, R1))).code).toBe('E-CONSULT-READ')
    expect((await caught(readReport(gives({ ...reportHeadRow, body: { ...body, sections: [{ id: 's' }] } }).client, R1))).code).toBe('E-CONSULT-READ')
    expect((await caught(readReport(fake(() => fails()).client, R1))).code).toBe('E-CONSULT-READ')
  })

  it('AC-13204.3: 저장이 실패하면 모두 E-CONSULT-SAVE이고 원래 오류는 cause에만 있다', async () => {
    const { client } = fake(() => fails())
    const works = [
      () => saveInfo(client, info),
      () => saveCost(client, cost),
      () => saveVisit(client, visitDraft),
      () => saveVisit(client, { ...visitDraft, id: V1 }),
      () => saveTask(client, taskDraft),
      () => addTaskNote(client, { clinicId: H1, taskId: T1, note: '전화함' }),
      () => saveSaving(client, saving),
      () => saveScenario(client, { clinicId: H1, name: '이름', body: {}, result: {} }),
      () => saveReport(client, { clinicId: H1, month: '2026-11', audience: 'owner', title: '제목', ai: false, body }),
    ]
    for (const work of works) {
      const error = await caught(work())
      expect(error).toMatchObject({ code: 'E-CONSULT-SAVE', cause: { message: RAW } })
      expect(`${error.message} ${String(error)}`).not.toContain('secret')
    }
    expect((await caught(saveInfo(fake(() => Promise.reject(new TypeError(RAW))).client, info))).code).toBe('E-CONSULT-SAVE')
    expect((await caught(saveInfo(gives(null).client, info))).code).toBe('E-CONSULT-SAVE')
  })

  it('AC-13204.3: 숫자가 아닌 금액이나 빈 제목은 모르는 값으로 바꾸지 않고 보내지 않는다', async () => {
    const { client, calls } = gives(costRow)
    expect((await caught(saveCost(client, { ...cost, rent: Number.NaN }))).code).toBe('E-CONSULT-SAVE')
    expect((await caught(saveSaving(client, { ...saving, amount: 1.5 }))).code).toBe('E-CONSULT-SAVE')
    expect((await caught(saveTask(client, { ...taskDraft, target: Number.POSITIVE_INFINITY }))).code).toBe('E-CONSULT-SAVE')
    expect((await caught(saveTask(client, { ...taskDraft, title: '  ' }))).code).toBe('E-CONSULT-SAVE')
    expect(calls).toEqual([])
  })
})

describe('AC-13204.3 지우기', () => {
  it('AC-13204.3: 열쇠가 맞는 줄만 지운다', async () => {
    const { client, calls } = gives([{ id: 1 }])
    await deleteCost(client, H1, '2026-11')
    await deleteVisit(client, V1)
    await deleteTask(client, T1)
    await deleteSaving(client, T1, '2026-11')
    await deleteScenario(client, S1)
    await deleteReport(client, R1)
    expect(calls.map(({ table, op, filters }) => [table, op, filters])).toEqual([
      ['consulting_costs', 'delete', [['hospital_id', H1], ['month', '2026-11']]],
      ['consulting_visits', 'delete', [['id', V1]]],
      ['consulting_tasks', 'delete', [['id', T1]]],
      ['consulting_savings', 'delete', [['task_id', T1], ['month', '2026-11']]],
      ['consulting_scenarios', 'delete', [['id', S1]]],
      ['consulting_reports', 'delete', [['id', R1]]],
    ])
  })

  it('AC-13204.3: 실패하거나 지운 줄이 없으면(권한 · 이미 지워짐) E-CONSULT-DELETE다', async () => {
    expect(await caught(deleteTask(fake(() => fails('42501')).client, T1))).toMatchObject({ code: 'E-CONSULT-DELETE', cause: { message: RAW } })
    expect((await caught(deleteVisit(gives([]).client, V1))).code).toBe('E-CONSULT-DELETE')
    expect((await caught(deleteReport(gives(null).client, R1))).code).toBe('E-CONSULT-DELETE')
  })
})

describe('AC-13204.4 자유 글 칸의 개인정보 모양', () => {
  const PHONE = '환자 010-0000-1234'
  const cases: [string, string, (client: Pick<SupabaseClient, 'from'>) => Promise<unknown>][] = [
    ['의원 정보 담당자', 'manager', (client) => saveInfo(client, { ...info, manager: PHONE })],
    ['의원 정보 상권', 'district', (client) => saveInfo(client, { ...info, district: 'a@b.co' })],
    ['의원 정보 메모', 'memo', (client) => saveInfo(client, { ...info, memo: '900101-1234567' })],
    ['비용 메모', 'note', (client) => saveCost(client, { ...cost, note: PHONE })],
    ['방문 제목', 'title', (client) => saveVisit(client, { ...visitDraft, title: PHONE })],
    ['방문 만난 사람', 'attendee', (client) => saveVisit(client, { ...visitDraft, attendee: PHONE })],
    ['방문 내용', 'summary', (client) => saveVisit(client, { ...visitDraft, summary: PHONE })],
    ['방문 요청', 'requests', (client) => saveVisit(client, { ...visitDraft, id: V1, requests: PHONE })],
    ['개선 제안', 'tips', (client) => saveVisit(client, { ...visitDraft, state: { ...state, tips: [PHONE] } })],
    ['다룬 문제', 'issues', (client) => saveVisit(client, { ...visitDraft, state: { ...state, issues: [PHONE] } })],
    ['질문의 답', 'answers', (client) => saveVisit(client, { ...visitDraft, state: { ...state, answers: [{ ask: '왜요?', answer: PHONE }] } })],
    ['과제 제목', 'title', (client) => saveTask(client, { ...taskDraft, title: PHONE })],
    ['과제 내용', 'detail', (client) => saveTask(client, { ...taskDraft, detail: PHONE })],
    ['과제 담당', 'owner', (client) => saveTask(client, { ...taskDraft, owner: PHONE })],
    ['과제 판단 글', 'verdictNote', (client) => saveTask(client, { ...taskDraft, id: T1, verdictNote: PHONE })],
    ['과제 메모', 'note', (client) => addTaskNote(client, { clinicId: H1, taskId: T1, note: PHONE })],
    ['절감 메모', 'note', (client) => saveSaving(client, { ...saving, note: PHONE })],
    ['시뮬레이션 이름', 'name', (client) => saveScenario(client, { clinicId: H1, name: PHONE, body: {}, result: {} })],
    ['보고서 제목', 'title', (client) => saveReport(client, { clinicId: H1, month: '2026-11', audience: 'owner', title: PHONE, ai: false, body })],
    [
      '보고서 글',
      'body',
      (client) =>
        saveReport(client, { clinicId: H1, month: '2026-11', audience: 'owner', title: '제목', ai: false, body: { ...body, sections: [{ ...body.sections[0]!, items: [{ id: 'i1', text: '글', sub: PHONE, refs: [] }] }] } }),
    ],
  ]

  it.each(cases)('AC-13204.4: %s에 들어 있으면 보내지 않고 어느 칸(%s)인지 알린다', async (_name, field, work) => {
    const { client, calls } = gives(null)
    const error = await caught(work(client))
    expect(error).toBeInstanceOf(ConsultPrivacyError)
    expect(error).toMatchObject({ code: 'E-CONSULT-PRIVACY', field })
    expect(`${error.message} ${String(error)}`).not.toMatch(/010|@|900101/)
    expect(calls).toEqual([])
  })
})
