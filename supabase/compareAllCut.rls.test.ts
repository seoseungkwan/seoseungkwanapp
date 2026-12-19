import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SPECS as OPS_SPECS } from '@/components/admin/compare/stats/cells/ops'
import { PATIENT_SPECS } from '@/components/admin/compare/stats/cells/patients'
import { PEOPLE_SPECS } from '@/components/admin/compare/stats/cells/people'
import { RETENTION_SPECS } from '@/components/admin/compare/stats/cells/retention'
import { SPECS as REVENUE_SPECS } from '@/components/admin/compare/stats/cells/revenue'
import { SPECS as RX_SPECS } from '@/components/admin/compare/stats/cells/rx'
import { SPECS as SUMMARY_SPECS } from '@/components/admin/compare/stats/cells/summary'
import type { Span } from '@/components/admin/compare/stats/period'
import { comparePlan, stepsOf, type ReadStep } from '@/components/admin/compare/stats/plan'
import { compareReady } from '@/components/admin/compare/stats/source'
import { cardOf, exceptionsOf, faceOf, partsOf, tabBoard, testClinic, TEST_TODAY, type ClinicName, type FakeClinic, type TabException } from '@/components/admin/compare/stats/testParts'
import type { CardSpec, CellInput, HospitalState } from '@/components/admin/compare/stats/types'
import { BOARD_ITEMS, BOARD_TABS, itemById } from '@/components/stats/board/registry'
import { monthTrend, rateSummary } from '@/lib/calendar/counts'
import { validateDayPayload } from '@/lib/payload/validate'
import { readAdminRows } from '@/lib/storage/adminRows'
import { readCompareRows, readSnapshotPart, type SnapshotPartName } from '@/lib/storage/compareRows'
import { savedOf } from '@/lib/storage/snapshots'
import type { CalCountRow } from '@/types/calendar'
import type { SavedSnapshotRow, SnapshotKey } from '@/types/snapshot'
import type { BoardTabId, CardModel, ItemId, TableModel } from '@/types/statsBoard'

// 의원 비교에 통계 전부 — SQL로 자른 조각과 통계 탭 숫자가 같은지(spec compare-all TASK-18, AC-12506.1 · AC-12502.3 · AC-12502.5 · AC-12503.3 · AC-12503.4).
// 진짜 Postgres(PGlite, WASM)에 지금 모든 migration → 이 기능 파일 두 번을 돌리고, 지어낸 의원 넷(testParts.ts)의 표 줄과 통째 저장본을 넣는다.
// 비교 길 = 화면이 부르는 그대로: comparePlan이 정한 부름을 앱의 읽기 함수(readAdminRows · readCompareRows · readSnapshotPart)로 관리자가 불러
// compareReady에 넣는다(서버 답을 흉내 내지 않는다). 통계 탭 길 = 표에서 통째로 읽은 저장본 · 날 줄로 만든 자료(tabBoard). 카드 89개를 견준다.
// 다른 것은 testParts.ts TAB_EXCEPTIONS 여덟뿐이다. 어긋나면 SQL이 남기는 칸(design.md §4-3)이나 source.ts를 고친다 — 예외를 늘리지 않는다.
// 실제 Supabase에는 붙지 않는다. 의원 · 원장님 · 직원 이름과 숫자는 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261212000000_compare_all.sql'
const MIGRATION = read(`./migrations/${FILE_NAME}`)
const CHAIN_NAMES = readdirSync(fileOf('./migrations/'))
  .filter((name) => name.endsWith('.sql') && name < FILE_NAME)
  .sort()

// Supabase가 미리 갖춘 것(역할 · auth · storage)만 흉내 낸다 — compareAll.rls.test.ts와 같은 글
const SUPABASE_MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;

  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (
    id uuid primary key,
    email text,
    last_sign_in_at timestamptz,
    raw_app_meta_data jsonb not null default '{}',
    email_confirmed_at timestamptz
  );
  create function auth.jwt() returns jsonb language sql stable
    as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;

  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (
    id text primary key,
    name text not null,
    owner uuid,
    created_at timestamptz default now(),
    updated_at timestamptz default now(),
    public boolean default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    owner uuid default auth.uid(),
    created_at timestamptz default now(),
    updated_at timestamptz default now(),
    metadata jsonb,
    unique (bucket_id, name)
  );
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on table storage.buckets, storage.objects to anon, authenticated;
  create function storage.foldername(name text) returns text[] language plpgsql as $$
  declare _parts text[];
  begin
    select string_to_array(name, '/') into _parts;
    return _parts[1:array_length(_parts, 1) - 1];
  end $$;
`

const SLOW = 600_000
type Json = Record<string, unknown>
type Ready = Extract<HospitalState, { kind: 'ready' }>

// ── 지어낸 의원 → 표 줄 ───────────────────────────────────────

/** 글에서 늘 같은 uuid(표의 번호 칸) */
function uuidOf(text: string): string {
  const hex = createHash('sha256').update(text).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}
const NAMES = ['many', 'single', 'late', 'uis'] as const satisfies readonly ClinicName[]
const ADMIN = uuidOf('관리자')
const ownerOf = (name: ClinicName) => (name === 'many' ? ADMIN : uuidOf(`원장|${name}`))

/** testParts.ts 의원의 번호 칸을 표가 받는 uuid로 바꾼 것. 예약 아홉에 하나는 구글에서 변경 색이 됨(처음 자리가 있는 것 · 없는 것 모두) */
function dbClinic(name: ClinicName): FakeClinic {
  const clinic = testClinic(name)
  const id = (text: string) => uuidOf(`${name}|${text}`)
  const ofStaff = <T extends { staffId: string }>(row: T): T => ({ ...row, staffId: id(row.staffId) })
  const { block, pt } = clinic.sunapGroups
  return {
    ...clinic,
    hospital: { ...clinic.hospital, id: id('의원') },
    groups: clinic.groups.map((group) => ({ ...group, id: id(group.id ?? group.name) })),
    sunapGroups: { block: block === null ? null : id(block), pt: pt === null ? null : id(pt) },
    members: clinic.members.map((one) => ({ ...one, id: id(one.id) })),
    plans: clinic.plans.map(ofStaff),
    changes: clinic.changes.map(ofStaff),
    leaves: clinic.leaves.map(ofStaff),
    payLines: clinic.payLines.map((line) => ({ ...line, staffId: line.staffId === null ? null : id(line.staffId) })),
    appts: clinic.appts.map((appt, i) => ({ ...appt, gMoved: i % 9 === 0 })),
  }
}
/** 앱 칸 이름 → 표 칸 이름 */
const toColumns = (row: object): Json => Object.fromEntries(Object.entries(row).map(([key, value]) => [key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`), value]))

/** 표마다 넣을 줄(넣는 차례 = 앞 표를 가리키는 차례) */
function tablesOf(name: ClinicName, clinic: FakeClinic): [string, Json[]][] {
  const category = uuidOf(`${name}|분류`)
  return [
    ['clinic_profiles', [{ hours: clinic.hours, emr: clinic.emr }]],
    ['stats_rx_groups', clinic.groups.map(({ id, name: label, codes, out, cond, sortOrder }) => ({ id, name: label, codes, out_codes: out, cond, sort_order: sortOrder }))],
    ['stats_days', clinic.days.map((row) => ({ day: row.day, partial: row.partial, source: clinic.emr, payload: row }))],
    ['stats_snapshots', clinic.snapshots.map(({ key, part, asOf, span, sig, body, updatedAt }) => ({ period_key: key, part, as_of: asOf, span, sig, body, updated_at: updatedAt }))],
    ['sales_days', clinic.sales.map(({ date, ...row }) => ({ day: date, ...toColumns(row) }))],
    ['sales_day_codes', clinic.dayCodes.map(([day, code, count, amount]) => ({ day, code, count, amount }))],
    ['sales_codes', clinic.monthCodes.map((row) => ({ ...row, month: `${row.month}-01` }))],
    ['stats_goals', clinic.goals.map(toColumns)],
    ['stats_group_goals', clinic.groupGoals],
    ['stats_doctor_goals', clinic.doctorGoals.map(toColumns)],
    ['stats_ad_costs', clinic.adCosts],
    ['stats_rx_picks', clinic.picks],
    [
      'calendar_appts',
      clinic.appts.map(({ chart, day, staffId, staffName, kindId, kindName, status, auto, origDay, gMoved, createdAt }) => ({
        day,
        start_min: 600,
        len_min: 30,
        name: '지어낸이',
        chart: chart === null ? null : chart.slice(1),
        staff_id: staffId,
        staff_name: staffName,
        staff_mark: '가',
        kind_id: kindId,
        kind_name: kindName,
        status,
        auto,
        orig_day: origDay,
        orig_start: origDay === null ? null : 540,
        g_moved: gMoved,
        created_at: createdAt,
      })),
    ],
    ['sunap_settings', [{ block_group: clinic.sunapGroups.block, pt_group: clinic.sunapGroups.pt }]],
    ['sunap_days', clinic.sunapDays.map(({ day, closedAt, late, totals }) => ({ work_date: day, closed_at: closedAt, late, ...totals }))],
    ['staff_members', clinic.members.map(({ id, name: label, job, employment, hiredOn, leftOn }) => ({ id, name: label, job, employment, hired_on: hiredOn, left_on: leftOn }))],
    ['staff_pay_lines', clinic.payLines.map(({ month, staffId, amounts, incentives, adjust }) => ({ month, staff_id: staffId, amounts, incentives, adjust }))],
    ['staff_week_plans', clinic.plans.map(({ staffId, from, week, sat }) => ({ staff_id: staffId, from_day: from, week, sat_rotation: sat }))],
    [
      'staff_day_changes',
      clinic.changes.map(({ staffId, day, shift, memo }) => ({ staff_id: staffId, day, start_min: shift?.start ?? null, end_min: shift?.end ?? null, lunch_from: shift?.lunchFrom ?? null, lunch_to: shift?.lunchTo ?? null, memo })),
    ],
    ['staff_leaves', clinic.leaves.map(({ groupId, staffId, day, kind, part, paid, memo }) => ({ group_id: uuidOf(`${name}|${groupId}`), staff_id: staffId, day, kind, part, paid, memo }))],
    ['inventory_categories', [{ id: category, name: '분류' }]],
    ['inventory_items', clinic.items.map(({ name: label, unit, unitPrice, bitCode, hidden }) => ({ category_id: category, name: label, unit, unit_price: unitPrice, bit_code: bitCode, hidden }))],
  ]
}

// ── 심기 · 읽기 ───────────────────────────────────────────────

let db: PGlite
const clinics = {} as Record<ClinicName, FakeClinic>

async function operator() {
  await db.exec('reset role; reset request.jwt.claims')
}
async function becomeAdmin() {
  await operator()
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: ADMIN })])
  await db.exec('set role authenticated')
}
async function put(table: string, rows: readonly Json[]) {
  const SIZE = table === 'stats_snapshots' ? 10 : 1000
  for (let i = 0; i < rows.length; i += SIZE) {
    const columns = Object.keys(rows[0]!).join(', ')
    await db.query(`insert into public.${table} (${columns}) select ${columns} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`, [JSON.stringify(rows.slice(i, i + SIZE))])
  }
}

async function seedClinic(name: ClinicName) {
  const clinic = dbClinic(name)
  const { id, name: label } = clinic.hospital
  await db.query('insert into auth.users (id) values ($1)', [ownerOf(name)])
  await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, $3, '지어낸이', 'a@fake.test', 'approved')`, [id, ownerOf(name), label])
  for (const [table, rows] of tablesOf(name, clinic)) {
    // 지난 예약을 지우는 트리거는 실제 시계를 본다 — 시험의 오늘과 달라 끈다
    if (table === 'calendar_appts') await db.exec('set session_replication_role = replica')
    await put(table, rows.map((row) => ({ hospital_id: id, ...row })))
    await db.exec('set session_replication_role = origin')
  }
  // 통계 탭 길은 표에서 통째로 읽은 줄을 쓴다(jsonb를 거친 차례까지 실제와 같게)
  const days = await db.query<{ payload: unknown }>('select payload from public.stats_days where hospital_id = $1 order by day', [id])
  const saved = await db.query<{ row: unknown }>(
    `select jsonb_build_object('period_key', period_key, 'part', part, 'as_of', as_of, 'span', span, 'sig', sig, 'body', body, 'updated_at', updated_at) as row
     from public.stats_snapshots where hospital_id = $1 order by period_key, part`,
    [id],
  )
  clinics[name] = { ...clinic, days: days.rows.map(({ payload }) => validateDayPayload(payload)!), snapshots: saved.rows.flatMap(({ row }) => savedOf(row)) }
  expect(clinics[name].days).toHaveLength(clinic.days.length)
  expect(clinics[name].snapshots).toHaveLength(clinic.snapshots.length)
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SUPABASE_MOCK)
  const op = uuidOf('운영자')
  for (const name of CHAIN_NAMES) {
    // 관리자 여럿 migration은 붙이기 전에 주 관리자 후보(구글로 들어온 관리자) 하나를 본다
    if (name === '20261122000000_multi_admin.sql') {
      await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${op}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${op}');`)
    }
    await db.exec(read(`./migrations/${name}`))
  }
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)
  // 그 뒤 자르기 도우미를 고친 파일(신환 재방문 요일 칸, fresh-weekday AC-16603.1) — 운영과 같은 함수로 견준다
  await db.exec(read('./migrations/20261219100000_compare_cut_weekday.sql'))
  await db.exec('truncate auth.users cascade')
  for (const name of NAMES) await seedClinic(name)
  await db.query('insert into public.admins (user_id) values ($1)', [ADMIN])
  await becomeAdmin()
}, SLOW)

afterAll(async () => {
  await db.close()
})

const ARG_TYPES: Record<string, string> = { p_kind: 'text', p_hospital_ids: 'uuid[]', p_from: 'date', p_to: 'date', p_key: 'text', p_part: 'text' }
/** 앱이 부르는 rpc(함수, 인자).range(첫 줄, 끝 줄) → 같은 부름을 SQL로. 오류는 던진다(앱의 읽기 함수가 실패로 바꾼다) */
const client = {
  rpc: (fn: string, args: Json) => ({
    range: async (first: number, last: number) => {
      const names = Object.keys(args)
      const call = names.map((name, i) => `${name} => $${i + 1}::${ARG_TYPES[name]}`).join(', ')
      const values = names.map((name) => (Array.isArray(args[name]) ? `{${args[name].join(',')}}` : args[name]))
      const { rows } = await db.query(`select hospital_id, "row" from public.${fn}(${call}) limit ${last - first + 1} offset ${first}`, values)
      return { data: rows, error: null }
    },
  }),
} as unknown as Pick<SupabaseClient, 'rpc'>

/** 읽기 하나(화면의 useCompareStats가 부를 그대로) */
async function readStep(hospitalId: string, step: ReadStep): Promise<unknown[]> {
  if (step.fn === 'snapshot') return readSnapshotPart(hospitalId, step.key, step.part, { client })
  if (step.fn === 'compare') return readCompareRows(step.kind, hospitalId, step.from, step.to, { client })
  return (await readAdminRows(step.kind, [hospitalId], step.from, step.to, { client })).map(({ row }) => row)
}
type Kept = Map<string, unknown[]>
const kept: Kept = new Map()
/** 그 탭의 읽기를 모두 부른다. 같은 읽기(id)는 화면처럼 한 번만 */
async function readTab(clinic: FakeClinic, tab: BoardTabId, span: Span, memo: Kept = kept): Promise<{ steps: ReadStep[]; rowsOf: (step: ReadStep) => unknown[] }> {
  const keyOf = (step: ReadStep) => `${clinic.hospital.id}|${step.id}`
  const steps = stepsOf(comparePlan(tab, span, TEST_TODAY), clinic.emr)
  for (const step of steps) if (!memo.has(keyOf(step))) memo.set(keyOf(step), await readStep(clinic.hospital.id, step))
  return { steps, rowsOf: (step) => memo.get(keyOf(step))! }
}
const readyOf = (clinic: FakeClinic, span: Span, steps: readonly ReadStep[], rowsOf: (step: ReadStep) => unknown[]): Ready =>
  compareReady({ hospital: clinic.hospital, parts: partsOf(steps, rowsOf), span, today: TEST_TODAY })
/** 비교 길: 자른 조각으로 만든 의원 하나의 자료 */
async function cutTab(clinic: FakeClinic, tab: BoardTabId, span: Span, memo?: Kept): Promise<Ready> {
  const { steps, rowsOf } = await readTab(clinic, tab, span, memo)
  return readyOf(clinic, span, steps, rowsOf)
}

// ── 견주기 ────────────────────────────────────────────────────

const TABS = BOARD_TABS.map((tab) => tab.id)
const itemsOfTab = (tab: BoardTabId) => BOARD_ITEMS.filter((item) => item.tab === tab)
const month = (text: string): Span => ({ kind: 'month', month: text })
const LAST = month('2026-11')
const spanName = (span: Span) => (span.kind === 'month' ? span.month : span.kind)
const okCard = (model: CardModel) => {
  if (model.kind !== 'ok') throw new Error(`빈 카드: ${JSON.stringify(model)}`)
  return model
}
const CASES: [ClinicName, Span][] = [
  ...([LAST, { kind: 'q7d' }, { kind: 'q30d' }, { kind: 'q90d' }, { kind: 'q12m' }, { kind: 'ytd' }, month('2026-05')] as Span[]).map((span): [ClinicName, Span] => ['many', span]),
  ...([LAST, { kind: 'q30d' }, { kind: 'q12m' }] as Span[]).flatMap((span): [ClinicName, Span][] => [['single', span], ['late', span]]),
  ['uis', LAST],
  ['uis', { kind: 'q30d' }],
]
const NAMED = CASES.map(([name, span]) => [name, spanName(span), span] as const)

const LINE_LIMIT = 30 // 예외 ③ c22
/**
 * 카드 한 장에서 사람이 보는 것 모두: 얼굴(faceOf — 종류 · 큰 숫자 · 글 · 변화 · 첫 그림)에 위 네 칸 · 견줌 글 · 꼬리표 · 표 · 특수 부품 자료까지.
 * 예외 ⑦은 코드 찾기 목록(catalog)만, ③은 서른 줄 뒤만 뺀다
 */
function seenOf(model: CardModel, hows: readonly TabException['how'][]): unknown {
  if (model.kind !== 'ok') return model
  const { alt, compare, tags, table, viz } = model
  const data = viz?.kind === 'custom' ? { ...(viz.data as object), ...(hows.includes('fallback') ? { catalog: null } : {}) } : null
  const cut: TableModel = hows.includes('lines') ? { ...table, rows: table.rows.slice(0, LINE_LIMIT), rowKeys: table.rowKeys?.slice(0, LINE_LIMIT) } : table
  return { face: faceOf(model, hows), alt, compare, tags, table: cut, data }
}

/** 자른 조각으로 만든 카드와 통계 탭 카드가 다른 것 모두(예외는 testParts.ts 표 그대로) */
async function differences(name: ClinicName, span: Span, memo?: Kept): Promise<{ id: ItemId; compare: unknown; tab: unknown }[]> {
  const clinic = clinics[name]
  const real = tabBoard(clinic, span).data
  const same = tabBoard(clinic, span, { same: true }).data
  const found: { id: ItemId; compare: unknown; tab: unknown }[] = []
  for (const tab of TABS) {
    const mine = (await cutTab(clinic, tab, span, memo)).data
    for (const { id } of itemsOfTab(tab)) {
      const hows = exceptionsOf(id, span).map((one) => one.how)
      if (hows.includes('other')) continue
      const a = seenOf(cardOf(id, mine), hows)
      const b = seenOf(cardOf(id, hows.includes('same-data') ? same : real), hows)
      if (JSON.stringify(a) !== JSON.stringify(b)) found.push({ id, compare: a, tab: b })
    }
  }
  return found
}

const SPECS = new Map<ItemId, CardSpec>([...SUMMARY_SPECS, ...REVENUE_SPECS, ...PATIENT_SPECS, ...RETENTION_SPECS, ...RX_SPECS, ...PEOPLE_SPECS, ...OPS_SPECS].map((spec) => [spec.id, spec]))

describe('AC-12506.1 SQL로 자른 조각으로 만든 카드 = 통계 탭 카드', () => {
  it.each(NAMED)('AC-12506.1: %s 의원 · %s — 89개의 종류 · 큰 숫자 · 글 · 변화 · 첫 그림과 표 · 견줌 글까지 같다(예외 여덟만)', async (name, _text, span) => {
    expect(await differences(name, span)).toEqual([])
  }, SLOW)

  it('AC-12506.1: 저장본이 없는 옛 달도 같다 — 빈 카드의 글만 c52 하나가 다르다(표는 그 글 대신 까닭을 적음)', async () => {
    const found = await differences('many', month('2025-10'))
    expect(found.map(({ id }) => id)).toEqual(['c52'])
    expect(found[0]).toMatchObject({ compare: { kind: 'empty' }, tab: { kind: 'empty' } })
  }, SLOW)

  it('AC-12506.1: 예약 지킴(c39)은 원장님별 · 치료별 막대까지 같다', async () => {
    const card = okCard(cardOf('c39', (await cutTab(clinics.many, 'retention', LAST)).data))
    expect(card.viz).toEqual(okCard(cardOf('c39', tabBoard(clinics.many, LAST).data)).viz)
    for (const label of ['나래봄', '도담결', '마루솔', '도수치료']) expect(JSON.stringify(card.viz)).toContain(label)
  }, SLOW)

  // 화면에 적는 칸 값 · 펼친 카드까지: board 조각만 통째 몸으로 바꾼 같은 길과 글자까지 같아야 한다
  it.each(NAMED.filter(([name]) => name !== 'uis'))('AC-12506.1: %s 의원 · %s — 자르지 않은 몸을 넣었을 때와 카드 모델 전체 · 칸 값 · 펼친 카드가 글자까지 같다', async (name, _text, span) => {
    const clinic = clinics[name]
    const boards = clinic.snapshots.filter((row) => row.part === 'board')
    for (const tab of TABS) {
      const { steps, rowsOf } = await readTab(clinic, tab, span)
      const whole = (step: ReadStep) => {
        if (step.fn !== 'snapshot' || !step.part.startsWith('board:')) return rowsOf(step)
        return boards.filter((row) => (step.key === 'months' ? /^m\d\d$/.test(row.key) : row.key === step.key))
      }
      const textsOf = (ready: Ready) =>
        itemsOfTab(tab).map(({ id }) => {
          const model = cardOf(id, ready.data)
          const input: CellInput = { item: itemById(id)!, data: ready.data, model, src: ready.src, picks: ready.picks }
          const spec = SPECS.get(id)!
          return [id, JSON.stringify({ model, cell: spec.cell(input), view: spec.view?.(input) ?? null })]
        })
      const cut = textsOf(readyOf(clinic, span, steps, rowsOf))
      const full = new Map(textsOf(readyOf(clinic, span, steps, whole)) as [ItemId, string][])
      expect(cut.filter(([id, text]) => full.get(id as ItemId) !== text).map(([id]) => id), tab).toEqual([])
    }
  }, SLOW)

  it('AC-12506.1: 카드 89개의 칸 값 함수가 모두 있다(위 시험이 빠뜨리는 카드가 없음)', () => {
    expect(BOARD_ITEMS).toHaveLength(89)
    expect(BOARD_ITEMS.filter(({ id }) => !SPECS.has(id))).toEqual([])
  })

  // 이 시험이 정말 잡는지: 남겨야 하는 칸 하나를 더 비운 함수로 바꾸면 그 칸을 쓰는 카드가 어긋난다
  it.each([
    ['retention', '{keep,cur,byGrp}', '{}', 'c39'],
    ['retention', '{keep,cur,byDoc}', '{}', 'c39'],
    ['rx', '{all,together}', '{"base":{},"pairs":{}}', 'c44'],
    ['people', '{long}', 'null', 'c58'],
    ['names:people', '{docs}', '[]', 'c56'],
    ['month:retention', '{flow}', '{}', 'c35'],
    ['ops', '{prevStays}', 'null', 'c102'],
  ])('AC-12506.1: 남길 칸 하나를 더 비우면(%s %s) 시험이 잡는다', async (scope, path, blank, id) => {
    const mark = "          ('people', '{staff}', '[]'),\n"
    expect(MIGRATION.split(mark)).toHaveLength(2)
    await operator()
    await db.exec(MIGRATION.replace(mark, `${mark}          ('${scope}', '${path}', '${blank}'),\n`))
    await becomeAdmin()
    try {
      expect((await differences('many', LAST, new Map())).map((one) => one.id)).toContain(id)
    } finally {
      await operator()
      await db.exec(MIGRATION)
      await becomeAdmin()
    }
  }, SLOW)
})

// ── 조각의 모양과 크기 ────────────────────────────────────────

const PERIOD_PARTS = [...TABS.map((tab) => `board:${tab}`), 'board:names'] as SnapshotPartName[]
const MONTH_PARTS: SnapshotPartName[] = ['board:retention', 'board:rx', 'board:people', 'board:ops']

describe('AC-12502.3 · AC-12502.5 진짜 셈으로 만든 저장본을 자른 조각', () => {
  const answers = async (hospitalId: string, key: SnapshotKey | 'months', part: SnapshotPartName) =>
    (await db.query<{ key: string; size: number; row: Json }>(
      `select "row" ->> 'period_key' as key, octet_length(("row" -> 'body')::text) as size, "row" as row from public.admin_snapshot_rows($1::uuid[], $2, $3)`,
      [`{${hospitalId}}`, key, part],
    )).rows

  it.each(['many', 'single', 'late'] as const)('AC-12502.3: %s 의원 — 열쇠마다 · 조각마다 온 줄이 모두 앱의 저장본 검사를 지난다', async (name) => {
    const { hospital, snapshots } = clinics[name]
    const boards = snapshots.filter((row) => row.part === 'board')
    const months = boards.filter((row) => /^m\d\d$/.test(row.key))
    expect(months).toHaveLength(12)
    for (const { key } of boards) for (const part of PERIOD_PARTS) expect(await readSnapshotPart(hospital.id, key, part, { client }), `${key} ${part}`).toHaveLength(1)
    for (const part of MONTH_PARTS) expect(await readSnapshotPart(hospital.id, 'months', part, { client }), part).toHaveLength(12)
  }, SLOW)

  it('AC-12502.5: 조각마다 통째 몸보다 작고, 시행자 나눔과 안 쓰는 나눔은 비어 온다', async () => {
    const { hospital, snapshots } = clinics.many
    await operator()
    const { rows } = await db.query<{ key: string; size: number }>(`select period_key as key, octet_length(body::text) as size from public.stats_snapshots where hospital_id = $1 and part = 'board'`, [hospital.id])
    await becomeAdmin()
    const sizeOf = new Map(rows.map((row) => [row.key, row.size]))
    // 통째 몸에는 시행자 나눔이 정말 차 있다(비우는지 보는 시험이 헛돌지 않게)
    const whole = snapshots.find((row): row is Extract<SavedSnapshotRow, { part: 'board' }> => row.part === 'board' && row.key === 'q30d')!
    expect(whole.body.totals.people!.staff.length).toBeGreaterThan(0)
    for (const [key, parts] of [...['q30d', 'm11', 'q12m', 'ytd'].map((one) => [one, PERIOD_PARTS] as const), ['months', MONTH_PARTS] as const]) {
      for (const part of parts) {
        for (const { key: at, size, row } of await answers(hospital.id, key as SnapshotKey | 'months', part)) {
          expect(size, `${at} ${part}`).toBeLessThan(sizeOf.get(at)!)
          const { totals } = row.body as { totals: Record<string, Json | null> }
          const { people, ops, rx, revenue, patients } = totals
          if (people) expect(people, `${at} ${part}`).toMatchObject({ staff: [], rx: {} })
          if (rx) expect(rx.byDoc).toEqual({})
          if (revenue) expect(revenue).toMatchObject({ byRx: {}, byDoc: {}, byDocRx: {} })
          if (patients) expect(patients).toMatchObject({ byRx: {}, byDoc: {}, byDocRx: {} })
          if (ops?.arrivals) expect(ops.arrivals).toMatchObject({ byRx: {}, byDoc: {}, byDocRx: {} })
        }
      }
    }
  }, SLOW)
})

// ── 서버가 더한 것 = 앱이 더한 것 ─────────────────────────────

describe('AC-12503.3 처방 코드 합', () => {
  it.each([['2026-11-01', '2026-11-30'], ['2026-10-01', '2026-10-31'], ['2026-01-01', '2026-11-30']])('AC-12503.3: %s ~ %s — 코드(대소문자를 합침)마다 서버 합이 같은 날 줄을 앱에서 더한 값과 같고, 이름 · 종류는 가장 새 날 것이다', async (from, to) => {
    const { hospital, days } = clinics.many
    const sums = new Map<string, Json>()
    for (const day of days.filter((row) => row.day >= from && row.day <= to)) {
      for (const { code, name, type, patients, newPatients, returning } of day.rx) {
        const sum = (sums.get(code.toUpperCase()) ?? { patients: 0, new_patients: 0, returning: 0 }) as { patients: number; new_patients: number; returning: number }
        sums.set(code.toUpperCase(), { code, name, type, patients: sum.patients + patients, new_patients: sum.new_patients + newPatients, returning: sum.returning + returning })
      }
    }
    const found = (await readCompareRows('rx_codes', hospital.id, from, to, { client })) as { code: string }[]
    expect(found.length).toBeGreaterThan(20)
    expect(new Map(found.map((row) => [row.code.toUpperCase(), row]))).toEqual(sums)
    expect(found.map((row) => row.code.toUpperCase())).toEqual([...sums.keys()].sort())
  }, SLOW)
})

describe('AC-12503.4 예약 건수', () => {
  const inYear = (clinic: FakeClinic) => clinic.appts.filter((row) => row.day >= '2026-01-01' && row.day <= TEST_TODAY)

  it('AC-12503.4: 처음 자리가 있거나 구글에서 변경 색이 된 예약은 모두 moved가 참이다(둘 다여도 한 번)', async () => {
    const list = inYear(clinics.many)
    const moved = list.filter((row) => row.origDay !== null || row.gMoved)
    for (const [origDay, gMoved] of [[true, false], [false, true], [true, true]]) expect(moved.some((row) => (row.origDay !== null) === origDay && row.gMoved === gMoved)).toBe(true)
    const found = (await readCompareRows('appt_days', clinics.many.hospital.id, '2026-01-01', TEST_TODAY, { client })) as { day: string; moved: boolean; n: number }[]
    const count = (rows: readonly { n: number }[]) => rows.reduce((sum, row) => sum + row.n, 0)
    expect(count(found)).toBe(list.length)
    expect(count(found.filter((row) => row.moved))).toBe(moved.length)
    // 묶은 칸이 같은 줄이 둘로 갈리지 않는다(쪽으로 나눠 읽어도 겹치지 않게)
    expect(new Set(found.map((row) => JSON.stringify({ ...row, n: 0 }))).size).toBe(found.length)
  }, SLOW)

  it.each(['many', 'uis'] as const)('AC-12503.4: %s 의원 — 건수 줄로 센 달마다 · 종류마다 예약 · 취소 · 변경 · 안 옴이 통계 탭이 한 건씩 센 값과 같다', async (name) => {
    const clinic = clinics[name]
    const mine = (await cutTab(clinic, 'ops', LAST)).src.calendar!.rows as readonly CalCountRow[]
    const tab = inYear(clinic)
    const months = ['2026-09', '2026-10', '2026-11', '2026-12']
    expect(monthTrend(mine, months)).toEqual(monthTrend(tab, months))
    const kinds = (rows: readonly Parameters<typeof rateSummary>[0][number][]) => rateSummary(rows).byKind.map(({ id, label, total, cancel, moved, noshow }) => ({ id, label, total, cancel, moved, noshow }))
    expect(kinds(mine)).toEqual(kinds(tab))
    expect(kinds(mine).every((one) => one.moved > 0)).toBe(true)
  }, SLOW)
})
