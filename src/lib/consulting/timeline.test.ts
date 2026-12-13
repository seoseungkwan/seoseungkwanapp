import { describe, expect, it } from 'vitest'
import type { ConsultFile, ConsultNotes, ConsultTask, TaskLog, Visit } from '@/types/consulting'
import { agendaOf, isLate, koreaDay, lastVisitOf, logText, nextVisitOf, requestLines, timelineOf, titleOf, withStatus } from './timeline'

const TODAY = '2026-12-13'
const visit = (patch: Partial<Visit> = {}): Visit => ({
  id: 'v1', clinicId: 'a', kind: 'visit', status: 'done', day: '2026-12-01', nextDay: null, title: '방문', attendee: null, summary: null, requests: null, state: null, createdAt: '2026-12-01T05:00:00Z', ...patch,
})
const task = (patch: Partial<ConsultTask> = {}): ConsultTask => ({
  id: 't1', clinicId: 'a', visitId: null, kind: 'task', category: 'other', title: '신환 경로 적기', detail: null, owner: null, priority: 'mid', due: null, status: 'open', doneOn: null,
  metric: null, target: null, startedOn: null, verdict: null, verdictNote: null, shared: false, createdAt: '2026-12-01T05:00:00Z', updatedAt: '2026-12-01T05:00:00Z', ...patch,
})
const log = (patch: Partial<TaskLog> = {}): TaskLog => ({ id: 1, clinicId: 'a', taskId: 't1', kind: 'created', before: null, after: 'open', note: null, at: '2026-12-01T06:00:00Z', ...patch })
const file = (patch: Partial<ConsultFile> = {}): ConsultFile => ({ id: 'f1', clinicId: 'a', taskId: null, visitId: 'v1', name: '접수대.jpg', mime: 'image/jpeg', size: 1200, createdAt: '2026-12-02T01:00:00Z', ...patch })
const notes = (patch: Partial<ConsultNotes> = {}): ConsultNotes => ({ infos: [], costs: [], visits: [], tasks: [], logs: [], savings: [], files: [], scenarios: [], reports: [], ...patch })
const MONTH = { from: '2026-12-01', to: '2027-01-31' }
const lines = (n: ConsultNotes, clinicId?: string) => agendaOf(n, MONTH, TODAY, clinicId).map((i) => `${i.day} ${i.kind} ${i.clinicId}`)

describe('달력에 놓을 줄(agendaOf)', () => {
  it('AC-13217.4: 모든 의원의 방문 · 다음 방문 · 과제 기한이 날 차례로 나오고, 기간 밖과 그만둔 과제는 빠진다', () => {
    const all = notes({
      visits: [visit({ nextDay: '2026-12-20' }), visit({ id: 'v2', clinicId: 'b', status: 'planned', day: '2026-12-15' }), visit({ id: 'v3', clinicId: 'b', day: '2026-10-01' })],
      tasks: [task({ due: '2026-12-10' }), task({ id: 't2', clinicId: 'b', due: '2026-12-15' }), task({ id: 't3', due: '2026-12-16', status: 'dropped' }), task({ id: 't4' })],
    })
    expect(lines(all)).toEqual(['2026-12-01 visit a', '2026-12-10 due a', '2026-12-15 visit b', '2026-12-15 due b', '2026-12-20 next a'])
    expect(lines(all, 'b')).toEqual(['2026-12-15 visit b', '2026-12-15 due b'])
  })
  it('AC-13217.4: 다음 방문 예정이 실제 방문이나 새로 잡은 방문으로 채워졌으면 겹쳐 보이지 않는다', () => {
    const first = visit({ nextDay: '2026-12-15' })
    const shown = (...more: Visit[]) => lines(notes({ visits: [first, ...more] })).filter((l) => l.includes('next'))
    expect(shown()).toHaveLength(1)
    expect(shown(visit({ id: 'v2', day: '2026-12-15', status: 'planned' })), '같은 날').toHaveLength(0)
    expect(shown(visit({ id: 'v2', day: '2026-12-17', status: 'planned' })), '미룬 날').toHaveLength(0)
    expect(shown(visit({ id: 'v2', day: '2026-12-13' })), '이틀 먼저 다녀옴').toHaveLength(0)
    expect(shown(visit({ id: 'v2', day: '2026-12-05', nextDay: '2026-12-28' })), '더 새로 정한 다음 방문만 남는다').toEqual(['2026-12-28 next a'])
    // 채운 것이 아님: 취소한 방문 · 전화 · 한참 앞의 다른 방문 · 다른 의원
    expect(shown(visit({ id: 'v2', day: '2026-12-15', status: 'canceled' }))).toHaveLength(1)
    expect(shown(visit({ id: 'v2', day: '2026-12-16', kind: 'call' }))).toHaveLength(1)
    expect(shown(visit({ id: 'v2', day: '2026-12-04' }))).toHaveLength(1)
    expect(shown(visit({ id: 'v2', day: '2026-12-15', clinicId: 'b' }))).toHaveLength(1)
    // 취소한 방문에 적힌 다음 방문은 처음부터 없다
    expect(lines(notes({ visits: [visit({ status: 'canceled', nextDay: '2026-12-15' })] }))).toEqual(['2026-12-01 visit a'])
  })
  it('AC-13217.4: 지났는데 안 끝난 것은 늦음이다(기한 지난 과제 · 날이 지난 예정 · 안 간 다음 방문)', () => {
    const all = notes({
      visits: [visit({ day: '2026-12-02', nextDay: '2026-12-11' }), visit({ id: 'v2', clinicId: 'b', status: 'planned', day: '2026-12-12' }), visit({ id: 'v3', clinicId: 'c', status: 'planned', day: '2026-12-13' })],
      tasks: [task({ due: '2026-12-12' }), task({ id: 't2', due: '2026-12-13' }), task({ id: 't3', due: '2026-12-03', status: 'done', doneOn: '2026-12-03' })],
    })
    expect(agendaOf(all, MONTH, TODAY).filter((i) => i.late).map((i) => i.key)).toEqual(['next-v1', 'visit-v2', 'due-t1'])
    expect(isLate(task({ due: '2026-12-12', status: 'hold' }), TODAY)).toBe(true)
    expect(isLate(task({ due: null }), TODAY)).toBe(false)
  })
})

describe('마지막 방문 · 다음 방문', () => {
  it('AC-13217.7: 마지막 방문은 오늘까지 끝난 것 가운데 가장 새 것이고 전화는 세지 않는다', () => {
    const visits = [visit({ day: '2026-11-01' }), visit({ id: 'v2', day: '2026-11-20' }), visit({ id: 'v3', day: '2026-12-10', kind: 'call' }), visit({ id: 'v4', day: '2026-12-15', status: 'planned' }), visit({ id: 'v5', clinicId: 'b', day: '2026-12-11' })]
    expect(lastVisitOf(visits, 'a', TODAY)?.id).toBe('v2')
    expect(lastVisitOf([], 'a', TODAY)).toBeNull()
  })
  it('AC-13217.7: 다음 방문은 오늘부터 가장 가까운 예정이다(잡은 방문 · 지난 방문 때 정한 날)', () => {
    expect(nextVisitOf([visit({ nextDay: '2026-12-15' })], 'a', TODAY)).toMatchObject({ day: '2026-12-15', planned: false })
    expect(nextVisitOf([visit({ nextDay: '2026-12-15' }), visit({ id: 'v2', status: 'planned', day: '2026-12-16' })], 'a', TODAY)).toMatchObject({ day: '2026-12-16', planned: true })
    expect(nextVisitOf([visit({ nextDay: '2026-12-12' })], 'a', TODAY)).toBeNull()
  })
})

describe('의원 타임라인(timelineOf)', () => {
  const book = notes({
    visits: [visit(), visit({ id: 'v2', day: '2026-12-02', createdAt: '2026-12-09T00:00:00Z' }), visit({ id: 'v9', clinicId: 'b' })],
    tasks: [task()],
    logs: [log(), log({ id: 2, kind: 'status', before: 'open', after: 'doing', at: '2026-12-03T01:00:00Z' }), log({ id: 3, kind: 'note', after: null, note: '원장님 확인', at: '2026-12-03T02:00:00Z' }), log({ id: 4, clinicId: 'b', taskId: 't9' })],
    files: [file(), file({ id: 'f9', clinicId: 'b' })],
    reports: [{ id: 'r1', clinicId: 'a', month: '2026-11', audience: 'owner', title: '11월 보고서', ai: false, createdAt: '2026-12-05T00:00:00Z' }],
  })
  it('AC-13217.3: 한 의원의 방문 · 과제 바뀜 · 파일 · 보고서가 최근 먼저 쌓이고, 같은 날은 방문이 먼저다', () => {
    expect(timelineOf(book, 'a').map((i) => `${i.day} ${i.key}`)).toEqual([
      '2026-12-05 report-r1', '2026-12-03 task-3', '2026-12-03 task-2', '2026-12-02 visit-v2', '2026-12-02 file-f1', '2026-12-01 visit-v1', '2026-12-01 task-1',
    ])
  })
  it('AC-13217.3: 시각은 한국 날짜로 본다(밤 12시 넘어 적은 것이 앞날로 가지 않는다)', () => {
    expect(koreaDay('2026-12-02T15:30:00Z')).toBe('2026-12-03')
    expect(koreaDay('2026-12-02T14:59:59.123456+00:00')).toBe('2026-12-02')
  })
  it('AC-13217.3: 과제 바뀜은 쉬운 말로 나온다', () => {
    expect(logText(log())).toBe('과제를 적었어요')
    expect(logText(log({ kind: 'status', before: 'open', after: 'done' }))).toBe('상태: 할 일 → 끝냄')
    expect(logText(log({ kind: 'due', before: '2026-12-10', after: '2026-12-20' }))).toBe('기한: 12월 10일 → 12월 20일')
    expect(logText(log({ kind: 'due', before: null, after: '2027-01-05' }))).toBe('기한: 없음 → 2027년 1월 5일')
    expect(logText(log({ kind: 'owner', before: '김 부장', after: null }))).toBe('담당: 김 부장 → 없음')
    expect(logText(log({ kind: 'note', after: null, note: '원장님 확인' }))).toBe('원장님 확인')
  })
})

describe('과제로 옮기는 셈', () => {
  it('AC-13217.2: 끝냄으로 바꾸면 끝낸 날이 오늘이고, 되돌리면 비운다. 이미 끝낸 것은 날을 지킨다', () => {
    expect(withStatus(task(), 'done', TODAY)).toEqual({ status: 'done', doneOn: TODAY })
    expect(withStatus(task({ status: 'done', doneOn: '2026-12-01' }), 'done', TODAY)).toEqual({ status: 'done', doneOn: '2026-12-01' })
    expect(withStatus(task({ status: 'done', doneOn: '2026-12-01' }), 'doing', TODAY)).toEqual({ status: 'doing', doneOn: null })
  })
  it('AC-13217.1: 요청 사항은 줄마다 하나이고 앞의 점 · 번호는 뗀다', () => {
    expect(requestLines('- 접수 화면 바꾸기\n\n  2. 야간 진료 검토 \n• 3층 안내판\n10월 달력 고치기')).toEqual(['접수 화면 바꾸기', '야간 진료 검토', '3층 안내판', '10월 달력 고치기'])
    expect(requestLines(null)).toEqual([])
  })
  it('AC-13217.2: 과제 제목은 80자까지다', () => {
    expect(titleOf('짧은 글')).toBe('짧은 글')
    expect([...titleOf('가'.repeat(100))]).toHaveLength(80)
    expect(titleOf('가'.repeat(100)).endsWith('…')).toBe(true)
  })
})
