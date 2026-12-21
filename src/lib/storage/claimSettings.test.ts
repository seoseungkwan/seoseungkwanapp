import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavedRuleSettings } from '@/types/precheck'
import { addDays, todayInKorea } from '@/lib/analytics/dates'
import { neutralPhrases, ourClinicPhrases, validatePhrases } from '@/lib/precheck/memo'
import { resting, type AutoRule, type StyleChange } from '@/lib/precheck/memo/learn'
import type { LearnRule, LearnWait, Phrases } from '@/lib/precheck/memo/types'
import {
  SettingsError,
  addLearnKinds,
  adminSavePhrases,
  applyStyleChange,
  dropLearnWaits,
  noteLearnDone,
  revertLearned,
  saveDrugChoice,
  saveLearnEdit,
  saveLearned,
  tickLearned,
  undoLearnEdit,
  waitKey,
  type LearnUndo,
  changedRuleIds,
  diffRuleSettings,
  withRulesFrom,
  readHospitalSettings,
  readRuleRows,
  readInputMode,
  readRuleSettings,
  saveInputMode,
  startHospitalSettings,
  toRuleChoices,
  toRuleSettings,
  writeHospitalSettings,
  writeRuleSettings,
} from './claimSettings'
import { noteHandSave } from './memoAuto'

// 사람이 정한 칸 적기(specs/memo-auto AC-10708.6)는 memoAuto.ts noteHandSave 하나가 한다 — 여기서는 흉내 내어 부른 차례 · 인자만 본다
// (지금 시험의 가짜 클라이언트 호출 목록은 그대로다. 적기 자체는 memoAuto.test.ts가 본다)
vi.mock('./memoAuto', () => ({ noteHandSave: vi.fn(() => Promise.resolve()) }))

// 설정 읽기·쓰기 (precheck REQ-012 AC-012.5, 시험은 실제 Supabase에 붙지 않는다). 권한·RLS는 supabase/precheck.rls.test.ts가 진짜 Postgres로 본다.
// 가짜 클라이언트는 받은 호출을 적어 두고 정해 둔 답을 준다. 'throw' = 네트워크 실패처럼 약속이 거절된다

type Answer = { data?: unknown; error?: unknown } | 'throw'
type Call = { table: string; op: string; args: unknown[] }

const SECRET_MESSAGE = 'relation "public.claim_rule_settings" does not exist'

function fakeSb(answers: { select?: Answer; upsert?: Answer; delete?: Answer } = {}) {
  const calls: Call[] = []
  const reply = (answer: Answer | undefined, fallback: unknown) => {
    if (answer === 'throw') return Promise.reject(new Error(SECRET_MESSAGE))
    return Promise.resolve({ data: answer?.data ?? fallback, error: answer?.error ?? null })
  }
  const sb = {
    from: (table: string) => ({
      select: (...args: unknown[]) => {
        calls.push({ table, op: 'select', args })
        const answer = () => reply(answers.select, [])
        return {
          // 줄들로 받을 때(await)와 한 줄로 받을 때(maybeSingle)
          then: (ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) => answer().then(ok, no),
          maybeSingle: () => reply(answers.select, null),
        }
      },
      upsert: (...args: unknown[]) => {
        calls.push({ table, op: 'upsert', args })
        return reply(answers.upsert, null)
      },
      delete: () => ({
        in: (...args: unknown[]) => {
          calls.push({ table, op: 'delete', args })
          return reply(answers.delete, null)
        },
      }),
    }),
  }
  return { sb: sb as unknown as SupabaseClient, calls }
}

const settings = (over: Partial<SavedRuleSettings> = {}): SavedRuleSettings => ({ schema: 1, off: [], on: [], grade: [], ...over })

async function failure(work: Promise<unknown>) {
  try {
    await work
  } catch (error) {
    return error
  }
  throw new Error('던지지 않았다')
}

function expectSettingsFailed(error: unknown) {
  expect(error).toBeInstanceOf(SettingsError)
  expect((error as SettingsError).code).toBe('E-SETTINGS-FAILED')
  // 원래 오류 글을 밖으로 내지 않는다
  expect((error as SettingsError).message).toBe('E-SETTINGS-FAILED')
  expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('does not exist')
}

describe('AC-012.5 규칙 설정 읽기: 줄 → 원본 저장 모양', () => {
  it('AC-012.5: 줄들을 {schema: 1, off, on, grade}로 바꾼다. enabled false = off, true = on, grade가 있으면 [ID, 등급]. 원본 snapshot처럼 정렬한다', async () => {
    const { sb, calls } = fakeSb({
      select: {
        data: [
          { rule_id: 'PT-02', enabled: true, grade: '참고', updated_at: '2026-10-30T00:00:00Z' },
          { rule_id: 'LA-01', enabled: false, grade: null, updated_at: '2026-10-30T00:00:00Z' },
          { rule_id: 'DX-03', enabled: false, grade: '알림', updated_at: '2026-10-30T00:00:00Z' },
          { rule_id: 'MM-01', enabled: true, grade: null, updated_at: '2026-10-30T00:00:00Z' },
        ],
      },
    })
    expect(await readRuleSettings(sb)).toEqual({
      schema: 1,
      off: ['DX-03', 'LA-01'],
      on: ['MM-01', 'PT-02'],
      grade: [
        ['DX-03', '알림'],
        ['PT-02', '참고'],
      ],
    })
    expect(calls.map(({ table, op }) => ({ table, op }))).toEqual([{ table: 'claim_rule_settings', op: 'select' }])
  })

  it('AC-012.5: 줄이 없으면 빈 설정이다(모두 규칙표 기본값)', async () => {
    expect(await readRuleSettings(fakeSb({ select: { data: [] } }).sb)).toEqual(settings())
  })

  it('AC-012.5·AC-012.6: readRuleRows는 줄을 그대로(바꾼 날 포함) 준다', async () => {
    const row = { rule_id: 'LA-01', enabled: false, grade: null, updated_at: '2026-10-30T00:00:00Z' }
    expect(await readRuleRows(fakeSb({ select: { data: [row] } }).sb)).toEqual([row])
  })

  it.each([
    ['DB가 오류로 답함', { error: { message: SECRET_MESSAGE } }],
    ['네트워크 실패', 'throw'],
  ] as const)('AC-012.5: 읽기 실패(%s)는 E-SETTINGS-FAILED 하나로 던지고 원래 오류 글을 싣지 않는다', async (_name, answer) => {
    expectSettingsFailed(await failure(readRuleSettings(fakeSb({ select: answer }).sb)))
  })
})

describe('AC-012.5 줄 ↔ 원본 모양 바꾸기', () => {
  it('AC-012.5: toRuleChoices·toRuleSettings는 서로 되돌린다', () => {
    const value = settings({ off: ['LA-01'], on: ['PT-02'], grade: [['PT-02', '참고']] })
    expect(toRuleSettings(toRuleChoices(value))).toEqual(value)
    expect(toRuleChoices(value)).toEqual(
      expect.arrayContaining([
        { rule_id: 'LA-01', enabled: false, grade: null },
        { rule_id: 'PT-02', enabled: true, grade: '참고' },
      ]),
    )
  })

  it('AC-012.5: off와 on에 함께 있으면 원본처럼 off가 이긴다', () => {
    expect(toRuleChoices(settings({ off: ['LA-01'], on: ['LA-01'] }))).toEqual([{ rule_id: 'LA-01', enabled: false, grade: null }])
  })

  it('AC-012.5: 바뀐 줄·지울 줄을 가른다', () => {
    const before = settings({ off: ['LA-01', 'LA-02'], on: ['PT-02'], grade: [['PT-02', '참고']] })
    const after = settings({ off: ['LA-02', 'PT-02'], on: ['MM-01'], grade: [['PT-02', '참고']] })
    expect(diffRuleSettings(before, after)).toEqual({
      upserts: expect.arrayContaining([
        { rule_id: 'PT-02', enabled: false, grade: '참고' },
        { rule_id: 'MM-01', enabled: true, grade: null },
      ]),
      deletes: ['LA-01'],
    })
    expect(diffRuleSettings(before, after).upserts).toHaveLength(2)
  })

  it('AC-012.6: changedRuleIds는 값이 다른 규칙 ID를 준다(새 줄·고친 줄·사라진 줄)', () => {
    const before = settings({ off: ['LA-01', 'LA-02'], on: ['PT-02'] })
    const after = settings({ off: ['LA-02', 'PT-02'], on: ['MM-01'] })
    expect([...changedRuleIds(before, after)].sort()).toEqual(['LA-01', 'MM-01', 'PT-02'])
    expect(changedRuleIds(before, before).size).toBe(0)
  })

  it('AC-012.6: withRulesFrom은 고른 규칙만 from 값으로 바꾼다. from에 줄이 없으면 그 줄을 빼고, 나머지는 base 그대로다', () => {
    const base = settings({ off: ['LA-01', 'LA-02'], on: ['PT-02'], grade: [['PT-02', '참고']] })
    const from = settings({ off: ['MM-01'], on: ['LA-02'], grade: [['LA-02', '알림']] })
    expect(withRulesFrom(base, from, new Set(['LA-01', 'LA-02', 'MM-01']))).toEqual(
      settings({ off: ['MM-01'], on: ['LA-02', 'PT-02'], grade: [['LA-02', '알림'], ['PT-02', '참고']] }),
    )
    expect(withRulesFrom(base, from, new Set())).toEqual(base)
  })
})

describe('AC-012.5 규칙 설정 쓰기: 바뀐 줄만', () => {
  it('AC-012.5: 바뀐 줄만 upsert한다. 안 바뀐 줄은 보내지 않고 hospital_id·updated_at을 보내지 않는다', async () => {
    const { sb, calls } = fakeSb()
    const before = settings({ off: ['LA-01'], on: ['PT-02'], grade: [['PT-02', '참고']] })
    const after = settings({ off: ['LA-01', 'MM-01'], on: ['PT-02'], grade: [['PT-02', '알림']] })
    await writeRuleSettings(sb, before, after)
    expect(calls).toHaveLength(1)
    const [call] = calls
    expect(call.table).toBe('claim_rule_settings')
    expect(call.op).toBe('upsert')
    const [rows, options] = call.args as [Record<string, unknown>[], unknown]
    expect(rows).toHaveLength(2)
    expect(rows).toEqual(
      expect.arrayContaining([
        { rule_id: 'MM-01', enabled: false, grade: null },
        { rule_id: 'PT-02', enabled: true, grade: '알림' },
      ]),
    )
    for (const row of rows) expect(Object.keys(row).sort()).toEqual(['enabled', 'grade', 'rule_id'])
    expect(options).toEqual({ onConflict: 'hospital_id,rule_id' })
  })

  it('AC-012.5·AC-012.6: 설정에서 사라진 규칙([기본값으로])은 그 규칙 줄만 지운다', async () => {
    const { sb, calls } = fakeSb()
    await writeRuleSettings(sb, settings({ off: ['LA-01', 'LA-02'] }), settings({ off: ['LA-02'] }))
    expect(calls).toEqual([{ table: 'claim_rule_settings', op: 'delete', args: ['rule_id', ['LA-01']] }])
  })

  it('AC-012.5: 바뀐 것이 없으면 아무것도 보내지 않는다(순서만 달라도)', async () => {
    const { sb, calls } = fakeSb()
    await writeRuleSettings(sb, settings({ off: ['A', 'B'] }), settings({ off: ['B', 'A'] }))
    expect(calls).toEqual([])
  })

  it('AC-012.5: 고친 줄과 지운 줄이 함께 있으면 둘 다 보낸다', async () => {
    const { sb, calls } = fakeSb()
    await writeRuleSettings(sb, settings({ off: ['LA-01'] }), settings({ off: ['LA-02'] }))
    expect(calls.map((c) => c.op)).toEqual(['upsert', 'delete'])
  })

  it.each([
    ['upsert가 오류로 답함', { upsert: { error: { message: SECRET_MESSAGE } } }],
    ['upsert 네트워크 실패', { upsert: 'throw' }],
    ['delete가 오류로 답함', { delete: { error: { message: SECRET_MESSAGE } } }],
    ['delete 네트워크 실패', { delete: 'throw' }],
  ] as const)('AC-012.5: 쓰기 실패(%s)는 E-SETTINGS-FAILED이고 받은 값을 고치지 않는다', async (_name, answers) => {
    const before = settings({ off: ['LA-01'] })
    const after = settings({ off: ['LA-02'] })
    const copy = structuredClone({ before, after })
    expectSettingsFailed(await failure(writeRuleSettings(fakeSb(answers).sb, before, after)))
    expect({ before, after }).toEqual(copy)
  })

  it('AC-012.5: upsert가 실패하면 delete를 부르지 않는다', async () => {
    const { sb, calls } = fakeSb({ upsert: 'throw' })
    await failure(writeRuleSettings(sb, settings({ off: ['LA-01'] }), settings({ off: ['LA-02'] })))
    expect(calls.map((c) => c.op)).toEqual(['upsert'])
  })

  it('AC-012.5: 등급만 있고 켜기·끄기가 없는 규칙은 줄의 enabled를 정할 수 없어 보내지 않고 E-SETTINGS-FAILED', async () => {
    const { sb, calls } = fakeSb()
    expectSettingsFailed(await failure(writeRuleSettings(sb, settings(), settings({ grade: [['LA-01', '알림']] }))))
    expect(calls).toEqual([])
  })
})

describe('AC-012.5 병원 문구·상병 연결표', () => {
  const PHRASES = { TPL: { main: '{부위} 통증' }, CODEMAP: {}, CODEMAP_DEL: [] }

  it('AC-012.5: 한 줄을 {phrases, dxLinks}로 읽고, 줄이 없으면 null', async () => {
    // 상병 연결표 순서는 받은 그대로다(가나다로 맞추지 않는다, AC-012.7)
    const dxLinks = [
      ['MM410', 'M751', '회전근개', 0, 's'],
      ['HA280', 'M170', '무릎관절증', 1, 't'],
    ]
    const found = fakeSb({ select: { data: { phrases: PHRASES, dx_links: dxLinks } } })
    expect(await readHospitalSettings(found.sb)).toEqual({ phrases: PHRASES, dxLinks })
    expect(found.calls.map(({ table, op }) => ({ table, op }))).toEqual([{ table: 'claim_hospital_settings', op: 'select' }])
    expect(await readHospitalSettings(fakeSb({ select: { data: null } }).sb)).toBeNull()
  })

  it('AC-012.5: 쓰기는 phrases·dx_links만 보낸다(hospital_id는 DB 기본값)', async () => {
    const { sb, calls } = fakeSb()
    await writeHospitalSettings(sb, { phrases: PHRASES, dxLinks: [['MM410', 'M751', '회전근개', 0, 's']] })
    expect(calls).toEqual([
      {
        table: 'claim_hospital_settings',
        op: 'upsert',
        args: [{ phrases: PHRASES, dx_links: [['MM410', 'M751', '회전근개', 0, 's']] }, { onConflict: 'hospital_id' }],
      },
    ])
  })

  it.each([
    ['DB가 오류로 답함', { error: { message: SECRET_MESSAGE } }],
    ['네트워크 실패', 'throw'],
  ] as const)('AC-012.5: 읽기·쓰기 실패(%s)는 E-SETTINGS-FAILED', async (_name, answer) => {
    expectSettingsFailed(await failure(readHospitalSettings(fakeSb({ select: answer }).sb)))
    expectSettingsFailed(await failure(writeHospitalSettings(fakeSb({ upsert: answer }).sb, { phrases: PHRASES, dxLinks: [] })))
  })
})

// ── 병원 문구 시작·입력 방식 (spec clinic-profile design.md 9절·12절, TASK-2) ──────────────
// 부름마다 차례로 정해 둔 답을 주는 가짜 클라이언트. 'throw' = 네트워크 실패처럼 약속이 거절된다
type Step = { data?: unknown; error?: { code?: string; message?: string } | null } | 'throw'
type Sent = { table: string; op: string; columns?: string; body?: unknown; filters: [string, unknown][] }

function scriptedSb(steps: Step[]) {
  const sent: Sent[] = []
  const next = () => {
    const step = steps.shift() ?? { data: null }
    if (step === 'throw') return Promise.reject(new Error(SECRET_MESSAGE))
    return Promise.resolve({ data: step.data ?? null, error: step.error ?? null })
  }
  const sb = {
    from: (table: string) => {
      const call: Sent = { table, op: '', filters: [] }
      const builder = {
        select(columns: string) {
          call.op = 'select'
          call.columns = columns
          sent.push(call)
          return builder
        },
        insert(body: unknown) {
          call.op = 'insert'
          call.body = body
          sent.push(call)
          return builder
        },
        update(body: unknown) {
          call.op = 'update'
          call.body = body
          sent.push(call)
          return builder
        },
        eq(column: string, value: unknown) {
          call.filters.push([column, value])
          return builder
        },
        maybeSingle: () => next(),
        then: (ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) => next().then(ok, no),
      }
      return builder
    },
  }
  return { sb: sb as unknown as SupabaseClient, sent }
}

const HOSPITAL_ID = '11111111-2222-4333-8444-555555555555'
const NEUTRAL = { TPL: { main: '{부위} 중립' }, CODEMAP: {}, CODEMAP_DEL: [] }

describe('AC-6607.2 [기본 문구로 바로 시작] startHospitalSettings', () => {
  it('AC-6607.2: 줄이 없으면 문구만 넣는다(상병 연결표는 DB 기본값, hospital_id는 보내지 않는다)', async () => {
    const { sb, sent } = scriptedSb([{ data: null }, { data: null }])
    expect(await startHospitalSettings(sb, NEUTRAL)).toBe('ok')
    expect(sent).toEqual([
      { table: 'claim_hospital_settings', op: 'select', columns: 'hospital_id', filters: [] },
      { table: 'claim_hospital_settings', op: 'insert', body: { phrases: NEUTRAL }, filters: [] },
    ])
  })

  it('AC-6607.2: 줄이 있으면 문구만 바꾼다(상병 연결표 그대로)', async () => {
    const { sb, sent } = scriptedSb([{ data: { hospital_id: HOSPITAL_ID } }, { data: null }])
    expect(await startHospitalSettings(sb, NEUTRAL)).toBe('ok')
    expect(sent[1]).toEqual({ table: 'claim_hospital_settings', op: 'update', body: { phrases: NEUTRAL }, filters: [['hospital_id', HOSPITAL_ID]] })
    expect(sent).toHaveLength(2)
  })

  it('AC-6607.2: 다른 창이 먼저 줄을 만들었으면(23505) 덮어쓰지 않고 다시 읽어 그 줄을 쓴다', async () => {
    const { sb, sent } = scriptedSb([{ data: null }, { error: { code: '23505', message: SECRET_MESSAGE } }, { data: { hospital_id: HOSPITAL_ID } }])
    expect(await startHospitalSettings(sb, NEUTRAL)).toBe('ok')
    expect(sent.map((s) => s.op)).toEqual(['select', 'insert', 'select'])
  })

  it.each([
    ['처음 읽기 오류', [{ error: { message: SECRET_MESSAGE } }]],
    ['처음 읽기 네트워크 실패', ['throw']],
    ['넣기 오류(23505 아님)', [{ data: null }, { error: { code: '42501', message: SECRET_MESSAGE } }]],
    ['넣기 네트워크 실패', [{ data: null }, 'throw']],
    ['23505 뒤 다시 읽기 실패', [{ data: null }, { error: { code: '23505' } }, { error: { message: SECRET_MESSAGE } }]],
    ['23505 뒤에도 줄 없음', [{ data: null }, { error: { code: '23505' } }, { data: null }]],
    ['바꾸기 오류', [{ data: { hospital_id: HOSPITAL_ID } }, { error: { message: SECRET_MESSAGE } }]],
    ['읽은 줄 모양이 틀림', [{ data: { hospital_id: 7 } }]],
  ] as [string, Step[]][])('AC-6607.2: %s면 failed이고 던지지 않는다', async (_name, steps) => {
    expect(await startHospitalSettings(scriptedSb(steps).sb, NEUTRAL)).toBe('failed')
  })
})

describe('AC-6610.1 입력 방식 읽기 readInputMode', () => {
  it.each([
    ['code', 'code'],
    ['date', 'date'],
    [null, null],
    ['week', null],
  ] as const)('AC-6610.1: 저장된 값 %s → 방식 %s(모르는 값은 null = 날짜별)', async (saved, mode) => {
    const { sb, sent } = scriptedSb([{ data: { hospital_id: HOSPITAL_ID, input_mode: saved } }])
    expect(await readInputMode(sb)).toEqual({ hospitalId: HOSPITAL_ID, mode })
    expect(sent).toEqual([{ table: 'claim_hospital_settings', op: 'select', columns: 'hospital_id, input_mode', filters: [] }])
  })

  it.each([
    ['줄 없음', { data: null }],
    ['오류', { error: { message: SECRET_MESSAGE } }],
    ['네트워크 실패', 'throw'],
    ['병원 id 모양이 틀림', { data: { hospital_id: '', input_mode: 'code' } }],
  ] as [string, Step][])('AC-6610.1: %s면 null(지금처럼 날짜별)이고 던지지 않는다', async (_name, step) => {
    expect(await readInputMode(scriptedSb([step]).sb)).toBeNull()
  })
})

describe('AC-6610.2 입력 방식 저장 saveInputMode', () => {
  it('AC-6610.2: input_mode 한 칸만 내 병원 줄에 고친다(병원 문구는 보내지 않는다)', async () => {
    const { sb, sent } = scriptedSb([{ data: null }])
    await saveInputMode(sb, HOSPITAL_ID, 'code')
    expect(sent).toEqual([{ table: 'claim_hospital_settings', op: 'update', body: { input_mode: 'code' }, filters: [['hospital_id', HOSPITAL_ID]] }])
  })

  it.each([
    ['오류', { error: { message: SECRET_MESSAGE } }],
    ['네트워크 실패', 'throw'],
  ] as [string, Step][])('AC-6610.2: 저장이 실패(%s)해도 던지지 않는다(따로 알리지 않는다)', async (_name, step) => {
    await expect(saveInputMode(scriptedSb([step]).sb, HOSPITAL_ID, 'date')).resolves.toBeUndefined()
  })

  it('AC-6610.2: 병원 id가 비었거나 방식이 둘 밖이면 보내지 않는다', async () => {
    const { sb, sent } = scriptedSb([])
    await saveInputMode(sb, '', 'code')
    await saveInputMode(sb, HOSPITAL_ID, 'week' as never)
    expect(sent).toEqual([])
  })
})

// ── 청구 메모 학습 저장(specs/claim-learn design.md 2절·5-1절·6절·7절, TASK-5). 서버 값을 다시 읽어 학습 칸만 바꿔 쓴다 ──────────
// 학습 문장·코드는 지어낸 값이다. 서버로 가는 몸통은 phrases 한 칸이고, 학습 칸은 design.md '학습 모양'뿐이다

const LEARN_KEYS = ['after', 'from', 'id', 'kind', 'left', 'made', 'name', 'on', 'to', 'when']
const WHEN = { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }
const learnRule = (patch: Partial<LearnRule> = {}): LearnRule => ({
  id: 'l0000000a',
  name: 'LA358 · 허리',
  kind: 'replace',
  from: 'MBB {레벨} {좌우}',
  to: 'MBB {레벨} {좌우} 시행함',
  after: '',
  when: { ...WHEN },
  on: true,
  left: 3,
  made: '2026-11-01',
  ...patch,
})
const draft = (patch: Partial<LearnRule> = {}): Omit<LearnRule, 'id' | 'made'> => {
  const rest: Partial<LearnRule> = { ...learnRule(patch) }
  delete rest.id
  delete rest.made
  return rest as Omit<LearnRule, 'id' | 'made'>
}
const serverPhrases = (learned: LearnRule[] = [], learnKinds?: string[]): Phrases => ({ ...ourClinicPhrases(), learned, ...(learnKinds ? { learnKinds } : {}) })
const rowOf = (phrases: unknown) => ({ data: { hospital_id: HOSPITAL_ID, phrases } })
/** update 몸통의 phrases(없으면 insert 몸통) */
const written = (sent: Sent[]) => {
  const call = sent.find((s) => s.op === 'update' || s.op === 'insert')
  return (call?.body as { phrases: Phrases } | undefined)?.phrases
}
const PHONE = ['010', '1234', '5678'].join('-')

describe('AC-9301.5 saveLearned: 서버 값을 다시 읽어 학습 칸만 바꿔 쓴다', () => {
  it('AC-9301.5: 내 줄의 phrases를 다시 읽고, 학습을 더해 phrases 한 칸만 내 줄에 고친다(다른 칸·다른 학습은 그대로)', async () => {
    const old = learnRule({ id: 'l000000aa', kind: 'remove', from: 'SNB', to: '' })
    const server = serverPhrases([old])
    const { sb, sent } = scriptedSb([rowOf(server), { data: null }])
    const result = await saveLearned(sb, { add: [draft()] })
    expect(sent.map(({ op, columns, filters }) => ({ op, columns, filters }))).toEqual([
      { op: 'select', columns: 'hospital_id, phrases', filters: [] },
      { op: 'update', columns: undefined, filters: [['hospital_id', HOSPITAL_ID]] },
    ])
    expect(Object.keys(sent[1].body as object)).toEqual(['phrases'])
    const next = written(sent)!
    const rest: Partial<Phrases> = { ...next }
    delete rest.learned
    const restBefore: Partial<Phrases> = { ...server }
    delete restBefore.learned
    expect(rest).toEqual(restBefore)
    const learned = next.learned!
    expect(learned).toHaveLength(2)
    expect(learned[0]).toEqual(old)
    expect(learned[1]).toEqual({ ...draft(), id: expect.stringMatching(/^l[0-9a-f]{8}$/), made: todayInKorea() })
    expect(Object.keys(learned[1]).sort()).toEqual(LEARN_KEYS)
    expect(result).toEqual({ ok: true, phrases: next, added: [learned[1].id], before: [] })
  })

  it('AC-9301.5: 화면이 붙인 번호·만든 날은 그대로 쓰고, 이미 있는 번호면 새 번호를 붙인다', async () => {
    const old = learnRule({ id: 'l000000aa', from: 'SNB' })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([old])), { data: null }])
    const result = await saveLearned(sb, { add: [{ ...draft({ from: 'MBB {레벨}' }), id: 'l12345678', made: '2026-11-20' }, { ...draft({ from: 'IA' }), id: 'l000000aa' }] })
    const learned = written(sent)!.learned!
    expect(learned[1]).toMatchObject({ id: 'l12345678', made: '2026-11-20' })
    expect(learned[2].id).not.toBe('l000000aa')
    expect(new Set(learned.map((r) => r.id)).size).toBe(3)
    expect(result.ok && result.added).toEqual(['l12345678', learned[2].id])
  })

  it('AC-9301.1: 바꾸기는 그 학습만 고치고 남은 확인을 3으로 돌리며(주면 그 값), 바꾸기 전 학습을 돌려준다. 지우기는 그 번호를 뺀다', async () => {
    const a = learnRule({ id: 'l000000aa', left: 1 })
    const b = learnRule({ id: 'l000000bb', from: 'SNB', left: 0 })
    const c = learnRule({ id: 'l000000cc', from: 'IA' })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a, b, c])), { data: null }])
    const result = await saveLearned(sb, { update: [{ id: a.id, to: 'MBB {레벨} {좌우} 시행' }, { id: b.id, on: false, left: 0 }, { id: 'l99999999', to: '없는 학습' }], remove: [c.id] })
    expect(written(sent)!.learned).toEqual([{ ...a, to: 'MBB {레벨} {좌우} 시행', left: 3 }, { ...b, on: false, left: 0 }])
    expect(result).toMatchObject({ ok: true, added: [], before: [a, b] })
  })

  it('AC-9301.1: 이미 있는 학습과 할 일·줄 틀·앞 줄 틀·조건이 같은 더하기는 새로 더하지 않고 그 학습의 문장을 바꾼다(남은 확인 3)', async () => {
    const a = learnRule({ id: 'l000000aa', left: 0 })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a])), { data: null }])
    const result = await saveLearned(sb, { add: [draft({ to: 'MBB {레벨} {좌우} 시행함 (C-arm)' })] })
    // 다시 가르친 학습은 마지막 쓴 날이 오늘이다(claim-memo-tune AC-9403.7: 쉬던 학습도 깨어난다)
    expect(written(sent)!.learned).toEqual([{ ...a, to: 'MBB {레벨} {좌우} 시행함 (C-arm)', left: 3, used: todayInKorea() }])
    expect(result).toMatchObject({ ok: true, added: [], before: [a] })
  })

  it('AC-9310.3: 병원 문구 줄이 없으면 기본 문구(neutralPhrases) + 그 학습으로 처음 만든다', async () => {
    const { sb, sent } = scriptedSb([{ data: null }, { data: null }, { data: null }])
    const result = await saveLearned(sb, { add: [draft()] })
    expect(sent.map((s) => s.op)).toEqual(['select', 'select', 'insert'])
    const made = written(sent)!
    const rest: Partial<Phrases> = { ...made }
    delete rest.learned
    expect(rest).toEqual(neutralPhrases())
    expect(made.learned).toEqual([expect.objectContaining({ ...draft(), made: todayInKorea() })])
    expect(validatePhrases(made).ok).toBe(true)
    expect(result.ok).toBe(true)
  })

  it.each([
    ['다시 읽기 오류', [{ error: { message: SECRET_MESSAGE } }]],
    ['다시 읽기 네트워크 실패', ['throw']],
    ['쓰기 오류', [rowOf(serverPhrases()), { error: { message: SECRET_MESSAGE } }]],
    ['쓰기 네트워크 실패', [rowOf(serverPhrases()), 'throw']],
    ['읽은 문구가 객체가 아님', [rowOf('글자')]],
    ['처음 만들기 실패', [{ data: null }, { error: { message: SECRET_MESSAGE } }]],
  ] as [string, Step[]][])('AC-9301.6: %s면 E-LEARN-SAVE이고 던지지 않는다', async (_name, steps) => {
    const result = await saveLearned(scriptedSb(steps).sb, { add: [draft()] })
    expect(result).toEqual({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    expect(JSON.stringify(result)).not.toContain('does not exist')
  })

  it('AC-9301.6·AC-9304.3: 학습이 300개를 넘으면 쓰지 않고 E-LEARN-SAVE(한도)다', async () => {
    const full = Array.from({ length: 300 }, (_, i) => learnRule({ id: `l${i.toString(16).padStart(8, '0')}`, from: `MBB ${i}` }))
    const { sb, sent } = scriptedSb([rowOf(serverPhrases(full))])
    expect(await saveLearned(sb, { add: [draft()] })).toEqual({ ok: false, code: 'E-LEARN-SAVE', limit: true })
    expect(sent.map((s) => s.op)).toEqual(['select'])
  })

  it('AC-9301.6: 바꾼 문구가 병원 문구 검사를 지나지 못하면(틀린 학습 모양) 쓰지 않는다: 병원 전체 메모가 잠기지 않게', async () => {
    const { sb, sent } = scriptedSb([rowOf(serverPhrases())])
    expect(await saveLearned(sb, { add: [draft({ from: '' })] })).toEqual({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    expect(sent.map((s) => s.op)).toEqual(['select'])
  })

  it('AC-9301.5·AC-9316.2: 학습 문장·이름·차트 말에 전화·주민번호·메일 모양이 있으면 읽지도 쓰지도 않고 E-LEARN-PERSONAL이다', async () => {
    const patches: Partial<LearnRule>[] = [{ to: `MBB ${PHONE}` }, { from: 'MBB 900101-1234567' }, { name: 'a@b.co' }, { when: { ...WHEN, chartWords: [PHONE] } }]
    for (const patch of patches) {
      const { sb, sent } = scriptedSb([rowOf(serverPhrases())])
      expect(await saveLearned(sb, { add: [draft(patch)] })).toEqual({ ok: false, code: 'E-LEARN-PERSONAL', limit: false })
      expect(sent).toEqual([])
    }
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([learnRule()]))])
    expect(await saveLearned(sb, { update: [{ id: 'l0000000a', to: `연락 ${PHONE}` }] })).toMatchObject({ ok: false, code: 'E-LEARN-PERSONAL' })
    expect(sent).toEqual([])
  })
})

describe('AC-9301.2 revertLearned: [이번만 고친 거예요]', () => {
  it('AC-9301.2: 방금 더한 학습은 지우고, 바꾼 학습은 바꾸기 전 문장·남은 확인으로 되돌린다(다른 학습은 그대로)', async () => {
    const before = learnRule({ id: 'l000000aa', to: '옛 문장', left: 1 })
    const other = learnRule({ id: 'l000000cc', from: 'IA' })
    const now = [{ ...before, to: '새 문장', left: 3 }, learnRule({ id: 'l000000bb', from: 'SNB' }), other]
    const { sb, sent } = scriptedSb([rowOf(serverPhrases(now)), { data: null }])
    const result = await revertLearned(sb, { added: ['l000000bb'], before: [before] })
    expect(written(sent)!.learned).toEqual([before, other])
    expect(result.ok).toBe(true)
  })

  it('AC-9301.2: 되돌리다 실패하면 E-LEARN-SAVE다', async () => {
    expect(await revertLearned(scriptedSb(['throw']).sb, { added: ['l000000bb'], before: [] })).toEqual({ ok: false, code: 'E-LEARN-SAVE', limit: false })
  })
})

describe('AC-9302.7 tickLearned: 남은 확인 바꾸기', () => {
  it('AC-9302.7: done이면 그 학습의 남은 확인이 쓰인 수만큼 하나씩 줄고 0 아래로 가지 않는다', async () => {
    const a = learnRule({ id: 'l000000aa', left: 3 })
    const b = learnRule({ id: 'l000000bb', from: 'SNB', left: 1 })
    const c = learnRule({ id: 'l000000cc', from: 'IA', left: 2 })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a, b, c])), { data: null }])
    expect(await tickLearned(sb, [a.id, a.id, b.id, b.id, 'l99999999'], 'done')).toBe('ok')
    expect(written(sent)!.learned).toEqual([{ ...a, left: 1 }, { ...b, left: 0 }, c])
  })

  it('AC-9302.7: edited면 남은 확인이 3으로 돌아간다', async () => {
    const a = learnRule({ id: 'l000000aa', left: 0 })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a])), { data: null }])
    expect(await tickLearned(sb, [a.id], 'edited')).toBe('ok')
    expect(written(sent)!.learned).toEqual([{ ...a, left: 3 }])
  })

  it('AC-9302.7: 바뀌는 것이 없거나(이미 0·번호 없음·줄 없음) 번호가 비면 쓰지 않는다', async () => {
    const cases: [Step[], string[]][] = [
      [[rowOf(serverPhrases([learnRule({ left: 0 })]))], ['l0000000a']],
      [[rowOf(serverPhrases([learnRule()]))], ['l99999999']],
      [[{ data: null }], ['l0000000a']],
      [[], []],
    ]
    for (const [steps, ids] of cases) {
      const { sb, sent } = scriptedSb(steps)
      expect(await tickLearned(sb, ids, 'done')).toBe('ok')
      expect(sent.filter((s) => s.op !== 'select')).toEqual([])
    }
  })

  it('AC-9302.7: 실패하면 failed이고 던지지 않는다(메모 일은 막지 않는다)', async () => {
    expect(await tickLearned(scriptedSb(['throw']).sb, ['l0000000a'], 'done')).toBe('failed')
    expect(await tickLearned(scriptedSb([rowOf(serverPhrases([learnRule({ left: 1 })])), { error: { message: SECRET_MESSAGE } }]).sb, ['l0000000a'], 'edited')).toBe('failed')
  })
})

describe('AC-9305.3 addLearnKinds: 처음 학습 확인한 종류', () => {
  it('AC-9305.3: 종류 열쇠를 더한다(겹침·빈 열쇠는 빼고 열쇠마다 120자까지)', async () => {
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([], ['LA358|lumbar'])), { data: null }])
    expect(await addLearnKinds(sb, ['LA358|lumbar', 'KK090|knee', '', 'K'.repeat(130)])).toBe('ok')
    expect(written(sent)!.learnKinds).toEqual(['LA358|lumbar', 'KK090|knee', 'K'.repeat(120)])
    expect(written(sent)!.learned).toEqual([])
  })

  it('AC-9305.3·AC-9310.3: 병원 문구 줄이 없으면 기본 문구 + 그 종류로 처음 만든다', async () => {
    const { sb, sent } = scriptedSb([{ data: null }, { data: null }, { data: null }])
    expect(await addLearnKinds(sb, ['LA358|lumbar'])).toBe('ok')
    expect(written(sent)).toEqual({ ...neutralPhrases(), learnKinds: ['LA358|lumbar'] })
  })

  it('AC-9305.3: 더할 것이 없으면 쓰지 않고, 2000개를 넘거나 실패하면 failed다', async () => {
    const same = scriptedSb([rowOf(serverPhrases([], ['LA358|lumbar']))])
    expect(await addLearnKinds(same.sb, ['LA358|lumbar'])).toBe('ok')
    expect(same.sent.map((s) => s.op)).toEqual(['select'])
    const full = scriptedSb([rowOf(serverPhrases([], Array.from({ length: 2000 }, (_, i) => `K${i}|knee`)))])
    expect(await addLearnKinds(full.sb, ['LA358|lumbar'])).toBe('failed')
    expect(full.sent.map((s) => s.op)).toEqual(['select'])
    expect(await addLearnKinds(scriptedSb(['throw']).sb, ['LA358|lumbar'])).toBe('failed')
  })
})

describe('AC-9301.1 학습 저장은 한 번에 하나씩', () => {
  it('AC-9301.1·AC-9302.7: 저절로 학습 저장과 남은 확인 바꿈을 함께 불러도 앞 것이 쓴 뒤에 다음 것이 다시 읽는다(서로 덮지 않는다)', async () => {
    const a = learnRule({ id: 'l000000aa', left: 3 })
    const b = learnRule({ id: 'l000000bb', from: 'SNB' })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a])), { data: null }, rowOf(serverPhrases([a, b])), { data: null }])
    const [saved, ticked] = await Promise.all([saveLearned(sb, { add: [{ ...draft({ from: 'SNB' }), id: 'l000000bb', made: b.made }] }), tickLearned(sb, [a.id], 'done')])
    expect(saved.ok).toBe(true)
    expect(ticked).toBe('ok')
    expect(sent.map((s) => s.op)).toEqual(['select', 'update', 'select', 'update'])
    expect((sent[3].body as { phrases: Phrases }).phrases.learned).toEqual([{ ...a, left: 2 }, b])
  })
})

describe('AC-9303.2 applyStyleChange: [모든 메모에] 모양 고침은 그 설정 칸 하나만', () => {
  /** 모양 고침: patch에는 고친 그때의 TPL 전체가 실린다(그 뒤 서버가 바뀌었을 수 있다) */
  const style = (field: StyleChange['field'], value: unknown): StyleChange => ({ field, label: '좌우 표기', from: 'Lt', to: '좌측', patch: { TPL: { ...ourClinicPhrases().TPL, [field]: value } } })

  it('AC-9303.2: 서버 병원 문구를 다시 읽어 그 TPL 칸 하나만 바꿔 phrases 한 칸만 쓴다(다른 칸·학습·확인한 종류는 서버 값 그대로, 상병 연결표는 보내지 않는다)', async () => {
    const server = serverPhrases([learnRule()], ['LA358|lumbar'])
    server.TPL = { ...server.TPL, main: '다른 PC가 고친 문구 {시술}' }
    const { sb, sent } = scriptedSb([rowOf(server), { data: null }])
    expect(await applyStyleChange(sb, style('sideStyle', 'ko'))).toBe('ok')
    expect(sent.map(({ op, columns, filters }) => ({ op, columns, filters }))).toEqual([
      { op: 'select', columns: 'hospital_id, phrases', filters: [] },
      { op: 'update', columns: undefined, filters: [['hospital_id', HOSPITAL_ID]] },
    ])
    expect(Object.keys(sent[1].body as object)).toEqual(['phrases'])
    expect(written(sent)).toEqual({ ...server, TPL: { ...server.TPL, sideStyle: 'ko' } })
  })

  it('AC-9303.2·AC-9310.3: 병원 문구 줄이 없으면 기본 문구(neutralPhrases)에 그 칸만 얹어 처음 만든다', async () => {
    const { sb, sent } = scriptedSb([{ data: null }, { data: null }, { data: null }])
    expect(await applyStyleChange(sb, style('levelSep', 'dash'))).toBe('ok')
    expect(sent.map((s) => s.op)).toEqual(['select', 'select', 'insert'])
    const base = neutralPhrases()
    expect(written(sent)).toEqual({ ...base, TPL: { ...base.TPL, levelSep: 'dash' } })
  })

  it('AC-9303.2: 이미 그 값이면 쓰지 않는다. 바꿀 값이 없거나·모양 고침 넷 밖의 칸이거나·병원 문구 검사를 못 지나거나·실패하면 failed이고 던지지 않는다', async () => {
    const same = scriptedSb([rowOf({ ...serverPhrases(), TPL: { ...ourClinicPhrases().TPL, sideStyle: 'ko' } })])
    expect(await applyStyleChange(same.sb, style('sideStyle', 'ko'))).toBe('ok')
    expect(same.sent.map((s) => s.op)).toEqual(['select'])
    const none = scriptedSb([rowOf(serverPhrases())])
    expect(await applyStyleChange(none.sb, { ...style('sideStyle', 'ko'), patch: {} })).toBe('failed')
    expect(none.sent).toEqual([])
    const other = scriptedSb([rowOf(serverPhrases())])
    expect(await applyStyleChange(other.sb, { ...style('sideStyle', 'ko'), field: 'main' as StyleChange['field'], patch: { TPL: { ...ourClinicPhrases().TPL, main: '몰래 바꾼 문구' } } })).toBe('failed')
    expect(other.sent).toEqual([])
    const bad = scriptedSb([rowOf(serverPhrases())])
    expect(await applyStyleChange(bad.sb, style('sideStyle', '없는 모양'))).toBe('failed')
    expect(bad.sent.map((s) => s.op)).toEqual(['select'])
    expect(await applyStyleChange(scriptedSb(['throw']).sb, style('sideStyle', 'ko'))).toBe('failed')
    expect(await applyStyleChange(scriptedSb([rowOf(serverPhrases()), { error: { message: SECRET_MESSAGE } }]).sb, style('sideStyle', 'ko'))).toBe('failed')
  })

  it('AC-9301.1·AC-9303.2: 학습 저장·남은 확인 바꿈과 함께 불러도 같은 줄에 서서 앞 것이 쓴 뒤에 다시 읽는다(서로 바꾼 칸을 덮지 않는다)', async () => {
    const a = learnRule({ id: 'l000000aa', left: 3 })
    const b = learnRule({ id: 'l000000bb', from: 'SNB' })
    const withB = serverPhrases([a, b])
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a])), { data: null }, rowOf(withB), { data: null }, rowOf({ ...withB, TPL: { ...withB.TPL, sideStyle: 'ko' } }), { data: null }])
    const [saved, styled, ticked] = await Promise.all([
      saveLearned(sb, { add: [{ ...draft({ from: 'SNB' }), id: 'l000000bb', made: b.made }] }),
      applyStyleChange(sb, style('sideStyle', 'ko')),
      tickLearned(sb, [a.id], 'done'),
    ])
    expect([saved.ok, styled, ticked]).toEqual([true, 'ok', 'ok'])
    expect(sent.map((s) => s.op)).toEqual(['select', 'update', 'select', 'update', 'select', 'update'])
    const afterStyle = (sent[3].body as { phrases: Phrases }).phrases
    expect(afterStyle.learned).toEqual([a, b])
    expect(afterStyle.TPL.sideStyle).toBe('ko')
    const afterTick = (sent[5].body as { phrases: Phrases }).phrases
    expect(afterTick.learned).toEqual([{ ...a, left: 2 }, b])
    expect(afterTick.TPL.sideStyle).toBe('ko')
  })
})

// ── 청구 메모 다듬기 저장(specs/claim-memo-tune design.md 5절, TASK-4) ──────────
// 후보(learnWait)·승격·잇달아 고침은 고침 한 번에 한 번 쓰고 그대로 되돌린다. 끝냄은 모아 한 번, 약 고름은 그 칸만. 날짜는 오늘(한국)에서 센다.
// 학습 문장·코드는 지어낸 값이다. 서버로 가는 몸통은 phrases 한 칸이고, 후보 칸은 design.md 2절 모양뿐이다

const TODAY = todayInKorea()
const WAIT_KEYS = ['after', 'from', 'id', 'kind', 'made', 'name', 'to', 'when']
const LINE_WHEN = () => ({ codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [], line: true as const })
/** Worker가 보낸 줄 고침(번호·날짜 없음) */
const seenRule = (patch: Partial<AutoRule> = {}): AutoRule => ({
  name: 'LA358 · 허리',
  kind: 'replace',
  from: 'MBB {레벨} {좌우}',
  to: 'MBB {레벨} {좌우} 시행함',
  after: '',
  when: LINE_WHEN(),
  on: true,
  left: 3,
  ...patch,
})
const waitRule = (patch: Partial<LearnWait> = {}): LearnWait => {
  const { name, kind, from, to, after, when } = seenRule()
  return { id: 'w0000000a', name, kind, from, to, after, when, made: addDays(TODAY, -3), ...patch }
}
const withWaits = (learned: LearnRule[], learnWait: LearnWait[]): Phrases => ({ ...serverPhrases(learned), learnWait })
const edit = (patch: Partial<{ seen: AutoRule[]; misses: string[]; sameVisit: string[]; reverted: string[] }> = {}) => ({ seen: [] as AutoRule[], misses: [] as string[], sameVisit: [] as string[], ...patch })
/** 칸을 뺀 사본 */
const without = <T extends object>(value: T, ...keys: string[]): Partial<T> => {
  const copy = { ...value } as Record<string, unknown>
  for (const key of keys) delete copy[key]
  return copy as Partial<T>
}
const writes = (sent: Sent[]) => sent.filter((s) => s.op !== 'select')

describe('AC-9403.1 saveLearnEdit: 처음 본 고침은 후보로', () => {
  it('AC-9403.1: 같은 후보가 없으면 학습을 만들지 않고 후보 하나를 서버 병원 문구 learnWait에 저장한다(후보 모양 칸뿐, 학습·다른 칸은 서버 값 그대로)', async () => {
    const server = serverPhrases([learnRule()])
    const { sb, sent } = scriptedSb([rowOf(server), { data: null }])
    const result = await saveLearnEdit(sb, edit({ seen: [seenRule()] }))
    expect(sent.map(({ op, columns, filters }) => ({ op, columns, filters }))).toEqual([
      { op: 'select', columns: 'hospital_id, phrases', filters: [] },
      { op: 'update', columns: undefined, filters: [['hospital_id', HOSPITAL_ID]] },
    ])
    expect(Object.keys(sent[1].body as object)).toEqual(['phrases'])
    const next = written(sent)!
    expect(without(next, 'learnWait')).toEqual(server)
    const wait = next.learnWait![0]
    expect(next.learnWait).toEqual([{ ...without(seenRule(), 'on', 'left'), id: expect.stringMatching(/^w[0-9a-f]{8}$/), made: TODAY }])
    expect(Object.keys(wait).sort()).toEqual(WAIT_KEYS)
    expect(wait.when).toEqual(LINE_WHEN())
    expect(validatePhrases(next).ok).toBe(true)
    expect(result).toEqual({ ok: true, phrases: next, waited: 1, learned: [], off: [], undo: { rules: [], added: [], waits: [], waitAdded: [wait.id] } })
  })

  it('AC-9403.1: 한 번에 같은 고침이 둘이면 후보는 하나다. 조건이 하나도 없는 줄(그 줄 표시뿐)은 저장하지 않는다', async () => {
    const bare = seenRule({ from: 'SNB {좌우}', when: { codes: [], regions: [], chartWords: [], withCodes: [], doctors: [], line: true } })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases()), { data: null }])
    const result = await saveLearnEdit(sb, edit({ seen: [seenRule(), seenRule(), bare] }))
    expect(written(sent)!.learnWait).toEqual([expect.objectContaining({ from: 'MBB {레벨} {좌우}' })])
    expect(result).toMatchObject({ ok: true, waited: 1 })
  })

  it('AC-9403.1: 줄 고침도 잇달아 고침도 없으면 쓰지 않는다', async () => {
    const { sb, sent } = scriptedSb([rowOf(serverPhrases())])
    expect(await saveLearnEdit(sb, edit())).toMatchObject({ ok: true, waited: 0, learned: [], off: [] })
    expect(writes(sent)).toEqual([])
  })

  it('AC-9403.1·AC-9310.3: 병원 문구 줄이 없으면 기본 문구 + 그 후보로 처음 만든다', async () => {
    const { sb, sent } = scriptedSb([{ data: null }, { data: null }, { data: null }])
    expect(await saveLearnEdit(sb, edit({ seen: [seenRule()] }))).toMatchObject({ ok: true, waited: 1 })
    expect(sent.map((s) => s.op)).toEqual(['select', 'select', 'insert'])
    expect(without(written(sent)!, 'learnWait')).toEqual(neutralPhrases())
  })

  it.each([
    ['다시 읽기 실패', ['throw']],
    ['쓰기 오류', [rowOf(serverPhrases()), { error: { message: SECRET_MESSAGE } }]],
  ] as [string, Step[]][])('AC-9403.1: %s면 E-LEARN-SAVE이고 던지지 않는다', async (_name, steps) => {
    expect(await saveLearnEdit(scriptedSb(steps).sb, edit({ seen: [seenRule()] }))).toEqual({ ok: false, code: 'E-LEARN-SAVE', limit: false })
  })
})

describe('AC-9403.2 두 번째 같은 고침은 학습(승격)', () => {
  it('AC-9403.2: 같은 고침의 후보가 있고 이 진료가 만든 것이 아니면 그 후보를 지우고 학습을 만든다(켜짐·남은 확인 3·만든 날 오늘)', async () => {
    const wait = waitRule()
    const other = waitRule({ id: 'w0000000b', from: 'SNB {좌우}' })
    const kept = learnRule({ id: 'l000000aa', from: 'IA {부위}' })
    const { sb, sent } = scriptedSb([rowOf(withWaits([kept], [wait, other])), { data: null }])
    const result = await saveLearnEdit(sb, edit({ seen: [seenRule()] }))
    expect(writes(sent)).toHaveLength(1)
    const next = written(sent)!
    expect(next.learnWait).toEqual([other])
    const made = next.learned![1]
    expect(next.learned).toEqual([kept, { ...seenRule(), id: expect.stringMatching(/^l[0-9a-f]{8}$/), made: TODAY }])
    expect(Object.keys(made).sort()).toEqual(LEARN_KEYS)
    expect(made.when).toEqual(LINE_WHEN())
    expect(validatePhrases(next).ok).toBe(true)
    expect(result).toEqual({ ok: true, phrases: next, waited: 0, learned: [made.id], off: [], undo: { rules: [], added: [made.id], waits: [wait], waitAdded: [] } })
  })

  it('AC-9403.2: 할 일·줄 틀·앞 줄 틀·조건이 같은 학습이 이미 있으면 더하지 않고 그 학습의 문장을 바꾼다(남은 확인 3·켜짐·꺼진 까닭·잇달아 고침 지움·마지막 쓴 날 오늘)', async () => {
    const old = learnRule({ id: 'l000000aa', when: LINE_WHEN(), to: 'MBB {레벨} {좌우} 옛 문장', on: false, off: 'edited', miss: 1, left: 1, used: addDays(TODAY, -120) })
    const wait = waitRule()
    const { sb, sent } = scriptedSb([rowOf(withWaits([old], [wait])), { data: null }])
    const result = await saveLearnEdit(sb, edit({ seen: [seenRule()] }))
    const next = written(sent)!
    expect(next.learned).toEqual([{ ...without(old, 'off', 'miss'), to: 'MBB {레벨} {좌우} 시행함', on: true, left: 3, used: TODAY }])
    expect(next.learned![0]).not.toHaveProperty('off')
    expect(next.learned![0]).not.toHaveProperty('miss')
    expect(next.learnWait).toEqual([])
    expect(result).toMatchObject({ ok: true, waited: 0, learned: ['l000000aa'], off: [], undo: { rules: [old], added: [], waits: [wait], waitAdded: [] } })
  })

  it('AC-9403.2: 조건의 그 줄 표시가 다른 학습은 같은 학습이 아니다(새로 더한다)', async () => {
    const wide = learnRule({ id: 'l000000aa', when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] } })
    const { sb, sent } = scriptedSb([rowOf(withWaits([wide], [waitRule()])), { data: null }])
    await saveLearnEdit(sb, edit({ seen: [seenRule()] }))
    expect(written(sent)!.learned).toEqual([wide, expect.objectContaining({ when: LINE_WHEN() })])
  })

  it('AC-9403.2: 같은 학습이 켜져 있고 문장도 같으면 후보도 학습도 바꾸지 않는다', async () => {
    const same = learnRule({ id: 'l000000aa', when: LINE_WHEN(), left: 1 })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([same]))])
    expect(await saveLearnEdit(sb, edit({ seen: [seenRule()] }))).toMatchObject({ ok: true, waited: 0, learned: [] })
    expect(writes(sent)).toEqual([])
  })

  it('AC-9403.2·AC-9304.3: 학습이 300개면 승격하지 않고 쓰지 않는다(E-LEARN-SAVE 한도)', async () => {
    const full = Array.from({ length: 300 }, (_, i) => learnRule({ id: `l${i.toString(16).padStart(8, '0')}`, from: `MBB ${i}` }))
    const { sb, sent } = scriptedSb([rowOf(withWaits(full, [waitRule()]))])
    expect(await saveLearnEdit(sb, edit({ seen: [seenRule()] }))).toEqual({ ok: false, code: 'E-LEARN-SAVE', limit: true })
    expect(writes(sent)).toEqual([])
  })
})

describe('AC-9403.3 같은 진료의 같은 고침', () => {
  it('AC-9403.3: 같은 후보가 이 진료가 만든 것(sameVisit)이면 학습이 되지 않고 후보는 그대로다(쓰지 않는다)', async () => {
    const wait = waitRule()
    const { sb, sent } = scriptedSb([rowOf(withWaits([], [wait]))])
    const result = await saveLearnEdit(sb, edit({ seen: [seenRule()], sameVisit: [waitKey(seenRule())] }))
    expect(writes(sent)).toEqual([])
    expect(result).toMatchObject({ ok: true, waited: 0, learned: [], off: [] })
    expect(result.ok && result.phrases.learnWait).toEqual([wait])
  })

  it('AC-9403.2·AC-9403.3: waitKey는 할 일·줄 틀·앞 줄 틀·새 문장 틀·조건으로 정한다(조건은 차례·겹침·처방 코드 대소문자 무시, 그 줄 표시는 본다)', () => {
    const base = seenRule({ when: { ...LINE_WHEN(), codes: ['LA358', 'KK090'] } })
    expect(waitKey(base)).toBe(waitKey({ ...base, when: { ...base.when, codes: ['kk090', 'LA358', 'LA358'] } }))
    expect(waitKey(waitRule())).toBe(waitKey(seenRule()))
    const plainWhen = { codes: ['LA358', 'KK090'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }
    const patches: Partial<AutoRule>[] = [{ to: 'MBB {레벨} 시행' }, { from: 'MBB {레벨}' }, { kind: 'remove' }, { when: plainWhen }, { when: { ...base.when, regions: ['knee'] } }, { when: { ...base.when, doctors: ['D01'] } }]
    for (const patch of patches) expect(waitKey({ ...base, ...patch })).not.toBe(waitKey(base))
    expect(waitKey(seenRule({ kind: 'add', from: '', after: 'MBB {레벨}' }))).not.toBe(waitKey(seenRule({ kind: 'add', from: '', after: 'SNB' })))
  })
})

describe('AC-9403.4 undoLearnEdit: [이번만 고친 거예요]', () => {
  async function savedThen(server: Phrases, change: ReturnType<typeof edit>) {
    const first = scriptedSb([rowOf(server), { data: null }])
    const saved = await saveLearnEdit(first.sb, change)
    if (!saved.ok) throw new Error('저장 실패')
    const again = scriptedSb([rowOf(saved.phrases), { data: null }])
    const result = await undoLearnEdit(again.sb, saved.undo)
    return { saved, result, sent: again.sent }
  }

  it('AC-9403.4: 후보 띠면 그 고침이 만든 후보만 지운다(다른 후보·학습은 그대로)', async () => {
    const other = waitRule({ id: 'w0000000b', from: 'SNB {좌우}' })
    const { result, sent } = await savedThen(withWaits([learnRule()], [other]), edit({ seen: [seenRule()] }))
    expect(written(sent)!.learnWait).toEqual([other])
    expect(written(sent)!.learned).toEqual([learnRule()])
    expect(result).toMatchObject({ ok: true, added: [], before: [] })
  })

  it('AC-9403.4: 후보가 학습이 된 띠면 새로 더한 학습을 지우고 지운 후보를 다시 둔다', async () => {
    const wait = waitRule()
    const { result, sent } = await savedThen(withWaits([], [wait]), edit({ seen: [seenRule()] }))
    expect(written(sent)!.learned).toEqual([])
    expect(written(sent)!.learnWait).toEqual([wait])
    expect(result.ok).toBe(true)
  })

  it('AC-9403.4·AC-9407.3: 문장을 바꾼 학습은 고치기 전 문장·남은 확인·켜짐·꺼진 까닭·마지막 쓴 날로 되돌리고 후보를 다시 둔다', async () => {
    const old = learnRule({ id: 'l000000aa', when: LINE_WHEN(), to: 'MBB {레벨} {좌우} 옛 문장', on: false, off: 'edited', left: 1, used: addDays(TODAY, -20) })
    const wait = waitRule()
    const { sent } = await savedThen(withWaits([old], [wait]), edit({ seen: [seenRule()] }))
    expect(written(sent)!.learned).toEqual([old])
    expect(written(sent)!.learnWait).toEqual([wait])
  })

  it('AC-9403.4: 되돌릴 것이 서버에 없으면 쓰지 않고, 실패하면 E-LEARN-SAVE다', async () => {
    const nothing: LearnUndo = { rules: [learnRule({ id: 'l99999999' })], added: ['l88888888'], waits: [], waitAdded: ['w99999999'] }
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([learnRule()]))])
    expect(await undoLearnEdit(sb, nothing)).toMatchObject({ ok: true })
    expect(writes(sent)).toEqual([])
    expect(await undoLearnEdit(scriptedSb(['throw']).sb, nothing)).toEqual({ ok: false, code: 'E-LEARN-SAVE', limit: false })
  })
})

describe('AC-9403.5 후보는 100개까지·90일', () => {
  const many = (made: (i: number) => string) => Array.from({ length: 100 }, (_, i) => waitRule({ id: `w${i.toString(16).padStart(8, '0')}`, from: `MBB ${i} {좌우}`, made: made(i) }))

  it('AC-9403.5: 후보가 100개면 새 후보를 더할 때 처음 본 날이 가장 오래된 후보부터 지워 100개를 넘지 않는다', async () => {
    const full = many((i) => addDays(TODAY, i === 37 ? -60 : -10))
    const { sb, sent } = scriptedSb([rowOf(withWaits([], full)), { data: null }])
    expect(await saveLearnEdit(sb, edit({ seen: [seenRule()] }))).toMatchObject({ ok: true, waited: 1 })
    const waits = written(sent)!.learnWait!
    expect(waits).toHaveLength(100)
    expect(waits).not.toContainEqual(full[37])
    expect(waits[99]).toMatchObject({ from: 'MBB {레벨} {좌우}', made: TODAY })
  })

  it('AC-9403.5: 처음 본 날이 같으면 목록 앞의 것부터 지운다', async () => {
    const full = many(() => addDays(TODAY, -10))
    const { sb, sent } = scriptedSb([rowOf(withWaits([], full)), { data: null }])
    await saveLearnEdit(sb, edit({ seen: [seenRule()] }))
    expect(written(sent)!.learnWait!.slice(0, 99)).toEqual(full.slice(1))
  })

  it('AC-9403.5: 처음 본 날이 오늘보다 90일 넘게 전인 후보는 병원 문구를 저장할 때 지운다(90일 된 것은 남는다)', async () => {
    const stale = waitRule({ id: 'w0000000b', from: 'SNB {좌우}', made: addDays(TODAY, -91) })
    const edge = waitRule({ id: 'w0000000c', from: 'IA {부위}', made: addDays(TODAY, -90) })
    const saved = scriptedSb([rowOf(withWaits([], [stale, edge])), { data: null }])
    await saveLearnEdit(saved.sb, edit({ seen: [seenRule()] }))
    expect(written(saved.sent)!.learnWait).toEqual([edge, expect.objectContaining({ made: TODAY })])
    // 다른 학습 쪽 저장(모양 고침)도 같다
    const styled = scriptedSb([rowOf(withWaits([], [stale, edge])), { data: null }])
    expect(await applyStyleChange(styled.sb, { field: 'sideStyle', label: '좌우 표기', from: 'Rt', to: '우측', patch: { TPL: { ...ourClinicPhrases().TPL, sideStyle: 'ko' } } })).toBe('ok')
    expect(written(styled.sent)!.learnWait).toEqual([edge])
  })
})

describe('AC-9403.6 후보도 개인정보 검사', () => {
  it('AC-9403.6: 후보의 문장·줄 틀·이름·차트 말에 전화·주민번호·메일 모양이 있으면 읽지도 쓰지도 않고 E-LEARN-PERSONAL이다', async () => {
    const patches: Partial<AutoRule>[] = [{ to: `MBB ${PHONE}` }, { from: 'MBB 900101-1234567' }, { name: 'a@b.co' }, { when: { ...LINE_WHEN(), chartWords: [PHONE] } }]
    for (const patch of patches) {
      const { sb, sent } = scriptedSb([rowOf(serverPhrases())])
      expect(await saveLearnEdit(sb, edit({ seen: [seenRule(), seenRule(patch)] }))).toEqual({ ok: false, code: 'E-LEARN-PERSONAL', limit: false })
      expect(sent).toEqual([])
    }
  })
})

describe('AC-9403.7 saveLearned: 바로 학습이면 같은 후보를 함께 지운다', () => {
  it('AC-9403.7: 더하는 학습과 할 일·줄 틀·앞 줄 틀·조건이 같은 후보는 문장이 달라도 지운다(다른 후보는 그대로, 그 줄 표시는 학습에 남는다)', async () => {
    const same = waitRule({ to: 'MBB {레벨} {좌우} 다른 문장' })
    const other = waitRule({ id: 'w0000000b', from: 'SNB {좌우}' })
    const { sb, sent } = scriptedSb([rowOf(withWaits([], [same, other])), { data: null }])
    const result = await saveLearned(sb, { add: [seenRule()] })
    const next = written(sent)!
    expect(next.learnWait).toEqual([other])
    expect(next.learned).toEqual([{ ...seenRule(), id: expect.stringMatching(/^l[0-9a-f]{8}$/), made: TODAY }])
    expect(result.ok).toBe(true)
  })

  it('AC-9403.7: 바꾸기로 고친 학습과 같은 후보도 지운다', async () => {
    const rule = learnRule({ id: 'l000000aa', when: LINE_WHEN() })
    const { sb, sent } = scriptedSb([rowOf(withWaits([rule], [waitRule({ to: 'MBB {레벨} 시행' })])), { data: null }])
    await saveLearned(sb, { update: [{ id: rule.id, to: 'MBB {레벨} {좌우} 시행' }] })
    expect(written(sent)!.learnWait).toEqual([])
    expect(written(sent)!.learned).toEqual([{ ...rule, to: 'MBB {레벨} {좌우} 시행', left: 3 }])
  })

  it('AC-9403.7: 꺼진 학습과 같은 것을 바로 학습하면 그 학습을 다시 켠다(꺼진 까닭·잇달아 고침 지움, 남은 확인 3)', async () => {
    const off = learnRule({ id: 'l000000aa', when: LINE_WHEN(), on: false, off: 'edited', left: 0 })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([off])), { data: null }])
    await saveLearned(sb, { add: [seenRule({ to: 'MBB {레벨} {좌우} 새 문장' })] })
    const [rule] = written(sent)!.learned!
    expect(rule).toEqual({ ...without(off, 'off'), to: 'MBB {레벨} {좌우} 새 문장', on: true, left: 3, used: TODAY })
    expect(rule).not.toHaveProperty('off')
  })

  it('AC-9403.7: 쉬던 학습을 바로 학습하면 깨어난다(마지막 쓴 날 오늘, 학습 창·처음 학습 [고치기]·[이 학습만] 모두)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-29T03:00:00Z'))
    try {
      const today = '2026-11-29'
      // 2026-08-01에 만들고 한 번도 안 쓴 학습: 90일 넘게 쉰다
      const sleeping = learnRule({ id: 'l000000aa', when: LINE_WHEN(), made: '2026-08-01' })
      expect(resting(sleeping, today)).toBe(true)

      // 같은 자리 더하기(처음 학습 [고치기]·학습 창의 새 학습)
      const first = scriptedSb([rowOf(serverPhrases([sleeping])), { data: null }])
      expect((await saveLearned(first.sb, { add: [seenRule({ to: 'MBB {레벨} {좌우} 새 문장' })] })).ok).toBe(true)
      const [taught] = written(first.sent)!.learned!
      expect(taught).toMatchObject({ id: sleeping.id, to: 'MBB {레벨} {좌우} 새 문장', on: true, left: 3, used: today })
      expect(resting(taught, today)).toBe(false)

      // 되돌리기(학습 창 [저장]이 고르지 않은 학습을 바꾸기 전으로): 마지막 쓴 날도 바꾸기 전 값(없었으면 지움)이라 다시 쉰다(11-29 두 번째 검토)
      const second = scriptedSb([rowOf(serverPhrases([taught])), { data: null }])
      expect((await saveLearned(second.sb, { update: [{ ...sleeping, used: sleeping.used, off: sleeping.off, miss: sleeping.miss }] })).ok).toBe(true)
      const [reverted] = written(second.sent)!.learned!
      expect(reverted).toEqual(sleeping)
      expect(resting(reverted, today)).toBe(true)

      // 켜기만 하는 바꾸기는 마지막 쓴 날을 건드리지 않는다
      const third = scriptedSb([rowOf(serverPhrases([sleeping])), { data: null }])
      expect((await saveLearned(third.sb, { update: [{ id: sleeping.id, on: true }] })).ok).toBe(true)
      expect('used' in written(third.sent)!.learned![0]).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('AC-9406.1·AC-9406.3 잇달아 고침', () => {
  it('AC-9406.1: misses의 학습은 잇달아 고침이 1이 된다(겹친 번호는 한 번, 없는 번호·다른 학습은 그대로)', async () => {
    const a = learnRule({ id: 'l000000aa', left: 2 })
    const b = learnRule({ id: 'l000000bb', from: 'SNB' })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a, b])), { data: null }])
    const result = await saveLearnEdit(sb, edit({ misses: [a.id, a.id, 'l99999999'] }))
    expect(written(sent)!.learned).toEqual([{ ...a, miss: 1 }, b])
    expect(result).toMatchObject({ ok: true, waited: 0, learned: [], off: [], undo: { rules: [a], added: [], waits: [], waitAdded: [] } })
  })

  it('AC-9406.3: 잇달아 고침이 1인 학습이 또 고쳐지면 끈다(지우지 않음, 꺼진 까닭 edited, 잇달아 고침 칸 지움)', async () => {
    const a = learnRule({ id: 'l000000aa', miss: 1, left: 2 })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a])), { data: null }])
    const result = await saveLearnEdit(sb, edit({ misses: [a.id] }))
    const [rule] = written(sent)!.learned!
    expect(rule).toEqual({ ...without(a, 'miss'), on: false, off: 'edited' })
    expect(rule).not.toHaveProperty('miss')
    expect(validatePhrases(written(sent)).ok).toBe(true)
    expect(result).toMatchObject({ ok: true, off: [a.id] })
  })

  it('AC-9406.1: 이미 꺼진 학습은 세지 않는다(쓰지 않는다)', async () => {
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([learnRule({ on: false })]))])
    expect(await saveLearnEdit(sb, edit({ misses: ['l0000000a'] }))).toMatchObject({ ok: true, off: [] })
    expect(writes(sent)).toEqual([])
  })

  it('AC-9406.1·AC-9403.1: 잇달아 고침과 후보를 고침 한 번에 한 번 쓴다', async () => {
    const a = learnRule({ id: 'l000000aa', from: 'IA {부위}' })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a])), { data: null }])
    await saveLearnEdit(sb, edit({ seen: [seenRule()], misses: [a.id] }))
    expect(sent.map((s) => s.op)).toEqual(['select', 'update'])
    expect(written(sent)!.learned).toEqual([{ ...a, miss: 1 }])
    expect(written(sent)!.learnWait).toHaveLength(1)
  })

  it('AC-9406.3·AC-9403.2: 같은 고침에서 끈 학습이 후보 승격으로 다시 학습이 되면 켜지고 꺼짐으로 알리지 않는다', async () => {
    const a = learnRule({ id: 'l000000aa', when: LINE_WHEN(), to: 'MBB {레벨} {좌우} 옛 문장', miss: 1 })
    const { sb, sent } = scriptedSb([rowOf(withWaits([a], [waitRule()])), { data: null }])
    const result = await saveLearnEdit(sb, edit({ seen: [seenRule()], misses: [a.id] }))
    expect(written(sent)!.learned).toEqual([{ ...without(a, 'miss'), to: 'MBB {레벨} {좌우} 시행함', on: true, left: 3, used: TODAY }])
    expect(result).toMatchObject({ ok: true, learned: [a.id], off: [], undo: { rules: [a] } })
  })

  it('AC-9407.3: 잇달아 고침으로 끈 학습을 [이번만]으로 되돌리면 켜짐·잇달아 고침·꺼진 까닭·남은 확인이 고치기 전 값이다(3으로 돌리지 않는다)', async () => {
    const a = learnRule({ id: 'l000000aa', miss: 1, left: 2, used: addDays(TODAY, -4) })
    const first = scriptedSb([rowOf(serverPhrases([a])), { data: null }])
    const saved = await saveLearnEdit(first.sb, edit({ misses: [a.id] }))
    if (!saved.ok) throw new Error('저장 실패')
    const { sb, sent } = scriptedSb([rowOf(saved.phrases), { data: null }])
    expect((await undoLearnEdit(sb, saved.undo)).ok).toBe(true)
    expect(written(sent)!.learned).toEqual([a])
  })
})

describe('AC-9406.2·AC-9407.1·AC-9406.6 noteLearnDone: 끝냄 기록', () => {
  it('AC-9406.2·AC-9407.1: 학습마다 한 번만(겹친 번호는 한 번) 남은 확인을 하나 줄이고(0 아래로 안 감) 잇달아 고침을 지우고 마지막 쓴 날을 오늘로 둔다', async () => {
    const a = learnRule({ id: 'l000000aa', left: 3, miss: 1 })
    const b = learnRule({ id: 'l000000bb', from: 'SNB', left: 0, used: addDays(TODAY, -5) })
    const c = learnRule({ id: 'l000000cc', from: 'IA', left: 2 })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a, b, c])), { data: null }])
    expect(await noteLearnDone(sb, [a.id, a.id, a.id, b.id, 'l99999999'], TODAY)).toBe('ok')
    expect(sent.map((s) => s.op)).toEqual(['select', 'update'])
    const learned = written(sent)!.learned!
    expect(learned).toEqual([{ ...without(a, 'miss'), left: 2, used: TODAY }, { ...b, used: TODAY }, c])
    expect(learned[0]).not.toHaveProperty('miss')
    expect(validatePhrases(written(sent)).ok).toBe(true)
  })

  it('AC-9406.6: 학습마다 마지막 쓴 날이 이미 오늘이고 남은 확인 0·잇달아 고침 0이면 쓰지 않는다. 번호가 비면 읽지도 않는다', async () => {
    const done = scriptedSb([rowOf(serverPhrases([learnRule({ left: 0, used: TODAY })]))])
    expect(await noteLearnDone(done.sb, ['l0000000a'], TODAY)).toBe('ok')
    expect(writes(done.sent)).toEqual([])
    const none = scriptedSb([])
    expect(await noteLearnDone(none.sb, [], TODAY)).toBe('ok')
    expect(none.sent).toEqual([])
  })

  it('AC-9406.2: 날짜 모양이 틀리면 보내지 않고 failed, 읽기·쓰기가 실패해도 던지지 않고 failed다', async () => {
    const bad = scriptedSb([])
    expect(await noteLearnDone(bad.sb, ['l0000000a'], '11-29')).toBe('failed')
    expect(bad.sent).toEqual([])
    expect(await noteLearnDone(scriptedSb(['throw']).sb, ['l0000000a'], TODAY)).toBe('failed')
    expect(await noteLearnDone(scriptedSb([rowOf(serverPhrases([learnRule()])), { error: { message: SECRET_MESSAGE } }]).sb, ['l0000000a'], TODAY)).toBe('failed')
  })
})

describe('AC-9413.4 saveDrugChoice: 약 [앞으로도]', () => {
  it('AC-9413.4: 서버 값을 다시 읽어 procedureDrugs[시술][약] 칸만 넣기(자리 시술 뒤)·빼기로 쓴다(다른 시술·약·칸·약 표기는 그대로)', async () => {
    const server = serverPhrases([learnRule()])
    server.procedureDrugs = { ...server.procedureDrugs, KK062: { 리도카인: { use: 'include', place: 'ownLine' }, dexa: { use: 'include', place: 'ownLine', label: '덱사' } } }
    const { sb, sent } = scriptedSb([rowOf(server), { data: null }])
    expect(await saveDrugChoice(sb, [{ proc: 'kk090', drug: 'dexa', use: 'include' }, { proc: 'KK062', drug: 'dexa', use: 'exclude' }])).toBe('ok')
    expect(sent.map(({ op, columns }) => ({ op, columns }))).toEqual([{ op: 'select', columns: 'hospital_id, phrases' }, { op: 'update', columns: undefined }])
    expect(Object.keys(sent[1].body as object)).toEqual(['phrases'])
    expect(written(sent)).toEqual({
      ...server,
      procedureDrugs: {
        ...server.procedureDrugs,
        KK090: { ...server.procedureDrugs.KK090, dexa: { use: 'include', place: 'afterProc' } },
        KK062: { 리도카인: { use: 'include', place: 'ownLine' }, dexa: { use: 'exclude', label: '덱사' } },
      },
    })
    expect(validatePhrases(written(sent)).ok).toBe(true)
  })

  it('AC-9413.4: 이미 그 값이면 쓰지 않고, 고른 것이 없으면 읽지도 않는다', async () => {
    const server = serverPhrases()
    server.procedureDrugs = { ...server.procedureDrugs, KK090: { dexa: { use: 'include', place: 'afterProc' } } }
    const same = scriptedSb([rowOf(server)])
    expect(await saveDrugChoice(same.sb, [{ proc: 'KK090', drug: 'dexa', use: 'include' }])).toBe('ok')
    expect(writes(same.sent)).toEqual([])
    const none = scriptedSb([])
    expect(await saveDrugChoice(none.sb, [])).toBe('ok')
    expect(none.sent).toEqual([])
  })

  it('AC-9413.4: 넣기·빼기 밖의 값이나 빈 이름이면 보내지 않고 failed, 실패하면 던지지 않고 failed다(E-SETTINGS-FAILED 안내는 화면이)', async () => {
    for (const pick of [{ proc: 'KK090', drug: 'dexa', use: 'keep' }, { proc: '', drug: 'dexa', use: 'include' }, { proc: 'KK090', drug: ' ', use: 'exclude' }]) {
      const { sb, sent } = scriptedSb([rowOf(serverPhrases())])
      expect(await saveDrugChoice(sb, [pick as never])).toBe('failed')
      expect(sent).toEqual([])
    }
    expect(await saveDrugChoice(scriptedSb(['throw']).sb, [{ proc: 'KK090', drug: 'dexa', use: 'include' }])).toBe('failed')
    expect(await saveDrugChoice(scriptedSb([rowOf(serverPhrases()), { error: { message: SECRET_MESSAGE } }]).sb, [{ proc: 'KK090', drug: 'dexa', use: 'exclude' }])).toBe('failed')
  })

  it('AC-9413.4·AC-9301.1: 학습 저장과 같은 줄에 서서 앞 것이 쓴 뒤에 다시 읽는다(서로 바꾼 칸을 덮지 않는다)', async () => {
    const a = learnRule({ id: 'l000000aa', left: 3 })
    const withMiss = serverPhrases([{ ...a, miss: 1 }])
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a])), { data: null }, rowOf(withMiss), { data: null }])
    const [saved, drug] = await Promise.all([saveLearnEdit(sb, edit({ misses: [a.id] })), saveDrugChoice(sb, [{ proc: 'KK090', drug: 'dexa', use: 'exclude' }])])
    expect([saved.ok, drug]).toEqual([true, 'ok'])
    expect(sent.map((s) => s.op)).toEqual(['select', 'update', 'select', 'update'])
    const last = (sent[3].body as { phrases: Phrases }).phrases
    expect(last.learned).toEqual([{ ...a, miss: 1 }])
    expect(last.procedureDrugs.KK090?.dexa).toEqual({ use: 'exclude' })
  })
})

describe('AC-9402.3 applyStyleChange: 레벨 글자 붙여 쓰기', () => {
  const tight = (on: boolean): StyleChange => ({
    field: 'levelTight' as StyleChange['field'],
    label: '레벨 글자 띄어쓰기',
    from: on ? 'L 4,5,6' : 'L4,5,6',
    to: on ? 'L4,5,6' : 'L 4,5,6',
    patch: { TPL: { ...ourClinicPhrases().TPL, levelTight: on } },
  })

  it('AC-9402.3: [모든 메모에]는 TPL.levelTight 칸 하나만 켜서 쓰고, 켬에서 빈칸을 넣은 고침이면 끔을 쓴다', async () => {
    const server = serverPhrases([learnRule()])
    const on = scriptedSb([rowOf(server), { data: null }])
    expect(await applyStyleChange(on.sb, tight(true))).toBe('ok')
    expect(written(on.sent)).toEqual({ ...server, TPL: { ...server.TPL, levelTight: true } })
    expect(validatePhrases(written(on.sent)).ok).toBe(true)
    const lit = { ...server, TPL: { ...server.TPL, levelTight: true } }
    const off = scriptedSb([rowOf(lit), { data: null }])
    expect(await applyStyleChange(off.sb, tight(false))).toBe('ok')
    expect(written(off.sent)).toEqual({ ...lit, TPL: { ...lit.TPL, levelTight: false } })
  })
})

// ── 저절로 학습 켜기·끄기와 더 안전한 학습 D(specs/claim-memo-tune design.md 11-5절, TASK-11) ──────────
// 되돌림 끄기는 고침 한 번의 쓰기(saveLearnEdit) 안에서 맨 먼저 하고, 반대 증거 후보 지우기(dropLearnWaits)는 끝냄마다 따로 한 번 쓴다.
// 학습 문장·코드는 지어낸 값이다. 서버로 가는 몸통은 phrases 한 칸이고, 학습·후보 칸은 design.md 2절 모양뿐이다

describe('AC-9416.3 saveLearnEdit: 원래 글로 되돌리면 그 학습을 바로 끈다', () => {
  it('AC-9416.3: reverted의 켜진 학습은 잇달아 고침을 기다리지 않고 바로 끈다(on 거짓·꺼진 까닭 reverted·잇달아 고침 칸 지움, 지우지 않음)', async () => {
    const a = learnRule({ id: 'l000000aa', miss: 1, left: 2, used: addDays(TODAY, -4) })
    const b = learnRule({ id: 'l000000bb', from: 'SNB', on: false, off: 'edited' })
    const c = learnRule({ id: 'l000000cc', from: 'IA {부위}' })
    const fresh = learnRule({ id: 'l000000dd', from: 'TPI {부위}' })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a, b, c, fresh])), { data: null }])
    const result = await saveLearnEdit(sb, edit({ reverted: [a.id, a.id, b.id, fresh.id, 'l99999999'] }))
    expect(sent.map((s) => s.op)).toEqual(['select', 'update'])
    expect(Object.keys(sent[1].body as object)).toEqual(['phrases'])
    const next = written(sent)!
    expect(next.learned).toEqual([{ ...without(a, 'miss'), on: false, off: 'reverted' }, b, c, { ...fresh, on: false, off: 'reverted' }])
    expect(next.learned![0]).not.toHaveProperty('miss')
    expect(validatePhrases(next).ok).toBe(true)
    // 이미 꺼진 학습(b)·없는 번호는 세지 않는다. 겹친 번호는 한 번
    expect(result).toEqual({ ok: true, phrases: next, waited: 0, learned: [], off: [], reverted: [a.id, fresh.id], undo: { rules: [a, fresh], added: [], waits: [], waitAdded: [] } })
  })

  it('AC-9416.3: 되돌릴 켜진 학습이 없으면(이미 꺼짐·없는 번호·빈 목록) 쓰지 않고 결과에 reverted 칸이 없다', async () => {
    for (const reverted of [['l000000bb', 'l99999999'], []]) {
      const { sb, sent } = scriptedSb([rowOf(serverPhrases([learnRule({ id: 'l000000bb', on: false, off: 'edited' })]))])
      const result = await saveLearnEdit(sb, edit({ reverted }))
      expect(writes(sent)).toEqual([])
      expect(result).toMatchObject({ ok: true, waited: 0, learned: [], off: [] })
      expect(result).not.toHaveProperty('reverted')
    }
  })

  it('AC-9416.3: reverted 칸이 없는 고침(옛 모양)은 지금 그대로다(결과에 reverted 칸 없음)', async () => {
    const a = learnRule({ id: 'l000000aa' })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a])), { data: null }])
    const result = await saveLearnEdit(sb, { seen: [], misses: [a.id], sameVisit: [] })
    expect(written(sent)!.learned).toEqual([{ ...a, miss: 1 }])
    expect(result).not.toHaveProperty('reverted')
  })
})

describe('AC-9416.4 되돌림 끄기 → 잇달아 고침 → 후보·승격 차례(쓰기 한 번)', () => {
  it('AC-9416.4: 되돌린 학습은 잇달아 고침에 들지 않는다(같은 번호가 misses에 있어도 꺼진 까닭은 reverted, off에 없음). 다른 학습의 잇달아 고침은 그대로 센다', async () => {
    const a = learnRule({ id: 'l000000aa', miss: 1 })
    const b = learnRule({ id: 'l000000bb', from: 'SNB', miss: 1 })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a, b])), { data: null }])
    const result = await saveLearnEdit(sb, edit({ misses: [a.id, b.id], reverted: [a.id] }))
    expect(written(sent)!.learned).toEqual([
      { ...without(a, 'miss'), on: false, off: 'reverted' },
      { ...without(b, 'miss'), on: false, off: 'edited' },
    ])
    expect(result).toMatchObject({ ok: true, off: [b.id], reverted: [a.id], undo: { rules: [a, b] } })
  })

  it('AC-9416.4: 되돌림과 다른 줄의 학습할 고침이 한 고침에 함께 있으면 한 번에 쓴다(되돌린 학습은 꺼지고 다른 줄은 후보)', async () => {
    const a = learnRule({ id: 'l000000aa', from: 'IA {부위}' })
    const { sb, sent } = scriptedSb([rowOf(serverPhrases([a])), { data: null }])
    const result = await saveLearnEdit(sb, edit({ seen: [seenRule()], reverted: [a.id] }))
    expect(sent.map((s) => s.op)).toEqual(['select', 'update'])
    const next = written(sent)!
    expect(next.learned).toEqual([{ ...a, on: false, off: 'reverted' }])
    expect(next.learnWait).toEqual([expect.objectContaining({ from: 'MBB {레벨} {좌우}', made: TODAY })])
    expect(validatePhrases(next).ok).toBe(true)
    expect(result).toMatchObject({ ok: true, waited: 1, learned: [], off: [], reverted: [a.id] })
  })

  it('AC-9416.4: 같은 고침이 되돌린 학습과 같은 자리(할 일·줄 틀·앞 줄 틀·조건)를 다시 가르쳐 승격하면 다시 켜지고(꺼진 까닭 지움) reverted에 들지 않는다', async () => {
    const l = learnRule({ id: 'l000000aa', when: LINE_WHEN(), to: 'MBB {레벨} {좌우} 옛 문장', left: 1, used: addDays(TODAY, -2) })
    const wait = waitRule()
    const { sb, sent } = scriptedSb([rowOf(withWaits([l], [wait])), { data: null }])
    const result = await saveLearnEdit(sb, edit({ seen: [seenRule()], reverted: [l.id] }))
    const [rule] = written(sent)!.learned!
    expect(rule).toEqual({ ...l, to: 'MBB {레벨} {좌우} 시행함', on: true, left: 3, used: TODAY })
    expect(rule).not.toHaveProperty('off')
    expect(written(sent)!.learnWait).toEqual([])
    expect(result).toMatchObject({ ok: true, learned: [l.id], off: [], undo: { rules: [l], added: [], waits: [wait] } })
    expect(result).not.toHaveProperty('reverted')
  })

  it('AC-9416.4·AC-9407.3: [이번만 고친 거예요](undoLearnEdit)는 되돌림 끄기도 고치기 전 값(켜짐·잇달아 고침·남은 확인·마지막 쓴 날)으로 돌린다', async () => {
    const a = learnRule({ id: 'l000000aa', miss: 1, left: 2, used: addDays(TODAY, -4) })
    const b = learnRule({ id: 'l000000bb', from: 'SNB' })
    const first = scriptedSb([rowOf(serverPhrases([a, b])), { data: null }])
    const saved = await saveLearnEdit(first.sb, edit({ seen: [seenRule()], reverted: [a.id] }))
    if (!saved.ok) throw new Error('저장 실패')
    expect(saved.reverted).toEqual([a.id])
    const { sb, sent } = scriptedSb([rowOf(saved.phrases), { data: null }])
    expect((await undoLearnEdit(sb, saved.undo)).ok).toBe(true)
    expect(written(sent)!.learned).toEqual([a, b])
    expect(written(sent)!.learnWait).toEqual([])
  })
})

describe('AC-9416.1·AC-9416.2 dropLearnWaits: 반대 증거로 후보 지우기', () => {
  it('AC-9416.1: 서버 값을 다시 읽어 그 번호의 후보만 지우고 phrases 한 칸만 쓴다(학습·다른 후보·다른 칸은 서버 값 그대로, 후보 모양 칸뿐)', async () => {
    const drop = waitRule({ id: 'w0000000a' })
    const other = waitRule({ id: 'w0000000b', from: 'SNB {좌우}' })
    const last = waitRule({ id: 'w0000000c', from: 'IA {부위}', kind: 'remove', to: '' })
    const server = withWaits([learnRule()], [drop, other, last])
    const { sb, sent } = scriptedSb([rowOf(server), { data: null }])
    expect(await dropLearnWaits(sb, [drop.id, drop.id, last.id])).toBe('ok')
    expect(sent.map(({ op, columns, filters }) => ({ op, columns, filters }))).toEqual([
      { op: 'select', columns: 'hospital_id, phrases', filters: [] },
      { op: 'update', columns: undefined, filters: [['hospital_id', HOSPITAL_ID]] },
    ])
    expect(Object.keys(sent[1].body as object)).toEqual(['phrases'])
    const next = written(sent)!
    expect(next).toEqual({ ...server, learnWait: [other] })
    for (const wait of next.learnWait!) expect(Object.keys(wait).sort()).toEqual(WAIT_KEYS)
    expect(validatePhrases(next).ok).toBe(true)
  })

  it('AC-9416.2: 번호가 비면 읽지도 않는다. 서버에 그 번호의 후보가 없으면(후보 칸 없음·병원 문구 줄 없음 포함) 쓰지 않고 ok다', async () => {
    const none = scriptedSb([])
    expect(await dropLearnWaits(none.sb, [])).toBe('ok')
    expect(none.sent).toEqual([])
    for (const step of [rowOf(withWaits([learnRule()], [waitRule()])), rowOf(serverPhrases([learnRule()])), { data: null }]) {
      const { sb, sent } = scriptedSb([step])
      expect(await dropLearnWaits(sb, ['w99999999'])).toBe('ok')
      expect(sent.map((s) => s.op)).toEqual(['select'])
    }
  })

  it.each([
    ['다시 읽기 실패', ['throw']],
    ['다시 읽기 오류', [{ error: { message: SECRET_MESSAGE } }]],
    ['쓰기 오류', [rowOf(withWaits([], [waitRule()])), { error: { message: SECRET_MESSAGE } }]],
  ] as [string, Step[]][])('AC-9416.1: %s면 failed이고 던지지 않는다(메모 일은 막지 않는다)', async (_name, steps) => {
    expect(await dropLearnWaits(scriptedSb(steps).sb, ['w0000000a'])).toBe('failed')
  })

  it('AC-9416.1·AC-9301.1: 학습 저장과 같은 줄에 서서 앞 것이 쓴 뒤에 다시 읽는다(서로 바꾼 칸을 덮지 않는다)', async () => {
    const a = learnRule({ id: 'l000000aa' })
    const wait = waitRule({ id: 'w0000000b', from: 'SNB {좌우}' })
    const afterEdit = withWaits([{ ...a, miss: 1 }], [wait])
    const { sb, sent } = scriptedSb([rowOf(withWaits([a], [wait])), { data: null }, rowOf(afterEdit), { data: null }])
    const [saved, dropped] = await Promise.all([saveLearnEdit(sb, edit({ misses: [a.id] })), dropLearnWaits(sb, [wait.id])])
    expect([saved.ok, dropped]).toEqual([true, 'ok'])
    expect(sent.map((s) => s.op)).toEqual(['select', 'update', 'select', 'update'])
    const last = (sent[3].body as { phrases: Phrases }).phrases
    expect(last.learned).toEqual([{ ...a, miss: 1 }])
    expect(last.learnWait).toEqual([])
  })
})

// ── 보는 중 관리자 병원 문구 저장(specs/memo-book design.md 6-2, AC-10505.2) ──────────────
// 정의자 함수 하나만 부른다. 관리자 · 보기 확인 · 인자 검사는 함수가 한다(supabase/memoBook.rls.test.ts가 증명)
describe('AC-10505.2 adminSavePhrases: 보는 의원 병원 문구만 정의자 함수로', () => {
  type RpcCall = { fn: string; args: unknown }
  function fakeRpc(answer: { data?: unknown; error?: unknown } | 'throw' = {}) {
    const calls: RpcCall[] = []
    const tables: string[] = []
    const sb = {
      rpc: (fn: string, args: unknown) => {
        calls.push({ fn, args })
        if (answer === 'throw') return Promise.reject(new Error(SECRET_MESSAGE))
        return Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null })
      },
      from: (table: string) => {
        tables.push(table)
        throw new Error('표를 바로 부르면 안 된다')
      },
    }
    return { sb: sb as unknown as SupabaseClient, calls, tables }
  }
  const PHRASES = { TPL: { main: '{부위} 가짜 문구' }, CODEMAP: {}, CODEMAP_DEL: [] }

  it("AC-10505.2: rpc('admin_save_hospital_phrases', { p_phrases }) 한 번만 부르고 표(상병 연결표 · 입력 방식)는 건드리지 않는다", async () => {
    const { sb, calls, tables } = fakeRpc()
    await expect(adminSavePhrases(sb, PHRASES)).resolves.toBeUndefined()
    expect(calls).toEqual([{ fn: 'admin_save_hospital_phrases', args: { p_phrases: PHRASES } }])
    expect(tables).toEqual([])
  })

  it.each([
    ['DB가 오류로 답함(관리자 아님 · 보는 중 아님 42501)', { error: { code: '42501', message: SECRET_MESSAGE } }],
    ['DB가 오류로 답함(모양 22023)', { error: { code: '22023', message: SECRET_MESSAGE } }],
    ['네트워크 실패', 'throw'],
  ] as const)('AC-10505.2: 실패(%s)는 지금처럼 E-SETTINGS-FAILED로 던진다', async (_name, answer) => {
    expectSettingsFailed(await failure(adminSavePhrases(fakeRpc(answer).sb, PHRASES)))
  })
})

// ── 사람이 정한 칸 적기(specs/memo-auto design.md 8-3, AC-10708.6) ──────────────
// 병원 문구 쓰기가 성공한 뒤에만 noteHandSave(sb, 전, 뒤, via)를 한 번 부른다. 적기 실패는 삼키고, 셈 저장은 적지 않는다
describe('AC-10708.6 저장 함수마다 성공 뒤 via가 맞는 noteHandSave 한 번', () => {
  const note = vi.mocked(noteHandSave)
  beforeEach(() => {
    note.mockReset()
    note.mockResolvedValue(undefined)
  })
  const PHRASES = { TPL: { main: '{부위} 가짜 문구' }, CODEMAP: {}, CODEMAP_DEL: [] }
  const BEFORE = { TPL: { main: '{부위} 전 문구' }, CODEMAP: {}, CODEMAP_DEL: [] }
  function rpcSb(answer: { error?: unknown } = {}) {
    const calls: string[] = []
    const sb = {
      rpc: (fn: string) => {
        calls.push(fn)
        return Promise.resolve({ data: null, error: answer.error ?? null })
      },
    }
    return { sb: sb as unknown as SupabaseClient, calls }
  }

  it("AC-10708.6: 설정 [저장] writeHospitalSettings에 before를 넘기면 저장 뒤 via 'settings'로 적는다", async () => {
    const { sb, calls } = fakeSb()
    let seen: string[] = []
    note.mockImplementation(async () => {
      seen = calls.map((call) => call.op)
    })
    await writeHospitalSettings(sb, { phrases: PHRASES, dxLinks: [] }, { before: BEFORE })
    expect(note.mock.calls).toEqual([[sb, BEFORE, PHRASES, 'settings']])
    expect(seen).toEqual(['upsert'])
  })

  it('AC-10708.6: before 없이 부르는 지금 곳은 그대로 — 적지 않는다. 저장 실패면 적지 않고 지금처럼 던진다', async () => {
    const { sb, calls } = fakeSb()
    await writeHospitalSettings(sb, { phrases: PHRASES, dxLinks: [] })
    expect(calls).toHaveLength(1)
    expect(note).not.toHaveBeenCalled()
    expectSettingsFailed(await failure(writeHospitalSettings(fakeSb({ upsert: 'throw' }).sb, { phrases: PHRASES, dxLinks: [] }, { before: BEFORE })))
    expect(note).not.toHaveBeenCalled()
  })

  it("AC-10708.6: 관리자 [저장] adminSavePhrases에 before를 넘기면 via 'admin', 없으면 적지 않는다", async () => {
    const one = rpcSb()
    await adminSavePhrases(one.sb, PHRASES, { before: BEFORE })
    expect(one.calls).toEqual(['admin_save_hospital_phrases'])
    expect(note.mock.calls).toEqual([[one.sb, BEFORE, PHRASES, 'admin']])
    note.mockClear()
    await adminSavePhrases(rpcSb().sb, PHRASES)
    expect(note).not.toHaveBeenCalled()
    expectSettingsFailed(await failure(adminSavePhrases(rpcSb({ error: { code: '42501' } }).sb, PHRASES, { before: BEFORE })))
    expect(note).not.toHaveBeenCalled()
  })

  it("AC-10708.6: 처음 질문 startHospitalSettings는 성공하면 via 'first-run'(전 = 기본 문구와 견줌), 실패면 적지 않는다", async () => {
    const { sb } = scriptedSb([{ data: null }, { data: null }])
    expect(await startHospitalSettings(sb, NEUTRAL)).toBe('ok')
    expect(note.mock.calls).toEqual([[sb, null, NEUTRAL, 'first-run']])
    note.mockClear()
    expect(await startHospitalSettings(scriptedSb(['throw']).sb, NEUTRAL)).toBe('failed')
    expect(note).not.toHaveBeenCalled()
  })

  it("AC-10708.6: saveLearned([앞으로도 이렇게] · 학습 창 [저장])는 쓴 뒤 via 'learn'으로 서버에서 읽은 값 → 쓴 값을 적는다", async () => {
    const server = serverPhrases([learnRule({ id: 'l000000aa', from: 'SNB' })])
    const { sb, sent } = scriptedSb([rowOf(server), { data: null }])
    let opsAtNote: string[] = []
    note.mockImplementation(async () => {
      opsAtNote = sent.map((call) => call.op)
    })
    const result = await saveLearned(sb, { add: [draft()] })
    expect(result.ok).toBe(true)
    expect(note.mock.calls).toEqual([[sb, server, written(sent), 'learn']])
    expect(opsAtNote).toEqual(['select', 'update'])
  })

  it('AC-10708.6: 병원 문구 줄이 없어 처음 만들면 전은 null(기본 문구와 견줌)이고 한 번만 적는다(처음 질문으로 또 적지 않음)', async () => {
    const { sb, sent } = scriptedSb([{ data: null }, { data: null }, { data: null }])
    expect((await saveLearned(sb, { add: [draft()] })).ok).toBe(true)
    expect(sent.map((call) => call.op)).toEqual(['select', 'select', 'insert'])
    expect(note.mock.calls).toEqual([[sb, null, written(sent), 'learn']])
  })

  it("AC-10708.6: saveLearnEdit은 바로 학습(now)일 때만 via 'first-learn'으로 적고, 후보 → 학습(끈 병원)은 적지 않는다", async () => {
    const plain = scriptedSb([rowOf(withWaits([], [waitRule()])), { data: null }])
    expect((await saveLearnEdit(plain.sb, edit({ seen: [seenRule()] }))).ok).toBe(true)
    expect(writes(plain.sent)).toHaveLength(1)
    expect(note).not.toHaveBeenCalled()
    const rule = learnRule()
    const now = scriptedSb([rowOf(serverPhrases([rule])), { data: null }])
    expect((await saveLearnEdit(now.sb, edit({ misses: [rule.id] }), { now: true })).ok).toBe(true)
    expect(note.mock.calls).toEqual([[now.sb, serverPhrases([rule]), written(now.sent), 'first-learn']])
  })

  it("AC-10708.6: 학습 되돌리기 revertLearned · undoLearnEdit은 via 'revert-learn'", async () => {
    const rule = learnRule()
    const one = scriptedSb([rowOf(serverPhrases([rule])), { data: null }])
    expect((await revertLearned(one.sb, { added: [rule.id], before: [] })).ok).toBe(true)
    const undo: LearnUndo = { rules: [], added: [rule.id], waits: [], waitAdded: [] }
    const two = scriptedSb([rowOf(serverPhrases([rule])), { data: null }])
    expect((await undoLearnEdit(two.sb, undo)).ok).toBe(true)
    expect(note.mock.calls.map((call) => [call[0], call[3]])).toEqual([
      [one.sb, 'revert-learn'],
      [two.sb, 'revert-learn'],
    ])
    expect(note.mock.calls[0][2]).toEqual(written(one.sent))
  })

  it("AC-10708.6: [모든 메모에] applyStyleChange는 via 'style', 약 [앞으로도] saveDrugChoice는 via 'drug'", async () => {
    const style: StyleChange = { field: 'sideStyle', label: '좌우 표기', from: 'Lt', to: '좌측', patch: { TPL: { ...ourClinicPhrases().TPL, sideStyle: 'ko' } } }
    const one = scriptedSb([rowOf(serverPhrases()), { data: null }])
    expect(await applyStyleChange(one.sb, style)).toBe('ok')
    const two = scriptedSb([rowOf(serverPhrases()), { data: null }])
    expect(await saveDrugChoice(two.sb, [{ proc: 'KK090', drug: 'dexa', use: 'include' }])).toBe('ok')
    expect(note.mock.calls).toEqual([
      [one.sb, serverPhrases(), written(one.sent), 'style'],
      [two.sb, serverPhrases(), written(two.sent), 'drug'],
    ])
  })

  it('AC-10708.6: 바뀐 것이 없어 쓰지 않았거나(same) 저장이 실패하면 적지 않는다', async () => {
    const style: StyleChange = { field: 'sideStyle', label: '좌우 표기', from: 'Lt', to: '좌측', patch: { TPL: { ...ourClinicPhrases().TPL, sideStyle: 'ko' } } }
    const same = scriptedSb([rowOf({ ...serverPhrases(), TPL: { ...ourClinicPhrases().TPL, sideStyle: 'ko' } })])
    expect(await applyStyleChange(same.sb, style)).toBe('ok')
    expect(await saveLearned(scriptedSb([rowOf(serverPhrases()), { error: { message: SECRET_MESSAGE } }]).sb, { add: [draft()] })).toMatchObject({ ok: false })
    expect(await saveLearned(scriptedSb([]).sb, { add: [draft({ to: PHONE })] })).toMatchObject({ ok: false, code: 'E-LEARN-PERSONAL' })
    expect(note).not.toHaveBeenCalled()
  })

  it('AC-10708.6: 셈 저장(tickLearned · noteLearnDone · dropLearnWaits · addLearnKinds)은 적지 않는다', async () => {
    const rule = learnRule({ left: 3 })
    expect(await tickLearned(scriptedSb([rowOf(serverPhrases([rule])), { data: null }]).sb, [rule.id], 'done')).toBe('ok')
    expect(await noteLearnDone(scriptedSb([rowOf(serverPhrases([rule])), { data: null }]).sb, [rule.id], TODAY)).toBe('ok')
    expect(await dropLearnWaits(scriptedSb([rowOf(withWaits([], [waitRule()])), { data: null }]).sb, ['w0000000a'])).toBe('ok')
    expect(await addLearnKinds(scriptedSb([rowOf(serverPhrases()), { data: null }]).sb, ['LA358|lumbar'])).toBe('ok')
    expect(note).not.toHaveBeenCalled()
  })

  it('AC-10708.6: 적기가 실패해도(던져도) 원래 저장은 성공이다', async () => {
    note.mockRejectedValue(new Error(SECRET_MESSAGE))
    expect((await saveLearned(scriptedSb([rowOf(serverPhrases()), { data: null }]).sb, { add: [draft()] })).ok).toBe(true)
    await expect(writeHospitalSettings(fakeSb().sb, { phrases: PHRASES, dxLinks: [] }, { before: BEFORE })).resolves.toBeUndefined()
    expect(await startHospitalSettings(scriptedSb([{ data: null }, { data: null }]).sb, NEUTRAL)).toBe('ok')
    expect(note).toHaveBeenCalledTimes(3)
  })
})

describe('AC-18001.2 applyStyleChange: 바뀐 글이 개인정보 모양이면 서버를 부르지 않는다', () => {
  const fixed = (to: string): StyleChange => ({
    field: 'fixedPhrases',
    label: '고정 문구',
    from: 'C-arm guide 하에',
    to,
    patch: { TPL: { ...ourClinicPhrases().TPL, fixedPhrases: [{ token: 'C-arm', text: to, on: true }] } },
  })

  it.each(['C-arm guide 하에 연락 010-1234-5678', 'C-arm guide 하에 900101-1234567', 'C-arm guide 하에 a.b@clinic.kr'])('AC-18001.2: %s면 읽지도 쓰지도 않고 failed', async (to) => {
    const { sb, sent } = scriptedSb([])
    expect(await applyStyleChange(sb, fixed(to))).toBe('failed')
    expect(sent).toEqual([])
  })
})
