// @vitest-environment jsdom
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ComparePage } from '@/components/admin/compare/ComparePage'
import type { ReadStep } from '@/components/admin/compare/stats/plan'
import { serve, testClinic, TEST_TODAY, type ClinicName, type FakeClinic } from '@/components/admin/compare/stats/testParts'
import { AppShell } from '@/components/shell/AppShell'
import { listViewHospitals } from '@/lib/auth/adminView'
import { readAdminRows } from '@/lib/storage/adminRows'
import { readCompareRows, readSnapshotPart } from '@/lib/storage/compareRows'
import type { SavedSnapshotRow } from '@/types/snapshot'

// 사진 훑기 틀 — 관리자 · 의원 비교 (spec ui-glow TASK-15 · AC-17119.1, design.md '결정과 트레이드오프' 사진 훑기 틀).
// 체험판이 막는 /admin/compare를 지어낸 자료로 앱 틀(AppShell)째 그려, 자료를 다 읽은 뒤의 DOM을 test-results/ui-glow-shots/<이름>.html로 쓴다(커밋 안 함).
// 사진은 e2e/uiGlowShots.spec.ts가 빌드한 CSS를 붙여 1440 폭으로 찍는다. 앱 길 · 로그인 · CSP는 건드리지 않는다.
// 흉내는 src/components/admin/compare/stats/StatsSection.test.tsx와 같은 모양 — 저장소 읽기 셋(readAdminRows · readCompareRows · readSnapshotPart)만
// 지어낸 의원 넷(testParts)의 답으로 바꾸고, 의원 목록 · 첫 달 읽기는 ComparePage.test.tsx처럼 지어낸 답이다. 의원 · 원장님 · 숫자는 모두 지어낸 값이다

vi.setConfig({ testTimeout: 120_000 })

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

vi.mock('next/navigation', () => ({ usePathname: () => '/admin/compare', useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
// 앱 틀의 보이지 않는 일꾼(저절로 올리기 · 구글 · 리비짓 · 카톡 · 공지 창)은 아무것도 그리지 않는다 → 비트 · 서버를 부르지 않게 비운다
vi.mock('@/components/autoUpload/AutoUpload', () => ({ AutoUpload: () => null }))
vi.mock('@/components/gsheet/auto/GoogleSheetAuto', () => ({ GoogleSheetAuto: () => null }))
vi.mock('@/components/gcal/GcalSync', () => ({ GcalSync: () => null }))
vi.mock('@/components/revisit/auto/RevisitAuto', () => ({ RevisitAuto: () => null }))
vi.mock('@/components/kakao/auto/KakaoAuto', () => ({ KakaoAuto: () => null }))
vi.mock('@/components/announce/live/AnnounceLive', () => ({ AnnounceLive: () => null }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))
// 비트 연결을 만들지 않는다(ComparePage.test.tsx와 같음)
vi.mock('@/components/claim/useBridge', () => ({ useBridge: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({ rpc: async () => ({ data: [], error: null }), auth: { signOut: vi.fn() } }),
}))
vi.mock('@/lib/auth/adminView', async (original) => ({ ...(await original<typeof import('@/lib/auth/adminView')>()), listViewHospitals: vi.fn() }))
vi.mock('@/lib/auth/adminSync', async (original) => ({ ...(await original<typeof import('@/lib/auth/adminSync')>()), readCompareFirstMonth: vi.fn(async () => '2025-01-01') }))
vi.mock('@/lib/storage/adminRows', async (original) => ({ ...(await original<typeof import('@/lib/storage/adminRows')>()), readAdminRows: vi.fn() }))
vi.mock('@/lib/storage/compareRows', async (original) => ({
  ...(await original<typeof import('@/lib/storage/compareRows')>()),
  readCompareRows: vi.fn(),
  readSnapshotPart: vi.fn(),
}))

// ── 지어낸 의원 넷(비트 셋 · 의사랑 하나) ─────────────────────────

/** 비트 의원 하나(원장님 셋, 내 의원) · 의사랑 의원 하나. 비트 의원은 지어내는 데 몇 초가 걸려(진짜 Worker 일로 저장본을 만든다) 둘만 둔다 */
const PICKED: readonly ClinicName[] = ['many', 'uis']
let clinics: Map<string, FakeClinic>
/** 지어낸 자료가 모르는 줄 종류(옛 표의 예약 숫자 등)는 빈 답 */
function ask(id: string, step: ReadStep): unknown[] {
  try {
    return serve(clinics.get(id)!, step)
  } catch {
    return []
  }
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 30; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
  })
async function draw() {
  render(
    <AppShell hospitalName="지어낸 가온의원" email="admin@example.com" isAdmin>
      <ComparePage today={TEST_TODAY} />
    </AppShell>,
  )
  await screen.findByRole('group', { name: '기간 고르기' })
  await waitFor(() => expect(screen.queryAllByText('불러오는 중')).toEqual([]), { timeout: 60_000 })
  await settle()
}

beforeAll(() => {
  clinics = new Map(PICKED.map((name) => testClinic(name)).map((clinic) => [clinic.hospital.id, clinic]))
}, 120_000)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TEST_TODAY}T01:30:00Z`))
  // 움직임 줄이기 켬으로 그린다(세는 숫자가 끝값으로 서 있게). 다른 미디어 물음은 거짓
  window.matchMedia = ((query: string) =>
    ({ matches: query.includes('prefers-reduced-motion: reduce'), media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }) as MediaQueryList) as typeof window.matchMedia
  Element.prototype.scrollIntoView = () => {}
  vi.mocked(listViewHospitals).mockResolvedValue(
    [...clinics.values()].map(({ hospital }) => ({ hospitalId: hospital.id, name: hospital.name, address: null, regionSet: true, region: hospital.region, mine: hospital.own })),
  )
  vi.mocked(readAdminRows).mockImplementation(async (kind, ids, from, to) => {
    const fn = kind === 'clinic_emr' ? 'admin_uis_rows' : 'admin_rows'
    return ask(ids[0]!, { id: `${fn}|${kind}|${from}|${to}`, fn, kind, from, to } as ReadStep).map((row) => ({ hospitalId: ids[0]!, row: row as Record<string, unknown> }))
  })
  vi.mocked(readCompareRows).mockImplementation(async (kind, id, from, to) => ask(id, { id: `compare|${kind}|${from}|${to}`, fn: 'compare', kind, from, to }))
  vi.mocked(readSnapshotPart).mockImplementation(async (id, key, part) => ask(id, { id: `snapshot|${key}|${part}`, fn: 'snapshot', key, part }) as SavedSnapshotRow[])
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('사진 훑기 틀 · 의원 비교 (AC-17119.1)', () => {
  it('AC-17119.1: 의원 비교 — 순위 · 통계 나란히 보기 · 월급 · 매출', async () => {
    await draw()
    expect(document.getElementById('cmp-side')).not.toBeNull()
    writeShot('admin-compare')
  })

  it('AC-17119.1: 의원 비교 — 통계 나란히 보기 첫 줄을 펼친 모양(줄 안 그림)', async () => {
    const user = userEvent.setup()
    await draw()
    const side = document.getElementById('cmp-side')!
    await user.click(within(side).getAllByRole('button', { name: / 펼치기$/ })[0]!)
    await waitFor(() => expect(within(side).getAllByRole('button', { name: / 접기$/ }).length).toBeGreaterThan(0))
    await settle()
    writeShot('admin-compare-open')
  })
})
