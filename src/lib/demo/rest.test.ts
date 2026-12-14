import { createBrowserClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readStatsMarks } from '@/lib/storage/autoUpload'
import { listCountLines, listReceiptLines } from '@/lib/storage/inventory'
import { deleteLibraryFile, LibraryError, uploadLibraryFile } from '@/lib/storage/library'
import { addSchedule, changeSchedule, deleteSchedule, listSchedule, updateSchedule } from '@/lib/storage/schedule'
import { openTestDemo, TEST_TODAY, TEST_URL, type TestDemo } from './helper/kit.test.data'
import { DEMO_HOSPITAL, DEMO_USER_ID } from './mode'
import { READY } from './restQuery'
import { DemoError } from './store'
import type { DemoPack, Row } from './types'

// 저장 응답기(specs/demo design.md 4절)를 진짜 @supabase/supabase-js 클라이언트와 앱의 저장 파일로 물어 본다.
const { shared } = vi.hoisted(() => ({ shared: { client: null as unknown } }))
vi.mock('@/lib/supabase/browser', async (original) => ({ ...(await original<object>()), supabaseBrowser: () => shared.client }))

const COUNT = '11111111-1111-4111-8111-111111111111'
const ITEM = '22222222-2222-4222-8222-222222222222'
const RECEIPT = '33333333-3333-4333-8333-333333333333'
const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`

const pack: DemoPack = {
  tables: (w) => ({
    sales_days: Array.from({ length: 12 }, (_, i) => ({ day: day(i + 1), total: (i + 1) * 100, memo: i % 3 === 0 ? null : `메모${i}` })),
    tasks: [
      { id: 't1', title: '장갑 주문', done: false, sort: 2 },
      { id: 't2', title: '세금 신고', done: true, sort: 1 },
    ],
    stats_days: [{ day: day(1), partial: false, payload: { sunap: { total: 5 }, monthOnceTo: day(1), pickOnce: { key: 'k1' } } }, { day: day(2), partial: true, payload: {} }],
    stats_months: [{ month: '2026-12', partial: true, payload: { dropoff: { asOf: w.today } } }],
    inventory_counts: [{ id: COUNT, counted_on: day(5) }],
    inventory_count_lines: [{ count_id: COUNT, item_id: ITEM, qty: 7, saved_at: '2026-12-05T01:00:00+00:00' }],
    inventory_receipts: [
      { id: RECEIPT, received_on: '2026-11-20', vendor: '가상의료상사', created_at: '2026-12-09T15:30:00+00:00' },
      { id: 'r2', received_on: day(6), vendor: null, created_at: '2026-12-06T00:00:00+00:00' },
    ],
    inventory_receipt_lines: [
      { id: 'l1', receipt_id: RECEIPT, item_id: ITEM, qty: 3, unit_price: 100, amount: 300 },
      { id: 'l2', receipt_id: 'r2', item_id: ITEM, qty: 1, unit_price: null, amount: 50 },
    ],
    notices: [{ id: 'n1', title: '고시' }, { id: 'n2', title: '글 없음' }],
    notice_posts: [{ id: 'q1', notice_id: 'n1', source: 'hira' }, { id: 'q2', notice_id: 'n1', source: 'mohw' }],
  }),
  rules: {
    sales_days: { key: ['hospital_id', 'day'] },
    inventory_count_lines: { key: ['count_id', 'item_id'] },
    schedule_events: { defaults: () => ({ repeat_until: null, skip_days: [] }) },
    library_files: { conflict: ['file_name'] },
  },
  rpc: {
    echo: (args, db, w) => ({ args, today: w.today, tasks: db.rows('tasks').length }),
    listing: (_args, db) => db.rows('sales_days'),
    touch_all: (_args, db) => void db.update('tasks', () => true, { done: true }),
    later: async () => 3,
    nothing: () => null,
    refuse: () => {
      throw new DemoError('54000', '줄이 너무 많아요')
    },
    broken: () => {
      throw new TypeError('자료 실수')
    },
    schedule_change: (args, db) => {
      db.remove('schedule_events', (row) => row.id === args.p_id)
      return args.p_id
    },
  },
}

let demo: TestDemo
let sb: SupabaseClient
beforeEach(() => {
  demo = openTestDemo({ packs: [pack] })
  sb = demo.client
  shared.client = sb
})

const ok = async <T>(request: PromiseLike<{ data: T; error: unknown }>) => {
  const { data, error } = await request
  expect(error).toBeNull()
  return data
}

describe('AC-14003.2 읽기', () => {
  it('AC-14003.2: 거르기 · 차례 · 쪽 나누기가 DB와 같은 답이다', async () => {
    const rows = await ok(sb.from('sales_days').select('day, total').gte('day', day(3)).lt('day', day(10)).neq('total', 500).order('day', { ascending: false }).range(1, 3))
    expect(rows).toEqual([
      { day: day(8), total: 800 },
      { day: day(7), total: 700 },
      { day: day(6), total: 600 },
    ])
    expect(await ok(sb.from('sales_days').select('day').is('memo', null))).toHaveLength(4)
    expect(await ok(sb.from('sales_days').select('day').not('memo', 'is', null))).toHaveLength(8)
    expect(await ok(sb.from('sales_days').select('day').not('memo', 'in', '(메모1,메모2)'))).toHaveLength(6)
    expect(await ok(sb.from('sales_days').select('day').in('day', [day(1), day(2)]))).toHaveLength(2)
    expect(await ok(sb.from('tasks').select('title').or('done.eq.true,title.like.장갑%').order('sort'))).toEqual([{ title: '세금 신고' }, { title: '장갑 주문' }])
    expect(await ok(sb.from('처음 보는 표').select('*'))).toEqual([])
  })

  it('AC-14003.2: 수만 세기(head)와 함께 세기', async () => {
    const only = await sb.from('sales_days').select('day', { count: 'exact', head: true }).gte('total', 1000)
    expect(only).toMatchObject({ count: 3, data: null, error: null, status: 200 })
    const both = await sb.from('sales_days').select('day', { count: 'exact' }).order('day').range(0, 1)
    expect(both.count).toBe(12)
    expect(both.data).toHaveLength(2)
  })

  it('AC-14003.2: single은 한 줄이 아니면 406(PGRST116), maybeSingle은 없으면 null', async () => {
    expect(await ok(sb.from('tasks').select('title').eq('id', 't1').single())).toEqual({ title: '장갑 주문' })
    const none = await sb.from('tasks').select('title').eq('id', '없음').single()
    expect(none.status).toBe(406)
    expect(none.error?.code).toBe('PGRST116')
    expect((await sb.from('tasks').select('title').single()).error?.code).toBe('PGRST116')
    expect(await ok(sb.from('tasks').select('title').eq('id', '없음').maybeSingle())).toBeNull()
  })

  it('AC-14003.2: JSON 화살표와 별칭 — 통계 저장 표시', async () => {
    expect(await readStatsMarks(day(1), day(31))).toEqual({
      days: [
        { day: day(1), partial: false, hasSunap: true, onceTo: day(1), pickKey: 'k1' },
        { day: day(2), partial: true, hasSunap: false, onceTo: null, pickKey: null },
      ],
      months: [{ month: '2026-12', partial: true, dropoffAsOf: TEST_TODAY }],
    })
  })

  it('AC-14003.2: 끼워 읽기 — 재고 세기 줄 · 입고 줄(끼운 표의 거르기와 or)', async () => {
    expect(await listCountLines({ from: day(1), to: day(5) })).toEqual([{ itemId: ITEM, day: day(5), savedAt: '2026-12-05T01:00:00+00:00', qty: 7 }])
    expect(await listCountLines({ from: day(6), to: day(9) })).toEqual([])
    // l1은 명세서 날짜가 밖이고 저장 시각이 한국 12월 10일 0시 30분이다
    const lines = await listReceiptLines({ from: day(10), to: day(10) })
    expect(lines).toMatchObject([{ itemId: ITEM, qty: 3 }])
    expect(await listReceiptLines({ from: day(6), to: day(10) })).toHaveLength(2)
  })

  it('AC-14003.2: 끼워 읽기 — 여러 줄은 배열, inner가 아니면 짝이 없어도 남는다', async () => {
    expect(await ok(sb.from('notices').select('id, notice_posts(source)').order('id'))).toEqual([
      { id: 'n1', notice_posts: [{ source: 'hira' }, { source: 'mohw' }] },
      { id: 'n2', notice_posts: [] },
    ])
    expect(await ok(sb.from('inventory_receipts').select('id, inventory_receipt_lines(qty)').eq('id', 'r2'))).toEqual([{ id: 'r2', inventory_receipt_lines: [{ qty: 1 }] }])
  })

  it('AC-14003.2: 모르는 문법은 조용히 넘기지 않고 400이다', async () => {
    const asks = [
      sb.from('sales_days').select('total.sum()'),
      sb.from('sales_days').select('*').contains('memo', ['a']),
      sb.from('sales_days').select('*').textSearch('memo', 'a'),
      sb.from('sales_days').select('day, companies(name)'),
    ]
    for (const ask of asks) {
      const reply = await ask
      expect(reply.status).toBe(400)
      expect(reply.error).not.toBeNull()
    }
    const raw = async (path: string, init?: RequestInit) => (await demo.answer(`${TEST_URL}${path}`, init))?.status
    expect(await raw('/rest/v1/tasks?select=*', { method: 'PUT' })).toBe(400)
    expect(await raw('/rest/v1/tasks?select=*', { headers: { prefer: 'handling=strict' } })).toBe(400)
    expect(await raw('/rest/v1/tasks?select=*', { headers: { accept: 'text/csv' } })).toBe(400)
    expect(await raw('/rest/v1/')).toBe(400)
    expect(await raw('/functions/v1/x')).toBe(404)
  })
})

describe('AC-14003.2 뒤에서 세는 칸', () => {
  /** 뒤에서 세고 있는 칸 하나. 다 세기 전에 읽으면 early로 나간다 */
  function slow() {
    let done = false
    const waited = vi.fn()
    let finish = () => {}
    const counted = new Promise<void>((next) => {
      finish = () => {
        done = true
        next()
      }
    })
    const cell = { toJSON: () => (done ? { n: 7 } : 'early'), [READY]: () => (waited(), counted) }
    return { cell, waited, finish: () => finish() }
  }

  it('AC-14003.2: 고른 줄의 고른 칸이 다 세어질 때까지 답을 늦춘다. 고르지 않은 칸과 걸러진 줄은 기다리지 않는다', async () => {
    const [first, second] = [slow(), slow()]
    const client = openTestDemo({ packs: [{ tables: () => ({ stats_months: [{ month: '2026-10', partial: false, payload: first.cell }, { month: '2026-11', partial: false, payload: second.cell }] }) }] }).client
    expect(await ok(client.from('stats_months').select('month, partial').order('month'))).toHaveLength(2)
    expect(first.waited).not.toHaveBeenCalled()

    const answered = vi.fn()
    const asked = ok(client.from('stats_months').select('month, payload').eq('month', '2026-10')).then((rows) => (answered(), rows))
    await vi.waitFor(() => expect(first.waited).toHaveBeenCalledTimes(1))
    await new Promise((next) => setTimeout(next, 20))
    expect(answered).not.toHaveBeenCalled()
    first.finish()
    expect(await asked).toEqual([{ month: '2026-10', payload: { n: 7 } }])
    expect(second.waited).not.toHaveBeenCalled()
  })
})

describe('AC-14004.1 넣기 · 고치기 · 지우기', () => {
  it('AC-14004.1: 넣고 돌려받는다. 여러 줄을 넣으면 빠진 칸은 기본값이다', async () => {
    const made = await ok(sb.from('tasks').insert({ title: '새 일' }).select('id, title, hospital_id').single())
    expect(made).toMatchObject({ title: '새 일', hospital_id: DEMO_HOSPITAL.id })
    const quiet = await sb.from('tasks').insert([{ id: 'a', title: '하나' }, { title: '둘', sort: 5 }], { defaultToNull: false })
    expect(quiet).toMatchObject({ status: 201, data: null, error: null })
    expect(await ok(sb.from('tasks').select('title').order('created_at').gte('sort', 5))).toEqual([{ title: '둘' }])
    expect(demo.db.rows('tasks').find((row) => row.title === '둘')?.id).toMatch(/^[0-9a-f-]{36}$/)
    // 말하지 않으면 DB처럼 빠진 칸이 빈 값이다
    await sb.from('tasks').insert([{ title: '셋', sort: 1 }, { title: '넷' }])
    expect(await ok(sb.from('tasks').select('sort').eq('title', '넷').single())).toEqual({ sort: null })
  })

  it('AC-14004.1: 겹치면 409 · 23505', async () => {
    const reply = await sb.from('tasks').insert({ id: 't1', title: '겹침' })
    expect(reply.status).toBe(409)
    expect(reply.error?.code).toBe('23505')
  })

  it('AC-14004.1: 덮어쓰기(onConflict) · 넘어가기(ignoreDuplicates)', async () => {
    const onConflict = 'hospital_id,day'
    const saved = await ok(sb.from('sales_days').upsert([{ day: day(1), total: 1 }, { day: day(20), total: 2 }], { onConflict }).select('day, total, memo'))
    expect(saved).toEqual([
      { day: day(1), total: 1, memo: null },
      { day: day(20), total: 2, memo: null },
    ])
    expect(await ok(sb.from('sales_days').upsert({ day: day(1), total: 9 }, { onConflict, ignoreDuplicates: true }).select())).toEqual([])
    expect(await ok(sb.from('sales_days').select('total').eq('day', day(1)).single())).toEqual({ total: 1 })
  })

  it('AC-14004.1: 고치기 · 지우기는 거른 줄만, 거르기가 없으면 400', async () => {
    expect(await sb.from('tasks').update({ done: true }).eq('id', 't1')).toMatchObject({ status: 204, data: null, error: null })
    expect(await ok(sb.from('tasks').update({ done: false }).eq('id', '없음').select('id'))).toEqual([])
    expect(await ok(sb.from('tasks').delete().eq('done', true).select('id').order('id'))).toEqual([{ id: 't1' }, { id: 't2' }])
    expect(demo.db.rows('tasks')).toEqual([])
    expect((await sb.from('sales_days').delete()).status).toBe(400)
    expect((await sb.from('sales_days').update({ total: 0 })).status).toBe(400)
    expect(demo.db.rows('sales_days')).toHaveLength(12)
  })

  it('AC-14004.1: 읽은 때의 시각으로 잠그면 그새 고친 줄은 0줄이다', async () => {
    const row = await ok(sb.from('tasks').insert({ title: '잠금' }).select('id, updated_at').single())
    const change = (at: unknown) => ok(sb.from('tasks').update({ title: '고침' }).eq('id', row?.id).eq('updated_at', at).select('id'))
    expect(await change(row?.updated_at)).toHaveLength(1)
    expect(await change(row?.updated_at)).toHaveLength(0)
  })

  it('AC-14004.1: 일정 탭의 저장 파일이 그대로 돈다(더하기 · 읽기 · 고치기 · 지우기)', async () => {
    const draft = { title: '직원 회의', startDay: day(14), endDay: day(14), allDay: true, startMin: 540, endMin: 600, repeat: 'none', color: 'peacock', memo: '' } as const
    const made = await addSchedule(sb, draft)
    if (made === 'blocked') throw new Error('막힘')
    expect(await listSchedule(sb, day(1), day(31))).toEqual([made])
    expect(await updateSchedule(sb, made.id, { ...draft, title: '전체 회의' })).toMatchObject({ id: made.id, title: '전체 회의' })
    expect(await changeSchedule(sb, made.id, day(14), 'one', null)).toBe(made.id)
    expect(await listSchedule(sb, day(1), day(31))).toEqual([])
    await deleteSchedule(sb, made.id)
  })
})

describe('AC-14003.2 함수(rpc)', () => {
  it('AC-14003.2: 묶음의 함수에 인자 · 저장소 · 세계를 준다. 던진 DB 오류 번호는 그대로 간다', async () => {
    expect(await ok(sb.rpc('echo', { p_a: 1 }))).toEqual({ args: { p_a: 1 }, today: TEST_TODAY, tasks: 2 })
    expect(await ok(sb.rpc('later'))).toBe(3)
    expect(await ok(sb.rpc('nothing'))).toBeNull()
    expect(await sb.rpc('touch_all')).toMatchObject({ status: 204, error: null })
    expect(demo.db.rows('tasks').every((row) => row.done === true)).toBe(true)
    expect((await sb.rpc('refuse')).error).toMatchObject({ code: '54000' })
  })

  it('AC-14003.2: 여러 줄 답에는 거르기 · 차례 · 쪽이 듣는다', async () => {
    expect(await ok(sb.rpc('listing').select('day').gt('total', 1000).order('day', { ascending: false }).range(0, 0))).toEqual([{ day: day(12) }])
  })

  it('AC-14003.2: 등록하지 않은 함수는 404, 함수 안 실수는 500으로 드러난다', async () => {
    const reply = await sb.rpc('없는_함수')
    expect(reply.status).toBe(404)
    expect(reply.error?.code).toBe('PGRST202')
    expect((await sb.rpc('broken')).status).toBe(500)
  })

  it('AC-14003.2: 병원 번호 · 데스크 · 가입 EMR 같은 바탕 함수와 병원 줄은 묶음 없이도 있다', async () => {
    expect(await ok(sb.rpc('my_hospital_id'))).toBe(DEMO_HOSPITAL.id)
    expect(await ok(sb.rpc('my_clinic_hospital_id'))).toBe(DEMO_HOSPITAL.id)
    expect(await ok(sb.rpc('my_desk'))).toEqual([])
    expect(await ok(sb.rpc('my_signup_emr'))).toBe('bit')
    expect(await ok(sb.from('hospitals').select('name').eq('owner_id', DEMO_USER_ID).single())).toEqual({ name: DEMO_HOSPITAL.name })
  })
})

describe('AC-14003.9 파일 저장소', () => {
  it('AC-14003.9: 올리기 · 받기 · 목록 · 서명 주소 · 지우기', async () => {
    const box = sb.storage.from('inventory-photos')
    const body = new Blob(['사진'], { type: 'image/jpeg' })
    expect(await ok(box.upload('a/1.jpg', body, { contentType: 'image/jpeg' }))).toMatchObject({ path: 'a/1.jpg' })
    expect((await box.upload('a/1.jpg', body)).error).not.toBeNull()
    expect((await box.upload('a/1.jpg', body, { upsert: true })).error).toBeNull()
    const got = await ok(box.download('a/1.jpg'))
    expect(await got?.text()).toBe('사진')
    expect((await ok(box.list('a')))?.map((file) => file.name)).toEqual(['1.jpg'])
    expect((await ok(box.createSignedUrl('a/1.jpg', 60)))?.signedUrl).toBe(`${TEST_URL}/storage/v1/object/sign/inventory-photos/a/1.jpg?token=demo`)
    expect(await ok(box.remove(['a/1.jpg']))).toHaveLength(1)
    expect((await box.download('a/1.jpg')).error).not.toBeNull()
    expect((await box.createSignedUrl('a/1.jpg', 60)).error).not.toBeNull()
  })

  it('AC-14003.9: 모르는 저장소 길은 400이다', async () => {
    expect((await demo.answer(`${TEST_URL}/storage/v1/bucket`))?.status).toBe(400)
  })

  it('AC-14003.9: 자료실의 저장 파일이 그대로 돈다(서명 올리기 → 표 줄 → 지우기)', async () => {
    const send = demo.answer
    vi.stubGlobal(
      'XMLHttpRequest',
      class {
        status = 0
        responseText = ''
        upload = {}
        onload: (() => void) | null = null
        private url = ''
        open(_method: string, url: string) {
          this.url = url
        }
        setRequestHeader() {}
        abort() {}
        send(body: Blob) {
          void send(this.url, { method: 'PUT', body }).then(async (reply) => {
            this.status = reply?.status ?? 0
            this.responseText = (await reply?.text()) ?? ''
            this.onload?.()
          })
        }
      },
    )
    const file = new File(['내용'], '안내.txt', { type: 'text/plain' })
    const input = { file, name: '안내', category: 'guide', description: '' } as const
    const saved = await uploadLibraryFile(input)
    expect(saved.fileName).toBe('안내.txt')
    await expect(uploadLibraryFile(input)).rejects.toThrow(new LibraryError('E-LIBRARY-FILE-EXISTS'))
    await deleteLibraryFile(saved)
    expect(demo.db.rows('library_files')).toEqual([])
    vi.unstubAllGlobals()
  })
})

describe('AC-14003.2 가짜 세션', () => {
  it('AC-14003.2: 로그인한 사람은 지어낸 원장이고, 나가기도 성공한다', async () => {
    const jar = new Map<string, string>()
    const auth = createBrowserClient(TEST_URL, 'anon-test', {
      isSingleton: false,
      global: { fetch: async (input, init) => (await demo.answer(input, init)) ?? Response.error() },
      cookies: {
        getAll: () => [...jar].map(([name, value]) => ({ name, value })),
        setAll: (list) => list.forEach(({ name, value }) => (value === '' ? jar.delete(name) : jar.set(name, value))),
      },
    }).auth
    const asked = await demo.answer(`${TEST_URL}/auth/v1/user`)
    expect(await asked?.json()).toMatchObject({ id: DEMO_USER_ID, email: 'sample@example.com' })
    const session = (await (await demo.answer(`${TEST_URL}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', body: '{}' }))?.json()) as Row
    const { error } = await auth.setSession({ access_token: String(session.access_token), refresh_token: String(session.refresh_token) })
    expect(error).toBeNull()
    expect((await auth.getSession()).data.session?.user.id).toBe(DEMO_USER_ID)
    expect((await auth.signOut()).error).toBeNull()
    expect((await demo.answer(`${TEST_URL}/auth/v1/signup`, { method: 'POST', body: '{}' }))?.status).toBe(400)
  })
})
