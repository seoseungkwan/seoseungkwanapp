import { describe, expect, it } from 'vitest'
import type { SavedReport, SnapshotReady } from '@/types/snapshot'
import type { SavedSnapshotState } from '../useSavedSnapshot'
import { snapshotBox, snapshotItem, snapshotItemState, type StatsTabId } from './statsTabs'

// 보는 의원 상태 한 줄 '비트 자료' 칸 · 빈 자리 상자 고르기 (stats-snapshot REQ-4204 AC-4204.3·AC-4204.4, design.md §4, 시안 docs/mockups/stats-snapshot ?s=q30·stale·none·custom·old·fail).
// 순수 규칙만 본다. 글은 requirements.md 글자 그대로다. 저장 시각·자료 끝 날은 지어낸 값이다

const NAME = '비트 자료'
// 저장 시각은 한국 시간으로 쓴다: 2026-12-02T23:52Z = 12월 3일 08:52
const SAVED_AT = '2026-12-02T23:52:00Z'
const STALE_AT = '2026-11-29T00:10:00Z'

const READY = (stale = false): SnapshotReady => ({
  kind: 'ready',
  key: 'q30d',
  bit: { kind: 'ready' } as SnapshotReady['bit'],
  split: null,
  lines: null,
  checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  updatedAt: stale ? STALE_AT : SAVED_AT,
  asOf: stale ? '2026-11-28' : '2026-12-02',
  stale,
})
const REPORT: SavedReport = { numbers: { daily: [], monthly: [] }, updatedAt: SAVED_AT, asOf: '2026-12-02', stale: false }
const done = (key: SnapshotReady | { kind: 'none' | 'custom' | 'old' }, report: SavedReport | null = null): SavedSnapshotState => ({ kind: 'done', key, report })

const BOX = {
  none: { title: '아직 저장된 비트 숫자가 없어요', text: '그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요.' },
  custom: {
    title: '이 기간은 비트 숫자를 저장하지 않아요',
    text: '최근 7일·30일·90일·12개월 단추나 이번 달과 앞 11달 중 한 달을 고르면 그 병원 화면과 똑같이 보여요.',
  },
  old: { title: '이 달은 비트 숫자를 저장하지 않아요', text: '이번 달과 앞 11달만 저장해요.' },
  fail: { title: '저장된 비트 숫자를 읽지 못했어요', text: '인터넷 연결을 확인하고 다시 열어 주세요. 오류 번호 E-STATS-READ-FAILED' },
}
const OTHER_TABS: readonly StatsTabId[] = ['summary', 'patients', 'revenue', 'sunap', 'calendar', 'rx', 'ops', 'doctors']

describe("AC-4204.3: 상태 한 줄 '비트 자료' 칸 글(snapshotItem)", () => {
  it("AC-4204.3: ready면 초록 ✓ · '{저장 시각} 저장' · 뒷글 ' · {자료 끝 날}까지 숫자'다(시안 q30)", () => {
    expect(snapshotItem({ kind: 'ok', updatedAt: SAVED_AT, asOf: '2026-12-02' })).toEqual({
      tone: 'ok',
      name: NAME,
      main: '12월 3일 08:52 저장',
      rest: ' · 12월 2일까지 숫자',
    })
  })

  it("AC-4204.3: 오래됨이면 같은 말에 주황 반달(part)이고 뒷글 끝에 ' · 그 병원 비트 PC가 웹앱을 열면 새로 저장돼요'가 붙는다(시안 stale)", () => {
    expect(snapshotItem({ kind: 'stale', updatedAt: STALE_AT, asOf: '2026-11-28' })).toEqual({
      tone: 'part',
      name: NAME,
      main: '11월 29일 09:10 저장',
      rest: ' · 11월 28일까지 숫자 · 그 병원 비트 PC가 웹앱을 열면 새로 저장돼요',
    })
  })

  it('AC-4204.3: none · custom · old · 읽기 실패는 회색 점선(none)과 글자 그대로의 말·뒷글이다', () => {
    expect(snapshotItem({ kind: 'none' })).toEqual({ tone: 'none', name: NAME, main: '아직 저장된 숫자가 없어요', rest: ' · 그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요' })
    expect(snapshotItem({ kind: 'custom' })).toEqual({ tone: 'none', name: NAME, main: '직접 고른 기간은 저장하지 않아요', rest: ' · 빠른 단추나 달을 고르면 보여요' })
    expect(snapshotItem({ kind: 'old' })).toEqual({ tone: 'none', name: NAME, main: '이 달은 저장하지 않았어요', rest: ' · 이번 달과 앞 11달만 저장해요' })
    expect(snapshotItem({ kind: 'fail' })).toEqual({ tone: 'none', name: NAME, main: '저장된 숫자를 읽지 못했어요', rest: ' · 인터넷 연결을 확인하고 다시 열어 주세요' })
  })

  it('AC-4204.3: 저장본 상태 → 칸 상태. 꺼짐·읽는 중이면 칸이 없다(null)', () => {
    expect(snapshotItemState({ kind: 'off' })).toBeNull()
    expect(snapshotItemState({ kind: 'reading' })).toBeNull()
    expect(snapshotItemState({ kind: 'fail' })).toEqual({ kind: 'fail' })
    expect(snapshotItemState(done({ kind: 'none' }, REPORT))).toEqual({ kind: 'none' })
    expect(snapshotItemState(done({ kind: 'custom' }))).toEqual({ kind: 'custom' })
    expect(snapshotItemState(done({ kind: 'old' }))).toEqual({ kind: 'old' })
    expect(snapshotItemState(done(READY()))).toEqual({ kind: 'ok', updatedAt: SAVED_AT, asOf: '2026-12-02' })
    expect(snapshotItemState(done(READY(true)))).toEqual({ kind: 'stale', updatedAt: STALE_AT, asOf: '2026-11-28' })
  })
})

describe('AC-4204.4: 빈 자리 상자 고르기(snapshotBox)', () => {
  it('AC-4204.4: 꺼짐이면 어느 탭이든 null(지금 그대로)이다', () => {
    for (const tab of [...OTHER_TABS, 'report' as const]) expect(snapshotBox({ kind: 'off' }, tab)).toBeNull()
  })

  it("AC-4204.4: 읽는 중이면 어느 탭이든 'reading'(상자를 그리지 않음)이고, 읽기 실패면 실패 상자다", () => {
    for (const tab of [...OTHER_TABS, 'report' as const]) {
      expect(snapshotBox({ kind: 'reading' }, tab)).toBe('reading')
      expect(snapshotBox({ kind: 'fail' }, tab)).toEqual(BOX.fail)
    }
  })

  it('AC-4204.4: [보고] 아닌 탭은 열쇠 상태대로 — none · custom · old는 그 상자, ready는 null이다(report와 상관없음)', () => {
    for (const tab of OTHER_TABS) {
      expect(snapshotBox(done({ kind: 'none' }, REPORT), tab)).toEqual(BOX.none)
      expect(snapshotBox(done({ kind: 'custom' }, REPORT), tab)).toEqual(BOX.custom)
      expect(snapshotBox(done({ kind: 'old' }, REPORT), tab)).toEqual(BOX.old)
      expect(snapshotBox(done(READY()), tab)).toBeNull()
      expect(snapshotBox(done(READY(true)), tab)).toBeNull()
    }
  })

  it('AC-4204.4: [보고] 탭은 report 줄 기준 — 있으면 null(열쇠가 none·custom·old여도), 없으면 none 상자(열쇠가 ready여도)다', () => {
    expect(snapshotBox(done({ kind: 'none' }, REPORT), 'report')).toBeNull()
    expect(snapshotBox(done({ kind: 'custom' }, REPORT), 'report')).toBeNull()
    expect(snapshotBox(done({ kind: 'old' }, REPORT), 'report')).toBeNull()
    expect(snapshotBox(done(READY()), 'report')).toEqual(BOX.none)
    expect(snapshotBox(done({ kind: 'custom' }), 'report')).toEqual(BOX.none)
  })
})
