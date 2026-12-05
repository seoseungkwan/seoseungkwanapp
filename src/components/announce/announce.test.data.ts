import { fireEvent } from '@testing-library/react'
import { readInfo, type AnnounceFile, type Announcement, type ReadClinic, type ReadInfo } from '@/lib/announce/announce'

// 공지사항 화면 시험이 같이 쓰는 지어낸 글·파일·의원(승인 시안 docs/mockups/announce/index.html의 BASE·CLINICS 그대로 — 모두 가짜).
// 시안 시각은 한국 시각이라 여기서는 UTC로 옮겨 적는다(예 한국 12월 4일 17:50 = 2026-12-04T08:50:00Z).
// 원장 화면(바사재활의학과의원)에서 안 읽은 글은 N1·N2 둘이다(시안 ?s=user). 바구니 이름은 uuid 모양의 가짜다

export const KB = 1024
export const MB = 1024 * 1024

let serial = 0
function announceFile(id: string, name: string, size: number): AnnounceFile {
  serial += 1
  return { id, name, path: `00000000-0000-4000-8000-${String(serial).padStart(12, '0')}`, size }
}

export const ZIP = announceFile('f1', 'precheck-helper-0.17.1.zip', Math.round(1.2 * MB))
export const PDF = announceFile('f2', '도우미_새판_까는법.pdf', 820 * KB)
export const XLSX = announceFile('f3', '12월_청구_마감_일정표.xlsx', 38 * KB)

export const N1_BODY = [
  '청구 도우미 0.17.1 판이 나왔어요.',
  '원장님 진료실 PC와 데스크 PC 모두 새 판으로 바꿔 주세요.',
  '',
  '자료실에서도 같은 파일을 받을 수 있어요.',
  'https://seoseungkwanapp.vercel.app/library',
].join('\n')

export const N1: Announcement = {
  id: 'n1',
  title: '도우미 새 판 설치 부탁드려요',
  body: N1_BODY,
  pinned: true,
  createdAt: '2026-12-04T08:50:00Z',
  editedAt: null,
  files: [ZIP, PDF],
  unread: true,
}
export const N2: Announcement = {
  id: 'n2',
  title: '12월 8일 밤 웹앱 점검',
  body: '12월 8일 (화) 밤 10시부터 11시 30분까지 웹앱을 손봐요.\n\n· 수납일지 마감은 밤 10시 전에 해 주세요.',
  pinned: false,
  createdAt: '2026-12-05T00:30:00Z',
  editedAt: null,
  files: [],
  unread: true,
}
export const N3: Announcement = {
  id: 'n3',
  title: '연말 청구 마감 일정 안내',
  body: '12월 진료분 청구는 1월 9일 (토)까지 보내 주세요.\n날짜별 할 일은 붙은 표에 정리했어요.',
  pinned: false,
  createdAt: '2026-12-03T05:10:00Z',
  editedAt: '2026-12-04T00:05:00Z',
  files: [XLSX],
  unread: false,
}
export const N4: Announcement = {
  id: 'n4',
  title: '자료실에 설명서 올렸어요',
  body: "자료실에 '마감일지 쓰는 법' 설명서를 올렸어요.\n바로 가기: https://seoseungkwanapp.vercel.app/library",
  pinned: false,
  createdAt: '2026-11-27T07:45:00Z',
  editedAt: null,
  files: [],
  unread: false,
}
export const N5: Announcement = {
  id: 'n5',
  title: '주소록 탭이 생겼어요',
  body: '[더보기] › 주소록에서 거래처·업체 연락처를 한곳에 모아 둘 수 있어요.',
  pinned: false,
  createdAt: '2026-11-21T11:10:00Z',
  editedAt: null,
  files: [],
  unread: false,
}

/** 시안 BASE 다섯(일부러 목록 차례가 아니다 — 화면이 listOrder로 맞추는지 보려고) */
export const ITEMS: Announcement[] = [N4, N2, N5, N1, N3]

/** 관리자가 올린 글(모두 읽은 글) — 관리자 화면 */
export const ADMIN_ITEMS: Announcement[] = ITEMS.map((item) => ({ ...item, unread: false }))

/** 관리자 [올리기] 뒤 다시 읽으면 생기는 새 글 */
export const N9: Announcement = {
  id: 'n9',
  title: '1월 비트 새 판 바꾸기 안내',
  body: '1월 5일 (화)부터 비트 새 판으로 바꿔요.',
  pinned: false,
  createdAt: '2026-12-05T01:40:00Z',
  editedAt: null,
  files: [],
  unread: false,
}

// 지어낸 의원(시안 CLINICS). c0 샘플정형외과의원이 관리자(글쓴이)의 의원
const clinic = (hospitalId: string, name: string, readAt: string | null, author = false): ReadClinic => ({ hospitalId, name, readAt, author })
export const SAMPLE = '샘플정형외과의원'
export const GANA = '가나정형외과의원'
export const BASA = '바사재활의학과의원'
export const DARA = '다라마취통증의학과의원'
export const AJA = '아자정형외과의원'
export const CHAKA = '차카정형외과의원'

/** N1(3 / 5): 글쓴이·가나·아자 읽음, 바사·다라 안 읽음(일부러 섞은 차례) */
export const N1_CLINICS: ReadClinic[] = [
  clinic('c4', AJA, '2026-12-04T23:47:00Z'),
  clinic('c2', BASA, null),
  clinic('c0', SAMPLE, '2026-12-04T08:50:00Z', true),
  clinic('c3', DARA, null),
  clinic('c1', GANA, '2026-12-04T09:02:00Z'),
]

/** 관리자 화면의 읽은 의원(글 id → readInfo, 시안 readInfo 값) */
export const READS: Map<string, ReadInfo> = new Map([
  ['n1', readInfo(N1_CLINICS)],
  [
    'n2',
    readInfo([
      clinic('c0', SAMPLE, '2026-12-05T00:30:00Z', true),
      clinic('c1', GANA, '2026-12-05T00:41:00Z'),
      clinic('c2', BASA, null),
      clinic('c3', DARA, null),
      clinic('c4', AJA, null),
      clinic('c5', CHAKA, null),
    ]),
  ],
  [
    'n3',
    readInfo([
      clinic('c0', SAMPLE, '2026-12-03T05:10:00Z', true),
      clinic('c1', GANA, '2026-12-03T06:02:00Z'),
      clinic('c2', BASA, '2026-12-03T09:40:00Z'),
      clinic('c3', DARA, null),
      clinic('c4', AJA, '2026-12-04T00:12:00Z'),
    ]),
  ],
  [
    'n4',
    readInfo([
      clinic('c0', SAMPLE, '2026-11-27T07:45:00Z', true),
      clinic('c1', GANA, '2026-11-27T08:30:00Z'),
      clinic('c2', BASA, '2026-11-28T00:05:00Z'),
      clinic('c3', DARA, '2026-11-28T04:20:00Z'),
    ]),
  ],
  [
    'n5',
    readInfo([
      clinic('c0', SAMPLE, '2026-11-21T11:10:00Z', true),
      clinic('c1', GANA, '2026-11-22T00:10:00Z'),
      clinic('c2', BASA, '2026-11-23T01:02:00Z'),
    ]),
  ],
])

/** 숨은 파일 칸으로 파일 하나를 고른다(크기는 실제 내용 대신 정해 둔 값) */
export function pickFile(name: string, size: number, type = ''): File {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) throw new Error('파일 칸이 없다')
  const file = new File(['x'], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  fireEvent.change(input, { target: { files: [file] } })
  return file
}

/** 끝나지 않은 약속과 그 끝내기 */
export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** a가 문서에서 b보다 앞인가 */
export const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

/** 클래스 낱말 목록 */
export const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)

/** 화면 폭 앞말 클래스(폰 전용 모양) — 없어야 한다 */
export const phoneClasses = (root: Element) =>
  Array.from(root.querySelectorAll<HTMLElement>('[class]'))
    .flatMap((el) => classes(el))
    .filter((c) => /(^|:)(?:max-|min-)?(?:sm|md|lg|\d*xl):/.test(c) || /(^|:)(?:min|max)-\[[^\]]*\]:/.test(c))
