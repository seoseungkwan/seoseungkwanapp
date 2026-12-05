// @vitest-environment jsdom
// 공지사항 저장 함수 (specs/announce TASK-2, REQ-2753 · AC-2753.1~2753.6, design.md 4절).
// 실제 Supabase에 붙지 않는다. 가짜 클라이언트가 정의자 함수(rpc)·바구니 announce에 무엇이 어떤 차례로 나갔는지 적어 두고,
// 올리기 PUT은 가짜 XMLHttpRequest가 진행률·답을 흉내 낸다. 함수·바구니 권한은 supabase/announce.rls.test.ts가 증명한다.
// 글·파일 이름·크기·바이트·주소·id는 모두 지어낸 값이다
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_BYTES, readInfo, type AnnounceFile, type Announcement, type ReadClinic } from '@/lib/announce/announce'
import {
  AnnounceError,
  AnnounceStopped,
  deleteAnnouncement,
  downloadAnnounceFile,
  listAnnouncements,
  markAnnouncementRead,
  readClinics,
  saveAnnouncement,
  unreadAnnouncementIds,
  type AnnounceDraft,
} from './announce'

const { supabaseBrowser } = vi.hoisted(() => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

const BUCKET = 'announce'
const SECRET = 'secret detail' // 서버 답에 섞여 온 글자. 밖으로 나가면 안 된다
const BYTES_TEXT = 'PK-fake-zip-bytes-2b9d' // 파일 내용. 오류에 섞이면 안 된다
const RAW_ERROR = { message: `permission denied (${SECRET})`, code: '42501', details: SECRET, hint: null }
const ID_1 = '6a1f0c2e-3b4d-4e5f-8a6b-7c8d9e0f1a21'
const ID_2 = '6a1f0c2e-3b4d-4e5f-8a6b-7c8d9e0f1a22'
const NEW_ID = '6a1f0c2e-3b4d-4e5f-8a6b-7c8d9e0f1a99'
const UUID_1 = '3f1c2a7e-9b4d-4e21-8c5a-0d6e7f8a9b11'
const UUID_2 = '3f1c2a7e-9b4d-4e21-8c5a-0d6e7f8a9b12'
const UUID_3 = '3f1c2a7e-9b4d-4e21-8c5a-0d6e7f8a9b13'
const FILE_ID_1 = '9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c61'
const FILE_ID_2 = '9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c62'
const PATH_1 = '7d0e5c1b-2a3f-4b6c-9d8e-1f2a3b4c5d61'
const PATH_2 = '7d0e5c1b-2a3f-4b6c-9d8e-1f2a3b4c5d62'
const H_0 = 'c0000000-0000-4000-8000-000000000000'
const H_1 = 'c0000000-0000-4000-8000-000000000001'
const H_2 = 'c0000000-0000-4000-8000-000000000002'
const SIGNED_URL = `https://example.supabase.co/storage/v1/object/sign/announce/${PATH_1}?token=fake-download-token&download=x`
const uploadUrl = (path: unknown) => `https://example.supabase.co/storage/v1/object/upload/sign/announce/${String(path)}?token=fake-upload-token`
const CREATED = '2026-12-04T08:50:00.123456+00:00'
const ITEM_KEYS = ['body', 'createdAt', 'editedAt', 'files', 'id', 'pinned', 'title', 'unread']
const FILE_KEYS = ['id', 'name', 'path', 'size']

/** announce_list가 돌려주는 한 줄 */
const dbRow = (over: Record<string, unknown> = {}) => ({
  id: ID_1,
  title: '도우미 새 판 설치 부탁드려요',
  body: '청구 도우미 0.17.1 판이 나왔어요.\nhttps://seoseungkwanapp.vercel.app/library',
  pinned: true,
  created_at: CREATED,
  edited_at: null,
  files: [
    { id: FILE_ID_1, name: 'precheck-helper-0.17.1.zip', path: PATH_1, size: 1_258_291 },
    { id: FILE_ID_2, name: '도우미_새판_까는법.pdf', path: PATH_2, size: 839_680 },
  ],
  unread: true,
  ...over,
})
const fileOf = (id: string, name: string, path: string, size: number): AnnounceFile => ({ id, name, path, size })
const FILE_1 = fileOf(FILE_ID_1, 'precheck-helper-0.17.1.zip', PATH_1, 1_258_291)
const FILE_2 = fileOf(FILE_ID_2, '도우미_새판_까는법.pdf', PATH_2, 839_680)
const item: Announcement = {
  id: ID_1,
  title: '도우미 새 판 설치 부탁드려요',
  body: '청구 도우미 0.17.1 판이 나왔어요.\nhttps://seoseungkwanapp.vercel.app/library',
  pinned: true,
  createdAt: CREATED,
  editedAt: null,
  files: [FILE_1, FILE_2],
  unread: true,
}

type Call =
  | { kind: 'rpc'; fn: string; args: unknown }
  | { kind: 'storage'; bucket: string; op: 'createSignedUrl' | 'createSignedUploadUrl' | 'remove'; args: unknown[] }
type Reply = { data?: unknown; error?: unknown }
type Sent = { data: unknown; error: unknown }

/** 모든 부름(함수·바구니·PUT)을 차례로 적는다 */
let log: string[] = []

/** 아무 오류 없이 답하는 기본 답 */
function okReply(call: Call): Reply {
  if (call.kind === 'storage') {
    if (call.op === 'createSignedUrl') return { data: { signedUrl: SIGNED_URL } }
    if (call.op === 'createSignedUploadUrl') return { data: { signedUrl: uploadUrl(call.args[0]), token: 'fake-upload-token', path: call.args[0] } }
    return { data: (call.args[0] as string[]).map((name) => ({ name })) }
  }
  if (call.fn === 'announce_list') return { data: [dbRow()] }
  if (call.fn === 'announce_unread') return { data: [ID_1, ID_2] }
  if (call.fn === 'announce_save') return { data: NEW_ID }
  return { data: null }
}

/** 가짜 클라이언트를 브라우저 클라이언트 자리에 둔다. reply가 던지면 네트워크 예외와 같다 */
function fakeClient(reply: (call: Call) => Reply = okReply) {
  const calls: Call[] = []
  const send = (call: Call): Promise<Sent> => {
    calls.push(call)
    log.push(call.kind === 'rpc' ? `rpc:${call.fn}` : `storage:${call.op}`)
    return Promise.resolve()
      .then(() => reply(call))
      .then((r) => ({ data: r.data === undefined ? null : r.data, error: r.error ?? null }))
  }
  supabaseBrowser.mockReturnValue({
    rpc: (...args: unknown[]) => send({ kind: 'rpc', fn: String(args[0]), args: args[1] }),
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: (...args: unknown[]) => send({ kind: 'storage', bucket, op: 'createSignedUrl', args }),
        createSignedUploadUrl: (...args: unknown[]) => send({ kind: 'storage', bucket, op: 'createSignedUploadUrl', args }),
        remove: (...args: unknown[]) => send({ kind: 'storage', bucket, op: 'remove', args }),
      }),
    },
  })
  return calls
}

const throwing = (): Reply => {
  throw new Error(SECRET)
}

/** 보낸 것 없이 실패하는 클라이언트 셋(만들기 실패 · 함수·바구니 고르기 실패 · rpc 없는 가짜) */
const BROKEN_CLIENTS: [string, () => void][] = [
  [
    '클라이언트 만들기 실패',
    () =>
      supabaseBrowser.mockImplementation(() => {
        throw new Error(SECRET)
      }),
  ],
  [
    '함수·바구니 고르기가 곧바로 던짐',
    () =>
      supabaseBrowser.mockReturnValue({
        rpc: () => {
          throw new Error(SECRET)
        },
        storage: {
          from: () => {
            throw new Error(SECRET)
          },
        },
      }),
  ],
  // 앱 틀을 그리는 지금 시험들의 가짜 클라이언트(auth만) — design.md 4절
  ['rpc·storage가 없는 가짜(auth만)', () => supabaseBrowser.mockReturnValue({ auth: {} })],
]

/** 던진 것이 AnnounceError이고 번호가 code인지, 서버 글자·파일 내용이 섞이지 않았는지 본다 */
async function expectCode(run: () => Promise<unknown>, code: string) {
  const error = await run().then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(AnnounceError)
  expect(error).toBeInstanceOf(Error)
  expect((error as AnnounceError).code).toBe(code)
  expect((error as AnnounceError).name).toBe('AnnounceError')
  expect((error as Error).message).toBe(code)
  for (const text of [String((error as Error).message), JSON.stringify(error), String((error as Error).stack ?? '')]) {
    expect(text).not.toContain(SECRET)
    expect(text).not.toContain(BYTES_TEXT)
  }
  return error as AnnounceError
}

async function expectStopped(run: () => Promise<unknown>) {
  const error = await run().then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(AnnounceStopped)
  expect(error).toBeInstanceOf(Error)
  expect(error).not.toBeInstanceOf(AnnounceError)
}

// ───────── 가짜 XMLHttpRequest ─────────
type ProgressLike = { loaded: number; total: number; lengthComputable: boolean }
class FakeXHR {
  static all: FakeXHR[] = []
  /** send 뒤 다음 차례에 부른다. 기본은 다 보내고 200 */
  static behave: (xhr: FakeXHR) => void = (xhr) => xhr.finish(200)
  method = ''
  url = ''
  headers: Record<string, string> = {}
  body: unknown = undefined
  status = 0
  responseText = ''
  aborted = false
  withCredentials = false
  upload: { onprogress: ((event: ProgressLike) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  ontimeout: (() => void) | null = null
  open(method: string, url: string) {
    this.method = method
    this.url = url
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name.toLowerCase()] = value
  }
  send(body: unknown) {
    this.body = body
    FakeXHR.all.push(this)
    log.push('xhr:send')
    queueMicrotask(() => FakeXHR.behave(this))
  }
  abort() {
    if (this.aborted) return
    this.aborted = true
    this.status = 0
    this.onabort?.()
  }
  progress(loaded: number, total: number, lengthComputable = true) {
    this.upload.onprogress?.({ loaded, total, lengthComputable })
  }
  finish(status: number, text = '') {
    if (this.aborted) return
    this.status = status
    this.responseText = text
    this.onload?.()
  }
  fail() {
    this.onerror?.()
  }
}

const pickFile = (name: string, size?: number, type = 'application/pdf') => {
  const file = new File([BYTES_TEXT], name, { type })
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size })
  return file
}
const PICK_A = () => pickFile('비트_새판_바꾸는_순서.pdf', 2_202_010)
const PICK_B = () => pickFile('바꾼_뒤_확인표.xlsx', 24_576, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
const draft = (over: Partial<AnnounceDraft> = {}): AnnounceDraft => ({
  id: null,
  title: '  1월 비트 새 판 바꾸기 안내  ',
  body: '  1월 5일 (화)부터 비트 새 판으로 바꿔요.\n바꾸는 날 아침 진료 전에 10분쯤 걸려요.  ',
  pinned: false,
  keep: [],
  drop: [],
  add: [],
  ...over,
})
const removeCalls = (calls: Call[]) => calls.filter((call) => call.kind === 'storage' && call.op === 'remove')

beforeEach(() => {
  supabaseBrowser.mockReset()
  log = []
  FakeXHR.all = []
  FakeXHR.behave = (xhr) => xhr.finish(200)
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
  vi.spyOn(crypto, 'randomUUID').mockReturnValueOnce(UUID_1).mockReturnValueOnce(UUID_2).mockReturnValueOnce(UUID_3)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('AC-2753.1 listAnnouncements', () => {
  it('AC-2753.1: 정의자 함수 announce_list만 한 번 부른다(바구니는 부르지 않는다)', async () => {
    const calls = fakeClient()
    await listAnnouncements()
    expect(calls).toEqual([{ kind: 'rpc', fn: 'announce_list', args: {} }])
  })

  it('AC-2753.1: id를 주면 p_ids로 그 글만 묻는다', async () => {
    const calls = fakeClient()
    await listAnnouncements([ID_1, ID_2])
    expect(calls).toEqual([{ kind: 'rpc', fn: 'announce_list', args: { p_ids: [ID_1, ID_2] } }])
  })

  it('AC-2753.1: 빈 id 목록이면 부르지 않고 빈 배열이다', async () => {
    const calls = fakeClient()
    expect(await listAnnouncements([])).toEqual([])
    expect(calls).toEqual([])
  })

  it('AC-2753.1: 줄을 Announcement로 바꾸고 받은 차례를 지킨다', async () => {
    const second = dbRow({ id: ID_2, title: '12월 8일 밤 웹앱 점검', body: '밤 10시부터 손봐요.', pinned: false, created_at: '2026-12-05T00:30:00+00:00', edited_at: '2026-12-05T01:00:00+00:00', files: [], unread: false })
    fakeClient((call) => (call.kind === 'rpc' ? { data: [dbRow(), second] } : okReply(call)))
    const list = await listAnnouncements()
    expect(list).toEqual([
      item,
      { id: ID_2, title: '12월 8일 밤 웹앱 점검', body: '밤 10시부터 손봐요.', pinned: false, createdAt: '2026-12-05T00:30:00+00:00', editedAt: '2026-12-05T01:00:00+00:00', files: [], unread: false },
    ])
    expect(Object.keys(list[0]).sort()).toEqual(ITEM_KEYS)
    expect(Object.keys(list[0].files[0]).sort()).toEqual(FILE_KEYS)
  })

  it('AC-2753.1: 빈 목록은 빈 배열이다(실패가 아니다)', async () => {
    fakeClient(() => ({ data: [] }))
    expect(await listAnnouncements()).toEqual([])
  })

  it('AC-2753.1: 모양이 틀린 줄은 버린다', async () => {
    const bad = [
      null,
      'row',
      [dbRow()],
      dbRow({ id: null }),
      dbRow({ id: '' }),
      dbRow({ title: 3 }),
      dbRow({ title: '' }),
      dbRow({ body: null }),
      dbRow({ body: '' }),
      dbRow({ pinned: 'true' }),
      dbRow({ pinned: null }),
      dbRow({ created_at: 'not a date' }),
      dbRow({ created_at: null }),
      dbRow({ edited_at: 'not a date' }),
      dbRow({ edited_at: 7 }),
      dbRow({ files: null }),
      dbRow({ files: '[]' }),
      dbRow({ unread: 1 }),
      dbRow({ unread: undefined }),
    ]
    fakeClient(() => ({ data: [...bad, dbRow({ id: 'good' })] }))
    expect(await listAnnouncements()).toEqual([{ ...item, id: 'good' }])
  })

  it('AC-2753.1: 모양이 틀린 파일은 그 파일만 버린다', async () => {
    const files = [
      null,
      { id: '', name: 'a.pdf', path: PATH_1, size: 1 },
      { id: FILE_ID_1, name: '', path: PATH_1, size: 1 },
      { id: FILE_ID_1, name: 'a.pdf', path: '', size: 1 },
      { id: FILE_ID_1, name: 'a.pdf', path: PATH_1, size: '1' },
      { id: FILE_ID_1, name: 'a.pdf', path: PATH_1, size: -1 },
      { id: FILE_ID_1, name: 'a.pdf', path: PATH_1, size: 1.5 },
      { id: FILE_ID_2, name: '도우미_새판_까는법.pdf', path: PATH_2, size: 839_680, extra: SECRET },
    ]
    fakeClient(() => ({ data: [dbRow({ files })] }))
    const [only] = await listAnnouncements()
    expect(only.files).toEqual([FILE_2])
    expect(JSON.stringify(only)).not.toContain(SECRET)
  })

  it.each<[string, (call: Call) => Reply]>([
    ['오류 답', () => ({ error: RAW_ERROR })],
    ['오류가 값과 함께 옴', () => ({ data: [dbRow()], error: RAW_ERROR })],
    ['답이 배열이 아님', () => ({ data: dbRow() })],
    ['답이 비어 있음(null)', () => ({ data: null })],
    ['보내다 예외(네트워크)', throwing],
  ])('AC-2753.1·AC-2753.6: 읽기 실패(%s)는 AnnounceError(E-ANNOUNCE-READ-FAILED)이고 빈 목록으로 보이지 않는다', async (_label, reply) => {
    fakeClient(reply)
    await expectCode(() => listAnnouncements(), 'E-ANNOUNCE-READ-FAILED')
    await expectCode(() => listAnnouncements([ID_1]), 'E-ANNOUNCE-READ-FAILED')
  })

  it.each(BROKEN_CLIENTS)('AC-2753.1·AC-2753.6: 읽기 실패(%s)도 E-ANNOUNCE-READ-FAILED다', async (_label, arrange) => {
    arrange()
    await expectCode(() => listAnnouncements(), 'E-ANNOUNCE-READ-FAILED')
  })
})

describe('AC-2753.1 readClinics', () => {
  const clinicsRow = (over: Record<string, unknown> = {}) => ({
    announcement_id: ID_1,
    total: 3,
    clinics: [
      { hospitalId: H_2, name: '바사재활의학과의원', readAt: null, author: false },
      { hospitalId: H_1, name: '가나정형외과의원', readAt: '2026-12-04T09:02:00+00:00', author: false },
      { hospitalId: H_0, name: '샘플정형외과의원', readAt: CREATED, author: true },
    ],
    ...over,
  })
  const clinic = (hospitalId: string, name: string, readAt: string | null, author: boolean): ReadClinic => ({ hospitalId, name, readAt, author })

  it('AC-2753.1: 정의자 함수 announce_read_clinics만 인자 없이 한 번 부른다', async () => {
    const calls = fakeClient(() => ({ data: [] }))
    await readClinics()
    expect(calls).toEqual([{ kind: 'rpc', fn: 'announce_read_clinics', args: undefined }])
  })

  it('AC-2753.1: 글 id → readInfo(의원들) Map이다', async () => {
    fakeClient(() => ({ data: [clinicsRow(), clinicsRow({ announcement_id: ID_2, total: 0, clinics: [] })] }))
    const reads = await readClinics()
    expect([...reads.keys()]).toEqual([ID_1, ID_2])
    expect(reads.get(ID_1)).toEqual(
      readInfo([
        clinic(H_2, '바사재활의학과의원', null, false),
        clinic(H_1, '가나정형외과의원', '2026-12-04T09:02:00+00:00', false),
        clinic(H_0, '샘플정형외과의원', CREATED, true),
      ]),
    )
    expect(reads.get(ID_1)?.read.map((c) => c.hospitalId)).toEqual([H_0, H_1])
    expect(reads.get(ID_1)?.total).toBe(3)
    expect(reads.get(ID_2)).toEqual({ total: 0, read: [], unread: [] })
  })

  it('AC-2753.1: 모양이 틀린 줄은 버리고, 모양이 틀린 의원은 그 의원만 버린다', async () => {
    const badRows = [null, 'row', clinicsRow({ announcement_id: '' }), clinicsRow({ announcement_id: 7 }), clinicsRow({ clinics: null }), clinicsRow({ clinics: {} })]
    const clinics = [
      null,
      { hospitalId: '', name: '가나정형외과의원', readAt: null, author: false },
      { hospitalId: H_1, name: 3, readAt: null, author: false },
      { hospitalId: H_1, name: '가나정형외과의원', readAt: 'not a date', author: false },
      { hospitalId: H_1, name: '가나정형외과의원', readAt: 5, author: false },
      { hospitalId: H_1, name: '가나정형외과의원', readAt: null, author: 'no' },
      { hospitalId: H_2, name: '바사재활의학과의원', readAt: null, author: false, email: SECRET },
    ]
    fakeClient(() => ({ data: [...badRows, clinicsRow({ announcement_id: ID_2, clinics })] }))
    const reads = await readClinics()
    expect([...reads.keys()]).toEqual([ID_2])
    expect(reads.get(ID_2)).toEqual({ total: 1, read: [], unread: [clinic(H_2, '바사재활의학과의원', null, false)] })
    expect(JSON.stringify([...reads.values()])).not.toContain(SECRET)
  })

  it.each<[string, (call: Call) => Reply]>([
    ['오류 답(관리자 아님 42501)', () => ({ error: RAW_ERROR })],
    ['답이 배열이 아님', () => ({ data: clinicsRow() })],
    ['답이 비어 있음(null)', () => ({ data: null })],
    ['보내다 예외(네트워크)', throwing],
  ])('AC-2753.1·AC-2753.6: 읽기 실패(%s)는 E-ANNOUNCE-READ-FAILED다', async (_label, reply) => {
    fakeClient(reply)
    await expectCode(() => readClinics(), 'E-ANNOUNCE-READ-FAILED')
  })

  it.each(BROKEN_CLIENTS)('AC-2753.1·AC-2753.6: 읽기 실패(%s)도 E-ANNOUNCE-READ-FAILED다', async (_label, arrange) => {
    arrange()
    await expectCode(() => readClinics(), 'E-ANNOUNCE-READ-FAILED')
  })
})

describe('AC-2753.2 unreadAnnouncementIds · markAnnouncementRead', () => {
  it('AC-2753.2: announce_unread를 인자 없이 한 번 불러 id 배열을 준다', async () => {
    const calls = fakeClient()
    expect(await unreadAnnouncementIds()).toEqual([ID_1, ID_2])
    expect(calls).toEqual([{ kind: 'rpc', fn: 'announce_unread', args: undefined }])
  })

  it('AC-2753.2: 빈 배열은 빈 배열이고, 글자가 아니거나 빈 id·겹친 id는 버린다', async () => {
    fakeClient(() => ({ data: [] }))
    expect(await unreadAnnouncementIds()).toEqual([])
    fakeClient(() => ({ data: [ID_1, 7, null, '', ID_2, ID_1] }))
    expect(await unreadAnnouncementIds()).toEqual([ID_1, ID_2])
  })

  it.each<[string, (call: Call) => Reply]>([
    ['오류 답', () => ({ error: RAW_ERROR })],
    ['답이 배열이 아님', () => ({ data: { ids: [ID_1] } })],
    ['답이 비어 있음(null)', () => ({ data: null })],
    ['보내다 예외(네트워크)', throwing],
  ])('AC-2753.2: 안 읽은 id 읽기 실패(%s)는 던지지 않고 null이다', async (_label, reply) => {
    fakeClient(reply)
    await expect(unreadAnnouncementIds()).resolves.toBeNull()
  })

  it.each(BROKEN_CLIENTS)('AC-2753.2: 안 읽은 id 읽기 실패(%s)도 던지지 않고 null이다', async (_label, arrange) => {
    arrange()
    await expect(unreadAnnouncementIds()).resolves.toBeNull()
  })

  it('AC-2753.2: markAnnouncementRead는 announce_mark_read(p_id)를 한 번 불러 참을 준다', async () => {
    const calls = fakeClient()
    expect(await markAnnouncementRead(ID_1)).toBe(true)
    expect(calls).toEqual([{ kind: 'rpc', fn: 'announce_mark_read', args: { p_id: ID_1 } }])
  })

  it.each<[string, (call: Call) => Reply]>([
    ['오류 답(보는 중 42501)', () => ({ error: RAW_ERROR })],
    ['보내다 예외(네트워크)', throwing],
  ])('AC-2753.2: 읽음 표시 실패(%s)는 던지지 않고 거짓이다', async (_label, reply) => {
    fakeClient(reply)
    await expect(markAnnouncementRead(ID_1)).resolves.toBe(false)
  })

  it.each(BROKEN_CLIENTS)('AC-2753.2: 읽음 표시 실패(%s)도 던지지 않고 거짓이다', async (_label, arrange) => {
    arrange()
    await expect(markAnnouncementRead(ID_1)).resolves.toBe(false)
  })
})

describe('AC-2753.3 saveAnnouncement', () => {
  it('AC-2753.3: 새 파일을 하나씩 새 uuid로 서명 → PUT 한 뒤 announce_save를 부른다', async () => {
    const calls = fakeClient()
    const a = PICK_A()
    const b = PICK_B()
    await saveAnnouncement(draft({ add: [a, b] }))
    expect(log).toEqual(['storage:createSignedUploadUrl', 'xhr:send', 'storage:createSignedUploadUrl', 'xhr:send', 'rpc:announce_save'])
    expect(calls[0]).toEqual({ kind: 'storage', bucket: BUCKET, op: 'createSignedUploadUrl', args: [UUID_1] })
    expect(calls[1]).toEqual({ kind: 'storage', bucket: BUCKET, op: 'createSignedUploadUrl', args: [UUID_2] })
    expect(FakeXHR.all.map((xhr) => [xhr.method, xhr.url, xhr.headers, xhr.body, xhr.withCredentials])).toEqual([
      ['PUT', uploadUrl(UUID_1), { 'content-type': 'application/pdf' }, a, false],
      ['PUT', uploadUrl(UUID_2), { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, b, false],
    ])
  })

  it('AC-2753.3: announce_save에는 제목(다듬음)·내용(적은 그대로)·고정·올린 파일·뺀 파일 id만 보내고 글 id를 돌려준다', async () => {
    const calls = fakeClient()
    const id = await saveAnnouncement(draft({ pinned: true, add: [PICK_A(), PICK_B()] }))
    expect(id).toBe(NEW_ID)
    expect(calls[2]).toEqual({
      kind: 'rpc',
      fn: 'announce_save',
      args: {
        p_id: null,
        p_title: '1월 비트 새 판 바꾸기 안내',
        p_body: '  1월 5일 (화)부터 비트 새 판으로 바꿔요.\n바꾸는 날 아침 진료 전에 10분쯤 걸려요.  ',
        p_pinned: true,
        p_add: [
          { path: UUID_1, name: '비트_새판_바꾸는_순서.pdf', size: 2_202_010 },
          { path: UUID_2, name: '바꾼_뒤_확인표.xlsx', size: 24_576 },
        ],
        p_drop: [],
      },
    })
  })

  it('AC-2753.3: 새 파일이 없으면 바구니 없이 announce_save만 부른다', async () => {
    const calls = fakeClient()
    await saveAnnouncement(draft())
    expect(calls).toEqual([
      {
        kind: 'rpc',
        fn: 'announce_save',
        args: {
          p_id: null,
          p_title: '1월 비트 새 판 바꾸기 안내',
          p_body: '  1월 5일 (화)부터 비트 새 판으로 바꿔요.\n바꾸는 날 아침 진료 전에 10분쯤 걸려요.  ',
          p_pinned: false,
          p_add: [],
          p_drop: [],
        },
      },
    ])
  })

  it('AC-2753.3: 고치기는 글 id와 뺀 파일 id를 보내고, 성공한 뒤에 뺀 파일을 바구니에서 지운다', async () => {
    const calls = fakeClient((call) => (call.kind === 'rpc' ? { data: ID_1 } : okReply(call)))
    const id = await saveAnnouncement(draft({ id: ID_1, keep: [FILE_2], drop: [FILE_1], add: [PICK_B()] }))
    expect(id).toBe(ID_1)
    expect(log).toEqual(['storage:createSignedUploadUrl', 'xhr:send', 'rpc:announce_save', 'storage:remove'])
    expect(calls[1]).toMatchObject({ kind: 'rpc', fn: 'announce_save', args: { p_id: ID_1, p_drop: [FILE_ID_1], p_add: [{ path: UUID_1, name: '바꾼_뒤_확인표.xlsx', size: 24_576 }] } })
    expect(calls[2]).toEqual({ kind: 'storage', bucket: BUCKET, op: 'remove', args: [[PATH_1]] })
  })

  it.each<[string, Reply | 'throw']>([
    ['오류 답', { error: RAW_ERROR }],
    ['예외', 'throw'],
  ])('AC-2753.3: 뺀 파일 지우기가 실패(%s)해도 저장은 성공이다(안 보이는 파일만 남음)', async (_label, removeReply) => {
    fakeClient((call) => {
      if (call.kind === 'storage' && call.op === 'remove') return removeReply === 'throw' ? throwing() : removeReply
      return call.kind === 'rpc' ? { data: ID_1 } : okReply(call)
    })
    await expect(saveAnnouncement(draft({ id: ID_1, keep: [FILE_2], drop: [FILE_1] }))).resolves.toBe(ID_1)
  })

  it('AC-2753.3: 파일 형식이 비어 있으면 application/octet-stream으로 보낸다', async () => {
    fakeClient()
    await saveAnnouncement(draft({ add: [pickFile('연락처_정리.hwp', 98_304, '')] }))
    expect(FakeXHR.all[0].headers).toEqual({ 'content-type': 'application/octet-stream' })
  })

  it('AC-2753.3: onProgress(보낸, 전체)는 앞 파일 합 + 지금 보낸 바이트이고 전체는 새 파일 크기 합이다', async () => {
    fakeClient()
    let turn = 0
    FakeXHR.behave = (xhr) => {
      turn += 1
      if (turn === 1) {
        xhr.progress(500, 1_000)
        xhr.progress(1_000, 1_000)
      } else {
        xhr.progress(1_500, 3_000)
        xhr.progress(3_000, 3_000)
      }
      xhr.finish(200)
    }
    const onProgress = vi.fn()
    await saveAnnouncement(draft({ add: [pickFile('a.pdf', 1_000), pickFile('b.pdf', 3_000)] }), { onProgress })
    expect(onProgress.mock.calls).toEqual([
      [500, 4_000],
      [1_000, 4_000],
      [2_500, 4_000],
      [4_000, 4_000],
    ])
  })

  it('AC-2753.3: 보낸 바이트가 파일 크기를 넘게 와도 그 파일 크기까지만 센다', async () => {
    fakeClient()
    FakeXHR.behave = (xhr) => {
      xhr.progress(1_200, 0, false)
      xhr.finish(200)
    }
    const onProgress = vi.fn()
    await saveAnnouncement(draft({ add: [pickFile('a.pdf', 1_000)] }), { onProgress })
    expect(onProgress.mock.calls).toEqual([[1_000, 1_000]])
  })

  it('AC-2753.3: 52,428,800바이트를 넘는 새 파일은 네트워크 없이 그 파일 이름·크기를 단 E-ANNOUNCE-FILE-SIZE다', async () => {
    fakeClient()
    const error = await expectCode(() => saveAnnouncement(draft({ add: [PICK_A(), pickFile('비트_사진_모음.zip', 66_480_538, 'application/zip')] })), 'E-ANNOUNCE-FILE-SIZE')
    expect(error.fill).toEqual({ file: '비트_사진_모음.zip', size: '63.4MB' })
    expect(supabaseBrowser).not.toHaveBeenCalled()
    expect(FakeXHR.all).toHaveLength(0)
    expect(log).toEqual([])
  })

  it('AC-2753.3: 딱 52,428,800바이트는 올린다', async () => {
    fakeClient()
    await saveAnnouncement(draft({ add: [pickFile('big.zip', MAX_BYTES)] }))
    expect(log).toEqual(['storage:createSignedUploadUrl', 'xhr:send', 'rpc:announce_save'])
  })

  it('AC-2753.3: 남길 파일 + 새 파일이 다섯을 넘으면 네트워크 없이 E-ANNOUNCE-FILE-COUNT다(다섯은 된다)', async () => {
    fakeClient()
    const keep = [FILE_1, FILE_2, { ...FILE_1, id: 'k3' }, { ...FILE_1, id: 'k4' }]
    const error = await expectCode(() => saveAnnouncement(draft({ id: ID_1, keep, add: [PICK_A(), PICK_B()] })), 'E-ANNOUNCE-FILE-COUNT')
    expect(error.fill).toBeUndefined()
    expect(supabaseBrowser).not.toHaveBeenCalled()
    expect(log).toEqual([])
    await saveAnnouncement(draft({ id: ID_1, keep, add: [PICK_B()] }))
    expect(log).toEqual(['storage:createSignedUploadUrl', 'xhr:send', 'rpc:announce_save'])
  })

  it('AC-2753.3: 처음부터 멈춘 signal이면 네트워크 없이 AnnounceStopped다', async () => {
    fakeClient()
    const stop = new AbortController()
    stop.abort()
    await expectStopped(() => saveAnnouncement(draft({ add: [PICK_A()] }), { signal: stop.signal }))
    expect(supabaseBrowser).not.toHaveBeenCalled()
    expect(log).toEqual([])
  })
})

describe('AC-2753.4 saveAnnouncement 실패와 멈춤', () => {
  it.each<[string, (call: Call) => Reply]>([
    ['오류 답', (call) => (call.kind === 'storage' ? { error: RAW_ERROR } : okReply(call))],
    ['주소가 없음', (call) => (call.kind === 'storage' ? { data: { token: 't' } } : okReply(call))],
    ['보내다 예외(네트워크)', (call) => (call.kind === 'storage' ? throwing() : okReply(call))],
  ])('AC-2753.4: 첫 서명 실패(%s)는 E-ANNOUNCE-SAVE-FAILED이고 PUT·함수·지우기가 없다', async (_label, reply) => {
    fakeClient(reply)
    await expectCode(() => saveAnnouncement(draft({ add: [PICK_A(), PICK_B()] })), 'E-ANNOUNCE-SAVE-FAILED')
    expect(FakeXHR.all).toHaveLength(0)
    expect(log).toEqual(['storage:createSignedUploadUrl'])
  })

  it.each(BROKEN_CLIENTS)('AC-2753.4: 저장 실패(%s)도 E-ANNOUNCE-SAVE-FAILED다', async (_label, arrange) => {
    arrange()
    await expectCode(() => saveAnnouncement(draft({ add: [PICK_A()] })), 'E-ANNOUNCE-SAVE-FAILED')
    await expectCode(() => saveAnnouncement(draft()), 'E-ANNOUNCE-SAVE-FAILED')
    expect(FakeXHR.all).toHaveLength(0)
  })

  it('AC-2753.4: 둘째 서명이 실패하면 이번에 올린 첫 파일을 지우고 E-ANNOUNCE-SAVE-FAILED다', async () => {
    let signs = 0
    const calls = fakeClient((call) => {
      if (call.kind === 'storage' && call.op === 'createSignedUploadUrl' && ++signs === 2) return { error: RAW_ERROR }
      return okReply(call)
    })
    await expectCode(() => saveAnnouncement(draft({ add: [PICK_A(), PICK_B()] })), 'E-ANNOUNCE-SAVE-FAILED')
    expect(log).toEqual(['storage:createSignedUploadUrl', 'xhr:send', 'storage:createSignedUploadUrl', 'storage:remove'])
    expect(removeCalls(calls)).toEqual([{ kind: 'storage', bucket: BUCKET, op: 'remove', args: [[UUID_1]] }])
  })

  it.each<[string, (xhr: FakeXHR) => void]>([
    ['HTTP 413', (xhr) => xhr.finish(413, '')],
    ['HTTP 400 + 몸통 statusCode 413', (xhr) => xhr.finish(400, JSON.stringify({ statusCode: '413', error: 'Payload too large', message: SECRET }))],
  ])('AC-2753.4: 둘째 PUT이 너무 큼(%s)이면 그 파일 이름·크기를 단 E-ANNOUNCE-FILE-SIZE이고 첫 파일을 지운다', async (_label, tooBig) => {
    let turn = 0
    FakeXHR.behave = (xhr) => (++turn === 2 ? tooBig(xhr) : xhr.finish(200))
    const calls = fakeClient()
    const error = await expectCode(() => saveAnnouncement(draft({ add: [PICK_A(), pickFile('설치_영상.mp4', 40_370_176, 'video/mp4')] })), 'E-ANNOUNCE-FILE-SIZE')
    expect(error.fill).toEqual({ file: '설치_영상.mp4', size: '38.5MB' })
    expect(log).toEqual(['storage:createSignedUploadUrl', 'xhr:send', 'storage:createSignedUploadUrl', 'xhr:send', 'storage:remove'])
    expect(removeCalls(calls)).toEqual([{ kind: 'storage', bucket: BUCKET, op: 'remove', args: [[UUID_1]] }])
  })

  it.each<[string, (xhr: FakeXHR) => void]>([
    ['HTTP 400 + 몸통 statusCode 400', (xhr) => xhr.finish(400, JSON.stringify({ statusCode: '400', message: SECRET }))],
    ['HTTP 400 + 몸통 statusCode 숫자 413', (xhr) => xhr.finish(400, JSON.stringify({ statusCode: 413 }))],
    ['HTTP 400 + JSON 아닌 몸통', (xhr) => xhr.finish(400, `<html>${SECRET}</html>`)],
    ['HTTP 403', (xhr) => xhr.finish(403, JSON.stringify({ statusCode: '403', message: SECRET }))],
    ['HTTP 500', (xhr) => xhr.finish(500, SECRET)],
    ['HTTP 0(답 없음)', (xhr) => xhr.finish(0, '')],
    ['네트워크 끊김', (xhr) => xhr.fail()],
    ['시간 초과', (xhr) => xhr.ontimeout?.()],
  ])('AC-2753.4: PUT 실패(%s)는 E-ANNOUNCE-SAVE-FAILED이고 함수를 부르지 않는다', async (_label, behave) => {
    FakeXHR.behave = behave
    const calls = fakeClient()
    const error = await expectCode(() => saveAnnouncement(draft({ add: [PICK_A()] })), 'E-ANNOUNCE-SAVE-FAILED')
    expect(error.fill).toBeUndefined()
    expect(calls.some((call) => call.kind === 'rpc')).toBe(false)
    expect(removeCalls(calls)).toEqual([])
  })

  it('AC-2753.4: XHR 만들기가 던져도 E-ANNOUNCE-SAVE-FAILED다', async () => {
    fakeClient()
    vi.stubGlobal(
      'XMLHttpRequest',
      class {
        constructor() {
          throw new Error(SECRET)
        }
      },
    )
    await expectCode(() => saveAnnouncement(draft({ add: [PICK_A()] })), 'E-ANNOUNCE-SAVE-FAILED')
    expect(log).toEqual(['storage:createSignedUploadUrl'])
  })

  it('AC-2753.4: announce_save가 23514(파일 다섯 넘음)면 E-ANNOUNCE-FILE-COUNT이고 이번에 올린 파일을 모두 지운다', async () => {
    const calls = fakeClient((call) => (call.kind === 'rpc' ? { error: { code: '23514', message: `too many files (${SECRET})` } } : okReply(call)))
    await expectCode(() => saveAnnouncement(draft({ add: [PICK_A(), PICK_B()] })), 'E-ANNOUNCE-FILE-COUNT')
    expect(log).toEqual(['storage:createSignedUploadUrl', 'xhr:send', 'storage:createSignedUploadUrl', 'xhr:send', 'rpc:announce_save', 'storage:remove'])
    expect(removeCalls(calls)).toEqual([{ kind: 'storage', bucket: BUCKET, op: 'remove', args: [[UUID_1, UUID_2]] }])
  })

  it.each<[string, (call: Call) => Reply]>([
    ['그 밖 오류 답(42501)', (call) => (call.kind === 'rpc' ? { error: RAW_ERROR } : okReply(call))],
    ['없는 글(22023)', (call) => (call.kind === 'rpc' ? { error: { code: '22023', message: SECRET } } : okReply(call))],
    ['보내다 예외(네트워크)', (call) => (call.kind === 'rpc' ? throwing() : okReply(call))],
  ])('AC-2753.4: announce_save 실패(%s)는 E-ANNOUNCE-SAVE-FAILED이고 이번에 올린 파일을 지운다(뺀 파일은 그대로)', async (_label, reply) => {
    const calls = fakeClient(reply)
    await expectCode(() => saveAnnouncement(draft({ id: ID_1, keep: [FILE_2], drop: [FILE_1], add: [PICK_A()] })), 'E-ANNOUNCE-SAVE-FAILED')
    expect(removeCalls(calls)).toEqual([{ kind: 'storage', bucket: BUCKET, op: 'remove', args: [[UUID_1]] }])
  })

  it('AC-2753.4: 새 파일 없이 announce_save가 실패하면 바구니를 건드리지 않는다', async () => {
    const calls = fakeClient((call) => (call.kind === 'rpc' ? { error: RAW_ERROR } : okReply(call)))
    await expectCode(() => saveAnnouncement(draft({ id: ID_1, keep: [FILE_2], drop: [FILE_1] })), 'E-ANNOUNCE-SAVE-FAILED')
    expect(calls.filter((call) => call.kind === 'storage')).toEqual([])
  })

  it.each<[string, Reply | 'throw']>([
    ['오류 답', { error: RAW_ERROR }],
    ['예외', 'throw'],
  ])('AC-2753.4: 실패 뒤 올린 파일 지우기도 실패(%s)하면 그 실패는 삼키고 저장 실패 번호를 준다', async (_label, removeReply) => {
    fakeClient((call) => {
      if (call.kind === 'rpc') return { error: { code: '23514', message: SECRET } }
      if (call.op === 'remove') return removeReply === 'throw' ? throwing() : removeReply
      return okReply(call)
    })
    await expectCode(() => saveAnnouncement(draft({ add: [PICK_A()] })), 'E-ANNOUNCE-FILE-COUNT')
  })

  it('AC-2753.4: 저장은 됐는데 돌아온 id 모양이 틀리면 E-ANNOUNCE-SAVE-FAILED이고 글에 붙은 파일은 지우지 않는다', async () => {
    const calls = fakeClient((call) => (call.kind === 'rpc' ? { data: { id: NEW_ID } } : okReply(call)))
    await expectCode(() => saveAnnouncement(draft({ add: [PICK_A()] })), 'E-ANNOUNCE-SAVE-FAILED')
    expect(removeCalls(calls)).toEqual([])
  })

  it('AC-2753.4: 둘째 PUT 중 signal로 멈추면 XHR을 끊고 첫 파일을 지우며 AnnounceStopped이고 함수를 부르지 않는다', async () => {
    const stop = new AbortController()
    let turn = 0
    FakeXHR.behave = (xhr) => {
      if (++turn === 1) return xhr.finish(200)
      xhr.progress(10, 100)
      stop.abort()
    }
    const calls = fakeClient()
    await expectStopped(() => saveAnnouncement(draft({ add: [PICK_A(), PICK_B()] }), { signal: stop.signal }))
    expect(FakeXHR.all[1].aborted).toBe(true)
    expect(log).toEqual(['storage:createSignedUploadUrl', 'xhr:send', 'storage:createSignedUploadUrl', 'xhr:send', 'storage:remove'])
    expect(removeCalls(calls)).toEqual([{ kind: 'storage', bucket: BUCKET, op: 'remove', args: [[UUID_1]] }])
  })

  it('AC-2753.4: 첫 PUT 중 멈추면 지울 파일 없이 AnnounceStopped다', async () => {
    const stop = new AbortController()
    FakeXHR.behave = () => stop.abort()
    fakeClient()
    await expectStopped(() => saveAnnouncement(draft({ add: [PICK_A()] }), { signal: stop.signal }))
    expect(log).toEqual(['storage:createSignedUploadUrl', 'xhr:send'])
  })

  it('AC-2753.4: 서명 중 멈추면 PUT 없이 AnnounceStopped다', async () => {
    const stop = new AbortController()
    fakeClient((call) => {
      if (call.kind === 'storage') stop.abort()
      return okReply(call)
    })
    await expectStopped(() => saveAnnouncement(draft({ add: [PICK_A()] }), { signal: stop.signal }))
    expect(FakeXHR.all).toHaveLength(0)
    expect(log).toEqual(['storage:createSignedUploadUrl'])
  })

  it('AC-2753.4: PUT이 다 끝난 뒤(함수 전) 멈추면 올린 파일을 모두 지우고 AnnounceStopped다', async () => {
    const stop = new AbortController()
    let turn = 0
    FakeXHR.behave = (xhr) => {
      xhr.finish(200)
      if (++turn === 2) stop.abort()
    }
    const calls = fakeClient()
    await expectStopped(() => saveAnnouncement(draft({ add: [PICK_A(), PICK_B()] }), { signal: stop.signal }))
    expect(log).toEqual(['storage:createSignedUploadUrl', 'xhr:send', 'storage:createSignedUploadUrl', 'xhr:send', 'storage:remove'])
    expect(removeCalls(calls)).toEqual([{ kind: 'storage', bucket: BUCKET, op: 'remove', args: [[UUID_1, UUID_2]] }])
  })

  it('AC-2753.4: 함수가 실패하는 사이 멈췄으면 올린 파일을 지우고 AnnounceStopped다', async () => {
    const stop = new AbortController()
    const calls = fakeClient((call) => {
      if (call.kind !== 'rpc') return okReply(call)
      stop.abort()
      return { error: RAW_ERROR }
    })
    await expectStopped(() => saveAnnouncement(draft({ add: [PICK_A()] }), { signal: stop.signal }))
    expect(removeCalls(calls)).toEqual([{ kind: 'storage', bucket: BUCKET, op: 'remove', args: [[UUID_1]] }])
  })

  it('AC-2753.4: 함수가 저장을 마친 뒤의 멈춤은 결과를 바꾸지 않는다(글 id를 돌려주고 파일을 지우지 않는다)', async () => {
    const stop = new AbortController()
    const calls = fakeClient((call) => {
      if (call.kind === 'rpc') stop.abort()
      return okReply(call)
    })
    await expect(saveAnnouncement(draft({ add: [PICK_A()] }), { signal: stop.signal })).resolves.toBe(NEW_ID)
    expect(removeCalls(calls)).toEqual([])
  })
})

describe('AC-2753.5 deleteAnnouncement · downloadAnnounceFile', () => {
  it('AC-2753.5: 바구니 파일을 먼저 지우고(remove(경로들)) 그다음 announce_delete(p_id)를 부른다', async () => {
    const calls = fakeClient()
    await expect(deleteAnnouncement({ id: ID_1, files: [FILE_1, FILE_2] })).resolves.toBeUndefined()
    expect(calls).toEqual([
      { kind: 'storage', bucket: BUCKET, op: 'remove', args: [[PATH_1, PATH_2]] },
      { kind: 'rpc', fn: 'announce_delete', args: { p_id: ID_1 } },
    ])
  })

  it('AC-2753.5: 파일이 없는 글은 바구니 없이 announce_delete만 부른다', async () => {
    const calls = fakeClient()
    await deleteAnnouncement({ id: ID_2, files: [] })
    expect(calls).toEqual([{ kind: 'rpc', fn: 'announce_delete', args: { p_id: ID_2 } }])
  })

  it.each<[string, (call: Call) => Reply]>([
    ['오류 답', (call) => (call.kind === 'storage' ? { error: RAW_ERROR } : okReply(call))],
    ['보내다 예외(네트워크)', (call) => (call.kind === 'storage' ? throwing() : okReply(call))],
  ])('AC-2753.5: 바구니 지우기 실패(%s)면 글을 건드리지 않고 E-ANNOUNCE-DELETE-FAILED다', async (_label, reply) => {
    const calls = fakeClient(reply)
    await expectCode(() => deleteAnnouncement(item), 'E-ANNOUNCE-DELETE-FAILED')
    expect(calls.some((call) => call.kind === 'rpc')).toBe(false)
  })

  it.each<[string, (call: Call) => Reply]>([
    ['오류 답(관리자 아님 42501)', (call) => (call.kind === 'rpc' ? { error: RAW_ERROR } : okReply(call))],
    ['보내다 예외(네트워크)', (call) => (call.kind === 'rpc' ? throwing() : okReply(call))],
  ])('AC-2753.5: announce_delete 실패(%s)는 E-ANNOUNCE-DELETE-FAILED다', async (_label, reply) => {
    fakeClient(reply)
    await expectCode(() => deleteAnnouncement(item), 'E-ANNOUNCE-DELETE-FAILED')
  })

  it.each(BROKEN_CLIENTS)('AC-2753.5: 지우기 실패(%s)도 E-ANNOUNCE-DELETE-FAILED다', async (_label, arrange) => {
    arrange()
    await expectCode(() => deleteAnnouncement(item), 'E-ANNOUNCE-DELETE-FAILED')
    await expectCode(() => deleteAnnouncement({ id: ID_2, files: [] }), 'E-ANNOUNCE-DELETE-FAILED')
  })

  function watchClicks() {
    const seen: { href: string; rel: string; target: string; download: string; hidden: boolean; inPage: boolean }[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      seen.push({
        href: this.href,
        rel: this.rel,
        target: this.target,
        download: this.getAttribute('download') ?? '(없음)',
        hidden: this.hidden,
        inPage: document.body.contains(this),
      })
    })
    return { seen, click }
  }

  it('AC-2753.5: 받기는 바구니 announce에 createSignedUrl(path, 60)을 download 옵션 없이 한 번 부른다(함수는 부르지 않는다)', async () => {
    const calls = fakeClient()
    watchClicks()
    await downloadAnnounceFile(FILE_1)
    expect(calls).toEqual([{ kind: 'storage', bucket: BUCKET, op: 'createSignedUrl', args: [PATH_1, 60] }])
  })

  it('AC-2753.5: 서명 주소의 download를 파일 이름으로 덮어쓴 숨은 링크를 한 번 누르고(새 탭 없음) 링크를 지운다', async () => {
    fakeClient()
    const { seen } = watchClicks()
    const open = vi.fn()
    vi.stubGlobal('open', open)
    await expect(downloadAnnounceFile(FILE_2)).resolves.toBeUndefined()
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({ rel: 'noopener', target: '', download: '(없음)', hidden: true, inPage: true })
    const href = new URL(seen[0].href)
    expect(href.searchParams.getAll('download')).toEqual(['도우미_새판_까는법.pdf'])
    expect(href.searchParams.get('token')).toBe('fake-download-token')
    expect(`${href.origin}${href.pathname}`).toBe(`https://example.supabase.co/storage/v1/object/sign/announce/${PATH_1}`)
    expect(open).not.toHaveBeenCalled()
    expect(document.querySelectorAll('a')).toHaveLength(0)
  })

  it.each<[string, (call: Call) => Reply]>([
    ['오류 답', () => ({ error: RAW_ERROR })],
    ['오류가 값과 함께 옴', () => ({ data: { signedUrl: SIGNED_URL }, error: RAW_ERROR })],
    ['주소가 없음', () => ({ data: {} })],
    ['주소가 글자가 아님', () => ({ data: { signedUrl: 42 } })],
    ['주소가 웹 주소가 아님', () => ({ data: { signedUrl: 'javascript:alert(1)' } })],
    ['보내다 예외(네트워크)', throwing],
  ])('AC-2753.5·AC-2753.6: 받기 실패(%s)는 E-ANNOUNCE-DOWNLOAD-FAILED이고 누르지 않는다', async (_label, reply) => {
    fakeClient(reply)
    const { click } = watchClicks()
    await expectCode(() => downloadAnnounceFile(FILE_1), 'E-ANNOUNCE-DOWNLOAD-FAILED')
    expect(click).not.toHaveBeenCalled()
    expect(document.querySelectorAll('a')).toHaveLength(0)
  })

  it.each(BROKEN_CLIENTS)('AC-2753.5·AC-2753.6: 받기 실패(%s)도 E-ANNOUNCE-DOWNLOAD-FAILED다', async (_label, arrange) => {
    arrange()
    await expectCode(() => downloadAnnounceFile(FILE_1), 'E-ANNOUNCE-DOWNLOAD-FAILED')
  })

  it('AC-2753.5: 누르기가 실패해도 E-ANNOUNCE-DOWNLOAD-FAILED이고 링크를 남기지 않는다', async () => {
    fakeClient()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      throw new Error(SECRET)
    })
    await expectCode(() => downloadAnnounceFile(FILE_1), 'E-ANNOUNCE-DOWNLOAD-FAILED')
    expect(document.querySelectorAll('a')).toHaveLength(0)
  })
})

describe('AC-2753.6 오류 모양과 이 파일이 쓰지 않는 것', () => {
  it('AC-2753.6: AnnounceError는 번호만 갖고(번호가 곧 글), FILE-SIZE만 파일 이름·크기 글자를 단다', () => {
    const plain = new AnnounceError('E-ANNOUNCE-READ-FAILED')
    expect(plain.code).toBe('E-ANNOUNCE-READ-FAILED')
    expect(plain.message).toBe('E-ANNOUNCE-READ-FAILED')
    expect(plain.name).toBe('AnnounceError')
    expect(plain.fill).toBeUndefined()
    expect(Object.keys(plain).sort()).toEqual(['code', 'name'])
    const big = new AnnounceError('E-ANNOUNCE-FILE-SIZE', { file: '비트_사진_모음.zip', size: '63.4MB' })
    expect(big.fill).toEqual({ file: '비트_사진_모음.zip', size: '63.4MB' })
    expect(Object.keys(big).sort()).toEqual(['code', 'fill', 'name'])
    expect(new AnnounceStopped().name).toBe('AnnounceStopped')
  })

  // 주석을 뺀 소스 글자로 본다
  const source = readFileSync(join(process.cwd(), 'src/lib/storage/announce.ts'), 'utf8')
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')

  it.each([
    ['console', /\bconsole\b/],
    ['브라우저 저장소', /localStorage|sessionStorage|indexedDB|document\.cookie|caches\./],
    ['fetch(받기·올리기는 서명 주소·XHR로만)', /\bfetch\s*\(/],
    ['새 탭', /window\.open|target\s*=|_blank/],
    ['표 직접 읽기·쓰기(정의자 함수로만)', /\.from\(\s*['"]announcement/],
  ])('AC-2753.6: %s를 쓰지 않는다', (_label, pattern) => {
    expect(code).not.toMatch(pattern)
  })

  it('AC-2753.6: 부르는 정의자 함수는 정해 둔 여섯(announce_list·announce_read_clinics·announce_unread·announce_mark_read·announce_save·announce_delete)뿐이다', () => {
    const named = [...code.matchAll(/'(announce_[a-z_]+)'/g)].map((m) => m[1]).sort()
    expect(named).toEqual(['announce_delete', 'announce_list', 'announce_mark_read', 'announce_read_clinics', 'announce_save', 'announce_unread'])
  })

  it('AC-2753.6: 머리 // 주석은 ADR-065·SQL 파일 20261205100000_announce.sql·데스크는 못 읽음을 적는다', () => {
    const comments = source
      .split('\n')
      .filter((line) => /^\s*\/\//.test(line))
      .join('\n')
    expect(comments).toContain('ADR-065')
    expect(comments).toContain('20261205100000_announce.sql')
    expect(comments).toContain('데스크')
  })
})
