import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { makeFakeUisarang, UIS_FAKE_TODAY, type UisFakeMonth } from '../../../../../fixtures/make-fake-uisarang'
import { planMergeSave } from '@/lib/payload/uisMerge'
import type { UisPlan } from '@/types/uisarang'
import type { UisMergedSnapshot, UisMergeFileResult, UisMergeNotice } from '@/types/uisMerge'
import { isHapbon, readHapbon } from '../hapbon/read'
import { writeHapbon } from '../hapbon/write'
import { readUisFile } from '../readFile'
import { settleMergeBatch, type UisMergeFileIn } from './batch'
import { emptyUisStore } from './store'
import { toStatsRows } from './toStatsRows'

// 의사랑 합쳐 보기 끝까지 잇는 시험 — 파서 쪽(specs/uis-merge TASK-17). TASK-2 가짜 의사랑 한 달 바이트를 지금 파서(readUisFile 합치기 모드 · readHapbon)로 읽어
// 같은 번 정리 → 창 메모리 → StatsRowsData · 저장 계획까지 잇고, 파일 차례를 바꿔도 같은지 본다. 기능 전체 규칙(환자 자료 구역 · 새 SQL 없음 ·
// 가짜 바이트만 · ADR)도 여기서 글자로 확인한다

const TODAY = UIS_FAKE_TODAY
const ROOT = process.cwd()
const SLOW = { timeout: 180_000 }
const LINT = { timeout: 240_000 }

// ── 시험 자료 ───────────────────────────────────────────

let fake: UisFakeMonth | null = null
const month = (): UisFakeMonth => (fake ??= makeFakeUisarang())

type Read = UisMergeFileIn
const readOne = (bytes: Uint8Array): Read => (isHapbon(bytes) ? readHapbon(bytes, TODAY) : readUisFile(bytes, TODAY, 'merge'))

let originalsDone: Read[] | null = null
/** 가짜 한 달 원본 모두(환자별 수납은 날 칸 있는 한 달 파일 + 날 칸 없는 하루 파일들 — 같은 숫자, 기간만 다름) */
const originals = (): Read[] => (originalsDone ??= month().files.map((file) => readOne(file.bytes)))
const kindOf = (read: Read) => (read.status === 'read' ? read.read.kind : null)

/** 한 번에 넣기: 같은 번 정리 → 빈 창 메모리에 더하기 → StatsRowsData · 저장 계획 */
function mergeOnce(reads: readonly Read[]) {
  const settled = settleMergeBatch(reads)
  const store = emptyUisStore().add(settled.drop)
  const snapshot = store.snapshot()
  return { results: settled.results, store, snapshot, rows: toStatsRows(snapshot), plan: planMergeSave({ snapshot, changed: store.changed }) }
}

let baseDone: UisMergedSnapshot | null = null
/** 원본만 넣은 창 메모리(합본을 만드는 바탕) */
const baseSnapshot = () => (baseDone ??= mergeOnce(originals()).snapshot)

const CHANGED_DAY = () => month().answer.days[5].day
/** 날 합계 한 날만 인원수를 more만큼 바꾼 창 메모리로 만든 합본(만든 때 made) */
function hapbonWith(more: number, made: string): Read {
  const base = baseSnapshot()
  const day = CHANGED_DAY()
  const daysum = { ...base.days.daysum, [day]: base.days.daysum[day]!.map((row) => ({ ...row, patients: row.patients + more })) }
  const { bytes } = writeHapbon({ ...base, days: { ...base.days, daysum } }, { made, today: TODAY })
  return readOne(new Uint8Array(bytes))
}

// ── 차례 바꾸기 ─────────────────────────────────────────

/** 차례 order(새 자리 j에 옛 자리 order[j])로 넣은 결과를 옛 차례로 되돌린다 */
function unpermute(order: readonly number[], got: { results: UisMergeFileResult[]; notices: UisMergeNotice[]; plan: UisPlan }) {
  const old = (j: number) => order[j]!
  const files = (list: readonly number[]) => list.map(old).sort((a, b) => a - b)
  const results: UisMergeFileResult[] = []
  got.results.forEach((result, j) => (results[old(j)] = result))
  return {
    results,
    notices: got.notices.map((notice) => ({ ...notice, file: old(notice.file) })).sort((a, b) => a.file - b.file || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0)),
    plan: {
      stats: got.plan.stats.map((line) => ({ ...line, files: files(line.files) })),
      revenue: got.plan.revenue.map((line) => ({ ...line, files: files(line.files) })),
      periods: got.plan.periods.map((line) => ({ ...line, files: files(line.files) })),
      refused: files(got.plan.refused),
    },
  }
}

const ORDERS = (n: number): number[][] => {
  const ahead = Array.from({ length: n }, (_, i) => i)
  // 섞은 차례: 홀수 자리 먼저, 그다음 짝수 자리를 거꾸로
  return [ahead, [...ahead].reverse(), [...ahead.filter((i) => i % 2 === 1), ...ahead.filter((i) => i % 2 === 0).reverse()]]
}

/** 같은 묶음을 세 차례(넣은 · 뒤집은 · 섞은)로 넣고, 모두 같은지 본 뒤 넣은 차례 결과를 돌려준다 */
function sameInEveryOrder(reads: readonly Read[]) {
  const orders = ORDERS(reads.length)
  expect(new Set(orders[2]).size).toBe(reads.length)
  const runs = orders.map((order) => ({ order, got: mergeOnce(order.map((i) => reads[i]!)) }))
  const [first, ...rest] = runs
  const firstBack = unpermute(first!.order, { results: first!.got.results, notices: first!.got.store.notices, plan: first!.got.plan })
  for (const { order, got } of rest) {
    expect(got.snapshot, `차례 ${order.join(',')}`).toStrictEqual(first!.got.snapshot)
    expect(got.store.coverage()).toStrictEqual(first!.got.store.coverage())
    expect(got.rows).toStrictEqual(first!.got.rows)
    expect(unpermute(order, { results: got.results, notices: got.store.notices, plan: got.plan })).toStrictEqual(firstBack)
  }
  return { ...first!.got, ...firstBack }
}

// ── 기능 파일 ───────────────────────────────────────────

/** 이 기능이 새로 만들거나 고친 환자 자료 구역 파일(design.md §14) */
const ZONE_FILES = [
  ...['cells', 'rxlog', 'paid', 'codes', 'money', 'kind', 'labels', 'readFile', 'visitPatients', 'income'].map((name) => `src/lib/parsers/uisarang/${name}.ts`),
  ...['store', 'toStatsRows', 'batch'].map((name) => `src/lib/parsers/uisarang/merge/${name}.ts`),
  ...['format', 'book', 'write', 'read'].map((name) => `src/lib/parsers/uisarang/hapbon/${name}.ts`),
  'src/lib/payload/uisMerge.ts',
  'src/lib/analytics/uisCaps.ts',
  'src/workers/stats/uisMerge.ts',
  'src/workers/stats/jobs.ts',
  'src/workers/stats.worker.ts',
  'src/workers/statsClient.ts',
  'src/lib/parsers/uisarang/merge/integration.test.ts',
  'src/workers/stats/uisMerge.integration.test.ts',
]
const ZONE_PREFIXES = ['src/lib/parsers/uisarang/', 'src/lib/payload/', 'src/lib/analytics/', 'src/workers/']
/** 화면 쪽 새 파일(시험 빼고) */
const SCREEN_DIR = 'src/components/stats/uismerge'

// 줄바꿈이 CRLF여도 같은 글로 본다. 글자 파일(.ts · .tsx · .md)만 읽는다
function textOf(rel: string): string {
  expect(rel, rel).toMatch(/\.(ts|tsx|md)$/)
  return readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
}
function filesUnder(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()
}
const screenFiles = () => filesUnder(SCREEN_DIR).filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))

// ── 시험 ────────────────────────────────────────────────

describe('AC-11107.4 같은 번 파일 차례는 합친 결과를 바꾸지 않는다(가짜 한 달 바이트 → 파서 → 창 메모리)', () => {
  it('AC-11107.4 · AC-11106.2: 원본 모두(한 달 수납 + 하루 수납 파일들)를 어떤 차례로 넣어도 같은 창 메모리 · StatsRowsData · 파일 결과 · 저장 계획이고, 하루 파일도 모두 받는다', SLOW, () => {
    const reads = originals()
    const got = sameInEveryOrder(reads)
    expect(got.results.map((result) => result.status)).toEqual(reads.map(() => 'read'))
    expect(got.notices).toEqual([])
    expect(got.rows?.ok).toBe(true)
    // 하루 수납 파일을 함께 넣어도 한 달 파일만 넣은 것과 같은 숫자다(겹친 날 숫자가 같으면 날마다 합침)
    const monthOnly = mergeOnce(reads.filter((_, i) => month().files[i]!.dated !== false))
    expect(got.rows).toStrictEqual(monthOnly.rows)
    expect(got.store.coverage()).toStrictEqual(monthOnly.store.coverage())
  })

  it('AC-11107.4 · AC-11107.3: 원본과 숫자가 다른 합본 둘을 함께 넣으면 어떤 차례든 원본이 이기고 두 합본 줄에 그 날 바꿈 알림이 난다', SLOW, () => {
    const old = hapbonWith(1, '2026-12-01 09:00')
    const late = hapbonWith(2, '2026-12-02 09:00')
    const reads = [...originals(), old, late]
    const got = sameInEveryOrder(reads)
    const [oldAt, lateAt] = [reads.length - 2, reads.length - 1]
    expect(got.results[oldAt]).toMatchObject({ status: 'hapbon' })
    expect(got.results[lateAt]).toMatchObject({ status: 'hapbon' })
    expect(got.notices).toContainEqual({ file: oldAt, kind: 'daysum', days: [CHANGED_DAY()] })
    expect(got.notices).toContainEqual({ file: lateAt, kind: 'daysum', days: [CHANGED_DAY()] })
    expect(got.notices.filter((notice) => notice.file < oldAt)).toEqual([])
    expect(got.snapshot.days.daysum[CHANGED_DAY()]).toStrictEqual(baseSnapshot().days.daysum[CHANGED_DAY()])
    expect(got.rows).toStrictEqual(toStatsRows(baseSnapshot()))
  })

  it('AC-11107.4 · AC-11107.3: 날 합계 원본이 없으면 어떤 차례든 만든 때가 늦은 합본이 이기고 먼저 만든 합본 줄에만 알림이 난다', SLOW, () => {
    const old = hapbonWith(1, '2026-12-01 09:00')
    const late = hapbonWith(2, '2026-12-02 09:00')
    const reads = [...originals().filter((read) => kindOf(read) !== 'daysum'), late, old]
    const got = sameInEveryOrder(reads)
    const [lateAt, oldAt] = [reads.length - 2, reads.length - 1]
    expect(got.notices.filter((notice) => notice.kind === 'daysum')).toEqual([{ file: oldAt, kind: 'daysum', days: [CHANGED_DAY()] }])
    expect(got.notices.some((notice) => notice.file === lateAt && notice.kind === 'daysum')).toBe(false)
    const day = CHANGED_DAY()
    expect(got.snapshot.days.daysum[day]).toStrictEqual(baseSnapshot().days.daysum[day]!.map((row) => ({ ...row, patients: row.patients + 2 })))
    expect(got.store.coverage().kinds.daysum).toStrictEqual(mergeOnce(originals()).store.coverage().kinds.daysum)
  })

  it('AC-11107.4 · AC-11107.3: 만든 때가 같은 합본 둘이 같은 날 다르면 어떤 차례든 둘 다 E-UIS-TWICE로 받지 않는다', SLOW, () => {
    const made = '2026-12-03 10:00'
    const reads = [hapbonWith(1, made), ...originals().filter((read) => kindOf(read) === 'rxlog'), hapbonWith(2, made)]
    const got = sameInEveryOrder(reads)
    expect([got.results[0], got.results[reads.length - 1]]).toEqual([
      expect.objectContaining({ status: 'refused', code: 'E-UIS-TWICE' }),
      expect.objectContaining({ status: 'refused', code: 'E-UIS-TWICE' }),
    ])
    expect(got.store.coverage().kinds.daysum).toEqual([])
  })
})

describe('AC-11112.6 새 표 · 새 칸 · 새 함수 · 새 SQL 없음(지금 저장 길 그대로)', () => {
  it('AC-11112.6: 저장 계획은 지금 UisPlan 모양(stats · revenue · periods · refused)이고 기간 종류는 지금 uis_periods 둘(rx · age)뿐이다', SLOW, () => {
    const { plan } = mergeOnce(originals())
    expect(Object.keys(plan).sort()).toEqual(['periods', 'refused', 'revenue', 'stats'])
    expect([...new Set(plan.periods.map((line) => line.kind))].sort()).toEqual(['age', 'rx'])
    expect(plan.stats.length).toBeGreaterThan(0)
    expect(plan.revenue.length).toBe(month().answer.days.length)
  })

  it('AC-11112.6: 이 기능 파일은 Supabase 표 · 함수를 직접 부르지 않고, 화면은 지금 saveUisPlan 하나로만 저장한다', () => {
    const files = [...ZONE_FILES.filter((file) => !file.endsWith('.test.ts')), ...screenFiles(), 'src/types/uisMerge.ts']
    expect(screenFiles()).toContain(`${SCREEN_DIR}/useUisMerge.ts`)
    for (const file of files) {
      const text = textOf(file)
      expect(/supabase/i.test(text), file).toBe(false)
      expect(/\.rpc\s*\(/.test(text), file).toBe(false)
      expect(/\.from\s*\(\s*['"`]/.test(text), file).toBe(false)
    }
    const storage = screenFiles().flatMap((file) => [...textOf(file).matchAll(/^import .* from '(@\/lib\/storage\/[^']+)'/gm)].map((m) => `${file}: ${m[0]}`))
    expect(storage).toEqual([`${SCREEN_DIR}/useUisMerge.ts: import { saveUisPlan } from '@/lib/storage/uisarang'`])
  })
})

describe('AC-11115.2 새 파일은 환자 자료 구역 안이고 울타리를 지난다', () => {
  it('AC-11115.2: 파서 · 합치기 · 합본 · 저장 계획 · caps · Worker 파일은 모두 구역 폴더 안이다', () => {
    for (const file of ZONE_FILES) expect(ZONE_PREFIXES.some((prefix) => file.startsWith(prefix)), file).toBe(true)
    const merge = filesUnder('src/lib/parsers/uisarang').filter((file) => /\/(merge|hapbon)\/[^/]+\.ts$/.test(file) && !file.endsWith('.test.ts'))
    for (const file of merge) expect(ZONE_FILES, file).toContain(file)
  })

  it('AC-11115.2: 그 파일들에 환자 자료 구역 규칙(네트워크 · console · 저장소 · React/Next/supabase/auth import 막기)이 걸리고 lint 오류가 없다', LINT, async () => {
    const { ESLint } = await import('eslint')
    const eslint = new ESLint({ cwd: ROOT })
    for (const file of ZONE_FILES) {
      const config = (await eslint.calculateConfigForFile(file)) as { rules?: Record<string, unknown> }
      expect(JSON.stringify(config.rules?.['no-restricted-globals'] ?? null), file).toContain('"fetch"')
      expect(JSON.stringify(config.rules?.['no-restricted-globals'] ?? null), file).toContain('"localStorage"')
      expect(JSON.stringify(config.rules?.['no-restricted-imports'] ?? null), file).toContain('@supabase/*')
    }
    const results = await eslint.lintFiles(ZONE_FILES)
    expect(results).toHaveLength(ZONE_FILES.length)
    const errors = results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${relative(ROOT, r.filePath)}:${m.line} ${m.ruleId}`))
    expect(errors).toEqual([])
  })
})

describe('AC-11117.3 의사랑 새 파서 시험은 생성기 · testBooks 바이트만 쓴다', () => {
  const TESTS = () => [
    ...filesUnder('src/lib/parsers/uisarang').filter((file) => file.endsWith('.test.ts')),
    ...filesUnder('src/workers/stats').filter((file) => /\/uisMerge[^/]*\.test\.ts$/.test(file)),
    'fixtures/make-fake-uisarang.test.ts',
  ]

  it('AC-11117.3: 파서 · Worker 폴더에 엑셀 · CSV · HTML 파일이 없다(저장소에 실제 엑셀을 두지 않음)', () => {
    for (const dir of ['src/lib/parsers/uisarang', 'src/workers/stats']) {
      expect(filesUnder(dir).filter((file) => !/\.tsx?$/.test(file)), dir).toEqual([])
    }
  })

  it('AC-11117.3: 그 시험들은 엑셀 바이트를 손으로 쓰지 않고(XLSX.write 없음) 디스크의 엑셀 · CSV · HTML을 읽지 않으며, 바이트는 testBooks · 생성기(또는 앱의 합본 쓰기)에서 온다', () => {
    const tests = TESTS()
    expect(tests.length).toBeGreaterThan(15)
    for (const file of tests) {
      const text = textOf(file)
      expect(/XLSX\.write\s*\(/.test(text), file).toBe(false)
      for (const line of text.split('\n').filter((one) => /\breadFile(Sync)?\s*\(/.test(one))) {
        expect(/\.(xlsx?|csv|html?)\b|fixtures/i.test(line), `${file}: ${line}`).toBe(false)
      }
      if (/\bbook(Bytes|Sheets)\s*\(/.test(text)) expect(/from '[^']*(testBooks|make-fake-uisarang)'/.test(text), file).toBe(true)
    }
  })
})

describe('ADR-074(AC-11115.1 · AC-11115.2 · AC-11112.6) 의사랑 합치기 결정을 docs/ADR.md에 적는다', () => {
  const ADR = () => textOf('docs/ADR.md')
  function section(no: string): string {
    const doc = ADR()
    const head = new RegExp(`^### ADR-${no}: `, 'm').exec(doc)
    if (head === null) return ''
    const rest = doc.slice(head.index + 1)
    const next = rest.search(/^### ADR-/m)
    return next === -1 ? doc.slice(head.index) : doc.slice(head.index, head.index + 1 + next)
  }

  it('AC-11115.2: ADR-074는 하나뿐이고 맥락 · 결정 · 이유 · 대안 · 트레이드오프 · 다음 단계 머리가 차례대로 있다', () => {
    expect([...ADR().matchAll(/^### ADR-074: /gm)]).toHaveLength(1)
    const body = section('074')
    const at = ['**맥락**:', '**결정**:', '**이유**:', '**대안**:', '**트레이드오프**:', '**다음 단계**:'].map((label) => body.indexOf(label))
    expect(at.every((i) => i > 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('AC-11115.1 · AC-11115.2 · AC-11112.6: 결정 — 의사랑 엑셀을 통계 Worker에서 (차트번호, 내원일)로 합침 · 합본은 우리 모양(첫 장 환자별 소모 통계) · 개인정보 칸 없음 · DB 읽기 · 자동 없음 · 새 SQL 없음 · 다음 단계', () => {
    const body = section('074')
    for (const words of [
      'specs/uis-merge',
      '통계 Worker',
      '(차트번호, 내원일)',
      'StatsRowsData',
      '의사랑 합본',
      '환자별 소모 통계',
      '주민번호',
      '우편번호',
      'toRegion',
      '의사랑 DB',
      'docs/research/uis-auto.md',
      '새 SQL',
      'saveUisPlan',
      '2단계',
      '3단계',
      '4단계',
    ]) {
      expect(body, words).toContain(words)
    }
  })
})
