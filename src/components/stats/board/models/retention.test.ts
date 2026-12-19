import { describe, expect, it } from 'vitest'
import { revisitRates, statsRange } from '@/components/stats/view'
import { docKey, type RetentionTotals } from '@/lib/analytics/board/retention'
import type { DropoffLine } from '@/types/stats'
import type { BoardCtx, CardModel, Viz } from '@/types/statsBoard'
import type { BoardData } from '../collect'
import type { RetentionSlice } from '../collect/retention'
import { lineText, summaryLines } from '../export/summaryLines'
import { itemsOf } from '../registry'
import { DS, INJ, OCT_PERIOD, PT, Q12, Q30, retentionBoard, retentionDays, TODAY, WIDE_DROPOFF } from '../fixtures/retention'
import { MODELS } from './retention'

// 재방문·끊김 탭 카드 모델 14개(stats-board REQ-10013 · REQ-10004 · 쉬운 말 REQ-10034 · 쉬운 그림 REQ-10035): (BoardData, 거르기) → CardModel, 순수.
// 시험 자료는 fixtures/retention.ts(지어낸 환자 열두 명 · 지어낸 날 숫자 · 원장 A · 원장 B · 묶음 셋)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const BY_GROUP: BoardCtx = { ...ALL, rx: { kind: 'group', key: DS } }
const BY_DOC: BoardCtx = { ...ALL, doc: 'D1' }
const BY_CODE: BoardCtx = { ...ALL, rx: { kind: 'code', code: 'ds060' } }
const BOTH: BoardCtx = { ...ALL, doc: 'D2', rx: { kind: 'group', key: DS } }
const YOY: BoardCtx = { ...ALL, cmp: 'yoy' }

const IDS = ['c28', 'c29', 'c41', 'c30', 'c31', 'c32', 'c33', 'c34', 'c35', 'c38', 'c36', 'c37', 'c39', 'c40']

function model(id: string, ctx: BoardCtx = ALL, data = retentionBoard(OCT_PERIOD)): CardModel {
  const fn = MODELS[id]
  if (fn === undefined) throw new Error(`모델 없음 ${id}`)
  return fn(data, ctx)
}

function ok(m: CardModel): Extract<CardModel, { kind: 'ok' }> {
  if (m.kind !== 'ok') throw new Error(`ok가 아님: ${JSON.stringify(m)}`)
  return m
}

/** NaN · Infinity · undefined를 어디서든 찾는다(JSON.stringify는 NaN을 null로 바꿔 숨기므로 직접 훑는다) */
function bad(value: unknown, path = '$'): string[] {
  if (value === undefined) return [path]
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [path]
  if (typeof value === 'string') return /NaN|undefined|Infinity/.test(value) ? [path] : []
  if (Array.isArray(value)) return value.flatMap((item, i) => bad(item, `${path}[${i}]`))
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([k, v]) => bad(v, `${path}.${k}`))
  return []
}

const rateOf = (part: number, whole: number) => Math.floor((part * 1000) / whole) / 10

describe('AC-10013.1 탭 모델 파일: 재방문·이탈 항목 14개 모두', () => {
  it('AC-10013.1: MODELS 열쇠는 이 탭 항목 14개와 같다', () => {
    expect(Object.keys(MODELS).sort()).toEqual(itemsOf('retention').map((item) => item.id).sort())
    expect(Object.keys(MODELS).sort()).toEqual([...IDS].sort())
  })
})

// 표 칸 · 그림 글 · 한 줄 글에서 소수 없는 비율 글('50%')을 찾는다. 비교 한 줄(compare)은 보지 않는다
const WHOLE_PCT = /(^|[^\d.,])[\d,]+%/
function wholePcts(value: unknown, path = ''): string[] {
  if (typeof value === 'string') return WHOLE_PCT.test(value) ? [`${path}=${value}`] : []
  if (Array.isArray(value)) return value.flatMap((item, i) => wholePcts(item, `${path}[${i}]`))
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => wholePcts(item, `${path}.${key}`))
  return []
}

describe('AC-10013.1 비율 글은 늘 소수 첫째 자리까지다', () => {
  it('AC-10013.1: 14개 × 기간 셋 × 거르기에서 표 칸 · 그림 글 · 한 줄 글에 "50%" 같은 소수 없는 비율이 없다("50.0%")', () => {
    const found = IDS.flatMap((id) =>
      [Q30, OCT_PERIOD, Q12].flatMap((period) =>
        [ALL, BY_GROUP, BY_DOC].flatMap((ctx) => {
          const m = model(id, ctx, retentionBoard(period))
          return m.kind === 'ok' ? wholePcts({ phrase: m.phrase, table: m.table, viz: m.viz, alt: m.alt }, `${id} ${period.key}`) : []
        }),
      ),
    )
    expect(found).toEqual([])
  })
})

describe('AC-10004.7 어느 칸에도 NaN · undefined · Infinity가 없다(카드 14 × 기간 셋 × 거르기 셋)', () => {
  const periods = [Q30, OCT_PERIOD, Q12]
  const ctxs = [ALL, BY_GROUP, BY_DOC, BY_CODE, BOTH, YOY]
  it.each(IDS)('AC-10004.7: %s', (id) => {
    for (const period of periods) {
      for (const ctx of ctxs) {
        const m = model(id, ctx, retentionBoard(period))
        expect(bad(m), `${id} ${period.key} ${JSON.stringify(ctx)}`).toEqual([])
        expect(m.kind).not.toBe('dim')
      }
      // 자료가 하나도 없어도
      const empty = model(id, ALL, retentionBoard(period, { empty: true }))
      expect(bad(empty)).toEqual([])
    }
  })
})

describe('AC-10013.1 28·29 신환 재방문: 지금 셈(revisitRates)과 같은 숫자', () => {
  it('AC-10013.1: 28 큰 숫자는 30일 재방문율(소수 첫째 자리 버림), 7·14·30일 막대는 같은 무리, 비교 줄은 그 무리 크기', () => {
    const rates = revisitRates({ days: retentionDays(), covered: [], range: statsRange(TODAY, '30d') })
    if (rates.d30.kind !== 'rate' || rates.firstRevisit === null) throw new Error('시험 자료')
    const m = ok(model('c28', ALL, retentionBoard(Q30)))
    expect(m.num).toEqual({ value: rateOf(rates.d30.within, rates.d30.cohort), unit: '%', digits: 1 })
    expect(m.compare).toBe(`7·14·30일 모두 같은 신환 ${rates.d30.cohort}명(첫 내원 뒤 30일 지남)으로 셌어요`)
    // 요일 칸이 있는 합계면 그림은 카드 안 탭이고 첫 탭이 이 막대다(fresh-weekday AC-16602.1)
    const shown = m.viz?.kind === 'tabs' ? m.viz.tabs[0]!.viz : m.viz
    const viz = shown as Extract<Viz, { kind: 'bars' }>
    expect(viz.kind).toBe('bars')
    expect(viz.labels).toEqual(['7일 안', '14일 안', '30일 안'])
    expect(viz.values[0]!).toBeLessThanOrEqual(viz.values[1]!)
    expect(viz.values[1]!).toBeLessThanOrEqual(viz.values[2]!)
    expect(viz.values[2]).toBe(m.num?.value)
    expect(m.delta).toMatchObject({ unit: '%', rate: true, better: 'up', pct: null })
    expect(m.table.rows.map((row) => row[0])).toEqual(['7일', '14일', '30일'])
  })

  it('AC-10013.1: 28 처방 · 원장님 거르기는 board 합계(첫날 받은 처방 · 첫날 접수 원장님)로 센다', () => {
    const byGroup = ok(model('c28', BY_GROUP))
    // 10월 도수 신환 2명 중 30일 안 1명
    expect(byGroup.num?.value).toBe(50)
    const byDoc = ok(model('c28', BY_DOC))
    expect(byDoc.num?.value).toBe(66.6)
    expect(ok(model('c28', YOY)).compare).toBe('작년 같은 달과는 견줄 수 없어요')
  })

  it('AC-10013.1: 29 첫 재방문까지 날수는 지금 칸 다섯(7일 안 · 8~14일 · 15~30일 · 30일 넘어 · 아직 안 옴)의 사람 수', () => {
    const rates = revisitRates({ days: retentionDays(), covered: [], range: statsRange(TODAY, '30d') })
    const m = ok(model('c29', ALL, retentionBoard(Q30)))
    const viz = m.viz as Extract<Viz, { kind: 'bars' }>
    expect(viz.labels).toEqual(rates.firstRevisit?.items.map((item) => item.label))
    expect(viz.values).toEqual(rates.firstRevisit?.items.map((item) => item.count))
    expect(viz.unit).toBe('명')
  })
})

describe('AC-10013.2 41 회차 사이 간격 · 30 같은 처방 재방문: 묶음 줄 + 코드 펼침, 고른 처방 줄', () => {
  it('AC-10013.2: 41 표는 묶음마다 1→2 · 2→3 · 3→4 · 4→5회 간격과 가운데값, 묶음을 고르면 그 가운데값이 큰 숫자다', () => {
    const m = ok(model('c41'))
    expect(m.table.head).toEqual(['처방 묶음', '1→2회', '2→3회', '3→4회', '4→5회', '보통 걸린 날(가운데)', '새로 시작한 환자'])
    expect(m.table.rows[0]).toEqual(['도수치료', '3일', '7일', '14일', '11일', '9일', '4명'])
    expect(m.table.rowKeys?.[0]).toBe(`group:${DS}`)
    expect(m.table.children?.[`group:${DS}`]).toEqual([['DS060', '3일', '7일', '14일', '11일', '9일', '4명']])
    // 그림은 묶음마다 가로 막대(AC-10035.2 · design.md §20), 표로 보기는 지금 표 그대로
    expect(m.viz?.kind).toBe('hbars')
    expect(ok(model('c41', BY_GROUP)).num).toEqual({ value: 9, unit: '일', digits: 1 })
    expect(ok(model('c41', BOTH)).num).toEqual({ value: 9, unit: '일', digits: 1 })
    expect(ok(model('c41', BY_DOC)).table.rows[0]).toEqual(['도수치료', '26일', null, null, null, '26일', '2명'])
  })

  it('AC-10013.1: 30 표는 묶음마다 신환 · 7 · 14 · 30일 몫, 묶음을 고르면 그 30일 몫이 큰 숫자다', () => {
    const m = ok(model('c30'))
    expect(m.table.head).toEqual(['처방 묶음', '첫날 받은 신환', '7일 안', '14일 안', '30일 안'])
    expect(m.table.rows[0]).toEqual(['도수치료', '2명', '50.0%', '50.0%', '50.0%'])
    expect(ok(model('c30', BY_GROUP)).num).toEqual({ value: 50, unit: '%', digits: 1 })
    expect(ok(model('c30', BY_CODE)).num).toEqual({ value: 50, unit: '%', digits: 1 })
  })
})

describe('AC-10013.1 31 몇 번까지 받나: 저장본 wide 줄(지금 dropoff) 그대로', () => {
  it('AC-10013.1: 전체는 묶음마다 카드 안 탭, 남은 몫 = n회 이상 ÷ 대상(소수 첫째 버림)', () => {
    const m = ok(model('c31'))
    expect(m.viz?.kind).toBe('tabs')
    const tabs = (m.viz as Extract<Viz, { kind: 'tabs' }>).tabs
    expect(tabs.map((tab) => tab.name)).toEqual(['도수치료', '주사'])
    const line = WIDE_DROPOFF[0]!
    const first = tabs[0]!.viz as Extract<Viz, { kind: 'hbars' }>
    // 첫 줄(1번 이상 = 늘 100%)은 막대에서 뺀다(AC-10035.2 · design.md §20)
    expect(first.rows.map((row) => row.label)).toEqual(['2번 이상', '3번 이상', '4번 이상', '5번 이상', '6번 이상', '10번 이상'])
    expect(first.rows[0]?.value).toBe(rateOf(line.atLeast[1], line.n))
    // 묶음이 여럿일 때 머리 글 · 칸마다 글은 AC-10030.3(아래)
    expect(tabs[0]!.note).toBe(
      `도수치료 신환 ${line.n}명 · ${line.drop + 1}번째 치료에 안 온 신환이 가장 많아요 (신환의 ${rateOf(line.atLeast[line.drop - 1]! - line.atLeast[line.drop]!, line.n).toFixed(1)}%)`,
    )
  })

  it('AC-10013.1: 묶음을 고르면 그 묶음 줄 하나, 원장님 · 코드는 board 합계 줄', () => {
    expect(ok(model('c31', BY_GROUP)).viz?.kind).toBe('hbars')
    // 원장 A 신환(첫날 접수): 도수 1명 · 물리 2명(도수 D는 아직 다니는 중이라 빠짐)
    const byDoc = ok(model('c31', BY_DOC)).viz as Extract<Viz, { kind: 'tabs' }>
    expect(byDoc.tabs.map((tab) => tab.name)).toEqual(['도수치료', '물리치료'])
    expect(ok(model('c31', BY_CODE)).viz?.kind).toBe('hbars')
    expect(ok(model('c31', BY_CODE)).compare).toBe('DS060 신환 1명')
  })

  it('AC-12610.2: 하루 · 한 주 · 한 달로 볼 때는 거르기가 없어도 이 기간 합계 줄이고, 여러 날이면 저장본 줄이다', () => {
    const lines = retentionBoard(OCT_PERIOD).slices.retention.totals!.dropoff.all
    const month = retentionBoard({ ...OCT_PERIOD, span: 'month' })
    const people = (m: CardModel) => ok(m).table.rows.map((row) => row.slice(0, 2))
    expect(people(model('c31', ALL, month))).toEqual(people(MODELS.c31!(withDropoff(lines), ALL)))
    expect(people(model('c31', ALL, month))).not.toEqual(people(model('c31')))
  })
})

// 31에 묶음 몇 개의 몇 번까지 받나 줄을 넣은 자료(묶음 이름도 바꿀 수 있게)
function withDropoff(lines: DropoffLine[], names: Readonly<Record<string, string>> = {}): BoardData {
  const base = retentionBoard(OCT_PERIOD)
  return {
    ...base,
    clinic: { ...base.clinic, groups: base.clinic.groups.map((g) => ({ ...g, name: names[g.key] ?? g.name })) },
    slices: { ...base.slices, retention: { ...base.slices.retention, dropoff: lines } },
  }
}
// 도수 2회째 30.0% · 주사 3회째 50.0%(가장 큼) · 물리 4회째 25.0%
const THREE: DropoffLine[] = [
  { group: DS, n: 10, atLeast: [10, 7, 5, 3, 2, 2], ten: 1, once: 3, average: 3.2, drop: 1 },
  { group: INJ, n: 8, atLeast: [8, 6, 2, 1, 1, 0], ten: 0, once: 2, average: 2.4, drop: 2 },
  { group: PT, n: 4, atLeast: [4, 3, 3, 2, 1, 1], ten: 0, once: 1, average: 3.5, drop: 3 },
]

describe('AC-10030.3 31 몇 번까지 받나: 묶음이 여럿이면 칸마다 글 · 머리 글은 가장 많이 빠지는 묶음(AC-10034.2 §19-B 글)', () => {
  it('AC-10034.2: 칸마다 note = "{묶음} 신환 {n}명 · {k}번째 치료에 안 온 신환이 가장 많아요 (신환의 {몫})"', () => {
    const m = ok(MODELS.c31!(withDropoff(THREE), ALL))
    const tabs = (m.viz as Extract<Viz, { kind: 'tabs' }>).tabs
    expect(tabs.map((tab) => [tab.name, tab.note])).toEqual([
      ['도수치료', '도수치료 신환 10명 · 2번째 치료에 안 온 신환이 가장 많아요 (신환의 30.0%)'],
      ['주사', '주사 신환 8명 · 3번째 치료에 안 온 신환이 가장 많아요 (신환의 50.0%)'],
      ['물리치료', '물리치료 신환 4명 · 4번째 치료에 안 온 신환이 가장 많아요 (신환의 25.0%)'],
    ])
  })

  it('AC-10034.2: 머리 글은 고른 칸과 상관없이 한 회차에 빠진 몫이 가장 큰 묶음이고, 꼬리 글(compare)은 없다', () => {
    const m = ok(MODELS.c31!(withDropoff(THREE), ALL))
    expect(m.phrase).toBe('주사에서 3번째 치료에 안 온 신환이 가장 많아요 (주사 신환의 50.0%)')
    expect(m.compare).toBeNull()
    // 원장님을 골라도 묶음이 여럿이면 같은 꼴
    const byDoc = ok(model('c31', BY_DOC))
    expect(byDoc.viz?.kind).toBe('tabs')
    expect(byDoc.phrase).toMatch(/^(.+)에서 \d+번째 치료에 안 온 신환이 가장 많아요 \(\1 신환의 \d+\.\d%\)$/)
    expect(byDoc.compare).toBeNull()
  })

  it('AC-10034.2: 묶음이 하나면 머리 글 · 꼬리 글, 칸 없음', () => {
    const one = ok(MODELS.c31!(withDropoff([THREE[1]!]), ALL))
    expect(one.viz?.kind).toBe('hbars')
    expect(one.phrase).toBe('3번째 치료에 안 온 신환이 가장 많아요 (신환의 50.0%)')
    expect(one.compare).toBe('주사 신환 8명')
    const picked = ok(model('c31', BY_GROUP))
    const line = WIDE_DROPOFF[0]!
    expect(picked.viz?.kind).toBe('hbars')
    expect(picked.phrase).toBe(`${line.drop + 1}번째 치료에 안 온 신환이 가장 많아요 (신환의 ${rateOf(line.atLeast[line.drop - 1]! - line.atLeast[line.drop]!, line.n).toFixed(1)}%)`)
    expect(picked.compare).toBe(`도수치료 신환 ${line.n}명`)
  })

  it('AC-10034.7: 31 머리 글에 "{k}번째 치료에"가 있어 받는 HTML 핵심 요약 4줄이 /(\\d+)번째 치료에/로 읽는다(k = 가장 많이 빠진 회차)', () => {
    const DROP = /(\d+)번째 치료에/
    // 묶음 여럿 · 하나 · 고른 묶음 모두
    expect(DROP.exec(ok(MODELS.c31!(withDropoff(THREE), ALL)).phrase ?? '')?.[1]).toBe('3')
    expect(DROP.exec(ok(MODELS.c31!(withDropoff([THREE[0]!]), ALL)).phrase ?? '')?.[1]).toBe('2')
    expect(DROP.exec(ok(model('c31', BY_GROUP)).phrase ?? '')?.[1]).toBe(String(WIDE_DROPOFF[0]!.drop + 1))
    // 핵심 요약 4줄이 그 k를 그대로 쓴다
    expect(lineText(summaryLines(withDropoff(THREE), ALL)[3]!)).toMatch(/ · 3번째 치료에 안 온 신환이 가장 많아요$/)
  })
})

describe('AC-10013.1 32·33 1회 신환 · 신환 따라가기(지금 injCohort 칸)', () => {
  it('AC-10013.1: 32는 최근 12달 막대(지난달까지), 큰 숫자는 다 센 마지막 달의 1회 신환 몫, 줄면 좋은 카드', () => {
    const m = ok(model('c32', ALL, retentionBoard(Q12)))
    const viz = m.viz as Extract<Viz, { kind: 'bars' }>
    expect(viz.labels).toHaveLength(12)
    expect(viz.labels[11]).toBe('11월')
    expect(viz.partialLast).toBe(true)
    // 10월 신환 5명 중 다음 달 말까지 다시 온 4명 → 1회 1명 = 20%
    expect(m.num).toEqual({ value: 20, unit: '%', digits: 1 })
    expect(m.tags).toContain('집계 중')
    if (m.delta !== null) expect(m.delta.better).toBe('down')
  })

  it('AC-10034.2: 33은 지난달 신환 칸 넷(이번 달 말까지 다시 온 비율 · 한 사람 평균 내원 · 다시 와서 새 치료 받은 비율 · 내원 사이 평균 날수)', () => {
    const m = ok(model('c33', ALL, retentionBoard(Q30)))
    expect(m.viz?.kind).toBe('stat4')
    const cells = (m.viz as Extract<Viz, { kind: 'stat4' }>).cells
    const NAMES = ['이번 달 말까지 다시 온 비율', '한 사람 평균 내원', '다시 와서 새 치료 받은 비율', '내원 사이 평균 날수']
    expect(cells.map((cell) => cell.label)).toEqual(NAMES)
    expect(m.table.head).toEqual(['항목', '값'])
    expect(m.table.rows.map((row) => row[0])).toEqual(NAMES)
    expect(m.phrase).toMatch(/^지난달 신환 \d+명$/)
  })
})

describe('AC-10013.1 34 신환 행방(지금 injWeekText 신환 행방 줄)', () => {
  it('AC-10051.1: 그림은 원장님 줄 표(머리 원장님 · 같은 원장님 · 다른 원장님 · 30일 안에 안 옴, 첫 칸 "{이름} · 신환 {n}명", 맨 아래 전체, split), 표 모델은 전체 + 원장님 신환 줄 그대로', () => {
    const m = ok(model('c34'))
    expect(m.viz).toEqual({
      kind: 'table',
      table: {
        head: ['원장님', '같은 원장님', '다른 원장님', '30일 안에 안 옴'],
        rows: [
          ['원장 A · 신환 3명', '33.3%', '33.3%', '33.3%'],
          ['원장 B · 신환 2명', '50.0%', '0.0%', '50.0%'],
          ['전체 · 신환 5명', '40.0%', '20.0%', '40.0%'],
        ],
        lefts: [0],
        split: true,
      },
      sortable: false,
      expandable: false,
      clickRows: false,
    })
    // 전체 5명: 같은 2 · 다른 1 · 안 옴 2
    expect(m.table.head).toEqual(['누구 신환', '신환 수', '같은 원장님', '다른 원장님', '30일 안에 안 옴'])
    expect(m.table.rows).toEqual([
      ['전체', '5명', '40.0%', '20.0%', '40.0%'],
      ['원장 A 신환', '3명', '33.3%', '33.3%', '33.3%'],
      ['원장 B 신환', '2명', '50.0%', '0.0%', '50.0%'],
    ])
    expect(m.phrase).toBe('신환의 40.0%가 30일 안에 같은 원장님께 다시 왔어요')
    expect(m.compare).toBe('첫 내원 뒤 30일이 지난 신환 5명')
  })

  it('AC-10051.1: 체크로 뺀 원장님 줄은 표에 없고, 맨 아래 전체 줄은 뺀 원장님까지 다 센 값이다', () => {
    const m = ok(model('c34', { ...ALL, skip: ['원장 A'] }))
    expect(m.viz).toEqual({
      kind: 'table',
      table: {
        head: ['원장님', '같은 원장님', '다른 원장님', '30일 안에 안 옴'],
        rows: [
          ['원장 B · 신환 2명', '50.0%', '0.0%', '50.0%'],
          ['전체 · 신환 5명', '40.0%', '20.0%', '40.0%'],
        ],
        lefts: [0],
        split: true,
      },
      sortable: false,
      expandable: false,
      clickRows: false,
    })
    // 머리 글 · 꼬리 글은 그대로
    expect(m.phrase).toBe(ok(model('c34')).phrase)
    expect(m.compare).toBe(ok(model('c34')).compare)
  })

  it('AC-10051.1: 표 줄은 표 모델(누구 신환 표)의 원장님 줄 차례 + 맨 아래 전체이고 숫자가 같다(기간 셋 × 거르기)', () => {
    for (const period of [Q30, OCT_PERIOD, Q12]) {
      for (const ctx of [ALL, BY_GROUP, BY_CODE, { ...ALL, skip: ['원장 B'] }]) {
        const m = model('c34', ctx, retentionBoard(period))
        if (m.kind !== 'ok') continue
        if (m.viz?.kind !== 'table') throw new Error(`34 그림이 표가 아님: ${JSON.stringify(m.viz)}`)
        const [total, ...doctors] = m.table.rows
        const expected = [...doctors, total!].map(([label, n, ...rates]) => [
          `${label === '전체' ? '전체' : String(label).replace(/ 신환$/, '')} · 신환 ${n}`,
          ...rates,
        ])
        expect(m.viz.table.rows, `${period.key} ${JSON.stringify(ctx)}`).toEqual(expected)
      }
    }
  })
})

/** people 조각(single만 쓴다)을 얹은 BoardData — retentionBoard에는 people 조각이 없다 */
function withPeople(single: boolean, data: BoardData = retentionBoard(OCT_PERIOD)): BoardData {
  return { ...data, slices: { ...data.slices, people: { single } } as unknown as BoardData['slices'] }
}
const SINGLE_TEXT = '원장님이 한 분이라 나누어 볼 것이 없어요.'
const ONE_DOCTOR: CardModel = {
  kind: 'ok',
  num: null,
  phrase: '원장님 한 분',
  delta: null,
  viz: null,
  alt: null,
  compare: SINGLE_TEXT,
  tags: [],
  table: { head: ['원장님'], rows: [[SINGLE_TEXT]], lefts: [0] },
}

describe('AC-10051.2 34 원장님 한 분', () => {
  it('AC-10051.2: data.slices.people.single이 참이면 원장님 탭 카드와 같은 "원장님 한 분" 모델이다(그림 없음)', () => {
    expect(model('c34', ALL, withPeople(true))).toEqual(ONE_DOCTOR)
    expect(model('c34', BY_GROUP, withPeople(true))).toEqual(ONE_DOCTOR)
    expect(model('c34', { ...ALL, skip: ['원장 A'] }, withPeople(true))).toEqual(ONE_DOCTOR)
  })

  it('AC-10051.2: 자료 유무와 상관없이 — 아직 불러오지 않은 기간 · 30일이 지난 신환이 없어도 "원장님 한 분"', () => {
    for (const period of [Q30, OCT_PERIOD, Q12]) {
      expect(model('c34', ALL, withPeople(true, retentionBoard(period))), period.key).toEqual(ONE_DOCTOR)
      expect(model('c34', ALL, withPeople(true, retentionBoard(period, { empty: true }))), period.key).toEqual(ONE_DOCTOR)
    }
    const noFresh = withTotals({ fates: { cur: { all: [], byRx: {} }, prev: null } })
    expect(model('c34', ALL, withPeople(true, noFresh))).toEqual(ONE_DOCTOR)
  })

  it('AC-10051.2: 의사랑이면 의사랑 글이 이긴다', () => {
    expect(model('c34', ALL, withPeople(true, retentionBoard(Q30, { uisarang: true })))).toEqual({
      kind: 'empty',
      note: { title: '', text: '의사랑 의원은 셀 수 없어요' },
    })
  })

  it('AC-10051.2: people 조각이 없거나 single이 거짓이면 한 분이 아니다(표 그림)', () => {
    const base = retentionBoard(OCT_PERIOD)
    expect((base.slices as Partial<BoardData['slices']>).people).toBeUndefined()
    expect(ok(model('c34', ALL, base)).viz?.kind).toBe('table')
    expect(model('c34', ALL, withPeople(false))).toEqual(model('c34', ALL, base))
  })

  it('AC-10051.2: 재방문 탭의 다른 카드 13장은 single과 상관없이 같다', () => {
    for (const id of IDS.filter((one) => one !== 'c34')) {
      expect(model(id, ALL, withPeople(true)), id).toEqual(model(id, ALL))
    }
  })
})

describe('AC-10051.3 39 원장님별 탭은 보이는 원장님이 두 분 이상일 때만', () => {
  const tabNames = (m: CardModel) => {
    const viz = ok(m).viz
    return viz?.kind === 'tabs' ? viz.tabs.map((tab) => tab.name) : null
  }
  const GROUP_BARS: Viz = {
    kind: 'hbars',
    rows: [
      { label: '도수치료', value: 50, text: '1/2건' },
      { label: '주사', value: 100, text: '1/1건' },
      { label: '물리치료', value: 0, text: '0/1건' },
    ],
  }
  /** 예약 셈이 원장 B(D2)에만 있는 BoardData */
  function onlyDoctorB(): BoardData {
    const totals = retentionBoard(OCT_PERIOD).slices.retention.totals
    if (totals === null) throw new Error('시험 자료')
    const cur = totals.keep.cur
    return withTotals({ keep: { ...totals.keep, cur: { ...cur, byDoc: { [docKey('D2')]: cur.byDoc[docKey('D2')]! } } } })
  }
  const noGroups = (data: BoardData = retentionBoard(OCT_PERIOD)): BoardData => ({ ...data, clinic: { ...data.clinic, groups: [] } })

  it('AC-10051.3: 원장님 두 분이면 탭 둘 [원장님별 · 치료별]', () => {
    expect(tabNames(model('c39'))).toEqual(['원장님별', '치료별'])
  })

  it('AC-10051.3: 체크로 한 분만 남기면 원장님별 탭이 숨고, 남은 치료별 막대가 탭 단추 줄 없이 그림이다', () => {
    const base = ok(model('c39'))
    const m = ok(model('c39', { ...ALL, skip: ['원장 A'] }))
    expect(m.viz).toEqual(GROUP_BARS)
    // 큰 숫자 · 변화 · 머리 글 · 꼬리 글 · 표(남은 원장님 줄 포함)는 그대로
    expect(m.num).toEqual(base.num)
    expect(m.delta).toEqual(base.delta)
    expect(m.phrase).toBe(base.phrase)
    expect(m.compare).toBe(base.compare)
    expect(m.table).toEqual({ ...base.table, rows: base.table.rows.filter((row) => row[0] !== '원장 A') })
  })

  it('AC-10051.3: 그 기간 예약 셈이 있는 원장님이 한 분이면 원장님별 탭 없이 치료별 막대만', () => {
    const m = ok(model('c39', ALL, onlyDoctorB()))
    expect(m.viz).toEqual(GROUP_BARS)
    expect(m.table.rows.map((row) => row[0])).toEqual(['전체', '원장 B', '도수치료', '주사', '물리치료'])
  })

  it('AC-10051.3: 묶음이 없으면 원장님 두 분은 원장님별 막대만(탭 단추 줄 없음), 원장님 한 분이면 그림 없음', () => {
    expect(ok(model('c39', ALL, noGroups())).viz).toEqual({
      kind: 'hbars',
      rows: [
        { label: '원장 A', value: 0, text: '0/2건' },
        { label: '원장 B', value: 100, text: '2/2건' },
      ],
    })
    expect(ok(model('c39', { ...ALL, skip: ['원장 A'] }, noGroups())).viz).toBeNull()
    expect(ok(model('c39', ALL, noGroups(onlyDoctorB()))).viz).toBeNull()
  })

  it('AC-10051.3: 원장님을 고르면(ctx.doc) 지금처럼 그림 없음', () => {
    expect(ok(model('c39', BY_DOC)).viz).toBeNull()
  })
})

// design.md §19 피할 말(models/people.test.ts AVOID와 같은 목록)
const AVOID = /코호트|F\/U|부하|전환|몫|구성|추세|분포|지표|(?<!100)건당|시행자|이탈|퍼널|%p|중앙값|가운데값|누적|비중/
describe('AC-10051.1 · AC-10051.2 · AC-10051.3 새 글에 §19 피할 말이 없다', () => {
  it('AC-10051.1: 34 · 39 모델(표 · 한 분 · 탭 하나) 어디에도 피할 말이 없다', () => {
    const models = [
      model('c34'),
      model('c34', { ...ALL, skip: ['원장 A'] }),
      model('c34', ALL, withPeople(true)),
      model('c39'),
      model('c39', { ...ALL, skip: ['원장 A'] }),
    ]
    for (const m of models) expect(JSON.stringify(m)).not.toMatch(AVOID)
  })
})

describe('AC-10013.3 35·36 다니는 환자 · 환자 흐름(달 합계를 12달로 잇는다)', () => {
  it('AC-10013.3: 35는 12달 선, 큰 숫자는 다 찬 마지막 달의 다니는 환자', () => {
    const m = ok(model('c35', ALL, retentionBoard(Q12)))
    const viz = m.viz as Extract<Viz, { kind: 'lines' }>
    expect(viz.labels).toHaveLength(12)
    expect(viz.labels[11]).toBe('12월')
    expect(m.num?.unit).toBe('명')
    expect(m.tags).toContain('집계 중')
  })

  it('AC-10035.2: 36은 12달 선 두 줄(새로 오거나 돌아온 환자 = 새로 온 + 돌아온 · 끊긴 환자), 표는 달 · 새로 온 · 돌아온 · 계속 다니는 · 끊긴 그대로', () => {
    const m = ok(model('c36', ALL, retentionBoard(Q12)))
    expect(m.viz).toEqual({
      kind: 'lines',
      labels: ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'],
      series: [
        { name: '새로 오거나 돌아온 환자', values: [0, 0, 1, 0, 1, 1, 1, 0, 1, 7, 2, 0] },
        { name: '끊긴 환자', values: [0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 0, 0] },
      ],
      unit: '명',
    })
    expect(m.tags).toContain('집계 중')
    expect(m.table.head).toEqual(['달', '새로 온', '돌아온', '계속 다니는', '끊긴'])
    const oct = m.table.rows.find((row) => row[0] === '10월')
    expect(oct).toEqual(['10월', 5, 2, 1, 1])
  })
})

describe('AC-10013.4 37 신환 달별 남은 비율표', () => {
  it('AC-10035.2: 첫 내원 달마다 가로 막대 = 1달 뒤 비율(아직 모르는 달은 막대 없음), 2·3·6달 뒤는 표에만(아직 오지 않은 달은 점)', () => {
    const m = ok(model('c37', ALL, retentionBoard(Q12)))
    expect(m.viz).toEqual({
      kind: 'hbars',
      rows: [
        { label: '2026년 3월 신환', value: 0, text: '0.0% 다음 달에도 왔어요', max: 100 },
        { label: '2026년 7월 신환', value: 0, text: '0.0% 다음 달에도 왔어요', max: 100 },
        { label: '2026년 9월 신환', value: 100, text: '100.0% 다음 달에도 왔어요', max: 100 },
        { label: '2026년 10월 신환', value: 40, text: '40.0% 다음 달에도 왔어요', max: 100 },
      ],
    })
    expect(m.table.head).toEqual(['첫 내원 달', '신환', '1달 뒤', '2달 뒤', '3달 뒤', '6달 뒤'])
    expect(m.table.rows.find((row) => row[0] === '10월')).toEqual(['10월', '5명', '40.0%', '·', '·', '·'])
    expect(m.table.rows.find((row) => row[0] === '11월')).toEqual(['11월', '2명', '·', '·', '·', '·'])
  })

  it('AC-10037.4: 그릴 막대가 하나도 없으면(1달 뒤를 아직 모르는 달뿐) 그림 자리에 그 카드 표를 그린다(빈 카드가 아니다)', () => {
    // 최근 30일(11/5~12/4): 11월 신환은 아직 1달이 안 돼 막대가 없다
    const m = ok(model('c37', ALL, retentionBoard(Q30)))
    expect(m.table.rows.length).toBeGreaterThan(0)
    expect(m.table.rows.every((row) => row[2] === '·')).toBe(true)
    expect(m.viz).toEqual({ kind: 'table', table: m.table, sortable: false, expandable: false, clickRows: false })
  })
})

describe('AC-10013.5 38 끊긴 환자의 마지막 치료', () => {
  it('AC-10013.5: 마지막 내원 묶음 몫(묶음 없으면 진찰·약만), 원장님을 고르면 그 원장님 줄', () => {
    const july = { ...OCT_PERIOD, key: 'm07' as const, name: '7~8월', range: { from: '2026-07-01', to: '2026-08-31' } }
    const m = ok(model('c38', ALL, retentionBoard(july)))
    const viz = m.viz as Extract<Viz, { kind: 'hbars' }>
    expect(viz.rows.map((row) => [row.label, row.value])).toEqual([
      ['도수치료', 50],
      ['주사', 50],
    ])
    expect(ok(model('c38', BY_DOC, retentionBoard(july))).table.rows).toEqual([['주사', '1명', '100.0%']])
  })
})

describe('AC-10013.6 39·40 예약 지킴 · 안 온 예약 뒤 다시 옴', () => {
  it('AC-10013.6: 39 큰 숫자 = ±3일 안에 온 몫, 원장님 · 묶음 막대', () => {
    const m = ok(model('c39'))
    // 10월 예약 4건 중 2건 지킴(9월 1건 중 1건)
    expect(m.num).toEqual({ value: 50, unit: '%', digits: 1 })
    expect(m.delta).toMatchObject({ abs: -50, rate: true, unit: '%' })
    expect(m.compare).toBe('예약 4건')
    expect(ok(model('c39', BY_DOC)).num).toEqual({ value: 0, unit: '%', digits: 1 })
  })

  it('AC-10013.6: 40 큰 숫자 = 14일 안에 다시 온 몫, 막대는 7 · 14 · 30일', () => {
    const m = ok(model('c40'))
    expect(m.num).toEqual({ value: 50, unit: '%', digits: 1 })
    expect((m.viz as Extract<Viz, { kind: 'bars' }>).values).toEqual([0, 50, 50])
    expect(m.compare).toBe('안 온 예약 2건')
  })
})

describe('AC-10004.6 자료가 없는 카드는 까닭 한 줄', () => {
  it('AC-10004.6: 의사랑 의원이면 모든 카드가 의사랑 의원은 셀 수 없어요', () => {
    for (const id of IDS) {
      expect(model(id, ALL, retentionBoard(Q30, { uisarang: true })), id).toEqual({ kind: 'empty', note: { title: '', text: '의사랑 의원은 셀 수 없어요' } })
    }
  })

  it('AC-10034.5: 아직 불러오지 않은 기간은 "이 기간 숫자가 아직 없어요" + 비트 PC · 다른 병원 안내', () => {
    for (const id of IDS) {
      expect(model(id, ALL, retentionBoard(Q30, { empty: true })), id).toEqual({
        kind: 'empty',
        note: {
          title: '이 기간 숫자가 아직 없어요',
          text: '비트 PC에서 [이 기간 불러오기]를 누르면 보여요. 다른 병원을 볼 때는 그 병원 비트 PC에서 웹앱을 열면 저장돼요.',
        },
      })
    }
  })

  it('AC-10034.2: 저장본으로 보는 곳(비트 PC가 아닌 곳)의 빈 카드는 진료 기록을 병원 밖에 두지 않는다는 안내', () => {
    const saved = model('c41', ALL, retentionBoard({ ...Q30, savedAt: '2026-12-05T08:55:00+09:00' }, { empty: true }))
    expect(saved).toEqual({
      kind: 'empty',
      note: { title: '비트 PC에서 불러오면 보여요', text: '환자 한 명 한 명의 진료 기록은 병원 밖에 두지 않아서, 비트가 깔린 PC에서 불러와야 볼 수 있어요.' },
    })
  })
})

// ── 쉬운 말(REQ-10034 · design.md §19-B) · 쉬운 그림(REQ-10035 · design.md §20) ─────────────

/** 재방문 자료 한 조각을 바꾼 BoardData */
function withSlice(patch: Partial<RetentionSlice>, period = OCT_PERIOD): BoardData {
  const base = retentionBoard(period)
  return { ...base, slices: { ...base.slices, retention: { ...base.slices.retention, ...patch } } }
}
/** board 합계 한 칸을 바꾼 BoardData */
function withTotals(patch: Partial<RetentionTotals>, period = OCT_PERIOD): BoardData {
  const base = retentionBoard(period)
  const totals = base.slices.retention.totals
  if (totals === null) throw new Error('시험 자료')
  return withSlice({ totals: { ...totals, ...patch } }, period)
}
/** 묶음 이름을 바꾼 BoardData */
function renamed(names: Readonly<Record<string, string>>, period = OCT_PERIOD): BoardData {
  const base = retentionBoard(period)
  return { ...base, clinic: { ...base.clinic, groups: base.clinic.groups.map((g) => ({ ...g, name: names[g.key] ?? g.name })) } }
}
const noteOf = (m: CardModel) => (m.kind === 'empty' ? m.note.text : `빈 카드가 아님: ${m.kind}`)

describe('AC-10034.2 재방문·끊김 탭 글은 design.md §19-B "바꿀 글"이다', () => {
  it('AC-10034.2: 28 머리 글 · 꼬리 글 · 표 머리', () => {
    const m = ok(model('c28', ALL, retentionBoard(Q30)))
    expect(m.phrase).toBe('첫 내원 뒤 30일이 지난 신환 60명 중 29명이 30일 안에 다시 왔어요')
    expect(m.compare).toBe('7·14·30일 모두 같은 신환 60명(첫 내원 뒤 30일 지남)으로 셌어요')
    expect(m.table.head).toEqual(['며칠 안에', '다시 온 신환', '다시 온 비율'])
  })

  it('AC-10034.2: 28 · 29 · 30 · 34 빈 카드는 "첫 내원 뒤 30일이 지난 신환이 아직 없어요"', () => {
    const TEXT = '첫 내원 뒤 30일이 지난 신환이 아직 없어요'
    const noFresh = withSlice({ revisit: { cur: { n: 0, d7: 0, d14: 0, d30: 0, later: 0 }, prev: null, yoy: null } })
    expect(noteOf(MODELS.c28!(noFresh, ALL))).toBe(TEXT)
    expect(noteOf(MODELS.c29!(noFresh, ALL))).toBe(TEXT)
    expect(noteOf(MODELS.c30!(withTotals({ again: { cur: { all: {}, byDoc: {} }, prev: null } }), ALL))).toBe(TEXT)
    expect(noteOf(MODELS.c34!(withTotals({ fates: { cur: { all: [], byRx: {} }, prev: null } }), ALL))).toBe(TEXT)
  })

  it('AC-10034.2: 29 머리 글(아무도 다시 안 옴) · 꼬리 글 · 표 머리', () => {
    const m = ok(model('c29', ALL, retentionBoard(Q30)))
    expect(m.compare).toBe('첫 내원 뒤 30일이 지난 신환 60명')
    expect(m.table.head).toEqual(['다시 오기까지', '신환'])
    const nobody = ok(MODELS.c29!(withSlice({ revisit: { cur: { n: 3, d7: 0, d14: 0, d30: 0, later: 0 }, prev: null, yoy: null } }), ALL))
    expect(nobody.phrase).toBe('첫 내원 뒤 30일이 지난 신환이 아직 아무도 다시 오지 않았어요')
  })

  it('AC-10034.2: 41 머리 글 "{묶음}은/는 보통 {n}일 만에 다시 받아요" · 표 머리', () => {
    const m = ok(model('c41', BY_GROUP))
    expect(m.phrase).toBe('도수치료는 보통 9일 만에 다시 받아요')
    expect(m.table.head).toEqual(['처방 묶음', '1→2회', '2→3회', '3→4회', '4→5회', '보통 걸린 날(가운데)', '새로 시작한 환자'])
  })

  it('AC-10034.2: 30 꼬리 글 · 표 머리', () => {
    const m = ok(model('c30', BY_GROUP))
    expect(m.compare).toBe('첫 내원 뒤 30일이 지난 신환으로 셌어요')
    expect(m.table.head).toEqual(['처방 묶음', '첫날 받은 신환', '7일 안', '14일 안', '30일 안'])
  })

  it('AC-10034.2: 31 줄 이름 · 표 머리 · 빈 카드', () => {
    const m = ok(model('c31'))
    expect(m.table.head).toEqual(['묶음', '신환', '1번 이상', '2번 이상', '3번 이상', '4번 이상', '5번 이상', '6번 이상', '10번 이상', '평균 받은 횟수'])
    expect(noteOf(MODELS.c31!(withDropoff([]), ALL))).toBe('치료를 마친 신환(마지막으로 받은 뒤 30일 지남)이 없어요')
  })

  it('AC-10034.2: 32 표 머리', () => {
    expect(ok(model('c32', ALL, retentionBoard(Q12))).table.head).toEqual(['달', '신환', '한 번만 온 신환', '비율'])
  })

  it('AC-10034.2: 33 · 35 · 36 아직 저장되지 않은 칸 글', () => {
    const base = retentionBoard(Q12).slices.retention
    const blank = (key: 'follow' | 'flow') => Object.fromEntries(Object.entries(base.months).map(([month, entry]) => [month, { ...entry, [key]: null }]))
    expect(noteOf(MODELS.c33!(withSlice({ months: blank('follow') }, Q12), ALL))).toBe('지난달 신환 숫자가 아직 저장되지 않았어요')
    expect(noteOf(MODELS.c35!(withSlice({ months: blank('flow') }, Q12), ALL))).toBe('다니는 환자 숫자가 아직 저장되지 않았어요')
    expect(noteOf(MODELS.c36!(withSlice({ months: blank('flow') }, Q12), ALL))).toBe('달마다 환자 숫자가 아직 저장되지 않았어요')
  })

  it('AC-10034.2: 36 머리 글 "{달}에 90일을 넘겨 끊긴 환자 {n}명"', () => {
    expect(ok(model('c36', ALL, retentionBoard(Q12))).phrase).toBe('11월에 90일을 넘겨 끊긴 환자 0명')
  })

  it('AC-10034.2: 38 머리 글 · 표 머리 · 빈 카드', () => {
    const july = { ...OCT_PERIOD, key: 'm07' as const, name: '7~8월', range: { from: '2026-07-01', to: '2026-08-31' } }
    const m = ok(model('c38', ALL, retentionBoard(july)))
    expect(m.phrase).toBe('끊긴 환자의 50.0%가 마지막에 도수치료를 받았어요')
    expect(m.table.head).toEqual(['마지막 치료', '환자', '비율'])
    expect(noteOf(model('c38'))).toBe('이 기간에 마지막으로 온 뒤 90일 넘게 안 온 환자가 없어요 · 최근 30일·90일은 늘 비어요. 더 긴 기간을 골라 주세요')
  })

  it('AC-10034.2: 39 머리 글 · 표 머리 · 빈 카드', () => {
    const m = ok(model('c39'))
    expect(m.phrase).toBe('예약 4건 중 2건은 예약 날 앞뒤 3일 안에 왔어요')
    expect(m.table.head).toEqual(['나눈 기준', '예약', '지킨 예약', '비율'])
    const none = withTotals({ keep: { cur: { all: { n: 0, kept: 0 }, byDoc: {}, byGrp: {} }, prev: null } })
    expect(noteOf(MODELS.c39!(none, ALL))).toBe('이 기간에 셀 예약이 없어요')
  })

  it('AC-10034.2: 40 머리 글 · 표 머리 · 빈 카드', () => {
    const m = ok(model('c40'))
    expect(m.phrase).toBe('안 온 예약 가운데 1건은 14일 안에 환자가 다시 왔어요')
    expect(m.table.head).toEqual(['며칠 안에', '안 온 예약', '다시 온 예약', '비율'])
    const none = withTotals({ comeBack: { cur: { n7: 0, k7: 0, n14: 0, k14: 0, n30: 0, k30: 0 }, prev: null } })
    expect(noteOf(MODELS.c40!(none, ALL))).toBe('이 기간에 안 온 예약이 없어요')
  })

  it('AC-10034.2: 탭 글 어디에도 피할 말(몫 · 가운데값 · 이탈 · 회째)이 없다', () => {
    const texts = IDS.flatMap((id) =>
      [Q30, OCT_PERIOD, Q12].flatMap((period) =>
        [ALL, BY_GROUP, BY_DOC].map((ctx) => JSON.stringify(model(id, ctx, retentionBoard(period)))),
      ),
    )
    for (const word of ['몫', '가운데값', '이탈', '회째']) expect(texts.filter((text) => text.includes(word)), word).toEqual([])
  })
})

describe('AC-10034.6 비율 변화 글에 %p가 없다', () => {
  it('AC-10034.6: 14개 × 기간 셋 × 거르기 · 견줄 때 어느 글에도 %p가 없다(변화는 Delta로만 넘기고 글은 format.ts deltaView가 쓴다)', () => {
    const found = IDS.flatMap((id) =>
      [Q30, OCT_PERIOD, Q12].flatMap((period) =>
        [ALL, BY_GROUP, BY_DOC, YOY].flatMap((ctx) => {
          const text = JSON.stringify(model(id, ctx, retentionBoard(period)))
          return text.includes('%p') ? [`${id} ${period.key}`] : []
        }),
      ),
    )
    expect(found).toEqual([])
  })
})

describe('AC-10035.2 쉬운 그림(design.md §20): 41 · 39', () => {
  it('AC-10035.2: 41은 묶음마다 가로 막대 = 보통 걸린 날(가운데), 글 "보통 {n}일 만에 다시 받아요"', () => {
    expect(ok(model('c41')).viz).toEqual({
      kind: 'hbars',
      rows: [
        { label: '도수치료', value: 9, text: '보통 9일 만에 다시 받아요' },
        { label: '주사', value: 10, text: '보통 10일 만에 다시 받아요' },
        { label: '물리치료', value: 18, text: '보통 18일 만에 다시 받아요' },
      ],
    })
    // 원장님을 고르면 그 원장님 줄
    expect(ok(model('c41', BY_DOC)).viz).toEqual({
      kind: 'hbars',
      rows: [
        { label: '도수치료', value: 26, text: '보통 26일 만에 다시 받아요' },
        { label: '물리치료', value: 18, text: '보통 18일 만에 다시 받아요' },
      ],
    })
  })

  it('AC-10035.2: 39는 막대 바꾸는 단추(alt) 대신 카드 안 탭 [원장님별 · 치료별]', () => {
    const m = ok(model('c39'))
    expect(m.alt).toBeNull()
    expect(m.viz).toEqual({
      kind: 'tabs',
      tabs: [
        {
          name: '원장님별',
          viz: {
            kind: 'hbars',
            rows: [
              { label: '원장 A', value: 0, text: '0/2건' },
              { label: '원장 B', value: 100, text: '2/2건' },
            ],
          },
        },
        {
          name: '치료별',
          viz: {
            kind: 'hbars',
            rows: [
              { label: '도수치료', value: 50, text: '1/2건' },
              { label: '주사', value: 100, text: '1/1건' },
              { label: '물리치료', value: 0, text: '0/1건' },
            ],
          },
        },
      ],
    })
    // 원장님을 고르면 나눌 막대가 없다
    const byDoc = ok(model('c39', BY_DOC))
    expect(byDoc.viz).toBeNull()
    expect(byDoc.alt).toBeNull()
  })

  it('AC-10035.2: 31은 첫 줄(1번 이상)을 뺀 가로 막대, 글 "{명}명 ({비율})"', () => {
    const line = WIDE_DROPOFF[0]!
    const viz = ok(model('c31', BY_GROUP)).viz as Extract<Viz, { kind: 'hbars' }>
    expect(viz.rows).toEqual([
      { label: '2번 이상', value: 60, text: '6명 (60.0%)', max: 100 },
      { label: '3번 이상', value: 40, text: '4명 (40.0%)', max: 100 },
      { label: '4번 이상', value: 30, text: '3명 (30.0%)', max: 100 },
      { label: '5번 이상', value: 20, text: '2명 (20.0%)', max: 100 },
      { label: '6번 이상', value: 20, text: '2명 (20.0%)', max: 100 },
      { label: '10번 이상', value: 10, text: '1명 (10.0%)', max: 100 },
    ])
    expect(line.n).toBe(10)
  })
})

describe('AC-10035.3 묶음 이름 뒤 조사는 받침을 따른다', () => {
  it('AC-10035.3: 41 머리 글 — 받침이 없으면 "는", 있으면 "은"(도수치료을 · 도수치료은이 아님)', () => {
    const cases: [string, string][] = [
      ['도수치료', '도수치료는'],
      ['체외충격파', '체외충격파는'],
      ['신경차단술', '신경차단술은'],
      ['C-arm', 'C-arm은'],
      ['Block', 'Block은'],
      ['SONO', 'SONO는'],
      ['TPI 3', 'TPI 3은'],
    ]
    for (const [name, said] of cases) {
      const m = ok(MODELS.c41!(renamed({ [DS]: name }), BY_GROUP))
      expect(m.phrase, name).toBe(`${said} 보통 9일 만에 다시 받아요`)
      expect(m.phrase).not.toMatch(/치료[을은]/)
    }
  })

  it('AC-10035.3: 38 머리 글 — 받침이 없으면 "를", 있으면 "을"', () => {
    const july = { ...OCT_PERIOD, key: 'm07' as const, name: '7~8월', range: { from: '2026-07-01', to: '2026-08-31' } }
    expect(ok(MODELS.c38!(renamed({ [DS]: '도수치료' }, july), ALL)).phrase).toBe('끊긴 환자의 50.0%가 마지막에 도수치료를 받았어요')
    expect(ok(MODELS.c38!(renamed({ [DS]: '신경차단술' }, july), ALL)).phrase).toBe('끊긴 환자의 50.0%가 마지막에 신경차단술을 받았어요')
  })
})
