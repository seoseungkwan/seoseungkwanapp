import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  VIEW_COOKIE,
  VIEW_HEADER,
  VIEW_READ_RPCS,
  clearViewCookie,
  dropViewKey,
  readOnlyFetch,
  readViewKey,
  setViewKey,
  viewCookie,
  viewKeyOf,
} from './viewKey'

// 보기 열쇠 쿠키·요청 머리·보는 중 브라우저 쓰기 거르기 (admin-view REQ-8004, design.md '보기 열쇠 · 브라우저 쓰기 막기').
// 실제 Supabase에 붙지 않는다. 진짜 fetch 대신 가짜(base)를 넘겨 부른 것만 본다
const KEY = '0f8fad5b-d9cb-469f-a165-70867728950e'
const UPPER = '0F8FAD5B-D9CB-469F-A165-70867728950E'
const BASE = 'https://abcd.supabase.co'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AC-8004.1 쿠키 이름·머리 이름', () => {
  it('AC-8004.1: 쿠키는 ssk_view, 요청 머리는 x-ssk-view다', () => {
    expect(VIEW_COOKIE).toBe('ssk_view')
    expect(VIEW_HEADER).toBe('x-ssk-view')
  })
})

describe('AC-8004.1 readViewKey — 쿠키 글에서 열쇠 읽기', () => {
  it.each([
    ['열쇠 하나', `ssk_view=${KEY}`, KEY],
    ['다른 쿠키 사이', `sb-abcd-auth-token=base64-abc; ssk_view=${KEY}; theme=dark`, KEY],
    ['빈칸 없이 이어 붙음', `a=1;ssk_view=${KEY}`, KEY],
    ['끝에 ;', `ssk_view=${KEY};`, KEY],
    ['대문자 → 소문자', `ssk_view=${UPPER}`, KEY],
  ])('AC-8004.1: uuid 모양이면 그 값(소문자)이다 — %s', (_, text, expected) => {
    expect(readViewKey(text)).toBe(expected)
  })

  it.each([
    ['빈 글', ''],
    ['쿠키 없음', 'sb-abcd-auth-token=base64-abc; theme=dark'],
    ['값 비었음', 'ssk_view='],
    ['uuid 아님', 'ssk_view=not-a-uuid'],
    ['uuid 뒤에 더 붙음', `ssk_view=${KEY}-x`],
    ['중괄호', `ssk_view={${KEY}}`],
    ['따옴표', `ssk_view="${KEY}"`],
    ['한 자리 모자람', `ssk_view=${KEY.slice(0, -1)}`],
    ['16진수 아닌 글자', `ssk_view=${KEY.slice(0, -1)}g`],
    ['이름이 더 김(앞)', `xssk_view=${KEY}`],
    ['이름이 더 김(뒤)', `ssk_view2=${KEY}`],
    ['다른 쿠키 값 안에 이름', `note=ssk_view=${KEY}`],
  ])('AC-8004.1: 아니면 null이다 — %s', (_, text) => {
    expect(readViewKey(text)).toBeNull()
  })
})

describe('AC-8004.1 viewKeyOf — 쿠키 값 하나 보기(서버 쿠키 저장소용)', () => {
  it.each([
    [KEY, KEY],
    [UPPER, KEY],
    ['', null],
    ['not-a-uuid', null],
    [`${KEY};Path=/`, null],
    [undefined, null],
    [null, null],
  ])('AC-8004.1: %s → %s', (value, expected) => {
    expect(viewKeyOf(value)).toBe(expected)
  })
})

describe('AC-8004.1 쿠키 쓰기 글', () => {
  it('AC-8004.1: viewCookie는 세션 쿠키다(Max-Age·Expires 없음 = 브라우저를 닫으면 사라짐)', () => {
    expect(viewCookie(KEY)).toBe(`ssk_view=${KEY}; Path=/; SameSite=Lax; Secure`)
    expect(viewCookie(KEY)).not.toMatch(/max-age|expires/i)
  })

  it('AC-8004.1: clearViewCookie는 같은 이름·경로에 Max-Age=0이다', () => {
    expect(clearViewCookie()).toBe('ssk_view=; Path=/; SameSite=Lax; Secure; Max-Age=0')
  })

  it('AC-8004.1: setViewKey는 document.cookie에 viewCookie 글을 쓴다', () => {
    const doc = { cookie: '' }
    vi.stubGlobal('document', doc)
    setViewKey(KEY)
    expect(doc.cookie).toBe(`ssk_view=${KEY}; Path=/; SameSite=Lax; Secure`)
  })

  it('AC-8004.1: dropViewKey는 document.cookie에 clearViewCookie 글을 쓴다', () => {
    const doc = { cookie: `ssk_view=${KEY}` }
    vi.stubGlobal('document', doc)
    dropViewKey()
    expect(doc.cookie).toBe('ssk_view=; Path=/; SameSite=Lax; Secure; Max-Age=0')
  })
})

describe('AC-8004.3 VIEW_READ_RPCS — 보는 중에도 보내는 함수', () => {
  it('AC-8004.3: design.md의 목록 그대로다', () => {
    expect([...VIEW_READ_RPCS]).toEqual([
      'sales_code_totals',
      // spec stats-deep-daily AC-21302.1: 날마다 처방 건수를 하루 한 줄로 읽기
      'sales_day_counts',
      'notice_list',
      'notice_search',
      'notice_unread_count',
      'notice_ask_left',
      'notice_rule_alerts',
      'rule_change_alerts',
      // spec announce AC-2754.3: 공지사항 목록·안 읽은 글 읽기
      'announce_list',
      'announce_unread',
      'desk_members',
      'my_desk',
      'my_signup_emr',
      'admin_hospitals',
      'admin_view_hospitals',
      'admin_view_log',
      'admin_rows',
      'admin_calendar_rows',
      'my_admin_view',
      'start_admin_view',
      'stop_admin_view',
      // spec memo-book AC-10503.4: 보는 중 관리자 병원 문구 저장(관리자 · 보는 의원만, 함수가 본다)
      'admin_save_hospital_phrases',
      // spec memo-auto AC-10709.6: 보는 중 관리자 병원 문구 + 메모 설정 저절로 맞추기 몇 칸 저장(관리자 · 보는 의원만, 함수가 본다)
      'admin_save_memo_auto',
      'auto_upload_inj_group',
      'set_auto_upload_inj_group',
    ])
  })
})

// 보는 중 관리자 메모 설정 저절로 맞추기 저장(spec memo-auto REQ-10709 AC-10709.6, design.md 10절): 정의자 함수 admin_save_memo_auto만
// 더 보내고, 관리자 목록 함수 admin_memo_auto_list(관리자 화면에서만 부름)와 표에 바로 쓰기는 지금처럼 막는다
describe('AC-10709.6 VIEW_READ_RPCS — 보는 중 관리자 메모 설정 저절로 맞추기 저장', () => {
  it('AC-10709.6: admin_save_memo_auto가 admin_save_hospital_phrases 바로 뒤에 한 번 있고, admin_memo_auto_list는 없으며, 끝 두 이름(저장할 주사 묶음)은 그대로다', () => {
    expect(VIEW_READ_RPCS.filter((name) => name === 'admin_save_memo_auto')).toHaveLength(1)
    expect(VIEW_READ_RPCS.indexOf('admin_save_memo_auto')).toBe(VIEW_READ_RPCS.indexOf('admin_save_hospital_phrases') + 1)
    expect(VIEW_READ_RPCS).not.toContain('admin_memo_auto_list')
    expect(VIEW_READ_RPCS.filter((name) => name.includes('memo_auto'))).toEqual(['admin_save_memo_auto'])
    expect(VIEW_READ_RPCS.slice(-2)).toEqual(['auto_upload_inj_group', 'set_auto_upload_inj_group'])
  })

  it('AC-10709.6: 보는 중에도 POST /rest/v1/rpc/admin_save_memo_auto는 그대로 보낸다', async () => {
    const base = vi.fn(async () => new Response(null, { status: 204 }))
    const init = { method: 'POST', body: '{"p_phrases":null,"p_auto":{"auto_on":false,"pending":[]}}' }
    const response = await readOnlyFetch(base)(`${BASE}/rest/v1/rpc/admin_save_memo_auto`, init)
    expect(base).toHaveBeenCalledExactlyOnceWith(`${BASE}/rest/v1/rpc/admin_save_memo_auto`, init)
    expect(response.status).toBe(204)
  })

  it('AC-10709.6: 보는 중에도 저절로 맞추기 기록 읽기(GET)는 그대로 보낸다', async () => {
    const base = vi.fn(async () => new Response('[]', { status: 200 }))
    const path = '/rest/v1/claim_memo_auto?select=auto_on,origin,changes,blocked,pending,asks,last_eval,months,updated_at'
    const response = await readOnlyFetch(base)(`${BASE}${path}`, { method: 'GET' })
    expect(base).toHaveBeenCalledOnce()
    expect(response.status).toBe(200)
  })

  it.each([
    ['POST', '/rest/v1/claim_memo_auto'],
    ['PATCH', '/rest/v1/claim_memo_auto?hospital_id=eq.0f8fad5b-d9cb-469f-a165-70867728950e&updated_at=eq.2026-12-10T00%3A00%3A00Z'],
    ['DELETE', '/rest/v1/claim_memo_auto'],
    ['POST', '/rest/v1/rpc/admin_memo_auto_list'],
    ['POST', '/rest/v1/rpc/admin_save_memo_autox'],
    ['POST', '/rest/v1/rpc/save_memo_auto'],
    ['POST', '/rest/v1/rpc/admin_save_memo_auto/extra'],
    ['PATCH', '/rest/v1/rpc/admin_save_memo_auto'],
  ])('AC-10709.6: 보는 중 %s %s는 보내지 않고 403이다(다른 쓰기는 지금처럼 막음)', async (method, path) => {
    const base = vi.fn(async () => new Response('null', { status: 200 }))
    const response = await readOnlyFetch(base)(`${BASE}${path}`, { method, body: '{}' })
    expect(base).not.toHaveBeenCalled()
    expect(response.status).toBe(403)
    expect(await response.text()).toBe('{"code":"E-VIEW-READONLY"}')
  })

  it('AC-10709.6: 관리자 화면(/admin/applications)에서는 admin_memo_auto_list를 거르지 않고 보낸다', async () => {
    vi.stubGlobal('location', { pathname: '/admin/applications' })
    const base = vi.fn(async () => new Response('[]', { status: 200 }))
    const response = await readOnlyFetch(base)(`${BASE}/rest/v1/rpc/admin_memo_auto_list`, { method: 'POST', body: '{}' })
    expect(base).toHaveBeenCalledOnce()
    expect(response.status).toBe(200)
  })
})

// 보는 중 관리자 병원 문구 저장(spec memo-book REQ-10503 AC-10503.4, design.md 5절): 정의자 함수 하나만 보내고,
// 병원 문구 표·지난 메모 표에 바로 쓰기와 비슷한 이름 함수는 지금처럼 막는다
describe('AC-10503.4 VIEW_READ_RPCS — 보는 중 관리자 병원 문구 저장', () => {
  it('AC-10503.4: admin_save_hospital_phrases가 한 번 있고, 앞서 정한 끝 두 이름(저장할 주사 묶음)은 그대로 끝에 있다', () => {
    expect(VIEW_READ_RPCS.filter((name) => name === 'admin_save_hospital_phrases')).toHaveLength(1)
    expect(VIEW_READ_RPCS.slice(-2)).toEqual(['auto_upload_inj_group', 'set_auto_upload_inj_group'])
  })

  it('AC-10503.4: 보는 중에도 POST /rest/v1/rpc/admin_save_hospital_phrases는 그대로 보낸다', async () => {
    const base = vi.fn(async () => new Response(null, { status: 204 }))
    const init = { method: 'POST', body: '{"p_phrases":{"codes":{}}}' }
    const response = await readOnlyFetch(base)(`${BASE}/rest/v1/rpc/admin_save_hospital_phrases`, init)
    expect(base).toHaveBeenCalledExactlyOnceWith(`${BASE}/rest/v1/rpc/admin_save_hospital_phrases`, init)
    expect(response.status).toBe(204)
  })

  it('AC-10503.4: 보는 중에도 지난 메모 · 병원 문구 읽기(GET)는 그대로 보낸다', async () => {
    for (const path of ['/rest/v1/claim_memo_books?select=book,updated_at', '/rest/v1/claim_hospital_settings?select=phrases,dx_links']) {
      const base = vi.fn(async () => new Response('[]', { status: 200 }))
      const response = await readOnlyFetch(base)(`${BASE}${path}`, { method: 'GET' })
      expect(base, path).toHaveBeenCalledOnce()
      expect(response.status).toBe(200)
    }
  })

  it.each([
    ['POST', '/rest/v1/claim_hospital_settings'],
    ['POST', '/rest/v1/claim_hospital_settings?on_conflict=hospital_id'],
    ['PATCH', '/rest/v1/claim_hospital_settings?hospital_id=eq.0f8fad5b-d9cb-469f-a165-70867728950e'],
    ['POST', '/rest/v1/claim_memo_books?on_conflict=hospital_id'],
    ['PATCH', '/rest/v1/claim_memo_books'],
    ['DELETE', '/rest/v1/claim_memo_books'],
    ['POST', '/rest/v1/rpc/admin_save_hospital_phrasesx'],
    ['POST', '/rest/v1/rpc/admin_save_hospital_settings'],
    ['POST', '/rest/v1/rpc/save_hospital_phrases'],
    ['POST', '/rest/v1/rpc/admin_save_hospital_phrases/extra'],
    ['PATCH', '/rest/v1/rpc/admin_save_hospital_phrases'],
  ])('AC-10503.4: 보는 중 %s %s는 보내지 않고 403이다(다른 쓰기는 지금처럼 막음)', async (method, path) => {
    const base = vi.fn(async () => new Response('null', { status: 200 }))
    const response = await readOnlyFetch(base)(`${BASE}${path}`, { method, body: '{}' })
    expect(base).not.toHaveBeenCalled()
    expect(response.status).toBe(403)
    expect(await response.text()).toBe('{"code":"E-VIEW-READONLY"}')
  })
})

describe('AC-4206.4 VIEW_READ_RPCS — 관리자 예약 다시 예약·빈자리 읽기', () => {
  it('AC-4206.4: admin_rows 바로 뒤에 admin_calendar_rows가 있다(정의자 함수, 관리자인지는 함수가 본다)', () => {
    expect(VIEW_READ_RPCS).toContain('admin_calendar_rows')
    expect(VIEW_READ_RPCS.indexOf('admin_calendar_rows')).toBe(VIEW_READ_RPCS.indexOf('admin_rows') + 1)
  })

  it('AC-4206.4: 보는 중에도 POST /rest/v1/rpc/admin_calendar_rows는 그대로 보낸다', async () => {
    const base = vi.fn(async () => new Response('[]', { status: 200 }))
    const response = await readOnlyFetch(base)(`${BASE}/rest/v1/rpc/admin_calendar_rows`, { method: 'POST', body: '{}' })
    expect(base).toHaveBeenCalledOnce()
    expect(response.status).toBe(200)
  })

  it.each(['admin_calendar_rowsx', 'admin_calendar', 'save_calendar_rows'])('AC-4206.4: 비슷한 이름 %s는 지금처럼 막힌다', async (name) => {
    const base = vi.fn(async () => new Response('null', { status: 200 }))
    const response = await readOnlyFetch(base)(`${BASE}/rest/v1/rpc/${name}`, { method: 'POST', body: '{}' })
    expect(base).not.toHaveBeenCalled()
    expect(response.status).toBe(403)
  })
})

describe('AC-8302.6 VIEW_READ_RPCS — 저장할 주사 묶음 읽기·고르기', () => {
  it('AC-8302.6: 지금 목록 뒤에 auto_upload_inj_group·set_auto_upload_inj_group 두 이름이 더해진다', () => {
    expect(VIEW_READ_RPCS.slice(-2)).toEqual(['auto_upload_inj_group', 'set_auto_upload_inj_group'])
  })

  it.each(['auto_upload_inj_group', 'set_auto_upload_inj_group'])('AC-8302.6: 보는 중에도 POST /rest/v1/rpc/%s는 그대로 보낸다', async (name) => {
    const base = vi.fn(async () => new Response('null', { status: 200 }))
    const response = await readOnlyFetch(base)(`${BASE}/rest/v1/rpc/${name}`, { method: 'POST', body: '{}' })
    expect(base).toHaveBeenCalledOnce()
    expect(response.status).toBe(200)
  })

  it.each(['set_auto_upload_months', 'auto_upload_inj_groupx', 'save_stats_rx_groups'])('AC-8302.6: 다른 쓰기 함수 %s는 지금처럼 막힌다', async (name) => {
    const base = vi.fn(async () => new Response('null', { status: 200 }))
    const response = await readOnlyFetch(base)(`${BASE}/rest/v1/rpc/${name}`, { method: 'POST', body: '{}' })
    expect(base).not.toHaveBeenCalled()
    expect(response.status).toBe(403)
  })
})

// 공지사항(spec announce REQ-2754 AC-2754.3, design.md 1절 '보는 중'): 읽기 함수 둘만 보내고, 읽음·쓰기·지우기·읽은 의원 함수는 막는다
describe('AC-2754.3 VIEW_READ_RPCS — 공지사항 읽기 함수', () => {
  const READS = ['announce_list', 'announce_unread']
  const WRITES = ['announce_mark_read', 'announce_save', 'announce_delete', 'announce_read_clinics']

  it('AC-2754.3: announce_list·announce_unread는 있고 나머지 공지 함수 넷은 없다', () => {
    for (const name of READS) expect(VIEW_READ_RPCS).toContain(name)
    for (const name of WRITES) expect(VIEW_READ_RPCS).not.toContain(name)
    expect(VIEW_READ_RPCS.filter((name) => name.startsWith('announce'))).toEqual(READS)
  })

  it('AC-2754.3: 앞서 정한 끝 두 이름(저장할 주사 묶음)은 그대로 끝에 있다', () => {
    expect(VIEW_READ_RPCS.slice(-2)).toEqual(['auto_upload_inj_group', 'set_auto_upload_inj_group'])
  })

  it.each(READS)('AC-2754.3: 보는 중에도 POST /rest/v1/rpc/%s는 그대로 보낸다', async (name) => {
    const base = vi.fn(async () => new Response('[]', { status: 200 }))
    const response = await readOnlyFetch(base)(`${BASE}/rest/v1/rpc/${name}`, { method: 'POST', body: '{"p_ids":null}' })
    expect(base).toHaveBeenCalledOnce()
    expect(response.status).toBe(200)
  })

  it.each([...WRITES, 'announce_listx', 'announce_unread_count'])('AC-2754.3: 보는 중 POST /rest/v1/rpc/%s는 보내지 않고 403이다', async (name) => {
    const base = vi.fn(async () => new Response('null', { status: 200 }))
    const response = await readOnlyFetch(base)(`${BASE}/rest/v1/rpc/${name}`, { method: 'POST', body: '{}' })
    expect(base).not.toHaveBeenCalled()
    expect(response.status).toBe(403)
    expect(await response.text()).toBe('{"code":"E-VIEW-READONLY"}')
  })

  it('AC-2754.3: 보는 중 바구니 announce — 받기 서명은 보내고, 올리기 서명·지우기는 막는다', async () => {
    const sign = vi.fn(async () => new Response('{}', { status: 200 }))
    expect((await readOnlyFetch(sign)(`${BASE}/storage/v1/object/sign/announce/0f8fad5b-d9cb-469f-a165-70867728950e`, { method: 'POST' })).status).toBe(200)
    expect(sign).toHaveBeenCalledOnce()
    const blocked: [string, string][] = [
      ['POST', '/storage/v1/object/upload/sign/announce/0f8fad5b-d9cb-469f-a165-70867728950e'],
      ['DELETE', '/storage/v1/object/announce'],
    ]
    for (const [method, path] of blocked) {
      const base = vi.fn(async () => new Response('{}', { status: 200 }))
      expect((await readOnlyFetch(base)(`${BASE}${path}`, { method })).status).toBe(403)
      expect(base).not.toHaveBeenCalled()
    }
  })
})

// 가짜 진짜 fetch. 부르면 200 답
function fakeBase() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    void input
    void init
    return new Response('[]', { status: 200 })
  })
}

const PASS: [string, string][] = [
  ['GET', '/rest/v1/tasks?select=*'],
  ['get', '/rest/v1/tasks?select=*'],
  ['HEAD', '/rest/v1/tasks?select=*'],
  ['GET', '/storage/v1/object/authenticated/inventory-photos/h1/a.jpg'],
  ['POST', '/auth/v1/token?grant_type=refresh_token'],
  ['POST', '/auth/v1/logout'],
  ['PUT', '/auth/v1/user'],
  ['DELETE', '/auth/v1/factors/f1'],
  ...VIEW_READ_RPCS.map((name): [string, string] => ['POST', `/rest/v1/rpc/${name}`]),
  ['POST', '/rest/v1/rpc/notice_list?limit=20'],
  ['POST', '/storage/v1/object/sign/inventory-photos/h1/a.jpg'],
  ['POST', '/storage/v1/object/sign/inventory-photos'],
  ['POST', '/storage/v1/object/list/inventory-photos'],
]

const BLOCK: [string, string][] = [
  ['POST', '/rest/v1/tasks'],
  ['post', '/rest/v1/tasks'],
  ['PATCH', '/rest/v1/tasks?id=eq.1'],
  ['PUT', '/rest/v1/tasks?id=eq.1'],
  ['DELETE', '/rest/v1/tasks?id=eq.1'],
  ['POST', '/rest/v1/rpc/save_fake_note'],
  ['POST', '/rest/v1/rpc/notice_listx'],
  ['POST', '/rest/v1/rpc/'],
  ['POST', '/rest/v1/rpc/notice_list/extra'],
  ['PATCH', '/rest/v1/rpc/notice_list'],
  ['POST', '/storage/v1/object/inventory-photos/h1/a.jpg'],
  ['PUT', '/storage/v1/object/inventory-photos/h1/a.jpg'],
  ['DELETE', '/storage/v1/object/inventory-photos'],
  ['POST', '/storage/v1/object/move'],
  ['POST', '/storage/v1/object/copy'],
  ['POST', '/storage/v1/object/upload/sign/inventory-photos/h1/a.jpg'],
  ['PUT', '/storage/v1/object/sign/inventory-photos/h1/a.jpg'],
  ['POST', '/storage/v1/bucket'],
  // 경로 비틀기: 주소 표준화 뒤의 경로로 본다
  ['POST', '/auth/v1/../../rest/v1/tasks'],
  ['POST', '/auth/v1/%2e%2e/%2e%2e/rest/v1/tasks'],
  ['POST', '/storage/v1/object/sign/../inventory-photos/a.jpg'],
  ['POST', '//rest/v1/tasks'],
  ['POST', '/rest//v1/tasks'],
]

async function expectBlocked(response: Response, base: ReturnType<typeof fakeBase>) {
  expect(base).not.toHaveBeenCalled()
  expect(response.status).toBe(403)
  expect(response.headers.get('content-type')).toBe('application/json')
  expect(await response.text()).toBe('{"code":"E-VIEW-READONLY"}')
}

describe('AC-8004.3 readOnlyFetch — 보는 중 쓰기 거르기', () => {
  it.each(PASS)('AC-8004.3: %s %s는 그대로 보낸다', async (method, path) => {
    const base = fakeBase()
    const init = { method, headers: { apikey: 'anon-key' } }
    const response = await readOnlyFetch(base)(`${BASE}${path}`, init)
    expect(base).toHaveBeenCalledExactlyOnceWith(`${BASE}${path}`, init)
    expect(response.status).toBe(200)
  })

  it.each(BLOCK)('AC-8004.3: %s %s는 보내지 않고 403 {"code":"E-VIEW-READONLY"}다', async (method, path) => {
    const base = fakeBase()
    const response = await readOnlyFetch(base)(`${BASE}${path}`, { method, body: '{}' })
    await expectBlocked(response, base)
  })

  it('AC-8004.3: 방법이 없으면 GET으로 보고 그대로 보낸다', async () => {
    const base = fakeBase()
    await readOnlyFetch(base)(`${BASE}/rest/v1/tasks`)
    expect(base).toHaveBeenCalledOnce()
  })

  it('AC-8004.3: URL 꼴 주소도 같은 규칙이다', async () => {
    const base = fakeBase()
    const response = await readOnlyFetch(base)(new URL(`${BASE}/rest/v1/tasks`), { method: 'POST' })
    await expectBlocked(response, base)
  })

  it('AC-8004.3: Request 꼴이면 그 방법으로 본다(쓰기는 막고 읽기는 보낸다)', async () => {
    const base = fakeBase()
    const blocked = await readOnlyFetch(base)(new Request(`${BASE}/rest/v1/tasks`, { method: 'DELETE' }))
    await expectBlocked(blocked, base)
    const read = new Request(`${BASE}/rest/v1/tasks`)
    await readOnlyFetch(base)(read)
    expect(base).toHaveBeenCalledExactlyOnceWith(read, undefined)
  })

  it('AC-8004.3: Request가 GET이어도 init 방법이 쓰기면 막는다', async () => {
    const base = fakeBase()
    const response = await readOnlyFetch(base)(new Request(`${BASE}/rest/v1/tasks`), { method: 'PATCH' })
    await expectBlocked(response, base)
  })

  it('AC-8004.3: 보낸 답은 진짜 fetch의 답 그대로다', async () => {
    const answer = new Response('{"ok":1}', { status: 201 })
    const base = vi.fn(async () => answer)
    const response = await readOnlyFetch(base)(`${BASE}/rest/v1/rpc/my_admin_view`, { method: 'POST' })
    expect(response).toBe(answer)
  })
})

describe('AC-8004.3·AC-13201.4 readOnlyFetch — 관리자 화면(/admin·/consulting과 그 아래)에서는 거르지 않는다', () => {
  // viewPaths.ts의 isAdminScreen과 같은 주소 표(AC-8007.3)
  const ADMIN = ['/admin', '/admin/compare', '/admin/x', '/consulting', '/consulting/work', '/consulting/report']
  const NOT_ADMIN = ['/administrator', '/consultings', '/consulting-x', '/claim/consulting', '/location', '/dashboard', '/', '/claim/admin']

  it.each(ADMIN)('AC-8004.3·AC-13201.4: 지금 페이지가 %s이면 막을 요청도 모두 그대로 보낸다', async (pathname) => {
    vi.stubGlobal('location', { pathname })
    for (const [method, path] of BLOCK) {
      const base = fakeBase()
      const init = { method, body: '{}' }
      const response = await readOnlyFetch(base)(`${BASE}${path}`, init)
      expect(base).toHaveBeenCalledExactlyOnceWith(`${BASE}${path}`, init)
      expect(response.status).toBe(200)
    }
  })

  it.each(NOT_ADMIN)('AC-8004.3: 지금 페이지가 %s이면 거른다', async (pathname) => {
    vi.stubGlobal('location', { pathname })
    for (const [method, path] of BLOCK) {
      const base = fakeBase()
      const response = await readOnlyFetch(base)(`${BASE}${path}`, { method })
      await expectBlocked(response, base)
    }
  })

  it('AC-8004.3: 페이지 주소는 만들 때가 아니라 요청을 보낼 때 본다', async () => {
    const page = { pathname: '/dashboard' }
    vi.stubGlobal('location', page)
    const base = fakeBase()
    const wrapped = readOnlyFetch(base)
    await expectBlocked(await wrapped(`${BASE}/rest/v1/hospital_regions`, { method: 'POST' }), base)
    page.pathname = '/admin'
    await wrapped(`${BASE}/rest/v1/hospital_regions`, { method: 'POST' })
    expect(base).toHaveBeenCalledOnce()
  })
})
