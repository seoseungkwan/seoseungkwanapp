// @vitest-environment jsdom
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AdminApplications } from '@/components/admin/AdminApplications'
import { AdminViewLog } from '@/components/admin/AdminViewLog'
import { InstallFilesAdmin } from '@/components/admin/InstallFilesAdmin'
import { AppShell } from '@/components/shell/AppShell'

// 사진 훑기 틀 — 관리자 · 가입 승인 (spec ui-glow TASK-15 · AC-17119.1, design.md '결정과 트레이드오프' 사진 훑기 틀).
// 체험판이 막는 /admin을 지어낸 자료로 앱 틀(AppShell)째 그려, 자료를 다 읽은 뒤의 DOM을 test-results/ui-glow-shots/<이름>.html로 쓴다(커밋 안 함).
// 사진은 e2e/uiGlowShots.spec.ts가 빌드한 CSS를 붙여 1440 폭으로 찍는다. 앱 길 · 로그인 · CSP는 건드리지 않는다.
// 흉내는 src/components/admin/AdminApplications.test.tsx · AdminViewLog.test.tsx와 같은 모양(Supabase 클라이언트만 지어낸 답).
// 의원 · 사람 · 메일 · 전화는 모두 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })

const SHOT_DIR = join(process.cwd(), 'test-results', 'ui-glow-shots')
/** 앱 뿌리(src/app/layout.tsx)의 <html lang="ko" class={글꼴 변수}>. 글꼴 변수 class 이름은 빌드가 정하므로 e2e가 빌드한 CSS에서 찾아 바꾼다 */
const FONT_CLASS = '__ui_glow_font__'
/** e2e가 빌드한 CSS(<style>)로 바꾸는 자리 */
const CSS_SLOT = '<!--ui-glow-css-->'
/** React가 속성이 아니라 DOM 값으로만 쥔 입력 상태(고른 칸 · 체크 · 적은 글)를 속성으로 옮긴다 — innerHTML에 남게 */
function freezeForms() {
  for (const option of document.querySelectorAll('option')) option.toggleAttribute('selected', option.selected)
  for (const input of document.querySelectorAll('input')) {
    if (input.type === 'checkbox' || input.type === 'radio') input.toggleAttribute('checked', input.checked)
    else if (input.type !== 'file') input.setAttribute('value', input.value)
  }
  for (const area of document.querySelectorAll('textarea')) area.textContent = area.value
}
function writeShot(name: string) {
  freezeForms()
  mkdirSync(SHOT_DIR, { recursive: true })
  const html = `<!doctype html><html lang="ko" class="${FONT_CLASS}"><head><meta charset="utf-8"><title>${name}</title>${CSS_SLOT}</head><body>${document.body.innerHTML}</body></html>`
  writeFileSync(join(SHOT_DIR, `${name}.html`), html)
}

// ── 흉내 ─────────────────────────────────────────────────────

const { pathname } = vi.hoisted(() => ({ pathname: vi.fn(() => '/admin') }))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
// 앱 틀의 보이지 않는 일꾼(저절로 올리기 · 구글 · 리비짓 · 카톡 · 공지 창 · 열린 창 답)은 아무것도 그리지 않는다 → 사진에는 빈 자리. 비트 · 서버를 부르지 않게 비운다
vi.mock('@/components/autoUpload/AutoUpload', () => ({ AutoUpload: () => null }))
vi.mock('@/components/gsheet/auto/GoogleSheetAuto', () => ({ GoogleSheetAuto: () => null }))
vi.mock('@/components/gcal/GcalSync', () => ({ GcalSync: () => null }))
vi.mock('@/components/revisit/auto/RevisitAuto', () => ({ RevisitAuto: () => null }))
vi.mock('@/components/kakao/auto/KakaoAuto', () => ({ KakaoAuto: () => null }))
vi.mock('@/components/announce/live/AnnounceLive', () => ({ AnnounceLive: () => null }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))

// 신청 목록(hospitals 읽기)과 rpc 이름별 답(AdminApplications.test.tsx READS와 같은 나눔). 바꾸기 rpc는 부르지 않는다(누르지 않음)
const DB_ROWS = [
  { id: 'r1', name: '가나 정형외과의원', applicant_name: '홍길동', phone: '01000001234', email: 'gana@example.com', status: 'pending', emr: 'uisarang', created_at: '2026-12-18T01:00:00+00:00' },
  { id: 'r2', name: '다라 통증의학과의원', applicant_name: '김예시', phone: null, email: 'dara@example.com', status: 'pending', emr: 'egis', created_at: '2026-12-16T16:30:00+00:00' },
  { id: 'r4', name: '사아 의원', applicant_name: '박예시', phone: null, email: 'saa@example.com', status: 'rejected', emr: 'other', created_at: '2026-12-12T03:00:00+00:00' },
  { id: 'h1', name: '마바 정형외과의원', applicant_name: '이예시', phone: '0212345678', email: 'maba@example.com', status: 'approved', emr: 'bit', created_at: '2026-11-20T03:00:00+00:00' },
  { id: 'h2', name: '하늘 정형외과의원', applicant_name: '최예시', phone: '01000005678', email: 'haneul@example.com', status: 'approved', emr: 'bit', created_at: '2026-11-10T03:00:00+00:00' },
  { id: 'h5', name: '새봄 재활의학과의원', applicant_name: '정예시', phone: null, email: 'saebom@example.com', status: 'approved', emr: 'uisarang', created_at: '2026-10-02T03:00:00+00:00' },
]
const MONTH = '2026-12'
const RPC: Record<string, unknown> = {
  admin_hospitals: [
    { hospital_id: 'h5', is_me: true, is_owner: true },
    { hospital_id: 'h2', is_me: false, is_owner: false },
  ],
  admin_view_hospitals: [
    { hospital_id: 'h1', name: '마바 정형외과의원', address: '부산광역시 예시구 예시로 7', region_set: false, region: null, is_me: false },
    { hospital_id: 'h2', name: '하늘 정형외과의원', address: null, region_set: false, region: null, is_me: false },
    { hospital_id: 'h5', name: '새봄 재활의학과의원', address: '서울시 예시구 예시로 12, 3층', region_set: false, region: null, is_me: true },
  ],
  admin_auto_upload_list: [
    { hospital_id: 'h1', months: 12, through_day: '2026-12-19', filled_from: '2025-12-01', last_ok_at: '2026-12-19T23:05:00+00:00', error_code: null, error_at: null },
    { hospital_id: 'h2', months: 120, through_day: '2026-12-18', filled_from: '2024-03-01', last_ok_at: '2026-12-18T23:05:00+00:00', error_code: null, error_at: null },
  ],
  admin_memo_auto_list: [
    { hospital_id: 'h1', auto_on: true, last_eval: { at: '2026-12-09', from: '2026-11-10', to: '2026-12-09', visits: 412, same: 305, first: null, warns: [] }, months: { [MONTH]: { v: 100, e: 10 } }, auto_month: 2, undone_month: 0, asks_open: 0 },
    { hospital_id: 'h2', auto_on: true, last_eval: { at: '2026-12-09', from: '2026-11-10', to: '2026-12-09', visits: 388, same: 210, first: null, warns: [] }, months: { [MONTH]: { v: 188, e: 78 } }, auto_month: 6, undone_month: 0, asks_open: 1 },
  ],
  admin_hidden_hospitals: [],
  admin_view_log: [
    { started_at: '2026-12-19T08:40:00+00:00', viewer_name: '새봄 재활의학과의원', viewer_email: 'saebom@example.com', hospital_id: 'h1', hospital_name: '마바 정형외과의원' },
    { started_at: '2026-12-18T00:12:00+00:00', viewer_name: '새봄 재활의학과의원', viewer_email: 'saebom@example.com', hospital_id: 'h2', hospital_name: '하늘 정형외과의원' },
  ],
}
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    from: () => ({ select: () => ({ order: async () => ({ data: DB_ROWS, error: null, status: 200 }) }) }),
    rpc: async (name: string) => ({ data: RPC[name] ?? null, error: null, status: 200 }),
    auth: { signOut: vi.fn() },
  }),
}))

// ── 그리기 ───────────────────────────────────────────────────

function Shell({ children }: { children: ReactNode }) {
  return (
    <AppShell hospitalName="새봄 재활의학과의원" email="saebom@example.com" isAdmin>
      {children}
    </AppShell>
  )
}
const page = () => (
  <Shell>
    <AdminApplications top={<InstallFilesAdmin />} bottom={<AdminViewLog />} />
  </Shell>
)
/** 신청 탭 · 본 기록 표가 다 읽힐 때까지 */
async function loaded() {
  await screen.findByRole('tablist', { name: '신청 상태' })
  await waitFor(() => expect(within(screen.getByRole('region', { name: '본 기록' })).getAllByRole('row').length).toBeGreaterThan(1))
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T01:30:00Z'))
  // 움직임 줄이기 켬으로 그린다(세는 숫자가 끝값으로 서 있게). 다른 미디어 물음은 거짓
  window.matchMedia = ((query: string) =>
    ({ matches: query.includes('prefers-reduced-motion: reduce'), media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }) as MediaQueryList) as typeof window.matchMedia
  Element.prototype.scrollIntoView = () => {}
})
afterAll(() => vi.useRealTimers())
afterEach(cleanup)

describe('사진 훑기 틀 · 관리자 (AC-17119.1)', () => {
  it('AC-17119.1: 가입 승인 — 대기 탭(설치 파일 칸 · 본 기록 포함)', async () => {
    render(page())
    await loaded()
    expect(screen.getByRole('tab', { selected: true }).textContent).toMatch(/^대기/)
    writeShot('admin-pending')
  })

  it('AC-17119.1: 가입 승인 — 승인 탭(지역 · 채울 기간 · 저절로 올림 · 메모 칸)', async () => {
    const user = userEvent.setup()
    render(page())
    await loaded()
    await user.click(screen.getByRole('tab', { name: /^승인 \d+$/ }))
    await waitFor(() => expect(screen.getByRole('tab', { selected: true }).textContent).toMatch(/^승인/))
    await screen.findAllByRole('combobox')
    writeShot('admin-approved')
  })

  it('AC-17119.1: 가입 승인 — 거절 확인 창(떠 있는 칸)', async () => {
    const user = userEvent.setup()
    render(page())
    await loaded()
    const first = within(screen.getByRole('table', { name: (name) => name !== '본 기록' })).getAllByRole('row')[1]!
    await user.click(within(first).getByRole('button', { name: '거절' }))
    await screen.findByRole('dialog', { name: '이 신청을 거절할까요?' })
    writeShot('admin-reject-dialog')
  })
})
