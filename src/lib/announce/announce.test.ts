import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as files from '@/lib/library/files'
import {
  BODY_MAX,
  LIVE_MS,
  MAX_BYTES,
  MAX_FILES,
  TITLE_MAX,
  WAIT_MS,
  countText,
  dayText,
  draftProblems,
  fullText,
  listOrder,
  mbText,
  pickProblem,
  popupOrder,
  readInfo,
  sizeText,
  syncQueue,
  toFetch,
  type Announcement,
  type PopupState,
  type ReadClinic,
} from './announce'

// 공지사항 순수 함수 (specs/announce TASK-2, REQ-2752 · AC-2752.1~2752.5, design.md 3절).
// 글·의원·시각은 모두 지어낸 값이다. 시각은 DB가 주는 ISO 글자이고, 글자는 한국 시각으로 읽는다(vitest TZ=Asia/Seoul과 상관없이)

const note = (id: string, over: Partial<Announcement> = {}): Announcement => ({
  id,
  title: `공지 ${id}`,
  body: '원장님께 알릴 내용',
  pinned: false,
  createdAt: '2026-12-01T00:00:00Z',
  editedAt: null,
  files: [],
  unread: true,
  ...over,
})
const ids = (items: readonly Announcement[]) => items.map((n) => n.id)
const clinic = (hospitalId: string, name: string, readAt: string | null = null, author = false): ReadClinic => ({ hospitalId, name, readAt, author })

describe('AC-2752.1 listOrder · popupOrder', () => {
  const items = [
    note('n2', { createdAt: '2026-12-05T00:30:00Z' }),
    note('n1', { pinned: true, createdAt: '2026-12-04T08:50:00Z' }),
    note('n3', { createdAt: '2026-12-03T05:10:00Z' }),
    note('n7', { pinned: true, createdAt: '2026-11-20T01:00:00Z' }),
    note('n4', { createdAt: '2026-11-27T07:45:00Z' }),
  ]

  it('AC-2752.1: 목록은 고정 먼저, 그 안에서 올린 때 늦은 것 먼저다', () => {
    expect(ids(listOrder(items))).toEqual(['n1', 'n7', 'n2', 'n3', 'n4'])
  })

  it('AC-2752.1: 창은 고정 먼저, 그 안에서 올린 때 이른 것 먼저다', () => {
    expect(ids(popupOrder(items))).toEqual(['n7', 'n1', 'n4', 'n3', 'n2'])
  })

  it('AC-2752.1: 올린 때가 같으면 id 차례다(목록·창 모두)', () => {
    const same = [note('b'), note('c'), note('a')]
    expect(ids(listOrder(same))).toEqual(['a', 'b', 'c'])
    expect(ids(popupOrder(same))).toEqual(['a', 'b', 'c'])
  })

  it('AC-2752.1: 시각은 글자가 아니라 실제 때로 견준다(+09:00과 Z 섞임)', () => {
    const mixed = [note('early', { createdAt: '2026-12-04T17:50:00+09:00' }), note('late', { createdAt: '2026-12-04T09:00:00Z' })]
    expect(ids(listOrder(mixed))).toEqual(['late', 'early'])
    expect(ids(popupOrder(mixed))).toEqual(['early', 'late'])
  })

  it('AC-2752.1: 받은 배열은 바꾸지 않고 새 배열을 돌려준다', () => {
    const copy = [...items]
    const listed = listOrder(items)
    const popped = popupOrder(items)
    expect(items).toEqual(copy)
    expect(listed).not.toBe(items)
    expect(popped).not.toBe(items)
  })
})

describe('AC-2752.2 readInfo', () => {
  it('AC-2752.2: 안 읽은 의원은 이름 가나다, 읽은 의원은 읽은 때 이른 차례이고 전체 = 의원 수다', () => {
    const info = readInfo([
      clinic('h2', '바사재활의학과의원'),
      clinic('h4', '아자정형외과의원', '2026-12-05T00:00:00+09:00'),
      clinic('h1', '가나정형외과의원'),
      clinic('h3', '다라마취통증의학과의원', '2026-12-04T09:00:00Z'),
      clinic('h0', '샘플정형외과의원', '2026-12-04T08:50:00Z', true),
    ])
    expect(info.total).toBe(5)
    expect(info.unread.map((c) => c.name)).toEqual(['가나정형외과의원', '바사재활의학과의원'])
    expect(info.read.map((c) => c.hospitalId)).toEqual(['h0', 'h3', 'h4'])
    expect(info.read[0]).toEqual(clinic('h0', '샘플정형외과의원', '2026-12-04T08:50:00Z', true))
  })

  it("AC-2752.2: 이름은 localeCompare 'ko' 차례다", () => {
    const names = ['차카정형외과의원', '가나정형외과의원', '아자정형외과의원', '다라마취통증의학과의원', '바사재활의학과의원']
    const info = readInfo(names.map((name, i) => clinic(`h${i}`, name)))
    expect(info.unread.map((c) => c.name)).toEqual([...names].sort((a, b) => a.localeCompare(b, 'ko')))
    expect(info.read).toEqual([])
    expect(info.total).toBe(5)
  })

  it('AC-2752.2: 의원이 없으면 전체 0, 두 묶음 모두 비었다', () => {
    expect(readInfo([])).toEqual({ total: 0, read: [], unread: [] })
  })
})

describe('AC-2752.3 글자 함수', () => {
  it("AC-2752.3: fullText('2026-12-04T09:02:00Z')는 한국 시각 '12월 4일 (금) 18:02'다", () => {
    expect(fullText('2026-12-04T09:02:00Z')).toBe('12월 4일 (금) 18:02')
  })

  it('AC-2752.3: fullText는 한국 날짜가 바뀌는 때를 맞게 읽는다(자정은 00:00)', () => {
    expect(fullText('2026-12-04T15:00:00Z')).toBe('12월 5일 (토) 00:00')
    expect(fullText('2026-12-05T10:39:00+09:00')).toBe('12월 5일 (토) 10:39')
  })

  it('AC-2752.3: countText는 천 단위 쉼표다', () => {
    expect(countText(5000)).toBe('5,000')
    expect(countText(80)).toBe('80')
    expect(countText(0)).toBe('0')
  })

  it('AC-2752.3: 크기·날짜 글자는 lib/library/files의 sizeText·mbText·dayText 그대로다', () => {
    expect(sizeText).toBe(files.sizeText)
    expect(mbText).toBe(files.mbText)
    expect(dayText).toBe(files.dayText)
    expect(sizeText(66_480_538)).toBe('63.4MB')
    expect(dayText('2026-12-04T17:50:00Z')).toBe('12월 5일')
  })
})

describe('AC-2752.4 draftProblems · pickProblem', () => {
  it('AC-2752.4: 한도 숫자는 명세 그대로다', () => {
    expect({ TITLE_MAX, BODY_MAX, MAX_FILES, MAX_BYTES, LIVE_MS, WAIT_MS }).toEqual({
      TITLE_MAX: 80,
      BODY_MAX: 5000,
      MAX_FILES: 5,
      MAX_BYTES: 52_428_800,
      LIVE_MS: 60_000,
      WAIT_MS: 2_000,
    })
  })

  it("AC-2752.4: 제목·내용이 빈칸뿐이면 '화면 글자'의 두 오류다", () => {
    expect(draftProblems({ title: '', body: '' })).toEqual({ title: '제목을 적어 주세요.', body: '내용을 적어 주세요.' })
    expect(draftProblems({ title: '   ', body: '\n\t \n' })).toEqual({ title: '제목을 적어 주세요.', body: '내용을 적어 주세요.' })
    expect(draftProblems({ title: '도우미 새 판 설치 부탁드려요', body: ' \n' })).toEqual({ body: '내용을 적어 주세요.' })
    expect(draftProblems({ title: ' ', body: '청구 도우미 0.17.1 판이 나왔어요.' })).toEqual({ title: '제목을 적어 주세요.' })
  })

  it('AC-2752.4: 둘 다 적혀 있으면 오류가 없다', () => {
    expect(draftProblems({ title: '12월 8일 밤 웹앱 점검', body: '밤 10시부터 손봐요.' })).toEqual({})
  })

  it('AC-2752.4: 파일이 52,428,800바이트를 넘으면 E-ANNOUNCE-FILE-SIZE다(딱 그만큼은 된다)', () => {
    expect(pickProblem({ size: MAX_BYTES + 1 }, 0)).toBe('E-ANNOUNCE-FILE-SIZE')
    expect(pickProblem({ size: MAX_BYTES }, 0)).toBeNull()
    expect(pickProblem({ size: 0 }, 0)).toBeNull()
  })

  it('AC-2752.4: 이미 다섯이면 E-ANNOUNCE-FILE-COUNT다(넷이면 된다)', () => {
    expect(pickProblem({ size: 24_576 }, 5)).toBe('E-ANNOUNCE-FILE-COUNT')
    expect(pickProblem({ size: 24_576 }, 6)).toBe('E-ANNOUNCE-FILE-COUNT')
    expect(pickProblem({ size: 24_576 }, 4)).toBeNull()
  })

  it('AC-2752.4: 둘 다 걸리면 크기를 먼저 알린다', () => {
    expect(pickProblem({ size: MAX_BYTES + 1 }, 5)).toBe('E-ANNOUNCE-FILE-SIZE')
  })
})

describe('AC-2752.5 syncQueue · toFetch', () => {
  const a = note('a', { createdAt: '2026-12-01T00:00:00Z' })
  const b = note('b', { createdAt: '2026-12-02T00:00:00Z' })
  const c = note('c', { createdAt: '2026-12-03T00:00:00Z' })
  const d = note('d', { createdAt: '2026-12-04T00:00:00Z' })
  const e = note('e', { createdAt: '2026-12-05T00:00:00Z' })
  const open = (queue: Announcement[], index: number): PopupState => ({ queue, index })
  const unread = (...list: string[]) => new Set(list)

  it('AC-2752.5: 이미 [확인]한 앞 글은 안 읽음에 없어도 그대로 둔다', () => {
    const next = syncQueue(open([a, b, c], 2), unread('c'), [])
    expect(ids(next.queue)).toEqual(['a', 'b', 'c'])
    expect(next.index).toBe(2)
  })

  it('AC-2752.5: 지금 글부터는 안 읽음에 남은 것만 둔다(지금 글이 다른 탭에서 읽히면 다음 글이 지금 글)', () => {
    const next = syncQueue(open([a, b, c, d], 1), unread('c', 'd'), [])
    expect(ids(next.queue)).toEqual(['a', 'c', 'd'])
    expect(next.index).toBe(1)
    expect(next.queue[next.index].id).toBe('c')
  })

  it('AC-2752.5: 지금 글부터 모두 읽히면 닫힌다(index ≥ 길이)', () => {
    const next = syncQueue(open([a, b, c], 1), unread(), [])
    expect(ids(next.queue)).toEqual(['a'])
    expect(next.index).toBeGreaterThanOrEqual(next.queue.length)
  })

  it('AC-2752.5: 새 글은 popupOrder로 끝에 더한다(1 / 1 → 1 / 3)', () => {
    const pinned = note('p', { pinned: true, createdAt: '2026-12-05T09:00:00Z' })
    const next = syncQueue(open([a], 0), unread('a', 'e', 'p', 'd'), [e, pinned, d])
    expect(ids(next.queue)).toEqual(['a', 'p', 'd', 'e'])
    expect(next.index).toBe(0)
  })

  it('AC-2752.5: 이미 창에 있는 글은 다시 더하지 않는다', () => {
    const next = syncQueue(open([a, b], 0), unread('a', 'b', 'c'), [b, c])
    expect(ids(next.queue)).toEqual(['a', 'b', 'c'])
  })

  it('AC-2752.5: 닫힌 상태에 새 글이 오면 새 queue(index 0)로 열린다', () => {
    const next = syncQueue(open([a, b], 2), unread('d', 'c'), [d, c])
    expect(ids(next.queue)).toEqual(['c', 'd'])
    expect(next.index).toBe(0)
    expect(syncQueue({ queue: [], index: 0 }, unread('e'), [e])).toEqual({ queue: [e], index: 0 })
  })

  it('AC-2752.5: 닫힌 상태에 새 글이 없으면 그대로(같은 값)다', () => {
    const closed = open([a, b], 2)
    expect(syncQueue(closed, unread('c'), [])).toBe(closed)
    const empty: PopupState = { queue: [], index: 0 }
    expect(syncQueue(empty, unread(), [])).toBe(empty)
  })

  it('AC-2752.5: 받은 상태는 바꾸지 않는다', () => {
    const state = open([a, b, c], 1)
    syncQueue(state, unread('c'), [d])
    expect(ids(state.queue)).toEqual(['a', 'b', 'c'])
    expect(state.index).toBe(1)
  })

  it('AC-2752.5: 가져올 id는 안 읽음 − 다음에 보기 − 이미 창에 있는 것(안 읽음 차례, 겹침 없음)이다', () => {
    const state = open([a, b], 1)
    expect(toFetch(['x', 'b', 'y', 'a', 'z', 'x'], new Set(['y']), state)).toEqual(['x', 'z'])
  })

  it('AC-2752.5: 닫힌 창에 남은 글도 이미 창에 있는 것으로 센다', () => {
    expect(toFetch(['a', 'c'], new Set(), open([a], 1))).toEqual(['c'])
    expect(toFetch([], new Set(), { queue: [], index: 0 })).toEqual([])
  })
})

describe('AC-2752.1~2752.5 이 파일이 쓰지 않는 것', () => {
  // 주석을 뺀 소스 글자로 본다(lib/library/files.test.ts와 같은 방법)
  const code = readFileSync(join(process.cwd(), 'src/lib/announce/announce.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')

  it('AC-2752.1: 순수 함수 파일은 날짜·자료실·고시 글자 함수만 import한다', () => {
    const imports = [...code.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])
    for (const path of imports) expect(['@/lib/analytics/dates', '@/lib/library/files', '@/lib/notices/view']).toContain(path)
    expect(code).not.toMatch(/\bimport\s*\(/)
    expect(code).not.toMatch(/\brequire\s*\(/)
  })

  it.each([
    ['React', /\breact\b/i],
    ['supabase', /supabase/i],
    ['네트워크', /\bfetch\s*\(|XMLHttpRequest|WebSocket/],
    ['브라우저 저장소', /localStorage|sessionStorage|indexedDB|document\.cookie/],
    ['시계', /Date\.now|new Date\(\s*\)|performance\.now/],
    ['console', /\bconsole\b/],
  ])('AC-2752.1: %s를 쓰지 않는다', (_label, pattern) => {
    expect(code).not.toMatch(pattern)
  })
})
