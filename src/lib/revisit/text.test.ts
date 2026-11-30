import { describe, expect, it } from 'vitest'
import type { RevisitCounts, RevisitRun } from '@/types/revisit'
import {
  RECORD_HEADS,
  REVISIT_TEXT,
  atText,
  atWeekText,
  cameText,
  cardSummary,
  comma,
  dayText,
  doneTail,
  droppedOf,
  failCell,
  failLine,
  failReason,
  firstBatchLine,
  firstCounts,
  firstDoneTail,
  firstLead,
  firstProgress,
  hmText,
  howText,
  lastLine,
  longDayText,
  recordRow,
  remainText,
  runningLine,
  sentOf,
  tileTexts,
} from './text'

// 리비짓 넣기 화면 글(spec revisit-sync design.md 3-2 text.ts · 9절, 시안 글 그대로). 숫자는 모두 지어낸 값이다.
// 굵게 섞인 글(lastLine · firstLead)은 글 조각 목록이다 — 홀수 자리(1, 3, …)가 굵게.

const TODAY = '2026-12-01'

const counts = (over: Partial<RevisitCounts> = {}): RevisitCounts => ({
  picked: 0,
  created: 0,
  updated: 0,
  same: 0,
  noPhone: 0,
  rejected: 0,
  duplicate: 0,
  tagOnly: 0,
  ...over,
})

const run = (over: Partial<RevisitRun> = {}): RevisitRun => ({
  id: 'run-1',
  kind: 'open',
  from: '2026-11-30',
  to: '2026-11-30',
  startedAt: '2026-12-01T08:45:00+09:00',
  beatAt: '2026-12-01T08:47:00+09:00',
  finishedAt: '2026-12-01T08:47:00+09:00',
  stopped: false,
  error: null,
  planned: 64,
  plannedVisit: 43,
  plannedTagOnly: 21,
  batchesTotal: 1,
  batchesDone: 1,
  counts: counts({ picked: 64, created: 9, updated: 52, same: 0, noPhone: 2, rejected: 1, tagOnly: 21 }),
  tagCounts: {},
  ...over,
})

describe('AC-9705.6 천 단위 쉼표', () => {
  it('AC-9705.6 숫자는 천 단위 쉼표다', () => {
    expect(comma(0)).toBe('0')
    expect(comma(7)).toBe('7')
    expect(comma(999)).toBe('999')
    expect(comma(1000)).toBe('1,000')
    expect(comma(6214)).toBe('6,214')
    expect(comma(1_000_000)).toBe('1,000,000')
  })
})

describe('AC-9705.1 날짜 · 시각 글(한국 시각, dates.ts)', () => {
  it('AC-9705.1 시각은 한국 시각 HH:MM · M월 D일 HH:MM · M월 D일 (요일) HH:MM이다', () => {
    expect(hmText('2026-12-01T08:47:00+09:00')).toBe('08:47')
    expect(hmText('2026-11-30T23:47:00.123456+00:00')).toBe('08:47')
    expect(hmText(new Date('2026-11-30T15:05:00Z'))).toBe('00:05')
    expect(atText('2026-11-30T23:47:00Z')).toBe('12월 1일 08:47')
    expect(atWeekText('2026-11-28T04:10:00Z')).toBe('11월 28일 (토) 13:10')
  })

  it('AC-9705.1 읽지 못하는 시각은 빈 글이다', () => {
    expect(hmText('어제')).toBe('')
    expect(atText('')).toBe('')
    expect(atWeekText('x')).toBe('')
  })

  it('AC-9705.1 날은 M월 D일 (요일), 긴 날은 YYYY년 M월 D일이다', () => {
    expect(dayText('2026-11-30')).toBe('11월 30일 (월)')
    expect(dayText('2026-12-06')).toBe('12월 6일 (일)')
    expect(longDayText('2025-12-02')).toBe('2025년 12월 2일')
  })
})

describe('AC-9705.1 어떻게 · 온 날', () => {
  it('AC-9705.1 어떻게 = 그날 처음 열 때 · 저녁 넣기 · 처음 1년 넣기 · 지금 넣기, 멈춘 줄은 뒤에 ` (멈춤)`', () => {
    expect(howText('open')).toBe('그날 처음 열 때')
    expect(howText('evening')).toBe('저녁 넣기')
    expect(howText('first')).toBe('처음 1년 넣기')
    expect(howText('manual')).toBe('지금 넣기')
    expect(howText('first', true)).toBe('처음 1년 넣기 (멈춤)')
  })

  it('AC-9705.1 온 날 = 처음 1년 `지난 1년` · 하루 · `~` 기간 · 기간 없음 `—`', () => {
    expect(cameText({ kind: 'first', from: '2025-12-02', to: TODAY })).toBe('지난 1년')
    expect(cameText({ kind: 'open', from: '2026-11-30', to: '2026-11-30' })).toBe('11월 30일 (월)')
    expect(cameText({ kind: 'open', from: '2026-11-28', to: '2026-11-30' })).toBe('11월 28일 (토) ~ 11월 30일 (월)')
    expect(cameText({ kind: 'open', from: null, to: null })).toBe('—')
  })

  it('AC-9705.1 마지막 넣기 줄: `마지막으로 넣은 때 {때}`(굵게) ` · {어떻게} · ` `{온 날}`(굵게) `에 온 분`', () => {
    expect(lastLine(run())).toEqual(['마지막으로 넣은 때 ', '12월 1일 08:47', ' · 그날 처음 열 때 · ', '11월 30일 (월)', '에 온 분'])
    expect(lastLine(run({ kind: 'first', from: '2025-11-29', to: '2026-11-28', finishedAt: '2026-11-28T04:10:00Z' }))).toEqual([
      '마지막으로 넣은 때 ',
      '11월 28일 13:10',
      ' · 처음 1년 넣기 · ',
      '지난 1년',
      '에 온 분',
    ])
  })

  it('AC-9705.1 기록 없음 · 뒤로 못 넣음 칩 글', () => {
    expect(REVISIT_TEXT.notYet).toBe('아직 넣지 않았어요.')
    expect(REVISIT_TEXT.failedSince).toBe('그 뒤로 못 넣음')
  })
})

describe('AC-9705.5 실패 까닭 표(design.md 9절)', () => {
  it('AC-9705.5 번호마다 까닭 글이고 그 밖은 `오류`다', () => {
    expect(failReason('E-REVISIT-KEY')).toBe('열쇠를 받지 않음')
    expect(failReason('E-REVISIT-IP')).toBe('인터넷 주소가 막힘')
    expect(failReason('E-REVISIT-HOSPITAL')).toBe('리비짓 병원 번호가 맞지 않음')
    expect(failReason('E-REVISIT-BUSY')).toBe('리비짓이 바빴음')
    expect(failReason('E-REVISIT-NET')).toBe('리비짓에 닿지 못함')
    expect(failReason('E-REVISIT-TIMEOUT')).toBe('리비짓 답이 늦음')
    expect(failReason('E-REVISIT-FAILED')).toBe('리비짓이 끝내지 못함')
    expect(failReason('E-REVISIT-TAGS')).toBe('비트에서 꼬리표 조건을 못 봄')
    expect(failReason('E-REVISIT-NOKEY')).toBe('이 PC에 열쇠가 없음')
    expect(failReason('E-BIT-READ-FAILED')).toBe('오류')
    expect(failReason('constructor')).toBe('오류')
  })

  it('AC-9705.5 기록 표 합친 칸은 `넣지 못함 —{까닭} ({번호})`, 끝 줄은 `넣지 못했어요 — {까닭} ({번호})`', () => {
    expect(failCell('E-REVISIT-KEY')).toBe('넣지 못함 —열쇠를 받지 않음 (E-REVISIT-KEY)')
    expect(failCell('E-REVISIT-IP')).toBe('넣지 못함 —인터넷 주소가 막힘 (E-REVISIT-IP)')
    expect(failLine('E-REVISIT-NET')).toBe('넣지 못했어요 — 리비짓에 닿지 못함 (E-REVISIT-NET)')
    expect(failLine('E-HELPER-GONE')).toBe('넣지 못했어요 — 오류 (E-HELPER-GONE)')
  })
})

describe('AC-9705.2 네 칸', () => {
  it('AC-9705.2 보냄 = 새로 + 고침 + 그대로 + 휴대폰 없음 + 안 받음, 뺀 분 = 휴대폰 없음 + 안 받음', () => {
    const c = counts({ created: 9, updated: 52, same: 3, noPhone: 2, rejected: 1, duplicate: 4, picked: 99 })
    expect(sentOf(c)).toBe(67)
    expect(droppedOf(c)).toBe(3)
  })

  it('AC-9705.2 네 칸 글: 보낸 분 · 넣은 분 (새로) · 고친 분 · 뺀 분(노랑)', () => {
    expect(tileTexts(counts({ created: 5961, updated: 0, same: 0, noPhone: 250, rejected: 3, tagOnly: 21 }))).toEqual([
      { label: '보낸 분', value: '6,214', sub: '그 가운데 꼬리표만 바뀐 분 21', warn: false },
      { label: '넣은 분 (새로)', value: '5,961', sub: '리비짓에 처음 생긴 분', warn: false },
      { label: '고친 분', value: '0', sub: '마지막 내원일 · 꼬리표 등을 고침', warn: false },
      { label: '뺀 분', value: '253', sub: '휴대폰 없음 250 · 리비짓이 안 받음 3', warn: true },
    ])
  })
})

describe('AC-9705.4 넣는 중 줄 · 끝 줄', () => {
  it('AC-9705.4 미리 세기 전에는 `넣는 중… 비트에서 읽는 중`이다', () => {
    expect(runningLine(null)).toBe('넣는 중… 비트에서 읽는 중')
  })

  it('AC-9705.4 미리 센 뒤 `넣는 중… 오늘 온 분 {n}명 + 꼬리표가 바뀐 분 {m}명 · 묶음 {k} / {전체}`(k는 지금 보내는 묶음)', () => {
    expect(runningLine({ visit: 37, tagOnly: 15, batchesDone: 0, batchesTotal: 1 })).toBe('넣는 중… 오늘 온 분 37명 + 꼬리표가 바뀐 분 15명 · 묶음 1 / 1')
    expect(runningLine({ visit: 1200, tagOnly: 15, batchesDone: 1, batchesTotal: 3 })).toBe(
      '넣는 중… 오늘 온 분 1,200명 + 꼬리표가 바뀐 분 15명 · 묶음 2 / 3',
    )
    expect(runningLine({ visit: 37, tagOnly: 15, batchesDone: 1, batchesTotal: 1 })).toBe('넣는 중… 오늘 온 분 37명 + 꼬리표가 바뀐 분 15명 · 묶음 1 / 1')
    expect(runningLine({ visit: 0, tagOnly: 0, batchesDone: 0, batchesTotal: 0 })).toBe('넣는 중… 오늘 온 분 0명 + 꼬리표가 바뀐 분 0명 · 묶음 0 / 0')
  })

  it('AC-9705.4 끝 줄 까닭 넷: 뺀 분 없음 · 휴대폰만 · 안 받음만 · 둘 다', () => {
    const at = '2026-12-01T05:21:00Z'
    expect(REVISIT_TEXT.done).toBe('넣었어요')
    expect(doneTail(at, counts({ created: 7, updated: 44 }))).toBe(' — 14:21 · 보낸 분 51 (새로 7 · 고침 44)')
    expect(doneTail(at, counts({ created: 7, updated: 44, noPhone: 1 }))).toBe(' — 14:21 · 보낸 분 52 (새로 7 · 고침 44 · 뺀 분 1: 휴대폰 번호 없음)')
    expect(doneTail(at, counts({ created: 7, updated: 44, rejected: 2 }))).toBe(' — 14:21 · 보낸 분 53 (새로 7 · 고침 44 · 뺀 분 2: 리비짓이 받지 않음)')
    expect(doneTail(at, counts({ created: 7, updated: 44, noPhone: 2, rejected: 1 }))).toBe(
      ' — 14:21 · 보낸 분 54 (새로 7 · 고침 44 · 뺀 분 3: 휴대폰 번호 없음 2 · 리비짓이 받지 않음 1)',
    )
  })

  it('AC-9705.4 그대로가 있으면 고침 뒤 ` · 그대로 k`, 큰 수는 쉼표', () => {
    expect(doneTail(new Date('2026-12-01T05:21:00Z'), counts({ created: 1200, updated: 44, same: 3, noPhone: 1 }))).toBe(
      ' — 14:21 · 보낸 분 1,248 (새로 1,200 · 고침 44 · 그대로 3 · 뺀 분 1: 휴대폰 번호 없음)',
    )
  })

  it('AC-9705.4 잡지 못하면 다른 넣기 글이다', () => {
    expect(REVISIT_TEXT.busy).toBe('지금 다른 넣기가 돌고 있어요. 잠시 뒤 다시 눌러 주세요.')
  })
})

describe('AC-9706.2 처음 1년 상자', () => {
  it('AC-9706.2 제목 · 머리 글(미리 센 수 굵게) · 진행 수 · 알림 글', () => {
    expect(REVISIT_TEXT.firstRunning).toBe('처음 1년 넣는 중')
    expect(firstLead('2025-12-02', TODAY, 6214)).toEqual(['2025년 12월 2일 ~ 2026년 12월 1일에 온 분 ', '6,214명', '을 500명씩 넣고 있어요'])
    expect(firstProgress(2500, 6214)).toBe('2,500 / 6,214명')
    expect(REVISIT_TEXT.firstNote).toBe(
      '비트 PC에서 웹앱을 닫으면 멈추고, 다시 열면 멈춘 묶음부터 이어 넣어요. 진료 중에도 넣을 수 있지만 비트가 조금 느려질 수 있어요.',
    )
  })

  it('AC-9706.2 남은 시간 = (지금 − 시작) ÷ 끝낸 묶음 × 남은 묶음, 분 올림', () => {
    const start = '2026-12-01T14:02:00+09:00'
    // 12분 ÷ 4 × 9 = 27분
    expect(remainText(start, new Date('2026-12-01T14:14:00+09:00'), 4, 13)).toBe('남은 시간 27분쯤')
    // 10분 ÷ 3 × 1 = 3.33… → 4분
    expect(remainText(start, new Date('2026-12-01T14:12:00+09:00'), 3, 4)).toBe('남은 시간 4분쯤')
  })

  it('AC-9706.2 1분 아래면 `1분쯤`, 끝낸 묶음이 0이면 `남은 시간 세는 중`', () => {
    const start = '2026-12-01T14:02:00+09:00'
    expect(remainText(start, new Date('2026-12-01T14:02:20+09:00'), 5, 6)).toBe('남은 시간 1분쯤')
    expect(remainText(start, new Date('2026-12-01T14:30:00+09:00'), 13, 13)).toBe('남은 시간 1분쯤')
    expect(remainText(start, new Date('2026-12-01T14:30:00+09:00'), 0, 13)).toBe('남은 시간 세는 중')
    expect(remainText('x', new Date('2026-12-01T14:30:00+09:00'), 3, 13)).toBe('남은 시간 세는 중')
  })

  it('AC-9706.2 `묶음 {끝낸 묶음} / {전체 묶음} · 남은 시간 …`', () => {
    expect(firstBatchLine(5, 13, '2026-12-01T14:02:00+09:00', new Date('2026-12-01T14:08:00+09:00'))).toBe('묶음 5 / 13 · 남은 시간 10분쯤')
  })

  it('AC-9706.2 `새로 {c} · 고침 {u} · 뺀 분 {d} (휴대폰 번호 없음 {a} · 리비짓이 받지 않음 {b})` — 0도 적는다', () => {
    expect(firstCounts(counts({ created: 2431, updated: 0, noPhone: 66, rejected: 3 }))).toBe(
      '새로 2,431 · 고침 0 · 뺀 분 69 (휴대폰 번호 없음 66 · 리비짓이 받지 않음 3)',
    )
  })

  it('AC-9706.2 멈춤 상태 글(design.md 9절)', () => {
    expect(REVISIT_TEXT.firstPaused).toBe('처음 1년 넣기 멈춤')
    expect(REVISIT_TEXT.firstPausedNote).toBe('[이어 넣기]를 누르거나 내일 처음 열 때 이어 넣어요.')
  })

  it('AC-9706.5 끝난 줄: `처음 1년 넣기 끝` + 때(굵게) + ` · {보냄}명 (새로 {c} · 뺀 분 {d})`', () => {
    expect(REVISIT_TEXT.firstDone).toBe('처음 1년 넣기 끝')
    expect(firstDoneTail(counts({ created: 5961, noPhone: 250, rejected: 3 }))).toBe(' · 6,214명 (새로 5,961 · 뺀 분 253)')
  })
})

describe('AC-9705.5 최근 기록 표', () => {
  it('AC-9705.5 표 머리와 표 아래 글', () => {
    expect(RECORD_HEADS).toEqual(['온 날', '넣은 때', '어떻게', '보낸 분', '새로', '고침', '그대로', '뺀 분', '꼬리표만 바뀜'])
    expect(REVISIT_TEXT.recordsNote).toBe(
      '기록은 숫자만 남아요. 누가 빠졌는지는 리비짓이 알려 주지 않아요 — 휴대폰 번호가 없는 분은 비트에서 번호를 넣으면 다음 넣기 때 들어가요.',
    )
  })

  it('AC-9705.5 끝난 줄은 아홉 칸(숫자는 쉼표)', () => {
    expect(recordRow(run(), TODAY)).toEqual({
      fail: false,
      cells: ['11월 30일 (월)', '12월 1일 08:47', '그날 처음 열 때', '64', '9', '52', '0', '3', '21'],
    })
  })

  it('AC-9705.5 처음 1년 줄은 온 날 `지난 1년`, 꼬리표만 바뀜 `—`', () => {
    const first = run({
      kind: 'first',
      from: '2025-11-29',
      to: '2026-11-28',
      finishedAt: '2026-11-28T04:10:00Z',
      counts: counts({ created: 5961, noPhone: 250, rejected: 3, tagOnly: 7 }),
    })
    expect(recordRow(first, TODAY)).toEqual({
      fail: false,
      cells: ['지난 1년', '11월 28일 13:10', '처음 1년 넣기', '6,214', '5,961', '0', '0', '253', '—'],
    })
  })

  it('AC-9705.5 넣는 중인 처음 1년 줄은 넣은 때 `오늘 {HH:MM} ~`, 보낸 분 `{보냄} / {미리 센 수}`', () => {
    const running = run({
      kind: 'first',
      from: '2025-12-02',
      to: TODAY,
      startedAt: '2026-12-01T14:02:00+09:00',
      finishedAt: null,
      planned: 6214,
      counts: counts({ created: 2431, noPhone: 66, rejected: 3 }),
    })
    expect(recordRow(running, TODAY)).toEqual({
      fail: false,
      cells: ['지난 1년', '오늘 14:02 ~', '처음 1년 넣기', '2,500 / 6,214', '2,431', '0', '0', '69', '—'],
    })
  })

  it('AC-9705.5 어제 시작해 아직 넣는 중이면 넣은 때는 `M월 D일 HH:MM ~`이다', () => {
    const running = run({ kind: 'first', startedAt: '2026-11-30T20:00:00+09:00', finishedAt: null, planned: null })
    expect(recordRow(running, TODAY).cells.slice(1, 4)).toEqual(['11월 30일 20:00 ~', '처음 1년 넣기', '64'])
  })

  it('AC-9705.5 오류로 끝난 줄은 앞 세 칸 + 합친 칸 `넣지 못함 —{까닭} ({번호})`', () => {
    expect(recordRow(run({ error: 'E-REVISIT-KEY', counts: counts() }), TODAY)).toEqual({
      fail: true,
      cells: ['11월 30일 (월)', '12월 1일 08:47', '그날 처음 열 때'],
      note: '넣지 못함 —열쇠를 받지 않음 (E-REVISIT-KEY)',
    })
  })

  it('AC-9705.5 멈춘 줄은 어떻게 뒤에 ` (멈춤)`', () => {
    expect(recordRow(run({ kind: 'manual', stopped: true }), TODAY).cells[2]).toBe('지금 넣기 (멈춤)')
  })
})

describe('AC-9707.1 카드 머리 요약', () => {
  const s = { autoOn: true, firstOpenOn: true, eveningOn: true, eveningAt: '19:30' }

  it('AC-9707.1 모두 켜짐: `저절로 넣기 켜짐 · 그날 처음 열 때 · 저녁 {HH:MM} · 보내는 칸 9개`', () => {
    expect(cardSummary(s)).toBe('저절로 넣기 켜짐 · 그날 처음 열 때 · 저녁 19:30 · 보내는 칸 9개')
    expect(cardSummary({ ...s, eveningAt: '20:15' })).toBe('저절로 넣기 켜짐 · 그날 처음 열 때 · 저녁 20:15 · 보내는 칸 9개')
  })

  it('AC-9707.1 꺼진 것은 빼고, 저절로 넣기가 꺼지면 `저절로 넣기 꺼짐 · 보내는 칸 9개`', () => {
    expect(cardSummary({ ...s, firstOpenOn: false })).toBe('저절로 넣기 켜짐 · 저녁 19:30 · 보내는 칸 9개')
    expect(cardSummary({ ...s, eveningOn: false })).toBe('저절로 넣기 켜짐 · 그날 처음 열 때 · 보내는 칸 9개')
    expect(cardSummary({ ...s, firstOpenOn: false, eveningOn: false })).toBe('저절로 넣기 켜짐 · 보내는 칸 9개')
    expect(cardSummary({ ...s, autoOn: false })).toBe('저절로 넣기 꺼짐 · 보내는 칸 9개')
  })
})
