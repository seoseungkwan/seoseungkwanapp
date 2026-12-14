import { describe, expect, it } from 'vitest'
import { ERRORS } from '@/lib/errors'
import type { KakaoMsg, KakaoPerson, KakaoState } from '@/types/kakao'
import { countDone, isLive, isTestText, logSummary, MODE_CHIP, maskName, phoneView, phonesOf, STAGE_LABEL, stateView, waitDay, waitGroups, waitTiles, whoView } from './view'

// 카톡알림 화면 셈(spec kakao-alimtalk REQ-11302·REQ-11304, design.md 3-1 view.ts · 4절).
// 이름 · 번호 · 차트번호는 모두 지어낸 값. 오늘 = 2026-12-14(월) 14:20 한국 시각(시안과 같음)

const NOW = new Date('2026-12-14T14:20:00+09:00')
const SETTINGS = { preAt: '20:00', dayAt: '08:00', dayLimit: 300 }
const PRE = '2026-12-14T11:00:00+00:00' // 오늘 20:00
const DAY = '2026-12-14T23:00:00+00:00' // 내일 08:00
const VISIT = '2026-12-15' // 고른 오실 날(내일)

let no = 0
function msg(over: Partial<KakaoMsg> = {}): KakaoMsg {
  const chart = over.chart === undefined ? '1042' : over.chart
  const name = over.name === undefined ? '김하늘' : over.name
  no += 1
  return {
    id: `00000000-0000-4000-8000-${String(no).padStart(12, '0')}`,
    person: chart === null ? `n:${name}` : `c:${chart}`,
    day: '2026-12-15',
    stage: 'pre',
    start: 600,
    kinds: '도수',
    template: 'pre',
    dueAt: PRE,
    state: 'wait',
    why: null,
    type: null,
    code: null,
    doneAt: null,
    apptId: `10000000-0000-4000-8000-${String(no).padStart(12, '0')}`,
    ...over,
    chart,
    name,
  }
}
const person = (chart: string, over: Partial<KakaoPerson> = {}): KakaoPerson => ({ chart, name: '김하늘', mask: '010-****-1101', kind: 'm', ...over })

const PEOPLE: [string, string, number][] = [
  ['김하늘', '1042', 600],
  ['박서준', '2213', 660],
  ['임태오', '3388', 1050],
]
// 시안의 보낼 줄: 오늘 20:00 전날 넷(신환 강민재 포함) · 내일 08:00 당일 셋
const PRE_ROWS = [...PEOPLE.map(([name, chart, start]) => msg({ name, chart, start })), msg({ name: '강민재', chart: null, start: 900 })]
const DAY_ROWS = PEOPLE.map(([name, chart, start]) => msg({ name, chart, start, stage: 'day', template: 'day', dueAt: DAY }))

describe('AC-11302.2 묶음 나누기', () => {
  it('AC-11302.2: 같은 보낼 때 + 같은 단계를 한 묶음으로 이른 차례로 놓고 제목 · 옆 글이 시안 글이다', () => {
    const groups = waitGroups([...DAY_ROWS, ...PRE_ROWS].reverse(), null, NOW, VISIT)
    expect(groups.map((g) => [g.stage, g.title, g.note, g.count, g.need])).toEqual([
      ['pre', '오늘 20:00에 보낼 전날 안내', '4건 · 번호 필요 1명', 4, 1],
      ['day', '내일 08:00에 보낼 당일 안내', '3건', 3, 0],
    ])
    expect(groups[0]!.rows.map((m) => m.name)).toEqual(['김하늘', '박서준', '강민재', '임태오']) // 예약 시각 차례
    expect(new Set(groups.map((g) => g.key)).size).toBe(2)
  })

  it('AC-11302.2: 같은 때라도 단계가 다르면 다른 묶음이고, 설정 시각을 바꾸기 전 줄은 옛 시각 묶음으로 남는다', () => {
    const groups = waitGroups(
      [msg({ dueAt: DAY }), msg({ stage: 'day', dueAt: DAY }), msg({ dueAt: '2026-12-14T19:30:00+09:00' }), msg({ stage: 'one', dueAt: PRE })],
      null,
      NOW,
      VISIT,
    )
    expect(groups.map((g) => g.title)).toEqual([
      '오늘 19:30에 보낼 전날 안내',
      '오늘 20:00에 보낼 예정일 안내',
      '내일 08:00에 보낼 전날 안내',
      '내일 08:00에 보낼 당일 안내',
    ])
  })

  it('AC-11302.2: 고른 오실 날의 줄만 보인다. 같은 때에 나가도 다른 날 오실 분은 빠진다', () => {
    const far = msg({ dueAt: '2026-12-17T20:00:00+09:00', day: '2026-12-18' })
    const farDay = msg({ dueAt: '2026-12-18T08:00:00+09:00', day: '2026-12-18', stage: 'day' })
    const now = msg({ dueAt: PRE, day: '2026-12-18', stage: 'one' })
    const all = [farDay, far, now, ...PRE_ROWS]
    const titles = (day: string) => waitGroups(all, null, NOW, day).map((g) => g.title)
    expect(titles(VISIT)).toEqual(['오늘 20:00에 보낼 전날 안내'])
    expect(titles('2026-12-18')).toEqual(['오늘 20:00에 보낼 예정일 안내', '12월 17일 20:00에 보낼 전날 안내', '12월 18일 08:00에 보낼 당일 안내'])
    expect(titles('2026-12-16')).toEqual([])
  })

  it('AC-11302.2: 끝난 줄 · 취소한 줄은 빼고, 보내지 않기를 누른 줄은 시각 전이면 표에 남되 건수에 안 센다', () => {
    const done: KakaoState[] = ['rec', 'sent', 'arrived', 'fail', 'unsure', 'late', 'held', 'cancel']
    const skipped = msg({ state: 'skip', start: 610 })
    const groups = waitGroups([...done.map((state) => msg({ state })), skipped, msg(), msg({ state: 'going', start: 620 })], null, NOW, VISIT)
    expect(groups).toHaveLength(1)
    expect(groups[0]!.rows.map((m) => m.state)).toEqual(['wait', 'skip', 'going'])
    expect(groups[0]!.count).toBe(2)
    // 시각이 지난 보내지 않기 줄은 되돌릴 수 없어 빠진다
    expect(waitGroups([msg({ state: 'skip', dueAt: '2026-12-14T08:00:00+09:00' })], null, NOW, VISIT)).toEqual([])
  })

  it('AC-11302.2: 이 PC에 번호를 넣은 신환은 번호 필요에서 빠진다', () => {
    const phones = phonesOf([], [{ apptId: PRE_ROWS[3]!.apptId!, mask: '010-****-7777' }])
    expect(waitGroups(PRE_ROWS, phones, NOW, VISIT)[0]!.note).toBe('4건')
  })
})

describe('AC-11302.7 처음 보이는 오실 날', () => {
  const on = (day: string, over: Partial<KakaoMsg> = {}) => msg({ day, stage: 'day', dueAt: `${day}T08:00:00+09:00`, ...over })

  it('AC-11302.7: 남은 줄 가운데 가장 이른 오실 날이다. 오늘 08:00 전이면 오늘, 지나면 다음 날이고, 남은 줄이 없으면 null이다', () => {
    const list = [on('2026-12-17'), on('2026-12-15'), on('2026-12-14')]
    expect(waitDay(list, new Date('2026-12-14T07:50:00+09:00'))).toBe('2026-12-14')
    const later = [on('2026-12-17'), on('2026-12-15'), on('2026-12-14', { state: 'rec' })]
    expect(waitDay(later, NOW)).toBe('2026-12-15')
    expect(waitDay([on('2026-12-17')], NOW)).toBe('2026-12-17')
    expect(waitDay([], NOW)).toBeNull()
  })

  it('AC-11302.7: 만들자마자 처리되는 확정 안내 · 시험 줄과 지난 날 줄로는 날이 바뀌지 않는다', () => {
    const soon = [on('2026-12-14', { stage: 'ok', dueAt: NOW.toISOString() }), on('2026-12-14', { stage: 'test', state: 'going' }), on('2026-12-13')]
    expect(waitDay([...soon, on('2026-12-16')], NOW)).toBe('2026-12-16')
    expect(waitDay(soon, NOW)).toBeNull()
  })
})

describe('AC-11302.9 예정일이 지난 분의 줄', () => {
  const late = (over: Partial<KakaoMsg> = {}) => msg({ day: '2026-10-08', stage: 'late', template: 'late', start: null, kinds: null, name: null, apptId: null, dueAt: DAY, ...over })

  it('AC-11302.9: 오실 날이 보낼 날보다 앞이면 보낼 날의 표에 있다. 보이지 않는 대기 줄이 없다', () => {
    const rows = [late(), late({ chart: '587', dueAt: PRE }), ...PRE_ROWS]
    expect(waitGroups(rows, null, NOW, '2026-12-15').map((g) => [g.title, g.count])).toEqual([
      ['오늘 20:00에 보낼 전날 안내', 4],
      ['내일 08:00에 보낼 지난 예정일 안내', 1],
    ])
    expect(waitGroups(rows, null, NOW, '2026-12-14').map((g) => g.title)).toEqual(['오늘 20:00에 보낼 지난 예정일 안내'])
    expect(waitGroups(rows, null, NOW, '2026-10-08')).toEqual([])
  })

  it('AC-11302.9: 오늘이 예정일인 분을 내일 보내기로 한 줄도 내일 표에 있다', () => {
    const row = msg({ day: '2026-12-14', stage: 'one', dueAt: DAY })
    expect(waitGroups([row], null, NOW, '2026-12-15').map((g) => g.title)).toEqual(['내일 08:00에 보낼 예정일 안내'])
    expect(waitGroups([row], null, NOW, '2026-12-14')).toEqual([])
  })

  it('AC-11302.9: 처음 보이는 날도 보낼 날로 센다', () => {
    expect(waitDay([late()], NOW)).toBe('2026-12-15')
    expect(waitDay([late({ dueAt: PRE }), ...PRE_ROWS], NOW)).toBe('2026-12-14')
  })
})

describe('AC-11302.1 요약 네 칸', () => {
  it('AC-11302.1: 시안 글 그대로 네 칸이다', () => {
    expect(waitTiles({ msgs: [...PRE_ROWS, ...DAY_ROWS], phones: null, done: 30, settings: SETTINGS, now: NOW, day: VISIT })).toEqual([
      { label: '오늘 20:00', value: '4', unit: '건', sub: '내일 오실 분 · 전날 안내', warn: false },
      { label: '내일 08:00', value: '3', unit: '건', sub: '내일 오실 분 · 당일 안내', warn: false },
      { label: '번호가 필요한 분', value: '1', unit: '명', sub: '신환이라 비트에 번호가 없어요', warn: true },
      { label: '오늘 기록한 수', value: '30', unit: '/ 300건', sub: '300건을 넘으면 저절로 멈춰요', warn: false },
    ])
  })

  it('AC-11302.1: 고른 날의 전날 · 당일 시각에 그날 줄만 센다. 그날 줄이 없으면 설정 시각에 0건이다', () => {
    const base = { msgs: [...PRE_ROWS, ...DAY_ROWS], phones: null, done: 0, settings: { ...SETTINGS, dayLimit: 1000 }, now: NOW }
    expect(waitTiles({ ...base, day: '2026-12-18' }).map((t) => [t.label, t.value, t.sub, t.warn])).toEqual([
      ['12월 17일 20:00', '0', '12월 18일 오실 분 · 전날 안내', false],
      ['12월 18일 08:00', '0', '12월 18일 오실 분 · 당일 안내', false],
      ['번호가 필요한 분', '0', '신환이라 비트에 번호가 없어요', false],
      ['오늘 기록한 수', '0', '1,000건을 넘으면 저절로 멈춰요', false],
    ])
    // 설정 시각을 바꾸기 전에 만든 줄은 그 줄의 때로 적는다
    const old = msg({ dueAt: '2026-12-17T19:00:00+09:00', day: '2026-12-18' })
    expect(waitTiles({ ...base, msgs: [old], day: '2026-12-18' })[0]).toMatchObject({ label: '12월 17일 19:00', value: '1' })
  })

  it('AC-11302.1: 시각이 지나 남은 줄이 없는 칸은 `시각 지남`이 붙는다(0건을 예약이 없는 것으로 읽지 않게)', () => {
    const night = { msgs: DAY_ROWS, phones: null, done: 4, settings: SETTINGS, now: new Date('2026-12-14T21:00:00+09:00'), day: VISIT }
    expect(
      waitTiles(night)
        .slice(0, 2)
        .map((t) => [t.label, t.value, t.sub]),
    ).toEqual([
      ['오늘 20:00', '0', '내일 오실 분 · 전날 안내 · 시각 지남'],
      ['내일 08:00', '3', '내일 오실 분 · 당일 안내'],
    ])
    // 시각이 지났어도 아직 처리되지 않은 줄이 있으면 그 수를 그대로 적는다
    expect(waitTiles({ ...night, msgs: PRE_ROWS })[0]).toMatchObject({ value: '4', sub: '내일 오실 분 · 전날 안내' })
  })

  it('AC-11302.1: 번호가 필요한 분은 사람 수다(전날 · 당일 두 줄이어도 한 분)', () => {
    const both = [msg({ name: '강민재', chart: null }), msg({ name: '강민재', chart: null, stage: 'day', dueAt: DAY })]
    expect(waitTiles({ msgs: both, phones: null, done: 0, settings: SETTINGS, now: NOW, day: VISIT })[2]).toMatchObject({ value: '1', warn: true })
  })

  it('AC-11302.1: countDone은 그날(한국 날짜) 끝난 줄만 센다(취소 · 보내지 않기 · 늦음 · 멈춤 빼고)', () => {
    const at = (state: KakaoState, doneAt: string | null) => msg({ state, doneAt })
    const list = [
      at('rec', '2026-12-13T15:00:00Z'), // 14일 00:00
      at('rec', '2026-12-13T14:59:00Z'), // 13일 23:59
      at('sent', '2026-12-14T01:00:00Z'),
      at('arrived', '2026-12-14T01:00:00Z'),
      at('fail', '2026-12-14T01:00:00Z'),
      at('unsure', '2026-12-14T01:00:00Z'),
      at('cancel', '2026-12-14T01:00:00Z'),
      at('skip', null),
      at('late', '2026-12-14T01:00:00Z'),
      at('held', '2026-12-14T01:00:00Z'),
      at('wait', null),
    ]
    expect(countDone(list, '2026-12-14')).toBe(5)
  })
})

describe('AC-11302.1 · AC-11302.2 받는 분 · 휴대폰 칸', () => {
  it('AC-11302.2: 비트 PC가 아니면 차트번호 있는 줄은 비트 PC에서 보여요, 신환만 번호 없음(번호 필요)이다', () => {
    expect(phoneView(msg(), null)).toEqual({ text: '비트 PC에서 보여요', missing: false, need: false })
    expect(phoneView(msg({ chart: null }), null)).toEqual({ text: '번호 없음', missing: true, need: true })
  })

  it('AC-11302.2: 비트 PC면 가린 번호, 비트에 번호가 없으면 번호 없음, 아직 안 온 차트는 —다', () => {
    const phones = phonesOf([person('1042'), person('2213', { mask: '', kind: 'n' }), person('76', { mask: '051-***-1105', kind: 't' })], [])
    expect(phoneView(msg(), phones)).toEqual({ text: '010-****-1101', missing: false, need: false })
    expect(phoneView(msg({ chart: '76' }), phones)).toEqual({ text: '051-***-1105', missing: false, need: false })
    // 번호 넣기는 신환(차트번호 없는 줄)만이라 '번호 필요'로 세지 않는다
    expect(phoneView(msg({ chart: '2213' }), phones)).toEqual({ text: '번호 없음', missing: true, need: false })
    expect(phoneView(msg({ chart: '999' }), phones)).toEqual({ text: '—', missing: false, need: false })
  })

  it('AC-11302.2: 신환은 이 PC에 넣은 번호가 있으면 그 가린 번호다', () => {
    const row = msg({ chart: null })
    expect(phoneView(row, phonesOf([], [{ apptId: row.apptId!, mask: '010-****-7777' }]))).toEqual({ text: '010-****-7777', missing: false, need: false })
    expect(phoneView(row, phonesOf([], []))).toEqual({ text: '번호 없음', missing: true, need: true })
    expect(phoneView({ ...row, apptId: null }, phonesOf([], []))).toMatchObject({ need: true })
  })

  it('AC-11302.2: 받는 분은 이름 + 차트 번호 | 신환이고, 이름 없는 줄은 비트 이름 또는 차트 2204다', () => {
    expect(whoView(msg(), null)).toEqual({ name: '김하늘', sub: '차트 1042' })
    expect(whoView(msg({ name: '강민재', chart: null }), null)).toEqual({ name: '강민재', sub: '신환' })
    const one = msg({ name: null, chart: '2204', stage: 'one' })
    expect(whoView(one, null)).toEqual({ name: '차트 2204', sub: '' })
    expect(whoView(one, phonesOf([person('2204', { name: '박민서' })], []))).toEqual({ name: '박민서', sub: '차트 2204' })
    expect(whoView(one, phonesOf([person('2204', { name: '' })], []))).toEqual({ name: '차트 2204', sub: '' })
  })
})

describe('AC-11304.2 기록 요약', () => {
  it('AC-11304.2: 이번 주 기록만 n건 · 시험 문자 · 실패 · 취소 · 쓴 돈 글이 시안 그대로고 굵은 두 자리가 홀수 자리다', () => {
    const list = [
      ...Array.from({ length: 138 }, () => msg({ state: 'rec' })),
      msg({ state: 'arrived', type: 'LMS' }),
      msg({ state: 'fail', code: 'E-KAKAO-MONEY' }),
      ...Array.from({ length: 4 }, () => msg({ state: 'cancel', why: 'cancel' })),
      msg({ state: 'wait' }),
    ]
    const text = logSummary('이번 주', list)
    expect(text.join('')).toBe('이번 주 기록만 138건 · 시험 문자 1건 · 실패 1건 · 취소 4건 · 쓴 돈 45원 (부가세 별도)')
    expect(text.filter((_, i) => i % 2 === 1)).toEqual(['기록만 138건', '45원'])
  })

  it('AC-11304.2: 쓴 돈은 나간 시험 문자만 SMS 18원 · LMS 45원으로 더한 정수다(실패 · 확인 못 함은 안 센다)', () => {
    const list = [
      ...Array.from({ length: 100 }, () => msg({ state: 'sent', type: 'SMS' })),
      msg({ state: 'arrived', type: 'LMS' }),
      msg({ state: 'sent', type: null }),
      msg({ state: 'fail', type: 'LMS' }),
      msg({ state: 'unsure', type: 'LMS' }),
    ]
    expect(logSummary('오늘', list).join('')).toBe('오늘 기록만 0건 · 시험 문자 102건 · 실패 1건 · 취소 0건 · 쓴 돈 1,845원 (부가세 별도)')
  })

  it('AC-11326.3: 카톡으로 간 줄은 13원으로 쓴 돈에 더하고 시험 카톡으로 따로 센다(나간 카톡이 없으면 글이 전과 같다)', () => {
    const list = [msg({ state: 'arrived', type: 'ATA' }), msg({ state: 'sent', type: 'ATA' }), msg({ state: 'arrived', type: 'LMS' }), msg({ state: 'fail', type: 'ATA' })]
    const text = logSummary('오늘', list)
    expect(text.join('')).toBe('오늘 기록만 0건 · 시험 카톡 2건 · 시험 문자 1건 · 실패 1건 · 취소 0건 · 쓴 돈 71원 (부가세 별도)')
    expect(text.filter((_, i) => i % 2 === 1)).toEqual(['기록만 0건', '71원'])
  })
})

describe('AC-11304.3 상태 → 결과 · 설명(design.md 4절 표)', () => {
  it.each([
    [{ state: 'rec' }, 'warning', '기록만', '시험 중이라 보내지 않았어요'],
    [{ state: 'rec', why: 'me-cap' }, 'warning', '기록만', '시험은 하루 10건까지라 기록만 남겼어요'],
    [{ state: 'sent', type: 'SMS' }, 'positive', '문자 보냄', '시험 문자 · 18원'],
    [{ state: 'arrived', type: 'LMS' }, 'positive', '문자 도착', '시험 문자 · 45원'],
    [{ state: 'sent', type: null }, 'positive', '문자 보냄', '시험 문자'],
    [{ state: 'sent', type: 'ATA' }, 'positive', '카톡 보냄', '시험 카톡 · 13원'], // AC-11326.3
    [{ state: 'arrived', type: 'ATA' }, 'positive', '카톡 도착', '시험 카톡 · 13원'], // AC-11326.3
    [{ state: 'fail', code: 'E-KAKAO-TALK' }, 'negative', '실패', '카톡을 보내지 못했어요. 시험 번호가 카톡을 쓰는 번호인지, 문구 탭에 통과한 문구가 이어져 있는지 확인해 주세요'],
    [{ state: 'fail', code: 'E-KAKAO-MONEY' }, 'negative', '실패', '솔라피에 남은 돈이 없어요. 충전한 뒤 다시 보내 주세요'],
    [{ state: 'unsure' }, 'warning', '확인 못 함', '보냈는지 확인하지 못했어요. 다시 보내지 않았어요'],
    [{ state: 'late' }, 'neutral', '늦음', '보낼 시각에서 2시간이 지나 보내지 않았어요'],
    [{ state: 'held' }, 'neutral', '멈춤', '하루 한도로 멈춰서 보내지 않았어요'],
    [{ state: 'skip' }, 'neutral', '보내지 않음', '보내지 않기를 눌렀어요'],
    [{ state: 'cancel', why: 'cancel' }, 'neutral', '취소함', '예약을 취소해서 같이 취소했어요'],
    [{ state: 'cancel', why: 'moved' }, 'neutral', '취소함', '예약을 옮겨서 새 날짜로 다시 맞췄어요'],
    [{ state: 'cancel', why: 'came' }, 'neutral', '취소함', '이미 오셔서 보내지 않았어요'],
    [{ state: 'cancel', why: 'noshow' }, 'neutral', '취소함', '안 오신 예약이라 보내지 않았어요'],
    [{ state: 'cancel', why: 'gone' }, 'neutral', '취소함', '구글 캘린더에서 지워져서 취소했어요'],
    [{ state: 'cancel', why: 'appt' }, 'neutral', '취소함', '예약이 생겨서 예약 안내로 보내요'],
    [{ state: 'cancel', why: 'kind' }, 'neutral', '취소함', '이 종류는 보내지 않기로 했어요'],
  ] as const)('AC-11304.3: %j → %s %s', (over, tone, label, note) => {
    expect(stateView(msg(over))).toEqual({ tone, label, note })
  })

  it('AC-11304.3: 대기 줄은 시험 대기, 번호가 필요하면 번호 필요다(보내는 중도 대기로 보인다)', () => {
    expect(stateView(msg())).toEqual({ tone: 'warning', label: '시험 대기', note: '' })
    expect(stateView(msg({ state: 'going' }))).toEqual({ tone: 'warning', label: '시험 대기', note: '' })
    expect(stateView(msg({ chart: null }), true)).toEqual({ tone: 'negative', label: '번호 필요', note: '' })
  })

  it('AC-11304.3: 모르는 오류 번호 · 까닭이 와도 던지지 않는다', () => {
    const failed = `${ERRORS['E-KAKAO-FAILED'].what}. ${ERRORS['E-KAKAO-FAILED'].fix}`
    expect(stateView(msg({ state: 'fail', code: null })).note).toBe(failed)
    expect(stateView(msg({ state: 'fail', code: 'E-KAKAO-NOPE' })).note).toBe(failed)
    expect(stateView(msg({ state: 'fail', code: 'toString' })).note).toBe(failed)
    expect(stateView(msg({ state: 'cancel', why: 'toString' })).note).toBe('')
    expect(stateView(msg({ state: 'cancel', why: null })).note).toBe('')
  })

  it('AC-11304.3: 문구 칸은 단계 이름이다', () => {
    expect(STAGE_LABEL).toEqual({ ok: '확정 안내', pre: '전날 안내', day: '당일 안내', one: '예정일 안내', late: '지난 예정일 안내', test: '시험', send: '명단에서 보냄' })
  })

  it('AC-11304.3: 시험 번호로 간 줄은 보냄 · 도착 · 실패 · 확인 못 함 · 시험 문자다', () => {
    for (const state of ['sent', 'arrived', 'fail', 'unsure'] as const) expect(isTestText(msg({ state })), state).toBe(true)
    for (const state of ['wait', 'rec', 'late', 'held', 'cancel', 'skip'] as const) expect(isTestText(msg({ state })), state).toBe(false)
    expect(isTestText(msg({ stage: 'test', state: 'late' }))).toBe(true)
  })
})

describe('AC-11304.3 이름 가리기(화면 미리 보기용, 도우미와 같은 꼴)', () => {
  it.each([
    ['김하늘', '김○늘'],
    ['김하', '김○'],
    ['남궁하늘', '남○○늘'],
    ['김', '○'],
    ['  김하늘 ', '김○늘'],
    ['', '○○'],
  ])('AC-11304.3: %s → %s', (name, masked) => {
    expect(maskName(name)).toBe(masked)
  })
})

describe('AC-15006.1 환자에게 보낸 줄(stage send)', () => {
  const send = (over: Partial<KakaoMsg> = {}) => msg({ stage: 'send', name: null, start: null, kinds: null, apptId: null, type: 'ATA', state: 'arrived', doneAt: PRE, ...over })

  it("AC-15006.1: 시험이 아니라 '카톡' · 13원이다", () => {
    expect(stateView(send())).toEqual({ tone: 'positive', label: '카톡 도착', note: '카톡 · 13원' })
    expect(stateView(send({ state: 'sent' }))).toEqual({ tone: 'positive', label: '카톡 보냄', note: '카톡 · 13원' })
    expect(stateView(send({ state: 'going', type: null }))).toEqual({ tone: 'warning', label: '보내는 중', note: '' })
    expect(stateView(send({ state: 'fail', code: 'E-KAKAO-NOTALK' })).note).toBe('카톡을 안 쓰는 번호예요. [명단 복사]로 문자를 보내 주세요')
    expect(stateView(send({ state: 'fail', code: 'E-KAKAO-LIMIT' })).note).toBe('오늘 보낼 수 있는 수를 다 썼어요. 내일 다시 보내 주세요. 켠 첫날은 5명까지예요')
    for (const state of ['sent', 'arrived', 'fail', 'unsure'] as const) expect(isTestText(send({ state })), state).toBe(false)
    expect(whoView(send(), phonesOf([person('1042')], []))).toEqual({ name: '김하늘', sub: '차트 1042' })
    expect(STAGE_LABEL.send).toBe('명단에서 보냄')
  })

  it("AC-15006.1: 요약은 '카톡 n건'을 시험 카톡과 따로 세고 쓴 돈에 더한다", () => {
    const list = [send(), send({ state: 'sent' }), send({ state: 'fail', type: null }), msg({ stage: 'test', state: 'arrived', type: 'ATA' }), msg({ state: 'rec' })]
    expect(logSummary('오늘', list).join('')).toBe('오늘 기록만 1건 · 카톡 2건 · 시험 카톡 1건 · 시험 문자 0건 · 실패 1건 · 취소 0건 · 쓴 돈 39원 (부가세 별도)')
  })

  it('AC-15006.1: 보낼 카톡 목록 · 오늘 기록한 수(저절로 만든 줄의 한도)에는 들지 않는다', () => {
    const going = send({ state: 'going', doneAt: null, type: null })
    expect(waitGroups([going], null, NOW, VISIT)).toEqual([])
    expect(waitDay([going], NOW)).toBeNull()
    expect(countDone([send()], '2026-12-14')).toBe(0)
  })

  it("AC-15006.1: 방식 칩은 live에서 '시험 중'이라고 하지 않는다", () => {
    expect(MODE_CHIP).toEqual({ rec: '시험 중 · 기록만', me: '시험 중 · 내 번호로만', live: '기록만' })
    expect(isLive({ enabled: true, mode: 'live' })).toBe(true)
    expect(isLive({ enabled: false, mode: 'live' })).toBe(false)
    expect(isLive({ enabled: true, mode: 'me' })).toBe(false)
    expect(isLive(null)).toBe(false)
  })
})
