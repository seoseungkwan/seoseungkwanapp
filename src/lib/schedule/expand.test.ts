import { readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { describe, expect, it } from 'vitest'
import { layoutDay } from '@/lib/calendar/layout'
import type { Occurrence, ScheduleEvent } from '@/types/schedule'
import { byDay, dayList, occurrences, timedPlaces, weekLanes } from './expand'
import { ev, EVENTS, eventById } from './schedule.test.data'

// 일정 펼치기·자리 순수 함수 (spec schedule REQ-10102, design.md 4절 expand.ts). 일정은 모두 지어낸 팀장 업무다

const days = (list: readonly Occurrence[]) => list.map((o) => o.day)
const keys = (list: readonly Occurrence[]) => list.map((o) => o.key)
const withRepeat = (event: ScheduleEvent, patch: Partial<ScheduleEvent>): ScheduleEvent => ({ ...event, ...patch })

describe('AC-10102.1 반복 안 함', () => {
  const e2 = eventById('e2') // 12-01 11:00 한 번
  const e5 = eventById('e5') // 12-07 ~ 12-09 하루 종일

  it('AC-10102.1: 기간과 겹치면 회차 하나 { key, event, day, endDay, span }이다', () => {
    expect(occurrences([e2], '2026-11-30', '2027-01-03')).toEqual([{ key: 'e2@2026-12-01', event: e2, day: '2026-12-01', endDay: '2026-12-01', span: 1 }])
  })

  it('AC-10102.1: 기간과 겹치지 않으면 없다', () => {
    expect(occurrences([e2], '2026-12-02', '2026-12-05')).toEqual([])
    expect(occurrences([e2], '2026-11-23', '2026-11-30')).toEqual([])
  })

  it('AC-10102.1: 여러 날 일정은 하루라도 겹치면 시작 날 회차 하나다(span = 날 수)', () => {
    const one = { key: 'e5@2026-12-07', event: e5, day: '2026-12-07', endDay: '2026-12-09', span: 3 }
    expect(occurrences([e5], '2026-12-09', '2026-12-09')).toEqual([one])
    expect(occurrences([e5], '2026-12-01', '2026-12-07')).toEqual([one])
    expect(occurrences([e5], '2026-12-08', '2026-12-08')).toEqual([one])
    expect(occurrences([e5], '2026-12-10', '2026-12-12')).toEqual([])
    expect(occurrences([e5], '2026-12-01', '2026-12-06')).toEqual([])
  })

  it('AC-10102.1: 시안 12월 월 보기 기간에 반복 안 함 일정 스물셋이 모두 나온다', () => {
    const once = EVENTS.filter((e) => e.repeat === 'none')
    expect(once).toHaveLength(23)
    // e26(1월 1일)도 월 보기 기간(1월 3일까지) 안이다
    expect(occurrences(once, '2026-11-30', '2027-01-03')).toHaveLength(23)
    expect(occurrences(once, '2026-12-01', '2026-12-31').map((o) => o.event.id)).not.toContain('e26')
  })
})

describe('AC-10102.2 매주 반복', () => {
  const e1 = eventById('e1') // 2026-11-30 (월)부터 매주 09:00~09:30

  it('AC-10102.2: 시작 날부터 7일마다 기간 안 회차가 나오고 시작 날 전은 없다', () => {
    expect(days(occurrences([e1], '2026-11-16', '2026-12-20'))).toEqual(['2026-11-30', '2026-12-07', '2026-12-14'])
    expect(occurrences([e1], '2026-11-01', '2026-11-29')).toEqual([])
  })

  it('AC-10102.2: key는 {id}@{회차 날}, 회차 끝은 회차 날이다', () => {
    const [first] = occurrences([e1], '2026-12-07', '2026-12-07')
    expect(first).toEqual({ key: 'e1@2026-12-07', event: e1, day: '2026-12-07', endDay: '2026-12-07', span: 1 })
  })

  it('AC-10102.2: 뺀 날(회차 날)은 빠진다', () => {
    const skipped = withRepeat(e1, { skipDays: ['2026-12-07', '2026-12-08'] })
    expect(days(occurrences([skipped], '2026-11-30', '2026-12-20'))).toEqual(['2026-11-30', '2026-12-14'])
  })

  it('AC-10102.2: 끝 날은 그날까지 들고 그 뒤는 없다', () => {
    const until = withRepeat(e1, { repeatUntil: '2026-12-14' })
    expect(days(occurrences([until], '2026-11-30', '2027-01-03'))).toEqual(['2026-11-30', '2026-12-07', '2026-12-14'])
    const before = withRepeat(e1, { repeatUntil: '2026-12-13' })
    expect(days(occurrences([before], '2026-11-30', '2027-01-03'))).toEqual(['2026-11-30', '2026-12-07'])
  })

  it('AC-10102.2: 끝이 없으면 기간 끝까지다 — 먼 기간도 앞에서 하나씩 돌지 않고 바로 센다', () => {
    expect(days(occurrences([e1], '2026-11-30', '2027-01-03'))).toEqual(['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'])
    // 2027년 3월 월요일(3월 1일이 월요일)
    expect(days(occurrences([e1], '2027-03-01', '2027-03-31'))).toEqual(['2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22', '2027-03-29'])
    expect(days(occurrences([e1], '2126-01-01', '2126-01-07'))).toHaveLength(1)
  })
})

describe('AC-10102.3 매달 반복', () => {
  const jan31 = ev('m31', '월말 서류 정리', '2026-01-31', null, null, null, 'month', 'banana', '')

  it('AC-10102.3: 1월 31일 시작이면 2월 28일·3월 31일·4월 30일이다(밀리지 않음)', () => {
    expect(days(occurrences([jan31], '2026-01-01', '2026-04-30'))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
  })

  it('AC-10102.3: 윤년 2월은 29일이다(2028-02-29)', () => {
    expect(days(occurrences([jan31], '2028-02-01', '2028-02-29'))).toEqual(['2028-02-29'])
    expect(days(occurrences([jan31], '2028-03-01', '2028-03-31'))).toEqual(['2028-03-31'])
  })

  it('AC-10102.3: 15일 시작이면 달마다 15일이다', () => {
    const mid = ev('m15', '보험 서류 보내기', '2026-12-15', null, '10:00', '10:30', 'month', 'sage', '')
    expect(days(occurrences([mid], '2027-01-01', '2027-03-31'))).toEqual(['2027-01-15', '2027-02-15', '2027-03-15'])
    expect(occurrences([mid], '2026-11-01', '2026-12-14')).toEqual([])
  })

  it('AC-10102.3: 시안 e3(매달 3일)은 12월 월 보기 기간에 12월 3일·1월 3일 둘이다', () => {
    expect(keys(occurrences([eventById('e3')], '2026-11-30', '2027-01-03'))).toEqual(['e3@2026-12-03', 'e3@2027-01-03'])
  })

  it('AC-10102.3: 뺀 날·끝 날은 매달에도 같이 걸린다', () => {
    const limited = withRepeat(jan31, { skipDays: ['2026-02-28'], repeatUntil: '2026-03-31' })
    expect(days(occurrences([limited], '2026-01-01', '2026-12-31'))).toEqual(['2026-01-31', '2026-03-31'])
  })
})

describe('AC-10102.4 여러 날 반복', () => {
  it('AC-10102.4: 기간 첫날 전에 시작해 기간에 걸친 회차도 나오고 span은 그대로다', () => {
    // 토·일·월 3일짜리 매주
    const weekend = ev('w3', '주말 당직 확인', '2026-12-05', '2026-12-07', null, null, 'week', 'tomato', '')
    expect(occurrences([weekend], '2026-12-13', '2026-12-13')).toEqual([
      { key: 'w3@2026-12-12', event: weekend, day: '2026-12-12', endDay: '2026-12-14', span: 3 },
    ])
    expect(days(occurrences([weekend], '2026-12-07', '2026-12-13'))).toEqual(['2026-12-05', '2026-12-12'])
  })

  it('AC-10102.4: 매달 여러 날도 기간 앞에서 시작한 회차가 나온다', () => {
    const close = ev('m3', '월말 마감 주간', '2026-11-29', '2026-12-01', null, null, 'month', 'graphite', '')
    expect(occurrences([close], '2026-12-31', '2027-01-01')).toEqual([
      { key: 'm3@2026-12-29', event: close, day: '2026-12-29', endDay: '2026-12-31', span: 3 },
    ])
  })
})

describe('AC-10102.5 byDay 차례', () => {
  const day = '2026-12-07'
  const occ = (event: ScheduleEvent, start = event.startDay) => occurrences([event], start, start).find((o) => o.day === start)!

  it('AC-10102.5: 하루 종일 → 긴 것 → 시작 날 이른 것 → 시작 시각 → 제목(ko) → key 차례다', () => {
    const longBar = ev('a1', '연말정산', '2026-12-06', '2026-12-09', null, null, 'none', 'banana', '') // 4일
    const earlyBar = ev('a2', '서류 받기', '2026-12-06', '2026-12-07', null, null, 'none', 'banana', '') // 2일, 6일 시작
    const lateBar = ev('a3', '가나 서류', '2026-12-07', '2026-12-08', null, null, 'none', 'banana', '') // 2일, 7일 시작
    const single = ev('a4', '휴진', day, null, null, null, 'none', 'graphite', '')
    const eight = ev('t1', '하하', day, null, '08:00', '08:30', 'none', 'peacock', '')
    const nineB = ev('t2', '나 회의', day, null, '09:00', '09:30', 'none', 'peacock', '')
    const nineA = ev('t3', '가 회의', day, null, '09:00', '10:00', 'none', 'peacock', '')
    const nineA2 = ev('t4', '가 회의', day, null, '09:00', '09:30', 'none', 'peacock', '')
    const list = [nineB, single, eight, lateBar, nineA2, earlyBar, nineA, longBar].map((e) => occ(e))
    expect([...list].sort(byDay).map((o) => o.event.id)).toEqual(['a1', 'a2', 'a3', 'a4', 't1', 't3', 't4', 't2'])
  })
})

describe('AC-10102.6 weekLanes', () => {
  const december = occurrences(EVENTS, '2026-11-30', '2027-01-03')

  it('AC-10102.6: 회차마다 { key, s, e, lane, cutLeft, cutRight }이고 겹치지 않는 가장 낮은 줄에 놓인다', () => {
    const { placed, more } = weekLanes(december, '2026-12-07')
    const at = (key: string) => placed.find((p) => p.key === key)
    expect(at('e5@2026-12-07')).toEqual({ key: 'e5@2026-12-07', s: 0, e: 2, lane: 0, cutLeft: false, cutRight: false })
    expect(at('e1@2026-12-07')).toEqual({ key: 'e1@2026-12-07', s: 0, e: 0, lane: 1, cutLeft: false, cutRight: false })
    expect(at('e6@2026-12-07')?.lane).toBe(2)
    expect(at('e7@2026-12-07')?.lane).toBe(3)
    // 8일: 0줄은 연말정산 막대가 쓰고 있다
    expect(at('e8@2026-12-08')?.lane).toBe(1)
    expect(at('e9@2026-12-08')?.lane).toBe(2)
    // 10일: 막대가 끝나 0줄이 빈다. 하루 종일(청구 마감)이 먼저
    expect(at('e11@2026-12-10')?.lane).toBe(0)
    expect(at('e12@2026-12-10')?.lane).toBe(1)
    expect(more).toEqual([0, 0, 0, 0, 0, 0, 0])
  })

  it('AC-10102.6: 그 주와 겹치는 회차만 놓고 차례는 byDay다', () => {
    const { placed } = weekLanes(december, '2026-12-07')
    expect(placed.map((p) => p.key)).toEqual([
      'e5@2026-12-07',
      'e11@2026-12-10',
      'e1@2026-12-07',
      'e6@2026-12-07',
      'e7@2026-12-07',
      'e8@2026-12-08',
      'e9@2026-12-08',
      'e10@2026-12-09',
      'e12@2026-12-10',
      'e13@2026-12-11',
      'e14@2026-12-12',
    ])
  })

  it('AC-10102.6: 주 밖으로 이어지면 잘린 쪽을 표시한다', () => {
    const cross = occurrences([ev('x1', '연휴 당직', '2026-12-05', '2026-12-09', null, null, 'none', 'tomato', '')], '2026-11-30', '2026-12-13')
    expect(weekLanes(cross, '2026-11-30').placed).toEqual([{ key: 'x1@2026-12-05', s: 5, e: 6, lane: 0, cutLeft: false, cutRight: true }])
    expect(weekLanes(cross, '2026-12-07').placed).toEqual([{ key: 'x1@2026-12-05', s: 0, e: 2, lane: 0, cutLeft: true, cutRight: false }])
    expect(weekLanes(cross, '2026-12-14').placed).toEqual([])
  })

  it('AC-10102.6: maxLanes 3이면 넷째 줄부터 숨기고 날마다 숨긴 수를 준다(12월 14일 +2개 더)', () => {
    const { placed, more } = weekLanes(december, '2026-12-14', 3)
    expect(more).toEqual([2, 0, 0, 0, 0, 0, 0])
    const monday = placed.filter((p) => p.s === 0)
    expect(monday.map((p) => p.key)).toEqual(['e1@2026-12-14', 'e15@2026-12-14', 'e16@2026-12-14'])
    expect(placed.every((p) => p.lane < 3)).toBe(true)
  })

  it('AC-10102.6: 숨긴 여러 날 막대는 덮는 날마다 센다', () => {
    const bars = occurrences(
      [
        ev('b1', '막대 가', '2026-12-07', '2026-12-09', null, null, 'none', 'sage', ''),
        ev('b2', '막대 나', '2026-12-07', '2026-12-09', null, null, 'none', 'sage', ''),
        ev('b3', '막대 다', '2026-12-07', '2026-12-08', null, null, 'none', 'sage', ''),
        ev('b4', '막대 라', '2026-12-08', '2026-12-10', null, null, 'none', 'sage', ''),
      ],
      '2026-12-07',
      '2026-12-13',
    )
    const { placed, more } = weekLanes(bars, '2026-12-07', 3)
    // byDay: 사흘짜리(b1·b2·b4)가 이틀짜리(b3)보다 먼저 줄을 잡는다
    expect(placed.map((p) => [p.key, p.lane])).toEqual([
      ['b1@2026-12-07', 0],
      ['b2@2026-12-07', 1],
      ['b4@2026-12-08', 2],
    ])
    // 이틀짜리 b3는 넷째 줄이라 숨고, 덮는 이틀(7·8일)에 센다
    expect(more).toEqual([1, 1, 0, 0, 0, 0, 0])
  })

  it('AC-10102.6: maxLanes가 없으면 모두 놓는다', () => {
    const { placed, more } = weekLanes(december, '2026-12-14')
    expect(placed.filter((p) => p.s === 0).map((p) => p.lane)).toEqual([0, 1, 2, 3, 4])
    expect(more).toEqual([0, 0, 0, 0, 0, 0, 0])
  })
})

describe('AC-10102.6 dayList', () => {
  const december = occurrences(EVENTS, '2026-11-30', '2027-01-03')

  it('AC-10102.6: 그날을 덮는 회차를 byDay 차례로 준다(+N개 더 판)', () => {
    expect(keys(dayList(december, '2026-12-14'))).toEqual(['e1@2026-12-14', 'e15@2026-12-14', 'e16@2026-12-14', 'e17@2026-12-14', 'e18@2026-12-14'])
    expect(keys(dayList(december, '2026-12-08'))).toEqual(['e5@2026-12-07', 'e8@2026-12-08', 'e9@2026-12-08'])
    expect(dayList(december, '2026-12-13')).toEqual([])
  })
})

describe('AC-10102.7 timedPlaces', () => {
  const december = occurrences(EVENTS, '2026-11-30', '2027-01-03')

  it('AC-10102.7: 그날 시작하는 시간 일정만 layoutDay로 나란히 놓는다', () => {
    const places = timedPlaces(december, '2026-12-08')
    expect([...places.keys()]).toEqual(['e8@2026-12-08', 'e9@2026-12-08'])
    expect(places.get('e8@2026-12-08')).toEqual({ col: 0, cols: 2, span: 1 })
    expect(places.get('e9@2026-12-08')).toEqual({ col: 1, cols: 2, span: 1 })
    expect(places).toEqual(
      layoutDay([
        { key: 'e8@2026-12-08', start: 900, len: 60 },
        { key: 'e9@2026-12-08', start: 930, len: 30 },
      ]),
    )
  })

  it('AC-10102.7: 하루 종일·다른 날 일정은 빠진다', () => {
    const places = timedPlaces(december, '2026-12-07')
    expect([...places.keys()].sort()).toEqual(['e1@2026-12-07', 'e6@2026-12-07', 'e7@2026-12-07'])
    expect(places.has('e5@2026-12-07')).toBe(false)
    expect(timedPlaces(december, '2026-12-25').size).toBe(0)
  })
})

// ── AC-10102.8 소스 글자 ─────────────────────────────────────

const ROOT = process.cwd()
const DIR = 'src/lib/schedule'
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
// 시험 파일·시험 자료(*.test.*)는 빼고 본다
const codeFiles = () =>
  readdirSync(join(ROOT, DIR))
    .filter((name) => /\.(?:[cm]?[jt]sx?)$/.test(name) && !/\.test\./.test(name))
    .map((name) => `${DIR}/${name}`)
// 주석은 뺀다('https://'처럼 글자 안의 //는 앞 글자가 ':'라 남는다)
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
const SPECIFIER = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*(['"`])([^'"`\n]+)\1/g
const specifiers = (code: string) => [...withoutComments(code).matchAll(SPECIFIER)].map((m) => m[2])
const BLOCKED_PACKAGE = /^(?:@supabase\/|react(?:-dom)?(?:\/|$)|next(?:\/|$))/
const BLOCKED_SRC = /^(?:lib\/storage|lib\/supabase|lib\/auth|components|app|workers)(?:\/|$)/
// src 안 경로('lib/storage/schedule'처럼). 꾸러미 이름이면 null
function srcPathOf(spec: string): string | null {
  if (spec.startsWith('@/')) return spec.slice(2)
  if (!spec.startsWith('./') && !spec.startsWith('../')) return null
  const joined = posix.normalize(posix.join(DIR, spec))
  return joined.startsWith('src/') ? joined.slice('src/'.length) : null
}
const blockedImports = (code: string) =>
  specifiers(code).filter((spec) => {
    if (BLOCKED_PACKAGE.test(spec)) return true
    const path = srcPathOf(spec)
    return path !== null && BLOCKED_SRC.test(path)
  })
const BLOCKED_WORDS = /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|cookie|console)\b|\bDate\.now\b|\bnew\s+Date\b/g
const blockedWords = (code: string) => withoutComments(code).match(BLOCKED_WORDS) ?? []

describe('AC-10102.8 src/lib/schedule는 순수 함수만 둔다', () => {
  it('AC-10102.8: 검사 규칙이 잡아야 할 것을 잡고 허용한 것은 잡지 않는다', () => {
    for (const line of [
      "import { createClient } from '@supabase/supabase-js'",
      "import { useState } from 'react'",
      "import Link from 'next/link'",
      "import { listSchedule } from '@/lib/storage/schedule'",
      "import { x } from '../storage/schedule'",
      "import { supabaseBrowser } from '@/lib/supabase/client'",
      "import { Icon } from '@/components/schedule/icons'",
    ])
      expect(blockedImports(line), line).not.toEqual([])
    for (const line of [
      "import { addDays } from '@/lib/analytics/dates'",
      "import { layoutDay } from '@/lib/calendar/layout'",
      "import { privacyProblem } from '@/lib/worklog/notes'",
      "import type { Draft } from '@/types/schedule'",
      "import { occurrences } from './expand'",
      "// import { x } from '@/lib/storage/schedule'",
    ])
      expect(blockedImports(line), line).toEqual([])
    for (const line of ['await fetch(url)', 'localStorage.getItem(k)', 'console.log(x)', 'const now = new Date()', 'Date.now()'])
      expect(blockedWords(line), line).not.toEqual([])
    for (const line of ['/* fetch는 쓰지 않는다 */ const a = 1', "const href = 'https://example.com' // console 아님", 'const prefetch = 1'])
      expect(blockedWords(line), line).toEqual([])
  })

  it('AC-10102.8: 폴더에 순수 함수 파일 셋이 있다', () => {
    expect(codeFiles().sort()).toEqual([`${DIR}/draft.ts`, `${DIR}/expand.ts`, `${DIR}/text.ts`])
  })

  it('AC-10102.8: React·Next·supabase·lib/storage·화면 코드를 불러오지 않는다', () => {
    const found = codeFiles().flatMap((file) => blockedImports(read(file)).map((spec) => `${file}: ${spec}`))
    expect(found).toEqual([])
  })

  it('AC-10102.8: 네트워크·브라우저 저장소·console·시계를 쓰지 않는다', () => {
    const found = codeFiles().flatMap((file) => blockedWords(read(file)).map((word) => `${file}: ${word}`))
    expect(found).toEqual([])
  })
})
