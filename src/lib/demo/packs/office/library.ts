import { strToU8, zipSync } from 'fflate'
import { addDays } from '@/lib/analytics/dates'
import { LATEST_HELPER, REVISIT_EXTENSION } from '@/lib/bridge/versions'
import type { DemoPack, DemoWorld, Row } from '../../types'
import { at, filesOf, idOf, join, paper, type Paper } from './common'
import { pdf, sheet } from './documents'

// 자료실과 공지사항, 그리고 둘의 붙임 파일. 파일은 모두 지어낸 작은 문서이고 처음 받을 때 만든다.
// 설치 파일 이름은 지금 판 그대로라 설정 · 비트 PC 연결 화면의 '새 판' 안내와 맞는다. 안에는 안내 글 한 장만 있다

const PDF = 'application/pdf'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const ZIP = 'application/zip'
const SAMPLE = '이 파일은 체험판에 넣어 둔 지어낸 예시입니다.'

/** 압축 파일 하나. 만든 때를 적어 두어 늘 같은 바이트다 */
const zip = (name: string, lines: readonly string[]): Uint8Array => zipSync({ [name]: strToU8(`\uFEFF${lines.join('\r\n')}\r\n`) }, { mtime: '2026-01-01T00:00:00' })
const setup = (what: string) =>
  zip('읽어 주세요.txt', [`${what} (체험판 예시)`, '', '체험판에서는 컴퓨터에 아무것도 설치하지 않습니다.', '비트와 이어진 것처럼 보이는 자료는 모두 지어낸 값입니다.', '실제로 쓰실 때는 로그인한 뒤 이 자리에서 설치 파일을 받습니다.'])

// ── 자료실 ──────────────────────────────────────────────────────
type Shelf = { name: string; type: string; category: 'install' | 'guide' | 'other'; description: string; ago: number; make: () => Uint8Array }

const older = (version: string, back: number) => version.replace(/^(\d+)\.(\d+)\..*$/, (_all, major: string, minor: string) => `${major}.${Math.max(0, Number(minor) - back)}.0`)

const SHELF: readonly Shelf[] = [
  { name: `precheck-helper-${LATEST_HELPER}.zip`, type: ZIP, category: 'install', description: '비트 PC에 까는 도우미(지금 판)', ago: 4, make: () => setup('비트 PC 도우미') },
  { name: `precheck-helper-${older(LATEST_HELPER, 1)}.zip`, type: ZIP, category: 'install', description: '비트 PC에 까는 도우미(앞 판)', ago: 19, make: () => setup('비트 PC 도우미 앞 판') },
  { name: `precheck-extension-${REVISIT_EXTENSION}.zip`, type: ZIP, category: 'install', description: '크롬 확장(도우미와 사이트를 잇기)', ago: 26, make: () => setup('크롬 확장') },
  {
    name: '처음 쓰는 분 안내서.pdf',
    type: PDF,
    category: 'guide',
    description: '로그인부터 하루 마감까지 한 장 정리',
    ago: 33,
    make: () => pdf('처음 쓰는 분 안내서 (체험판 예시)', ['1. 왼쪽 메뉴에서 오늘 할 일을 고릅니다.', '2. 청구: 메모를 확인하고 하나씩 완료로 표시합니다.', '3. 수납: 하루가 끝나면 현금과 카드를 세어 마감합니다.', '4. 통계: 어제 숫자와 지난주 숫자를 견줘 봅니다.', SAMPLE]),
  },
  {
    name: '비트 PC 연결 순서.pdf',
    type: PDF,
    category: 'guide',
    description: '도우미와 확장을 까는 차례',
    ago: 33,
    make: () => pdf('비트 PC 연결 순서 (체험판 예시)', ['1. 자료실에서 도우미 파일을 받아 압축을 풉니다.', '2. 안에 든 설치 파일을 두 번 누릅니다.', '3. 설정의 비트 PC 연결에서 초록 표시를 확인합니다.', SAMPLE]),
  },
  {
    name: '재고 물품 목록 예시.xlsx',
    type: XLSX,
    category: 'other',
    description: '재고 [엑셀 올리기]로 넣어 볼 수 있는 파일',
    ago: 12,
    make: () =>
      sheet('물품', [
        ['구분', '품명', '단위', '안전재고', '현재고', '유효기간', '구입처', '단가'],
        ['치료 소모품', '체온계 커버', '상자', 3, 8, '', '한빛가상메디칼', 6500],
        ['치료 소모품', '냉찜질 팩', '개', 10, 24, '', '한빛가상메디칼', 2200],
        ['사무·생활', '명찰 케이스', '개', 5, 12, '', '체험문구', 700],
        ['사무·생활', '건전지 AA', '묶음', 4, 9, '', '체험문구', 3900],
      ]),
  },
  {
    name: '하루 마감 점검표.xlsx',
    type: XLSX,
    category: 'other',
    description: '인쇄해서 데스크에 붙여 두는 표',
    ago: 47,
    make: () => sheet('점검표', [['차례', '할 일', '확인'], [1, '현금 시재 맞추기', ''], [2, '카드 단말기 마감', ''], [3, '내일 예약 확인', ''], [4, '치료실 불과 기계 끄기', '']]),
  },
]
const shelfPath = (one: Shelf) => idOf(`library:${one.name}`)
const shelfPapers: readonly Paper[] = SHELF.map((one) => paper(shelfPath(one), one.name, one.type, one.make))

// ── 공지사항 ────────────────────────────────────────────────────
type Post = { title: string; body: readonly string[]; ago: number; pinned?: boolean; read?: boolean; edited?: boolean; file?: { name: string; type: string; make: () => Uint8Array } }

const POSTS: readonly Post[] = [
  {
    title: '휴진 안내문, 이렇게 만들면 쉬워요',
    pinned: true,
    ago: 1,
    body: [
      '서식 탭에서 [대충 적기] 칸에 "1/1 신정 휴진"처럼 적고 [정리하기]를 누르면 날짜 카드가 만들어져요.',
      '테마를 고르고 [인쇄·PDF]를 누르면 바로 붙일 수 있는 안내문이 나와요. 우리 로고는 설정의 병원 정보에서 넣어요.',
    ],
    file: { name: '휴진 안내문 만드는 차례.pdf', type: PDF, make: () => pdf('휴진 안내문 만드는 차례 (체험판 예시)', ['1. 서식 탭을 엽니다.', '2. 쉬는 날을 편하게 적고 정리하기를 누릅니다.', '3. 날짜와 이름을 확인하고 저장합니다.', '4. 인쇄하거나 그림으로 받습니다.', SAMPLE]) },
  },
  {
    title: '주소록에 장비 무상 수리 날짜를 적어 두세요',
    ago: 6,
    read: true,
    body: ['주소록에서 업체를 열고 [장비 더하기]를 누르면 들여온 날과 무상 수리 끝나는 날을 적을 수 있어요.', '끝나기 30일 전부터 대시보드에 알림이 떠서, 무상일 때 미리 점검을 부를 수 있어요.'],
  },
  {
    title: '명세서 사진으로 입고를 적을 수 있어요',
    ago: 13,
    read: true,
    edited: true,
    body: ['재고 탭의 [들어온 기록]에서 거래명세서 사진을 올리면 물품 이름 · 수량 · 금액을 읽어 와요.', '처음 보는 이름은 우리 물품과 한 번만 이어 주면 다음부터 저절로 맞아요. 저장하기 전에 수량을 꼭 확인해 주세요.'],
  },
  {
    title: `도우미 ${LATEST_HELPER} 판이 나왔어요`,
    ago: 20,
    read: true,
    body: ['비트 자료를 더 빨리 불러오고, 인터넷이 잠깐 끊겨도 이어서 올려요.', '자료실에서 받거나, 이미 깔린 컴퓨터는 밤사이 저절로 바뀌어요.'],
  },
  {
    title: '직원 휴가를 넣으면 예약표에도 함께 보여요',
    ago: 34,
    read: true,
    body: ['직원 탭에서 휴가를 넣으면 예약표의 그 시행자 칸에 "휴무"가 함께 떠요. 반차는 오전 · 오후로 나눠 보여요.', '휴가를 지우면 예약표에서도 같이 사라져요.'],
    file: {
      name: '휴가 신청 양식.xlsx',
      type: XLSX,
      make: () => sheet('휴가 신청', [['이름', '쉬는 날', '종류', '까닭'], ['정○아', '예: 12월 24일 오후', '반차', '아이 학교 행사']]),
    },
  },
  {
    title: '달마다 재고를 한 번 세어 주세요',
    ago: 52,
    read: true,
    body: ['[세기]에서 한 달에 한 번만 수량을 적으면 그달에 쓴 양과 금액이 저절로 나와요.', '세기 종이를 뽑아 들고 다니며 적은 뒤 한꺼번에 넣어도 돼요.'],
  },
]
const postId = (post: Post) => idOf(`post:${post.title.replace(LATEST_HELPER, '')}`)
const postTime = (w: DemoWorld, post: Post) => at(addDays(w.today, -post.ago), '09:30')
const postPapers: readonly Paper[] = POSTS.flatMap((post) => (post.file ? [paper(idOf(`post-file:${post.file.name}`), post.file.name, post.file.type, post.file.make)] : []))

/** announce_list · announce_unread가 보는 '안 읽음' */
const unreadOf = (rows: readonly Row[], reads: readonly Row[]) => {
  const read = new Set(reads.map((row) => row.announcement_id))
  return rows.filter((row) => !read.has(row.id))
}
const byTime = (a: Row, b: Row) => (String(a.created_at) < String(b.created_at) ? -1 : 1)

export const libraryPack: DemoPack = {
  tables: (w) => ({
    get library_files() {
      return SHELF.map((one, i) => ({
        id: idOf(`library-row:${one.name}`),
        file_name: one.name,
        name: one.name,
        category: one.category,
        description: one.description,
        storage_path: shelfPath(one),
        size: shelfPapers[i]!.body().length,
        created_at: at(addDays(w.today, -one.ago), '17:20'),
      }))
    },
    announcements: POSTS.map((post) => ({
      id: postId(post),
      title: post.title,
      body: post.body.join('\n\n'),
      pinned: post.pinned ?? false,
      author_id: idOf('web-admin'),
      created_at: postTime(w, post),
      edited_at: post.edited ? at(addDays(w.today, -post.ago + 1), '10:05') : null,
    })),
    get announcement_files() {
      return POSTS.filter((post) => post.file).map((post, i) => ({
        id: idOf(`post-file-row:${post.file!.name}`),
        announcement_id: postId(post),
        name: post.file!.name,
        path: postPapers[i]!.path,
        size: postPapers[i]!.body().length,
        created_at: postTime(w, post),
      }))
    },
    announcement_reads: POSTS.filter((post) => post.read).map((post) => ({ announcement_id: postId(post), user_id: 'demo', read_at: at(addDays(w.today, -post.ago), '13:00') })),
  }),
  rules: {
    library_files: { unique: [['file_name']] },
    announcement_reads: { key: ['announcement_id'] },
  },
  rpc: {
    announce_list(args, db) {
      const ids = Array.isArray(args.p_ids) ? new Set(args.p_ids) : null
      const posts = db.rows('announcements')
      const unread = new Set(unreadOf(posts, db.rows('announcement_reads')).map((row) => row.id))
      return posts
        .filter((row) => !ids || ids.has(row.id))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || byTime(b, a))
        .map(({ id, title, body, pinned, created_at, edited_at }) => ({
          id,
          title,
          body,
          pinned,
          created_at,
          edited_at,
          files: db.rows('announcement_files').filter((file) => file.announcement_id === id).map((file) => ({ id: file.id, name: file.name, path: file.path, size: file.size })),
          unread: unread.has(id),
        }))
    },
    announce_unread: (_args, db) => unreadOf(db.rows('announcements'), db.rows('announcement_reads')).sort(byTime).map((row) => row.id),
    announce_mark_read(args, db) {
      const known = db.rows('announcements').some((row) => row.id === args.p_id)
      const read = db.rows('announcement_reads').some((row) => row.announcement_id === args.p_id)
      if (known && !read) db.insert('announcement_reads', [{ announcement_id: args.p_id, user_id: 'demo' }])
    },
  },
  files: () => join(filesOf('library', shelfPapers), filesOf('announce', postPapers)),
}
