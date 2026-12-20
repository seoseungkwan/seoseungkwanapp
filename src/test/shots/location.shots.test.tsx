// @vitest-environment jsdom
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CAND_ID, makeCandidate, makeListing, makeSnapshot, OTHER_ID, OTHER_LISTING, TODAY } from '@/components/location/detail/frame/frame.test.data'
import { queryLocation, readBus, readDongIndex, readDongs, readKeys, readRail, readTransitIndex } from '@/components/location/clients'
import { LocationScreen } from '@/components/location/LocationScreen'
import { INDEX } from '@/components/location/scan/scanData.test.data'
import { AppShell } from '@/components/shell/AppShell'
import { fillDeptRule } from '@/lib/location/depts'
import { fillScoreRule } from '@/lib/location/score'
import { SNAPSHOT_KEYS } from '@/lib/location/snapshot'
import { loadLocation, markCandidateEventsSeen, type LocationData } from '@/lib/storage/location'
import type { Query, QueryReply, Snapshot } from '@/types/location'

// 사진 훑기 틀 — 입지 분석 (spec ui-glow TASK-15 · AC-17119.1, design.md '결정과 트레이드오프' 사진 훑기 틀).
// 체험판이 막는 /location을 지어낸 자료로 앱 틀(AppShell)째 그려, 자료를 다 읽은 뒤의 DOM을 test-results/ui-glow-shots/<이름>.html로 쓴다(커밋 안 함).
// 사진은 e2e/uiGlowShots.spec.ts가 빌드한 CSS를 붙여 1440 폭으로 찍는다. 앱 길 · 로그인 · CSP는 건드리지 않는다.
// 흉내는 src/components/location/LocationScreen.test.tsx와 같은 모양(저장 함수 · 부르기(clients) · supabaseBrowser만 지어낸 답, 안쪽 부품은 진짜).
// 카카오 지도도 진짜를 그린다 — 시험에는 지도 열쇠가 없어 지도 자리에 안내 글이 나온다(실제 지도 그림은 이 틀로 못 본다). 이름 · 주소는 모두 지어낸 값이다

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

vi.mock('next/navigation', () => ({ usePathname: () => '/location', useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
// 앱 틀의 보이지 않는 일꾼(저절로 올리기 · 구글 · 리비짓 · 카톡 · 공지 창)은 아무것도 그리지 않는다 → 비트 · 서버를 부르지 않게 비운다
vi.mock('@/components/autoUpload/AutoUpload', () => ({ AutoUpload: () => null }))
vi.mock('@/components/gsheet/auto/GoogleSheetAuto', () => ({ GoogleSheetAuto: () => null }))
vi.mock('@/components/gcal/GcalSync', () => ({ GcalSync: () => null }))
vi.mock('@/components/revisit/auto/RevisitAuto', () => ({ RevisitAuto: () => null }))
vi.mock('@/components/kakao/auto/KakaoAuto', () => ({ KakaoAuto: () => null }))
vi.mock('@/components/announce/live/AnnounceLive', () => ({ AnnounceLive: () => null }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))
// 머리 '보는 의원' 단추 · 병원 로고 · 계정 메뉴가 쓰는 클라이언트(눌러 열지 않으므로 읽기 답만 빈 것)
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({ rpc: async () => ({ data: [], error: null }), auth: { signOut: vi.fn() } }),
}))
vi.mock('@/lib/storage/location', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/storage/location')>()
  return { ...real, loadLocation: vi.fn(), readPhoto: vi.fn(async () => null), markCandidateEventsSeen: vi.fn(), markEventsSeen: vi.fn() }
})
vi.mock('@/components/location/clients', () => ({
  queryLocation: vi.fn(),
  readKeys: vi.fn(),
  readDongIndex: vi.fn(),
  readDongs: vi.fn(),
  readTransitIndex: vi.fn(),
  readRail: vi.fn(),
  readBus: vi.fn(),
}))

// ── 지어낸 자료(LocationScreen.test.tsx와 같은 모양) ─────────────

const ROAD = '예시로 12'
const JIBUN = '예시구 가람동 1-2'
const LOT = { bcode: '1199951000', main: 1, sub: 2, san: false }
function fakeAsk(q: Query): Promise<QueryReply> {
  const ok = (value: unknown): QueryReply => ({ ok: true, value, src: 'kakao-local', asOf: TODAY })
  if (q.kind === 'k-point') return Promise.resolve(ok({ road: ROAD, jibun: JIBUN, bjd: LOT.bcode, hjd: null, lot: LOT }))
  if (q.kind === 'k-address') return Promise.resolve(ok([{ at: { lat: 37.501, lng: 127.002 }, road: ROAD, jibun: JIBUN, bjd: LOT.bcode, lot: LOT }]))
  if (q.kind === 'k-near' && q.cat === 'PM9')
    return Promise.resolve(
      ok({
        places: [
          { name: '예시온약국', category: '의료,건강 > 약국', at: { lat: 37.5, lng: 127 }, distM: 15, road: ROAD },
          { name: '예시먼약국', category: '의료,건강 > 약국', at: { lat: 37.503, lng: 127 }, distM: 300, road: '예시로 99' },
        ],
        capped: false,
      }),
    )
  if (q.kind === 'k-near' || q.kind === 'k-keyword') return Promise.resolve(ok({ places: [], capped: false }))
  return Promise.resolve({ ok: false, code: 'failed' })
}
/** 저장된 그날 값 모양(기준 날짜를 모두 'YYYY-MM-DD'로) */
const ymdOf = (s: string) => (s.length === 4 ? `${s}-12-31` : s.length === 7 ? `${s}-01` : s)
function validSnapshot(): Snapshot {
  const s = makeSnapshot()
  const out: Record<string, unknown> = { ...s }
  for (const key of SNAPSHOT_KEYS) {
    const got = s[key]
    out[key] = got.ok ? { ...got, asOf: ymdOf(got.asOf) } : got
  }
  return out as Snapshot
}
const THIRD_ID = '99999999-9999-4999-8999-999999999999'
const A = makeCandidate({ snapshot: validSnapshot() })
const B = makeCandidate({ id: OTHER_ID, name: '예시타워 2층', status: 'dropped', createdAt: '2026-11-16T00:00:00.000Z' })
const C = makeCandidate({ id: THIRD_ID, name: '예시상가 1층', lat: 37.51, lng: 127.01, createdAt: '2026-11-17T00:00:00.000Z' })
function data(over: Partial<LocationData> = {}): LocationData {
  return {
    settings: { scoreRule: fillScoreRule(null), deptRule: fillDeptRule(null), homeEswt: null, updatedAt: null },
    candidates: [A, B, C],
    listings: [makeListing(), OTHER_LISTING],
    notes: [],
    photos: [],
    events: [],
    ...over,
  }
}

// ── 그리기 ───────────────────────────────────────────────────

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
  })
async function shoot(name: string, props: Parameters<typeof LocationScreen>[0] = {}) {
  render(
    <AppShell hospitalName="예시 정형외과의원" email="admin@example.com" isAdmin>
      <LocationScreen {...props} />
    </AppShell>,
  )
  await waitFor(() => expect(screen.queryByText('입지 분석 자료를 불러오고 있어요')).toBeNull())
  await settle()
  expect(screen.getByRole('heading', { level: 1, name: '입지 분석' })).toBeTruthy()
  writeShot(name)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-22T01:40:00Z'))
  window.history.replaceState(null, '', '/location')
  // 움직임 줄이기 켬으로 그린다(세는 숫자가 끝값으로 서 있게). 다른 미디어 물음은 거짓
  window.matchMedia = ((query: string) =>
    ({ matches: query.includes('prefers-reduced-motion: reduce'), media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }) as MediaQueryList) as typeof window.matchMedia
  Element.prototype.scrollIntoView = () => {}
  vi.mocked(loadLocation).mockResolvedValue(data())
  vi.mocked(readKeys).mockResolvedValue({ data: 'ok', kakao: 'ok' })
  vi.mocked(readDongIndex).mockResolvedValue(INDEX)
  vi.mocked(readDongs).mockResolvedValue(null)
  vi.mocked(readTransitIndex).mockResolvedValue(null)
  vi.mocked(readRail).mockResolvedValue(null)
  vi.mocked(readBus).mockResolvedValue(null)
  vi.mocked(queryLocation).mockImplementation((q) => fakeAsk(q) as never)
  vi.mocked(markCandidateEventsSeen).mockResolvedValue()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('사진 훑기 틀 · 입지 분석 (AC-17119.1)', () => {
  it('AC-17119.1: 처음 화면(후보 없음)', async () => {
    vi.mocked(loadLocation).mockResolvedValue(data({ candidates: [], listings: [] }))
    await shoot('location-start')
    expect(screen.getByRole('heading', { name: '아직 후보가 없어요' })).toBeTruthy()
  })

  it('AC-17119.1: 열쇠 없음 화면', async () => {
    vi.mocked(readKeys).mockResolvedValue({ data: 'missing', kakao: 'missing' })
    await shoot('location-no-key')
    expect(screen.getByRole('heading', { name: '자료 열쇠를 넣으면 시작할 수 있어요' })).toBeTruthy()
  })

  it('AC-17119.1: 동네 훑기(후보 있음)', async () => {
    await shoot('location-scan')
  })

  it.each([
    ['location-detail', 'detail'],
    ['location-listings', 'listings'],
    ['location-compare', 'compare'],
    ['location-prep', 'prep'],
    ['location-sources', 'sources'],
  ] as const)('AC-17119.1: %s — 후보 A로 연 안쪽 탭', async (name, tab) => {
    await shoot(name, { tab, candidateId: CAND_ID })
  })

  it('AC-17119.1: 한 장 보고서(밝은 종이)', async () => {
    await shoot('location-report', { tab: 'report', candidateId: CAND_ID, hospitalName: '예시 정형외과의원' })
    expect(screen.getByText(/^입지 분석 보고서 · 후보 A/)).toBeTruthy()
  })
})
