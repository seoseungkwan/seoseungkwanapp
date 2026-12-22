import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

// 재고 물품 지우기 DB(spec inv-item-delete TASK-1, design.md 1절): inventory_item_records · delete_inventory_items (REQ-18401).
// invBitOut.rls.test.ts와 같은 방법: 진짜 Postgres(PGlite, WASM)에서 지금 모든 migration → 이 파일 → 이 파일. 실제 Supabase에는 붙지 않고
// Supabase가 미리 갖춘 것(역할 · auth · storage)만 흉내 낸다. 병원 · 사람 · 메일 · 물품 · 숫자는 모두 지어낸 것이다
const fileOf = (rel: string) => fileURLToPath(new URL(rel, import.meta.url))
const read = (rel: string) => readFileSync(fileOf(rel), 'utf-8')
const FILE_NAME = '20261222150000_inv_item_delete.sql'
const PATH = fileOf(`./migrations/${FILE_NAME}`)
// 파일이 아직 없으면 빈 글자로 돌아, 시험마다 '함수가 없다'로 실패한다
const MIGRATION = existsSync(PATH) ? readFileSync(PATH, 'utf-8') : ''
const CHAIN = readdirSync(fileOf('./migrations/')).filter((name) => name.endsWith('.sql') && name < FILE_NAME).sort()
const SQL = MIGRATION.replace(/--.*$/gm, '')
const TOP = SQL.replace(/\$\$[\s\S]*?\$\$/g, "''")

const MOCK = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, email text, last_sign_in_at timestamptz, raw_app_meta_data jsonb not null default '{}', email_confirmed_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (id text primary key, name text not null, owner uuid, created_at timestamptz default now(), updated_at timestamptz default now(), public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null, owner uuid default auth.uid(), created_at timestamptz default now(), updated_at timestamptz default now(), metadata jsonb, unique (bucket_id, name));
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on table storage.buckets, storage.objects to anon, authenticated;
  create function storage.foldername(name text) returns text[] language sql as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`

const uid = (n: string) => `00000000-0000-4000-8000-0000000000${n}`
const OP = uid('ff')
// a = 승인된 병원 HA 원장, b = 다른 승인된 병원 HB 원장, admin = 관리자(승인된 병원 HD 원장, HA를 보는 중일 수 있음),
// waiting = 승인 대기 병원 원장, desk = HA의 데스크(병원 줄 없음), nobody = 병원도 데스크도 아님
const USERS = { a: uid('a1'), b: uid('b1'), admin: uid('d1'), waiting: uid('c1'), desk: uid('d9'), nobody: uid('e9') } as const
type Who = keyof typeof USERS
const OWNERS: Who[] = ['a', 'b', 'admin', 'waiting']
const hospital = (who: Who) => `10000000-0000-4000-8000-${USERS[who].slice(-12)}`
const HA = hospital('a')
const VIEW = '30000000-0000-4000-8000-000000000001' // admin이 HA를 보는 보기 열쇠
const emailOf = (who: Who) => `${who}@fake.test`

type Row = Record<string, unknown>
const SLOW = { timeout: 120_000 }

let db: PGlite
const operator = () => db.exec('reset role; reset request.jwt.claims; reset request.headers')
async function become(who: Who | 'anon', viewing = false) {
  await operator()
  if (who === 'anon') return db.exec('set role anon')
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: USERS[who], email: emailOf(who) })])
  if (viewing) await db.query(`select set_config('request.headers', $1, false)`, [JSON.stringify({ 'x-ssk-view': VIEW })])
  await db.exec('set role authenticated')
}
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows
/** 오류 번호(없으면 null) */
async function codeOf(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run()
    return null
  } catch (error) {
    return String((error as { code?: unknown }).code ?? 'unknown')
  }
}

const NAMES = ['delete_inventory_items', 'inventory_item_records']
async function shapeOf() {
  await operator()
  return {
    functions: await rows(
      `select p.proname, pg_get_function_identity_arguments(p.oid) as args, pg_get_function_result(p.oid) as result, p.prosecdef as definer, p.provolatile as volatility,
              p.proconfig as config, p.proacl::text as acl, md5(p.prosrc) as src
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any ($1) order by 1`, [NAMES]),
    itemAcl: await rows(`select relacl::text as acl from pg_class where oid = 'public.inventory_items'::regclass`),
    itemPolicies: await rows(`select policyname, cmd from pg_policies where tablename = 'inventory_items' order by 1`),
  }
}
type Shape = Awaited<ReturnType<typeof shapeOf>>
let before: Shape
let first: Shape
let second: Shape
const errors: unknown[] = []

beforeAll(async () => {
  db = new PGlite()
  await db.exec(MOCK)
  for (const name of CHAIN) {
    if (name === '20261122000000_multi_admin.sql') {
      await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${OP}', 'op@fake.test', '{"providers": ["google"]}'); insert into public.admins (user_id) values ('${OP}');`)
    }
    await db.exec(read(`./migrations/${name}`))
  }
  before = await shapeOf()
  await db.exec(MIGRATION).catch((error: unknown) => errors.push(error))
  first = await shapeOf()
  await db.exec(MIGRATION).catch((error: unknown) => errors.push(error))
  second = await shapeOf()
}, 240_000)
afterAll(() => db?.close())

beforeEach(async () => {
  await operator()
  await db.exec('truncate auth.users cascade')
  for (const who of Object.keys(USERS) as Who[]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [USERS[who], emailOf(who)])
    if (!OWNERS.includes(who)) continue
    await db.query(`insert into public.hospitals (id, owner_id, name, applicant_name, email, status) values ($1, $2, '가짜의원', '홍길동', $3, $4)`, [
      hospital(who),
      USERS[who],
      emailOf(who),
      who === 'waiting' ? 'pending' : 'approved',
    ])
  }
  await db.query('insert into public.admins (user_id) values ($1)', [USERS.admin])
  await db.query(`insert into public.hospital_members (hospital_id, email) values ($1, $2)`, [HA, emailOf('desk')])
  await db.query('insert into public.admin_views (id, user_id, hospital_id) values ($1, $2, $3)', [VIEW, USERS.admin, HA])
}, 60_000)

const PHOTO = (n: number) => `${HA}/0f8fad5b-d9cb-469f-a165-7086772895${String(n).padStart(2, '0')}.jpg`
const GROUP_1 = uid('71')
const GROUP_2 = uid('72')
type Seeded = Record<'gauze' | 'syringe' | 'typo' | 'glove' | 'old', string> & { h: string }

/**
 * 물품 다섯: gauze(세기 둘 · 입고 둘) · syringe(세기 하나 · 입고 하나 · 치료 재료 둘) · typo(별칭만, 기록 없음) · glove(치료 재료만) · old(안 씀, 세기 하나).
 * 세기 날 12-01 = gauze · syringe, 12-08 = gauze만, 12-09 = old만. 입고 1(사진) = gauze만, 입고 2(사진) = gauze · syringe
 */
async function seed(who: 'a' | 'b' | 'admin'): Promise<Seeded> {
  await operator()
  const h = hospital(who)
  const one = async (sql: string, params: unknown[]) => (await rows(sql, params))[0].id as string
  const category = await one(`insert into public.inventory_categories (hospital_id, name) values ($1, '소모품') returning id`, [h])
  const item = (name: string, qty: number, hidden = false) =>
    one(`insert into public.inventory_items (hospital_id, category_id, name, unit, qty, hidden, vendor) values ($1, $2, $3, '개', $4, $5, '가짜상사') returning id`, [h, category, name, qty, hidden])
  const ids = { gauze: await item('거즈', 30), syringe: await item('주사기', 12), typo: await item('주사기(중복)', 0), glove: await item('장갑', 5), old: await item('옛 물품', 1, true) }
  const count = async (day: string, lines: [string, number][]) => {
    const id = await one(`insert into public.inventory_counts (hospital_id, counted_on) values ($1, $2) returning id`, [h, day])
    for (const [itemId, qty] of lines) await db.query(`insert into public.inventory_count_lines (hospital_id, count_id, item_id, qty) values ($1, $2, $3, $4)`, [h, id, itemId, qty])
  }
  await count('2026-12-01', [[ids.gauze, 10], [ids.syringe, 7]])
  await count('2026-12-08', [[ids.gauze, 9]])
  await count('2026-12-09', [[ids.old, 1]])
  const receipt = async (photo: string, lines: [string, number, number][]) => {
    const id = await one(`insert into public.inventory_receipts (hospital_id, received_on, vendor, photo_path) values ($1, '2026-12-10', '가짜상사', $2) returning id`, [h, photo.replace(HA, h)])
    for (const [itemId, qty, amount] of lines) await db.query(`insert into public.inventory_receipt_lines (hospital_id, receipt_id, item_id, qty, amount) values ($1, $2, $3, $4, $5)`, [h, id, itemId, qty, amount])
  }
  await receipt(PHOTO(1), [[ids.gauze, 5, 15000]])
  await receipt(PHOTO(2), [[ids.gauze, 6, 18000], [ids.syringe, 5, 500]])
  for (const [alias, id] of [['거즈(멸균)', ids.gauze], ['주사기 중복', ids.typo]]) await db.query(`insert into public.inventory_aliases (hospital_id, alias, item_id) values ($1, $2, $3)`, [h, alias, id])
  const usage = (itemId: string) => ({ src: 'inv', itemId, qty: 1 })
  for (const [group, uses] of [
    [GROUP_1, [usage(ids.syringe), usage(ids.glove), { src: 'own', name: '직접 적은 재료', price: 100, qty: 1 }]],
    [GROUP_2, [usage(ids.syringe)]],
  ] as const) await db.query(`insert into public.cashbook_recipes (hospital_id, group_id, uses) values ($1, $2, $3::jsonb)`, [h, group, JSON.stringify(uses)])
  return { h, ...ids }
}

/** 운영자 눈으로 본 그 병원 재고 전부(이름으로 읽는다) */
async function stockOf(h: string) {
  await operator()
  return {
    items: await rows(`select name, qty, hidden, vendor from public.inventory_items where hospital_id = $1 order by name`, [h]),
    aliases: (await rows(`select alias from public.inventory_aliases where hospital_id = $1 order by alias`, [h])).map((r) => r.alias),
    countDays: (await rows(`select counted_on::text as day from public.inventory_counts where hospital_id = $1 order by 1`, [h])).map((r) => r.day),
    countLines: await rows(
      `select c.counted_on::text as day, i.name, l.qty from public.inventory_count_lines l join public.inventory_counts c on c.id = l.count_id join public.inventory_items i on i.id = l.item_id
        where l.hospital_id = $1 order by 1, 2`, [h]),
    photos: (await rows(`select photo_path from public.inventory_receipts where hospital_id = $1 order by 1`, [h])).map((r) => r.photo_path),
    receiptLines: await rows(`select i.name, l.qty, l.amount from public.inventory_receipt_lines l join public.inventory_items i on i.id = l.item_id where l.hospital_id = $1 order by 1, 3`, [h]),
    recipes: await rows(`select group_id, uses from public.cashbook_recipes where hospital_id = $1 order by 1`, [h]),
  }
}
const namesOf = (stock: Awaited<ReturnType<typeof stockOf>>) => stock.items.map((item) => item.name)

type Counts = { counts: number; receipts: number; amount: number; cares: number }
type Records = { items: ({ item_id: string } & Counts)[]; total: Counts }
const records = async (ids: string[]) => (await rows(`select public.inventory_item_records($1::uuid[]) as answer`, [ids]))[0].answer as Records
const NONE: Records = { items: [], total: { counts: 0, receipts: 0, amount: 0, cares: 0 } }
const send = async (ids: unknown, mode: string | null, seen: unknown) =>
  (await rows(`select public.delete_inventory_items($1::uuid[], $2, $3::jsonb) as answer`, [ids, mode, seen === null ? null : JSON.stringify(seen)]))[0].answer
/** 화면처럼: 'all'이면 지금 기록을 먼저 읽어 그 합계를 함께 보낸다 */
const remove = async (ids: string[], mode: string) => send(ids, mode, mode === 'all' ? (await records(ids)).total : null)

describe('AC-18401.6 파일 · 두 번 붙이기 · 권한', SLOW, () => {
  it('AC-18401.6: 파일이 있고 LF이며 머리 주석에 명세 번호 · 실행 · 두 번 · 차례가 있다', () => {
    expect(MIGRATION).not.toBe('')
    expect(MIGRATION).not.toContain('\r')
    const lines = MIGRATION.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of ['inv-item-delete', 'REQ-18401', '20261121100000_inventory.sql', '20261214100000_cashbook.sql', '두 번', '먼저', ...NAMES]) expect(head, word).toContain(word)
  })

  it('AC-18401.6: 두 번 붙여도 오류가 없고 모양이 같다. 맨 위 문장은 함수 만들기와 권한뿐이다', () => {
    expect(errors).toEqual([])
    expect(second).toEqual(first)
    expect(before.functions).toEqual([])
    expect(TOP).not.toMatch(/\b(drop|alter|truncate|delete|update|insert|create\s+table|create\s+policy)\b/i)
    expect((TOP.match(/create\s+or\s+replace\s+function/gi) ?? []).length).toBe(2)
  })

  it('AC-18401.6: 읽기는 부른 사람 권한, 지우기는 정의자 + search_path 빈 값, 실행은 authenticated만이다', () => {
    expect(first.functions.map((f) => [f.proname, f.args, f.definer, f.volatility, f.config])).toEqual([
      ['delete_inventory_items', 'p_ids uuid[], p_mode text, p_seen jsonb', true, 'v', ['search_path=""']],
      ['inventory_item_records', 'p_ids uuid[]', false, 's', ['search_path=""']],
    ])
    for (const f of first.functions) {
      expect(String(f.acl), String(f.proname)).toMatch(/authenticated=X/)
      expect(String(f.acl), String(f.proname)).not.toMatch(/anon=/)
      expect(String(f.acl), String(f.proname)).not.toMatch(/[{,]=X/) // public
    }
  })

  it('AC-18401.5: 물품 표의 권한 · 정책은 그대로고 원장도 표에서 바로 지우지 못한다', async () => {
    expect(first.itemAcl).toEqual(before.itemAcl)
    expect(first.itemPolicies).toEqual(before.itemPolicies)
    expect(first.itemPolicies.filter((p) => p.cmd === 'DELETE')).toEqual([])
    const s = await seed('a')
    await become('a')
    expect(await codeOf(() => rows('delete from public.inventory_items where id = $1', [s.typo]))).toBe('42501')
  })
})

describe('AC-18401.1 물품마다 기록', SLOW, () => {
  it('AC-18401.1: 기록이 있는 물품마다 한 줄, 합계는 같은 세기 날 · 입고 · 치료를 한 번만 센다', async () => {
    const s = await seed('a')
    await become('a')
    const got = await records([s.gauze, s.syringe, s.typo, s.glove])
    expect(new Map(got.items.map((row) => [row.item_id, row]))).toEqual(
      new Map([
        [s.gauze, { item_id: s.gauze, counts: 2, receipts: 2, amount: 33000, cares: 0 }],
        [s.syringe, { item_id: s.syringe, counts: 1, receipts: 1, amount: 500, cares: 2 }],
        [s.glove, { item_id: s.glove, counts: 0, receipts: 0, amount: 0, cares: 1 }],
      ]),
    )
    expect(got.total).toEqual({ counts: 2, receipts: 2, amount: 33500, cares: 2 })
  })

  it('AC-18401.1: 기록이 하나도 없으면 빈 목록과 0뿐인 합계다', async () => {
    const s = await seed('a')
    await become('a')
    expect(await records([s.typo])).toEqual(NONE)
  })

  it('AC-18401.1: 기록 있는 물품이 1,000개를 넘어도 답은 한 줄(값 하나)이라 잘리지 않는다', async () => {
    const { h } = await seed('a')
    await operator()
    await db.exec(`insert into public.inventory_items (hospital_id, category_id, name, unit) select '${h}', c.id, '물품 ' || n, '개' from public.inventory_categories c, generate_series(1, 1200) n where c.hospital_id = '${h}';
      insert into public.inventory_count_lines (hospital_id, count_id, item_id, qty) select '${h}', c.id, i.id, 1 from public.inventory_counts c, public.inventory_items i
        where c.hospital_id = '${h}' and c.counted_on = '2026-12-01' and i.hospital_id = '${h}' and i.name like '물품 %';`)
    const ids = (await rows(`select id from public.inventory_items where hospital_id = $1 and name like '물품 %'`, [h])).map((r) => r.id as string)
    await become('a')
    expect(await rows(`select public.inventory_item_records($1::uuid[])`, [ids])).toHaveLength(1)
    const got = await records(ids)
    expect(got.items).toHaveLength(1200)
    expect(got.total).toMatchObject({ counts: 1, receipts: 0 })
  })

  it('AC-18401.1·AC-18401.5: 남의 병원 물품 번호로는 아무것도 보이지 않고, 데스크 · 대기 · 병원 없음도 0이며, anon은 못 부른다', async () => {
    const s = await seed('a')
    for (const who of ['b', 'desk', 'waiting', 'nobody'] as const) {
      await become(who)
      expect(await records([s.gauze, s.syringe]), who).toEqual(NONE)
    }
    await become('anon')
    expect(await codeOf(() => records([s.gauze]))).toBe('42501')
  })
})

describe('AC-18401.2 기록 남기기(keep)', SLOW, () => {
  it('AC-18401.2: 기록 없는 물품은 별칭과 함께 지워지고, 기록(세기 · 입고 · 치료 재료)이 있는 물품은 안 씀만 되고 나머지는 그대로다', async () => {
    const s = await seed('a')
    const was = await stockOf(s.h)
    await become('a')
    expect(await remove([s.typo, s.gauze, s.glove], 'keep')).toEqual({ deleted: 1, hidden: 2, photos: [] })
    const now = await stockOf(s.h)
    expect(now.items).toEqual(was.items.filter((i) => i.name !== '주사기(중복)').map((i) => (['거즈', '장갑'].includes(String(i.name)) ? { ...i, hidden: true } : i)))
    expect(now.aliases).toEqual(['거즈(멸균)'])
    expect({ ...now, items: null, aliases: null }).toEqual({ ...was, items: null, aliases: null })
  })

  it('AC-18401.2: 이미 안 씀인 물품도 기록이 있으면 남고 남긴 수에 든다', async () => {
    const s = await seed('a')
    await become('a')
    expect(await remove([s.old], 'keep')).toEqual({ deleted: 0, hidden: 1, photos: [] })
    expect(namesOf(await stockOf(s.h))).toContain('옛 물품')
  })
})

describe('AC-18401.3 기록까지 모두 지우기(all)', SLOW, () => {
  it('AC-18401.3: 물품 · 별칭 · 세기 줄 · 입고 줄이 지워지고, 줄이 안 남은 세기 날과 입고만 지워지며 그 사진 자리를 돌려준다', async () => {
    const s = await seed('a')
    const was = await stockOf(s.h)
    await become('a')
    expect(await remove([s.gauze], 'all')).toEqual({ deleted: 1, hidden: 0, photos: [PHOTO(1)] })
    const now = await stockOf(s.h)
    expect(now.items).toEqual(was.items.filter((i) => i.name !== '거즈'))
    expect(now.aliases).toEqual(['주사기 중복'])
    expect(now.countDays).toEqual(['2026-12-01', '2026-12-09'])
    expect(now.countLines).toEqual(was.countLines.filter((l) => l.name !== '거즈'))
    expect(now.photos).toEqual([PHOTO(2)])
    expect(now.receiptLines).toEqual([{ name: '주사기', qty: 5, amount: 500 }])
    expect(now.recipes).toEqual(was.recipes)
  })

  it('AC-18401.3: 한 입고의 물품을 모두 고르면 그 입고도 지워지고, 치료 재료 줄은 그대로다', async () => {
    const s = await seed('a')
    const was = await stockOf(s.h)
    await become('a')
    const answer = (await remove([s.gauze, s.syringe, s.typo, s.glove, s.old], 'all')) as { photos: string[] }
    expect(answer).toMatchObject({ deleted: 5, hidden: 0 })
    expect([...answer.photos].sort()).toEqual([PHOTO(1), PHOTO(2)])
    expect(await stockOf(s.h)).toEqual({ items: [], aliases: [], countDays: [], countLines: [], photos: [], receiptLines: [], recipes: was.recipes })
  })

  it('AC-18401.3: 지운 뒤 같은 이름으로 다시 더할 수 있고, 물품이 없어진 분류도 지울 수 있다', async () => {
    const s = await seed('a')
    await become('a')
    await remove([s.gauze, s.syringe, s.typo, s.glove, s.old], 'all')
    const [category] = await rows('select id from public.inventory_categories')
    await rows(`insert into public.inventory_items (category_id, name, unit) values ($1, '거즈', '봉')`, [category.id])
    expect(await codeOf(() => rows('delete from public.inventory_categories'))).toBe('23503')
    expect(await remove((await rows('select id from public.inventory_items')).map((r) => r.id as string), 'keep')).toEqual({ deleted: 1, hidden: 0, photos: [] })
    expect(await codeOf(() => rows('delete from public.inventory_categories'))).toBeNull()
  })
})

describe('AC-18401.4 없는 번호 · 남의 번호 · 틀린 값', SLOW, () => {
  it.each(['keep', 'all'])('AC-18401.4: %s — 남의 병원 물품 · 없는 번호는 무시하고 내 것만 지운다(두 번 눌러도 오류가 아니다)', async (mode) => {
    const [mine, other] = [await seed('a'), await seed('b')]
    const was = await stockOf(other.h)
    await become('a')
    expect(await remove([other.gauze, other.typo, uid('55'), mine.typo, mine.typo], mode)).toEqual({ deleted: 1, hidden: 0, photos: [] })
    expect(await remove([other.gauze, other.typo, uid('55'), mine.typo], mode)).toEqual({ deleted: 0, hidden: 0, photos: [] })
    expect(await stockOf(other.h)).toEqual(was)
    expect(namesOf(await stockOf(mine.h))).toEqual(['거즈', '옛 물품', '장갑', '주사기'])
  })

  it('AC-18401.4: null · 빈 목록 · null이 든 목록 · 5,000개 넘음 · 모르는 방식은 22023이고 아무것도 안 바뀐다', async () => {
    const s = await seed('a')
    const was = await stockOf(s.h)
    await become('a')
    const many = [s.typo, ...Array.from({ length: 5000 }, (_, i) => `20000000-0000-4000-8000-${String(i).padStart(12, '0')}`)]
    const seen = { counts: 0, receipts: 0, amount: 0 }
    const wrong: [unknown, string | null, unknown][] = [
      [null, 'keep', null], [[], 'keep', null], [[s.typo, null], 'keep', null], [many, 'all', seen], [[s.typo], 'hide', seen], [[s.typo], null, seen], [[s.typo], 'ALL', seen],
      [[s.typo], 'all', null], [[s.typo], 'all', {}], [[s.typo], 'all', []], [[s.typo], 'all', { counts: 0, receipts: 0 }], [[s.typo], 'all', { ...seen, amount: '0' }], [[s.typo], 'all', { ...seen, counts: null }],
    ]
    for (const [ids, mode, told] of wrong) expect(await codeOf(() => send(ids, mode, told)), `${String(mode)} ${Array.isArray(ids) ? ids.length : 'null'} ${JSON.stringify(told)}`).toBe('22023')
    expect(await stockOf(s.h)).toEqual(was)
    await become('a')
    expect(await remove(many.slice(0, 5000), 'keep')).toEqual({ deleted: 1, hidden: 0, photos: [] })
    expect(was.items).toHaveLength(5)
    expect(namesOf(await stockOf(s.h))).toHaveLength(4)
  })
})

describe('AC-18401.7 확인 창에서 말한 기록과 다르면 지우지 않는다', SLOW, () => {
  const changes: [string, (s: Seeded) => Promise<unknown>][] = [
    ['다른 PC가 새로 셈', (s) => rows(`select public.save_inventory_count((now() at time zone 'Asia/Seoul')::date, $1::jsonb)`, [JSON.stringify([{ item_id: s.gauze, qty: 3 }])])],
    ['다른 PC가 입고를 넣음', (s) => rows(`select public.save_inventory_receipt('2026-12-11', null, null, $1::jsonb)`, [JSON.stringify([{ item_id: s.gauze, qty: 1, amount: 100 }])])],
    ['다른 PC가 입고 금액을 고침', (s) =>
      rows(`select public.update_inventory_receipt((select r.id from public.inventory_receipts r where r.photo_path = $1), '2026-12-10', null, $2::jsonb)`, [PHOTO(1), JSON.stringify([{ item_id: s.gauze, qty: 5, amount: 15001 }])])],
    ['다른 PC가 입고를 지움', () => rows(`select public.delete_inventory_receipt((select r.id from public.inventory_receipts r where r.photo_path = $1))`, [PHOTO(1)])],
  ]
  it.each(changes)('AC-18401.7: %s → {changed: true}이고 아무것도 안 지워지며, 다시 읽은 합계로 보내면 지워진다', async (_label, change) => {
    const s = await seed('a')
    await become('a')
    const told = (await records([s.gauze, s.typo])).total
    await change(s)
    const was = await stockOf(s.h)
    await become('a')
    expect(await send([s.gauze, s.typo], 'all', told)).toEqual({ changed: true })
    expect(await stockOf(s.h)).toEqual(was)
    await become('a')
    expect(await remove([s.gauze, s.typo], 'all')).toMatchObject({ deleted: 2, hidden: 0 })
  })

  it('AC-18401.7: 기록 없던 물품에 기록이 생겨도(합계 0) 지우지 않고, 이미 다 지워진 뒤 다시 보내면 오류 없이 0이다', async () => {
    const s = await seed('a')
    await become('a')
    const told = (await records([s.typo])).total
    await rows(`select public.save_inventory_count((now() at time zone 'Asia/Seoul')::date, $1::jsonb)`, [JSON.stringify([{ item_id: s.typo, qty: 3 }])])
    expect(await send([s.typo], 'all', told)).toEqual({ changed: true })
    const fresh = (await records([s.typo])).total
    expect(await send([s.typo], 'all', fresh)).toEqual({ deleted: 1, hidden: 0, photos: [] })
    expect(await send([s.typo], 'all', fresh)).toEqual({ deleted: 0, hidden: 0, photos: [] })
  })
})

describe('AC-18401.8 다른 PC가 같은 순간 저장할 때', SLOW, () => {
  // PGlite는 접속이 하나라 겹친 저장을 그대로 돌려 볼 수 없다. 잠그는 차례와, 잠금 · 지우기가 다른 문장인지를 글자로 본다
  it('AC-18401.8: 입고 → 세기 날 → 물품 차례로 먼저 잠그고, 그 뒤 문장에서 견주고 지운다', () => {
    const body = /function public\.delete_inventory_items[\s\S]*?as \$\$([\s\S]*?)\$\$/.exec(SQL)?.[1] ?? ''
    const statements = body.split(';').map((one) => one.replace(/\s+/g, ' ').trim())
    const locks = statements.flatMap((one, at) => (/\bfor update\b/.test(one) ? [{ at, table: /from public\.(inventory_\w+) \w (?:where|join)/.exec(one)?.[1] }] : []))
    expect(locks.map((lock) => lock.table)).toEqual(['inventory_receipts', 'inventory_counts', 'inventory_items'])
    const last = locks.at(-1)!.at
    const writes = statements.flatMap((one, at) => (/\b(delete from|update public)\b/.test(one) ? [at] : []))
    expect(writes.length).toBeGreaterThan(0)
    expect(Math.min(...writes)).toBeGreaterThan(last)
    const refuses = statements.findIndex((one) => one.includes("'changed', true"))
    const firstLineGone = statements.findIndex((one) => /delete from public\.inventory_(count|receipt)_lines/.test(one))
    expect(refuses).toBeGreaterThan(last)
    expect(firstLineGone).toBeGreaterThan(refuses)
  })
})

const SEEN = { counts: 0, receipts: 0, amount: 0 }
describe('AC-18401.5 원장만', SLOW, () => {
  it.each(['desk', 'waiting', 'nobody', 'anon'] as const)('AC-18401.5: %s는 지우지 못한다(42501)', async (who) => {
    const s = await seed('a')
    const was = await stockOf(s.h)
    await become(who)
    for (const mode of ['keep', 'all']) expect(await codeOf(() => send([s.gauze, s.typo], mode, SEEN)), mode).toBe('42501')
    expect(await stockOf(s.h)).toEqual(was)
  })

  it('AC-18401.5: 다른 의원을 보는 중인 관리자는 그 의원 것도 자기 병원 것도 못 지우고, 보기를 끝내면 자기 것만 지운다', async () => {
    const [seen, own] = [await seed('a'), await seed('admin')]
    const was = [await stockOf(seen.h), await stockOf(own.h)]
    await become('admin', true)
    expect(await codeOf(() => send([seen.typo], 'all', SEEN))).toBe('42501')
    expect(await codeOf(() => send([own.typo], 'all', SEEN))).toBe('42501')
    expect([await stockOf(seen.h), await stockOf(own.h)]).toEqual(was)
    await become('admin')
    expect(await remove([seen.typo, own.typo], 'all')).toEqual({ deleted: 1, hidden: 0, photos: [] })
    expect(await stockOf(seen.h)).toEqual(was[0])
  })
})
