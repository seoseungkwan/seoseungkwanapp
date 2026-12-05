// 통계 새 탭 틀 개인정보 E2E(spec stats-board REQ-10024 AC-10024.1 · REQ-10025): 실제 Supabase 시험 계정 + 가짜 비트 파일.
// 파일을 넣어 저장한 뒤 일곱 탭과 보고 탭을 모두 열어(새 표 넷 · 비슷한 병원 가운데값 · 올해 누적 매출 · 예약 읽기가 나간다)
// 나가는 요청 어디에도 차트번호 · 이름 · 전화 · 주민번호 모양 · 파일 이름이 없는지 본다. 서버에는 합계만 간다.
// 돌리는 법: `npm run e2e -- e2e/stats-board-privacy.spec.ts` (next build가 먼저 돈다: 다른 일이 없을 때)
// CRITICAL: 요청 머리(authorization · apikey · cookie)와 응답 내용은 읽지도 찍지도 않는다. 실패 글에는 걸린 종류와 가린 경로만 싣는다. 값은 모으지 않는다
// e2e/fu-rate-privacy.spec.ts와 같은 방법이다. 그 파일을 불러오면 그 시험까지 함께 등록되므로 필요한 도우미를 여기에 따로 둔다
import type { BrowserContext, Page } from '@playwright/test'
import { BIT_HEADER, buildFakeBitTable, toCsvBytes } from '../fixtures/make-fake-fixtures'
import { BOARD_TABS } from '../src/components/stats/board/registry'
import { expect, test } from './support'

test.use({ trace: 'off', video: 'off', screenshot: 'off' })

const SLOW = { timeout: 30_000 }
const DAYS_PATH = '/rest/v1/stats_days'
const FILE_NAME = 'fake-stats-board-privacy.csv' // 이 글자도 나가면 안 된다
const SKIPPED_HEADERS = new Set(['authorization', 'apikey', 'cookie'])
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH'])
const QUIET_MS = 1_500

const col = (name: string) => BIT_HEADER.indexOf(name)
type Kind = 'chart' | 'name' | 'phone' | 'national-id' | 'file-name'
type Hit = { kind: Kind; path: string }

// 본문 줄만: 차트번호가 숫자인 줄(머리줄 · 소계 · 합계 빼고)
function bodyRows(table: string[][]): string[][] {
  const header = table.findIndex((row) => row[col('처방코드')] === '처방코드' && row[col('차트번호')] === '차트번호')
  if (header < 0) throw new Error('가짜 표에서 머리줄을 못 찾았어요')
  return table.slice(header + 1).filter((row) => /^\d+$/.test(row[col('차트번호')] ?? ''))
}

// 개인 값: 차트번호 · 이름(이름 모양) · 전화 칸 값(세 글자 이상만: 짧은 글자는 화면 문구와 겹친다)
function personalValues(rows: string[][]): Array<{ kind: Kind; value: string }> {
  const pick = (kind: Kind, names: string[]) => names.flatMap((n) => rows.map((row) => ({ kind, value: (row[col(n)] ?? '').trim() })))
  const all = [...pick('chart', ['차트번호']), ...pick('name', ['성명']), ...pick('phone', ['전화번호', '휴대폰'])]
  const seen = new Set<string>()
  return all.filter(({ kind, value }) => value.length >= 3 && !seen.has(`${kind}:${value}`) && seen.add(`${kind}:${value}`))
}

const NATIONAL_ID = /\d{6}-?[1-8]\d{6}/
const PHONE_SHAPE = /01[016789]-?\d{3,4}-?\d{4}/

function decodeSafe(url: string): string {
  try {
    return decodeURIComponent(url)
  } catch {
    return url
  }
}
function safePath(url: string): string {
  try {
    return new URL(url).pathname
  } catch {
    return '(주소 읽기 실패)'
  }
}

function scan(url: string, text: string, values: ReturnType<typeof personalValues>): Hit[] {
  const path = safePath(url)
  const all = `${decodeSafe(url)}\n${text}`
  const hits: Hit[] = []
  for (const { kind, value } of values) if (all.includes(value)) hits.push({ kind, path })
  if (NATIONAL_ID.test(all)) hits.push({ kind: 'national-id', path })
  if (PHONE_SHAPE.test(all)) hits.push({ kind: 'phone', path })
  if (all.includes(FILE_NAME)) hits.push({ kind: 'file-name', path })
  return hits
}

type Watch = { hits: Hit[]; unread: string[]; seen: string[] }

// context 단위라 Web Worker가 보낸 요청도 잡힌다. authorization · apikey · cookie 머리만 빼고 머리도 훑는다
function watchOutgoing(context: BrowserContext, values: ReturnType<typeof personalValues>): Watch {
  const watch: Watch = { hits: [], unread: [], seen: [] }
  context.on('request', (request) => {
    const url = request.url()
    const method = request.method()
    const path = safePath(url)
    const buffer = request.postDataBuffer()
    const body = buffer === null ? '' : buffer.toString('utf8')
    const headers = Object.entries(request.headers())
      .filter(([name]) => !SKIPPED_HEADERS.has(name.toLowerCase()))
      .map(([name, value]) => `${name}: ${value}`)
      .join('\n')
    watch.hits.push(...scan(url, `${body}\n${headers}`, values))
    watch.seen.push(`${method} ${path}`)
    if (BODY_METHODS.has(method) && body === '' && !path.startsWith('/auth/v1/')) watch.unread.push(path)
  })
  return watch
}

async function settle(page: Page, watch: Watch): Promise<void> {
  let last = -1
  while (last !== watch.seen.length) {
    last = watch.seen.length
    await page.waitForTimeout(QUIET_MS)
  }
}

// 진짜 오늘 기준 파일 날짜(기본 최근 30일에 늘 겹친다)
function isoDaysAgo(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const posted = (page: Page, path: string) => page.waitForResponse((r) => safePath(r.url()) === path && r.request().method() === 'POST')
const tabOf = (page: Page, name: string) => page.getByRole('tablist', { name: '통계 탭' }).getByRole('tab', { name: new RegExp(`^${name} \\d+$`) })

test.describe('통계 새 탭 틀 개인정보(실제 Supabase)', () => {
  test.describe.configure({ timeout: 180_000 })

  // 참고: 파일을 넣어 저장한 stats_days · stats_coverage 줄은 지우지 못한다(authenticated에 지우기 권한이 없다, 일부러 그렇다).
  // 시험 병원에 가짜 숫자가 남고 같은 날은 다음 실행이 덮어쓴다. 시험 계정은 실제 병원이 아니다
  test('AC-10024.1·AC-10025.1: 파일을 넣고 일곱 탭과 보고 탭을 모두 열어도 나가는 요청에 차트번호 · 이름 · 전화 · 주민번호 모양 · 파일 이름이 없다', async ({ page, context, accounts }) => {
    const table = buildFakeBitTable({ rows: 300, from: isoDaysAgo(40), to: isoDaysAgo(2) })
    const values = personalValues(bodyRows(table))
    expect(values.length, '개인 값을 하나도 못 모으면 이 시험은 아무것도 보지 못한다').toBeGreaterThan(0)
    expect(values.some((one) => one.kind === 'chart'), '차트번호를 모았다').toBe(true)
    expect(values.some((one) => one.kind === 'name'), '이름을 모았다').toBe(true)

    await accounts.signIn(context, 'approved')
    const watch = watchOutgoing(context, values)
    await page.goto('/stats')
    await expect(page.getByRole('tablist', { name: '통계 탭' })).toBeVisible(SLOW)

    // 파일을 넣어 저장한다. 저장 요청을 실제로 기다린다(화면 글은 읽기만 해도 뜨므로 증거가 아니다)
    const bytes = toCsvBytes(table, 'utf8-bom')
    const [days] = await Promise.all([
      posted(page, DAYS_PATH),
      page.locator('input[type="file"]').setInputFiles({ name: FILE_NAME, mimeType: 'text/csv', buffer: Buffer.from(bytes) }),
    ])
    expect(days.ok(), '날 숫자 저장').toBe(true)

    // 탭마다 연다(카드가 새 표 · 가운데값 · 매출 · 예약을 읽는다). 보고 탭은 보고 기간 매출을 따로 읽는다
    for (const tab of BOARD_TABS) {
      await tabOf(page, tab.name).click()
      await expect(tabOf(page, tab.name)).toHaveAttribute('aria-selected', 'true')
      await settle(page, watch)
    }
    await tabOf(page, '보고').click()
    await expect(page.locator('[data-board-preview]')).toBeVisible(SLOW)
    await settle(page, watch)
    // 보는 기간을 바꾸면 그 기간 가운데값 · 합계를 다시 읽는다
    await page.getByRole('combobox', { name: '보는 기간' }).selectOption('q90d')
    await settle(page, watch)

    expect(watch.seen.length, '요청을 하나도 못 보면 이 시험은 아무것도 보지 못한다').toBeGreaterThan(0)
    expect(watch.unread, '몸통을 읽지 못한 요청').toEqual([])
    expect(watch.hits, '개인 값이 든 요청(종류 · 경로만)').toEqual([])
  })
})
