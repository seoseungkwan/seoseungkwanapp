import { describe, expect, it } from 'vitest'
import { METRIC_IDS, type Signal, type SignalKind } from '@/types/consulting'
import { addDays } from '@/lib/analytics/dates'
import type { BenchCore, BenchRow } from './benchmark'
import { makeTask } from './fixtures'
import { ACTIONS, draftOf, roadmapOf, WEAK_ACTIONS, type Roadmap } from './roadmap'

const TODAY = '2026-12-13'
const signal = (kind: SignalKind, level: Signal['level'], patch: Partial<Signal> = {}): Signal => ({
  id: patch.subject ? `${kind}:${patch.subject}` : kind, kind, level, title: `${kind} 신호`, detail: '하루 평균이 그 앞 4주보다 12% 줄었어요.', since: '2026-11-16',
  evidence: [{ label: '최근 4주', value: '하루 80명' }], rule: '기준', won: null, subject: null, seasonal: false, ask: '어떤가요?', tip: '살펴봐요', ...patch,
})
const weakRow = (id: BenchRow['metric'], gapWon: number | null): BenchRow => ({
  id: id ?? 'x', metric: id, name: '지표', better: 'up', mine: 1, peer: { value: 2, n: 5 }, all: { value: 2, n: 8 }, top25: 3, rank: 9, of: 9, verdict: 'weak', gapWon,
  text: '지표 1명 — 비슷한 의원 5곳 평균(2명)보다 50% 낮아요', why: null, peerWhy: null, left: 0,
})
const bench = (...rows: BenchRow[]): BenchCore => ({
  range: { from: '2026-09-01', to: '2026-11-30' }, rangeText: '2026.9.1 ~ 11.30', peers: 5, clinics: 8, rows, strong: [], weak: rows.map((r) => r.id), room: rows.map((r) => r.id), cantCompare: [], notes: [],
})
const run = (signals: Signal[], patch: Partial<Parameters<typeof roadmapOf>[0]> = {}) => roadmapOf({ signals, bench: null, tasks: [], today: TODAY, ...patch })
const ids = (r: Roadmap, i: number) => r.columns[i].steps.map((s) => s.id)
const all = (r: Roadmap) => [...r.columns.flatMap((c) => c.steps), ...r.later]

describe('30·60·90일 로드맵', () => {
  it('AC-13221.4: 위험 먼저, 같은 무게에서는 확인이 먼저다. 주의는 확인만 30일에, 바꾸기는 60일에 둔다', () => {
    const r = run([signal('cancel', 'watch', { subject: '도수치료' }), signal('visits', 'danger', { won: 9_000_000 }), signal('labor', 'danger', { won: 3_000_000 })])
    expect(r.columns.map((c) => [c.days, c.until])).toEqual([[30, addDays(TODAY, 30)], [60, addDays(TODAY, 60)], [90, addDays(TODAY, 90)]])
    expect(ids(r, 0)).toEqual(['visits:check', 'labor:check', 'visits:act', 'labor:act', 'cancel:check'])
    expect(ids(r, 1)).toEqual(['cancel:act'])
    expect(ids(r, 2)).toEqual(['visits:review', 'labor:review', 'cancel:review'])
    const [first] = r.columns[0].steps
    expect(first).toMatchObject({ from: 'signal', level: 'danger', priority: 'high', due: '2027-01-12', won: 9_000_000, category: 'desk' })
    expect(first.why).toContain('12% 줄었어요')
    expect(first.evidence).toHaveLength(1)
  })
  it('AC-13221.4: 숫자가 안 들어오면 그것부터 본다. 같은 종류 신호 여럿은 하나로 묶고 대상을 적는다', () => {
    const r = run([signal('revenue', 'danger'), signal('stale', 'watch'), signal('cancel', 'watch', { subject: '도수치료' }), signal('cancel', 'watch', { subject: '체외충격파' })])
    expect(ids(r, 0)[0]).toBe('stale:check')
    expect(all(r).filter((s) => s.id === 'cancel:check')).toHaveLength(1)
    expect(all(r).find((s) => s.id === 'cancel:check')?.why).toMatch(/도수치료.*체외충격파/)
  })
  it('AC-13221.4: 비슷한 의원보다 약한 지표는 신호 뒤에 세 가지까지 둔다. 신호가 이미 보는 지표는 겹쳐 넣지 않는다', () => {
    const core = bench(weakRow('visitsPerDay', 9), weakRow('noshowRate', 5), weakRow('freshPerDay', 4), weakRow('laborRatio', 3), weakRow('adPerFresh', 2))
    const r = run([signal('visits', 'danger')], { bench: core })
    expect(all(r).filter((s) => s.from === 'benchmark' && s.stage === 'check').map((s) => s.metric)).toEqual(['noshowRate', 'freshPerDay', 'laborRatio'])
    expect(ids(r, 0).every((id) => !id.startsWith('bench:'))).toBe(true)
    expect(all(r).find((s) => s.metric === 'noshowRate')?.why).toContain('비슷한 의원 5곳 평균')
    // 신호가 없으면 한 칸씩 앞당긴다
    const calm = run([], { bench: core })
    expect(calm.columns[0].steps.map((s) => s.stage)).toEqual(['check', 'check', 'check'])
    expect(calm.columns[1].steps.map((s) => s.stage)).toEqual(['act', 'act', 'act'])
  })
  it('AC-13221.4: 아직 안 끝난 과제는 기한대로 놓고, 지난 것은 며칠 지났는지 적는다. 끝난 과제는 없다', () => {
    const tasks = [
      makeTask({ id: 'a', title: '안내판 바꾸기', due: '2026-12-01', priority: 'high' }),
      makeTask({ id: 'b', title: '근무표 바꾸기', due: '2027-02-01', status: 'doing' }),
      makeTask({ id: 'c', title: '기한 없는 일', priority: 'low' }),
      makeTask({ id: 'd', title: '끝난 일', status: 'done', doneOn: '2026-12-01' }),
      makeTask({ id: 'e', title: '먼 일', due: '2027-08-01' }),
    ]
    const r = run([signal('cancel', 'watch')], { tasks })
    expect(ids(r, 0)).toEqual(['task:a', 'cancel:check'])
    expect(r.columns[0].steps[0].why).toMatch(/12일 지났어요/)
    expect(ids(r, 1)).toContain('task:b')
    expect(ids(r, 2)).toContain('task:c')
    expect(r.later.map((s) => s.id)).toEqual(['task:e'])
    expect(all(r).map((s) => s.title)).not.toContain('끝난 일')
  })
  it('AC-13221.4: 이미 같은 지표로 하고 있는 과제가 있으면 새로 넣지 않고 그 과제를 앞에 세운다', () => {
    const r = run([signal('noshow', 'danger', { subject: '도수치료' })], { tasks: [makeTask({ id: 'a', title: '예약 전날 전화', metric: 'noshowRate', due: '2027-01-05' })] })
    expect(all(r).map((s) => s.id)).toEqual(['task:a'])
    expect(all(r)[0].level).toBe('danger')
    expect(r.notes.join()).toMatch(/이미 하고 있는 과제/)
  })
  it('AC-13221.4: 로드맵 한 칸을 과제로 옮기면 그 칸만 과제로 바뀌고 나머지는 남는다', () => {
    const before = run([signal('noshow', 'danger')])
    const draft = draftOf(before.columns[0].steps[0], 'c1')
    const after = run([signal('noshow', 'danger')], { tasks: [makeTask({ ...draft, id: 'a' })] })
    expect(all(after).map((s) => s.id).sort()).toEqual(['noshow:act', 'noshow:review', 'task:a'])
    // 끝낸 뒤에도 다시 나오지 않는다
    const done = run([signal('noshow', 'danger')], { tasks: [makeTask({ ...draft, id: 'a', status: 'done', doneOn: '2026-12-10' })] })
    expect(all(done).map((s) => s.id)).toEqual(['noshow:act', 'noshow:review'])
  })
  it('AC-13221.4: 한 신호에서 옮긴 과제가 같은 지표를 보는 다른 신호를 가리지 않는다', () => {
    const signals = [signal('goal', 'watch'), signal('revenue', 'watch')]
    const moved = run(signals).columns[0].steps.find((s) => s.id === 'goal:check')
    const draft = moved ? draftOf(moved, 'c1') : null
    const after = all(run(signals, { tasks: [makeTask({ ...draft, id: 'a' })] })).map((s) => s.id)
    expect(after).toEqual(expect.arrayContaining(['task:a', 'goal:act', 'revenue:check', 'revenue:act', 'revenue:review']))
    expect(after).not.toContain('goal:check')
  })
  it('AC-13221.4: 과제로 옮길 모양을 주고, 이미 과제인 줄은 다시 만들지 않는다', () => {
    const r = run([signal('labor', 'watch')], { tasks: [makeTask({ id: 'a' })] })
    const step = all(r).find((s) => s.id === 'labor:check')
    if (!step) throw new Error('없음')
    expect(draftOf(step, 'c9')).toEqual({
      clinicId: 'c9', visitId: null, kind: 'task', category: 'labor', title: step.title, detail: expect.stringContaining('12% 줄었어요'), owner: null, priority: 'mid', due: addDays(TODAY, 30),
      status: 'open', doneOn: null, metric: 'laborRatio', target: null, startedOn: null, verdict: null, verdictNote: null, shared: false,
    })
    const task = all(r).find((s) => s.id === 'task:a')
    expect(task && draftOf(task, 'c9')).toBeNull()
  })
  it('AC-13221.4: 한 칸에 새 할 일이 몰리면 다섯 가지만 두고 나머지는 다음 칸으로 넘긴다', () => {
    const kinds: SignalKind[] = ['revenue', 'visits', 'freshStreak', 'revisit', 'labor', 'days']
    const r = run(kinds.map((k) => signal(k, 'danger')))
    expect(r.columns[0].steps).toHaveLength(5)
    expect(r.columns[0].steps.every((s) => s.stage === 'check')).toBe(true)
    expect(r.columns[1].steps[0]).toMatchObject({ id: 'days:check', due: addDays(TODAY, 60) })
    expect(all(r)).toHaveLength(18)
  })
  it('AC-13221.4: 신호도 약점도 과제도 없으면 빈 칸과 까닭을 준다', () => {
    const r = run([])
    expect(all(r)).toEqual([])
    expect(r.notes.join()).toMatch(/없어요/)
  })
  it('AC-13212.6: 어느 글에도 치료·재방문을 늘리라는 말이 없고, 과제 제목 길이 안이며 ‘~요’로 끝난다', () => {
    const texts = [...Object.values(ACTIONS), ...Object.values(WEAK_ACTIONS)].flatMap((a) => [a.check, a.act ?? '', a.review ?? '']).filter(Boolean)
    expect(texts.length).toBeGreaterThan(30)
    for (const text of texts) {
      expect(text).not.toMatch(/(치료|재방문|주사|시술)[을를율]? ?(더 )?(늘리|권하|유도)/)
      expect(text).not.toMatch(/(치료|재방문|주사|시술|블락|도수|비급여|처방)[^.]{0,12}(늘려|늘리|올려|올리|더 하|더 받|권해|권하|유도)/)
      expect(text.length).toBeLessThanOrEqual(80)
      expect(text).toMatch(/요$/)
    }
    for (const id of Object.keys(WEAK_ACTIONS)) expect(METRIC_IDS as readonly string[]).toContain(id)
  })
})
