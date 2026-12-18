import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import type { KakaoSendLine, KakaoTemplate } from '@/types/kakao'
import type { FollowupRow, RecallRow, ReservationRow, RevisitGcalRow } from '@/types/patients'
import { timeLabel } from './reservations'
import { revisitSource } from './revisit'
import {
  addedRows,
  addedSource,
  cellsOf,
  choices,
  COLUMNS,
  confirmOf,
  firstTemplate,
  followupSend,
  gcalSend,
  limitText,
  MARK_WORD,
  nameWhy,
  phoneText,
  recallSendRows,
  reservationSend,
  resultText,
  sendButtonText,
  sendRows,
  twinOf,
  valuesOf,
  warningOf,
  type AddedSeen,
  type SendSeen,
  type SendSource,
  type SendTally,
} from './kakaoSend'

// 환자 탭 명단 넷 → 카톡 보낼 줄(spec kakao-fu-send REQ-15004 · 15005, design.md 4 · 7절, TASK-4). 이름 · 차트번호 · 전화는 모두 지어낸 것이다

const MOCKUP = readFileSync(join(process.cwd(), 'docs/mockups/kakao-fu-send/index.html'), 'utf8')
const TODAY = '2026-12-15' // 화요일
const DAY = '2026-12-16'
const SEEN: SendSeen = { sends: [], appts: [], today: TODAY, late: false }

const fu = (name: string, chart: string, over: Partial<FollowupRow> = {}): FollowupRow => ({
  key: `f|${chart}|${DAY}|${name}`,
  chart,
  name,
  phone: `010-0000-${chart.padStart(4, '0')}`,
  lastVisit: '2026-12-09',
  next: DAY,
  nextLabel: DAY,
  plan: '예정',
  visitKind: 'F/U',
  site: '',
  tx: '',
  evidence: '1주 뒤 재진',
  contacted: false,
  ...over,
})
const res = (name: string, chart: string, time: string, over: Partial<ReservationRow> = {}): ReservationRow => ({
  key: `s|${chart}|20261216${time.replace(':', '')}`,
  time: timeLabel(`20261216${time.replace(':', '')}`), // 진짜 줄처럼 '오전 9:30' 꼴
  name,
  phone: chart ? `010-0000-${chart.padStart(4, '0')}` : '',
  sent: false,
  ...over,
})
const gc = (name: string, chart: string, time: string, over: Partial<RevisitGcalRow> = {}): RevisitGcalRow => ({
  key: `g|${chart || name}`,
  name,
  chart,
  phone: chart ? `010-0000-${chart.padStart(4, '0')}` : '',
  time,
  items: '도수',
  note: `${time} 도수`,
  fu: false,
  revisit: false,
  ...over,
})
const rc = (name: string, chart: string, due: string, over: Partial<RecallRow> = {}): RecallRow => ({
  key: `r|vitd|${chart}|${due}`,
  ruleId: 'vitd',
  label: '비타민D',
  months: 3,
  chart,
  name,
  phone: `010-0000-${chart.padStart(4, '0')}`,
  last: '2026-09-16',
  due,
  status: '1일 남음',
  evidence: '',
  contacted: false,
  ...over,
})
const line = (chart: string, over: Partial<KakaoSendLine> = {}): KakaoSendLine => ({
  chart,
  day: DAY,
  state: 'arrived',
  code: null,
  src: 'fu',
  doneAt: '2026-12-15T14:21:00+09:00',
  ...over,
})
const whys = (rows: readonly { name: string; why: { tone: string; text: string } | null }[]) => rows.map(({ name, why }) => [name, why && [why.tone, why.text]])

const linked = (id: string, vars: NonNullable<KakaoTemplate['talk']>['vars'] = { 환자명: '환자명', 예약일시: '예약일시' }): KakaoTemplate => ({
  ...(DEFAULT_TEMPLATES.find((one) => one.id === id) ?? { ...DEFAULT_TEMPLATES[0]!, id, name: id, builtin: false }),
  solapiId: `KA01TP_${id}`,
  talk: { channelId: 'KA01PF1', title: null, sub: null, vars },
})

describe('AC-15004.2 명단 넷의 줄과 칸', () => {
  it('AC-15004.2 F/U는 고른 날의 예정 줄만이고 칸은 구분 · 원장님이 쓴 말이다. 전화는 가려서만 있다', () => {
    const list = followupSend({ rows: [fu('나', '2204', { visitKind: '주사', evidence: '수요일 3차 주사' }), fu('다른날', '9', { next: '2026-12-17' }), fu('조건부', '8', { plan: '조건부' }), fu('가', '587')] }, DAY)
    const rows = sendRows('fu', list, SEEN)
    expect(rows.map(({ name, chart, phone, day, why }) => [name, chart, phone, day, why])).toEqual([
      ['가', '587', '010-****-0587', DAY, null],
      ['나', '2204', '010-****-2204', DAY, null],
    ])
    expect(COLUMNS.fu).toEqual(['구분', '원장님이 쓴 말'])
    expect(cellsOf('fu', rows[1]!)).toEqual(['주사', '수요일 3차 주사'])
    expect(JSON.stringify(list)).not.toContain('010-0000')
  })

  it('AC-15004.2 예약 문자는 줄 열쇠에서 차트번호를 읽고 칸은 예약 시각 하나, 구글 예약은 예약 시각 · 종류다', () => {
    const rows = sendRows('res', reservationSend([res('윤채원', '2541', '09:30')], DAY), SEEN)
    expect(rows).toMatchObject([{ chart: '2541', day: DAY, time: '09:30', keys: ['s|2541|202612160930'], why: null }])
    expect([COLUMNS.res, cellsOf('res', rows[0]!)]).toEqual([['예약 시각'], ['09:30']])
    const google = sendRows('gcal', gcalSend([gc('백도현', '1920', '11:00', { items: '충격파' })], DAY), SEEN)
    expect([COLUMNS.gcal, cellsOf('gcal', google[0]!)]).toEqual([
      ['예약 시각', '종류'],
      ['11:00', '충격파'],
    ])
  })

  it('AC-15004.2 정기 주사는 저마다 자기 예정일이고 칸은 종류 · 다음 예정일이다', () => {
    const rows = sendRows('recall', recallSendRows([rc('하은결', '2090', DAY), rc('오지환', '1290', '2026-12-17', { label: '골다공증', status: '2일 남음' })]), SEEN)
    expect(rows.map((row) => [row.name, row.day, cellsOf('recall', row)])).toEqual([
      ['하은결', '2026-12-16', ['비타민D', '12월 16일 (수) · 1일 남음']],
      ['오지환', '2026-12-17', ['골다공증', '12월 17일 (목) · 2일 남음']],
    ])
    expect(COLUMNS.recall).toEqual(['종류', '다음 예정일'])
  })

  it('AC-15004.2 처음 문구는 F/U fu · 예약 문자와 구글 예약 pre · 정기 주사 inj이고, 지웠으면 고를 수 있는 첫 문구다', () => {
    const all = DEFAULT_TEMPLATES
    expect((['fu', 'res', 'gcal', 'recall'] as const).map((src) => firstTemplate(all, src))).toEqual(['fu', 'pre', 'pre', 'inj'])
    const rest = [all.find(({ id }) => id === 'ok')!, linked('mine')]
    expect(firstTemplate(rest, 'res')).toBe('mine')
    expect(firstTemplate([all[0]!], 'res')).toBeNull()
  })
})

describe('AC-15004.3 문구 고르기', () => {
  it('AC-15004.3 문구가 모두 나오고 이은 것만 까닭이 없다. 심사 중인 솔라피 문구와 이름이 같으면 `심사 중`이다', () => {
    const own: KakaoTemplate = { ...DEFAULT_TEMPLATES[0]!, id: 'mine', name: '연골주사', builtin: false }
    const list = choices([linked('fu'), own, DEFAULT_TEMPLATES.find(({ id }) => id === 'inj')!], 'fu', [{ name: '연골주사', state: 'wait' }])
    expect(list).toEqual([
      { id: 'fu', name: '진료 예정일 안내', why: null },
      { id: 'mine', name: '연골주사', why: '심사 중' },
      { id: 'inj', name: '주사 예정일 안내', why: '솔라피 문구를 잇지 않았어요' },
    ])
    for (const why of ['심사 중', '솔라피 문구를 잇지 않았어요']) expect(MOCKUP).toContain(why)
  })

  it('AC-15004.3 진료항목이 드는 문구는 구글 예약에서만, late는 정기 주사에서만 고른다', () => {
    const kinds = linked('pre', { 환자명: '환자명', 항목: '진료항목' })
    const whyOf = (template: KakaoTemplate) => (['fu', 'res', 'gcal', 'recall'] as const).map((src) => choices([template], src)[0]!.why)
    expect(whyOf(kinds)).toEqual(['이 명단에 없는 값이 들어가요', '이 명단에 없는 값이 들어가요', null, '이 명단에 없는 값이 들어가요'])
    expect(whyOf(linked('late'))).toEqual(['정기 주사 명단에서만 써요', '정기 주사 명단에서만 써요', '정기 주사 명단에서만 써요', null])
  })
})

describe('AC-15004.4 보낼 수 없는 분과 같은 분', () => {
  it('AC-15004.4 예약이 있는 분 · 휴대폰이 아닌 분 · 번호를 못 찾은 분의 까닭이 시안 글이다', () => {
    const list = followupSend({ rows: [fu('가', '1042'), fu('나', '76', { phone: '051-000-1105' }), fu('다', '77', { phone: '' }), fu('라', '78')] }, DAY)
    const rows = sendRows('fu', list, { ...SEEN, appts: ['01042'] })
    expect(whys(rows)).toEqual([
      ['가', ['neutral', '구글 예약 명단에 있어요']],
      ['나', ['negative', '휴대폰이 아니에요']],
      ['다', ['negative', '번호를 못 찾았어요']],
      ['라', null],
    ])
    for (const { why } of rows) if (why) expect(MOCKUP).toContain(why.text)
  })

  it('AC-15004.4 차트번호가 없는 예약: 예약 문자는 `비트에 번호가 없어요`, 구글 예약은 `신환 · …`이고 이름이 같아도 합치지 않는다', () => {
    expect(whys(sendRows('res', reservationSend([res('', '', '16:00'), res('', '', '16:30')], DAY), SEEN))).toEqual([
      ['이름 없음', ['neutral', '비트에 번호가 없어요']],
      ['이름 없음', ['neutral', '비트에 번호가 없어요']],
    ])
    const [row] = sendRows('gcal', gcalSend([gc('문지호', '', '15:00')], DAY), SEEN)
    expect(row!.why).toEqual({ tone: 'neutral', text: '신환 · 비트에 번호가 없어요' })
    expect(MOCKUP).toContain('신환 · 비트에 번호가 없어요')
    expect([phoneText('res', ''), phoneText('gcal', ''), phoneText('fu', '010-****-1101')]).toEqual(['번호 없음', '—', '010-****-1101'])
  })

  it('AC-15004.4 차트번호가 숫자 1~10자리가 아니면 보낼 수 없다', () => {
    expect(whys(sendRows('fu', followupSend({ rows: [fu('가', 'c-1'), fu('나', '12345678901')] }, DAY), SEEN))).toEqual([
      ['가', ['negative', '차트번호가 숫자가 아니에요']],
      ['나', ['negative', '차트번호가 숫자가 아니에요']],
    ])
  })

  it('AC-15004.4 이미 보낸 분: 이 명단은 때, 다른 명단은 명단 이름이고 모르는 결과 · 보내는 중이면 다시 고를 수 없다', () => {
    const list = reservationSend(['1', '2', '3', '4', '5', '6', '7'].map((chart, at) => res(`분${at}`, chart, `1${at}:00`)), DAY)
    const sends = [
      line('1', { src: 'res' }),
      line('2', { src: 'fu' }),
      line('3', { src: 'fu', doneAt: '2026-12-14T10:00:00+09:00' }),
      line('4', { state: 'unsure', code: 'E-KAKAO-NET' }),
      line('5', { state: 'going', doneAt: null }),
      line('6', { state: 'fail', code: 'E-KAKAO-NOTALK' }),
      line('7', { state: 'fail', code: 'E-KAKAO-NIGHT' }),
    ]
    const rows = sendRows('res', list, { ...SEEN, sends })
    expect(rows.map(({ why }) => why && [why.tone, why.text])).toEqual([
      ['positive', '12월 15일 14:21 보냄'],
      ['positive', '오늘 F/U 명단에서 보냄'],
      ['positive', '12월 14일 F/U 명단에서 보냄'],
      ['warning', '보냈는지 확인이 안 돼요'],
      ['warning', '보냈는지 확인이 안 돼요'],
      ['negative', '못 보냄 · 카톡을 안 쓰는 번호예요'],
      null,
    ])
    for (const at of [0, 1, 5]) expect(MOCKUP).toContain(rows[at]!.why!.text)
    // 다른 날에 보낸 것은 막지 않는다
    expect(sendRows('res', list, { ...SEEN, sends: sends.map((one) => ({ ...one, day: '2026-12-17' })) }).every(({ why }) => why === null)).toBe(true)
  })

  it('AC-15004.4 같은 분이 두 줄이면(앞자리 0만 달라도) 한 줄이고 표시할 열쇠는 둘 다다', () => {
    const list = followupSend({ rows: [fu('가', '1042', { key: 'a', visitKind: '주사', evidence: '주사' }), fu('가', '01042', { key: 'b', evidence: '재진' })] }, DAY)
    expect(sendRows('fu', list, SEEN)).toMatchObject([{ keys: ['a', 'b'], kind: '주사, F/U', note: '주사 / 재진' }])
    const twice = sendRows('res', reservationSend([res('나', '5', '10:00'), res('나', '5', '15:30')], DAY), SEEN)
    expect(twice).toMatchObject([{ time: '10:00', keys: ['s|5|202612161000', 's|5|202612161530'] }])
  })

  it('AC-15004.4 정기 주사: 예정일이 지난 분은 지난 예정일 안내일 때만, 앞으로 오실 분은 다른 문구일 때만 보낸다', () => {
    const list = recallSendRows([rc('서하윤', '1507', '2026-11-12'), rc('하은결', '2090', DAY), rc('오래됨', '9', '2024-12-01'), rc('멀리', '10', '2028-01-01')])
    expect(whys(sendRows('recall', list, SEEN))).toEqual([
      ['서하윤', ['warning', '예정일이 지났어요 · 지난 예정일 안내로 보내요']],
      ['하은결', null],
      ['오래됨', ['negative', '예정일이 2년 넘게 지났어요']],
      ['멀리', ['negative', '예정일이 1년 넘게 남았어요']],
    ])
    expect(whys(sendRows('recall', list, { ...SEEN, late: true })).slice(0, 2)).toEqual([
      ['서하윤', null],
      ['하은결', ['neutral', '예정일이 아직 안 지났어요']],
    ])
    expect(MOCKUP).toContain('예정일이 지났어요 · 지난 예정일 안내로 보내요')
    // 오늘이 예정일이면 앞으로 오실 분이다
    expect(sendRows('recall', recallSendRows([rc('오늘', '3', TODAY)]), SEEN)[0]!.why).toBeNull()
  })

  it('AC-15004.4 정기 주사의 같은 분은 고른 문구로 보낼 수 있는 이른 예정일 한 줄이고, 표시할 열쇠는 그날 것만이다', () => {
    const list = recallSendRows([
      rc('가', '7', '2026-11-12', { key: 'old', label: '연골주사' }),
      rc('가', '7', '2026-12-20', { key: 'later' }),
      rc('가', '7', '2026-12-18', { key: 'a' }),
      rc('가', '07', '2026-12-18', { key: 'b', label: '골다공증' }),
    ])
    expect(sendRows('recall', list, SEEN)).toMatchObject([{ day: '2026-12-18', keys: ['a', 'b'], kind: '비타민D, 골다공증', why: null }])
    expect(sendRows('recall', list, { ...SEEN, late: true })).toMatchObject([{ day: '2026-11-12', keys: ['old'], why: null }])
  })
})

describe('AC-15004.5 미리 보기에 들어갈 값', () => {
  it('AC-15004.5 예약은 날과 시각, 예정일은 날만이고 종류는 구글 예약만 넣는다', () => {
    const clinic = { name: '가나정형외과의원', tel: '0510000000' }
    const [booked] = sendRows('gcal', gcalSend([gc('백도현', '1920', '11:00', { items: '충격파' })], DAY), SEEN)
    expect(valuesOf('gcal', booked!, clinic)).toMatchObject({ 환자명: '백도현', 병원명: '가나정형외과의원', 예약일시: '12월 16일 (수) 11:00', 진료항목: '충격파' })
    const [waiting] = sendRows('res', reservationSend([res('윤채원', '2541', '09:30')], DAY), SEEN)
    expect(valuesOf('res', waiting!, clinic)).toMatchObject({ 예약일시: '12월 16일 (수) 09:30', 진료항목: '' })
    const [row] = sendRows('fu', followupSend({ rows: [fu('가', '1', { visitKind: '주사' })] }, DAY), SEEN)
    expect(valuesOf('fu', row!, clinic)).toMatchObject({ 예약일시: '12월 16일 (수)', 진료항목: '' })
  })
})

describe('AC-15005.1 단추와 확인 글', () => {
  const people = (names: string[]) => sendRows('fu', followupSend({ rows: names.map((name, at) => fu(name, String(at + 1))) }, DAY), SEEN)

  it('AC-15005.1 단추 글은 고른 수를 따르고 확인 글은 받는 분 · 문구 · 요금이 시안 글이다', () => {
    expect([sendButtonText(0), sendButtonText(2)]).toEqual(['보낼 분을 체크해 주세요', '2명에게 카톡 보내기'])
    expect(confirmOf('fu', people(['박민서', '최유나']), '주사 예정일 안내')).toEqual({
      title: '2명에게 진짜 카톡을 보낼까요?',
      names: '박민서, 최유나',
      template: '주사 예정일 안내 · 오실 날 12월 16일 (수)',
      price: '약 26원 (한 통 13원, 부가세 별도)',
      button: '2명에게 보내기',
    })
    const row = people(['가'])
    expect(confirmOf('res', row, '예약 전날 안내').template).toBe('예약 전날 안내 · 예약 날짜 12월 16일 (수)')
    expect(confirmOf('recall', row, '주사 예정일 안내').template).toBe('주사 예정일 안내 · 저마다 자기 다음 예정일')
    expect(MOCKUP).toContain('저마다 자기 다음 예정일')
  })

  it('AC-15005.1 리비짓과 겹침 경고는 예약 명단 둘과 예정일 명단 둘이 다르다', () => {
    const booked = '리비짓에도 있는 예약이면 리비짓 예약 안내까지 두 번 받아요.'
    const planned = '이분들을 리비짓 캘린더에도 올렸다면 리비짓 카톡까지 두 번 받아요.'
    expect((['fu', 'res', 'gcal', 'recall'] as const).map(warningOf)).toEqual([planned, booked, booked, planned])
    for (const text of [booked, planned]) expect(MOCKUP).toContain(text)
  })

  it('AC-15005.1 한도 글: 켠 첫날은 5명까지(하루 한도가 더 작으면 그 수), 다음 날부터 하루 한도다', () => {
    const settings = { liveDay: TODAY, dayLimit: 300 }
    expect(limitText(1, settings, TODAY)).toBe('오늘 1명 보냄 · 첫날이라 5명까지')
    expect(limitText(0, { ...settings, dayLimit: 3 }, TODAY)).toBe('오늘 0명 보냄 · 첫날이라 3명까지')
    expect(limitText(12, settings, '2026-12-16')).toBe('오늘 12명 보냄 · 하루 300명까지')
    expect(limitText(0, { ...settings, liveDay: null }, TODAY)).toContain('첫날이라 5명까지')
  })
})

describe('AC-15004.6 구글 예약 이름과 비트 이름', () => {
  const DIFF = ['negative', '비트 이름과 달라요']
  const UNKNOWN = ['warning', '비트 이름을 확인하지 못했어요']
  const of = (name: string, bit: string | undefined) => {
    const why = nameWhy(name, bit)
    return why && [why.tone, why.text]
  }

  it('AC-15004.6 빈칸을 빼고 같으면 보내고, 다르면 `비트 이름과 달라요`다', () => {
    for (const [name, bit] of [['김하늘', '김하늘'], [' 김 하늘 ', '김하늘'], ['김하늘', '김 하\u3000늘 '], ['김하늘'.normalize('NFD'), '김하늘']] as const) expect(of(name, bit), `${name}/${bit}`).toBeNull()
    for (const [name, bit] of [['김하늘', '박가상'], ['김하늘', '김하늘B'], ['김하', '김하늘'], ['김○늘', '김하늘']] as const) expect(of(name, bit), `${name}/${bit}`).toEqual(DIFF)
  })

  it('AC-15004.6 도우미가 가린 이름을 주면 같은 방식으로 가려 견준다', () => {
    for (const [name, bit] of [['김하늘', '김○늘'], ['김 하늘', '김○늘'], ['김하', '김○'], ['남궁하늘', '남○○늘']] as const) expect(of(name, bit), `${name}/${bit}`).toBeNull()
    for (const [name, bit] of [['김하람', '김○늘'], ['김하늘', '김○'], ['남궁하늘', '남○늘']] as const) expect(of(name, bit), `${name}/${bit}`).toEqual(DIFF)
  })

  it('AC-15004.6 아직 모름 · 비트에 없음 · 글자가 모두 가려짐 · 예약에 이름이 없음은 `비트 이름을 확인하지 못했어요`다', () => {
    for (const [name, bit] of [['김하늘', undefined], ['김하늘', ''], ['김하늘', '  '], ['김하늘', '○○'], ['김', '○'], ['', '김하늘'], ['이름 없음', '김하늘']] as const) expect(of(name, bit), `${name}/${bit}`).toEqual(UNKNOWN)
  })

  it('AC-15004.6 구글 예약 명단만 견주고, 이름을 아직 안 물었으면 모두 막는다. 이미 보낸 분은 보낸 때가 남는다', () => {
    const list = gcalSend([gc('김하늘', '11', '09:00'), gc('나은채', '12', '09:30'), gc('다솜', '13', '10:00'), gc('라온', '14', '10:30'), gc('신환', '', '11:00')], DAY)
    const names = new Map([['11', '김하늘'], ['12', '박가상'], ['14', '딴이름']])
    expect(whys(sendRows('gcal', list, { ...SEEN, names, sends: [line('14', { src: 'gcal' })] }))).toEqual([
      ['김하늘', null],
      ['나은채', DIFF],
      ['다솜', UNKNOWN],
      ['라온', ['positive', expect.stringContaining('보냄')]],
      ['신환', ['neutral', '신환 · 비트에 번호가 없어요']],
    ])
    expect(whys(sendRows('gcal', list.slice(0, 3), SEEN)).map(([, why]) => why)).toEqual([UNKNOWN, UNKNOWN, UNKNOWN])
    for (const src of ['fu', 'res', 'recall'] as const) expect(whys(sendRows(src, list.slice(0, 2), { ...SEEN, names })).map(([, why]) => why)).toEqual([null, null])
  })
})

describe('AC-15005.3 결과 글', () => {
  const tally = (over: Partial<SendTally>): SendTally => ({ sent: 0, noTalk: 0, noPhone: 0, booked: 0, left: 0, ...over })

  it('AC-15005.3 보낸 수와 못 보낸 수가 시안 글이고, 표시 글은 명단마다 다르다(구글 예약은 없다)', () => {
    expect(MARK_WORD).toEqual({ fu: '연락함', res: '보냄', gcal: null, recall: '보냄' })
    const one = resultText(tally({ sent: 1, noTalk: 1 }), '연락함')
    expect(one).toEqual({ head: '1명에게 보냈어요.', rest: '명단의 ‘연락함’도 저절로 표시했어요. 1명은 카톡을 안 쓰는 번호라 못 보냈어요. 그분은 [명단 복사]로 문자를 보내 주세요.' })
    expect(MOCKUP).toContain('도 저절로 표시했어요. 1명은 카톡을 안 쓰는 번호라 못 보냈어요. 그분은 [명단 복사]로 문자를 보내 주세요.')
    expect(resultText(tally({ sent: 2 }), '보냄').rest).toBe('명단의 ‘보냄’도 저절로 표시했어요.')
    expect(resultText(tally({ sent: 2 }), null).rest).toBe('')
    // 구글 예약 명단에는 [명단 복사]가 없다
    expect(resultText(tally({ sent: 1, noTalk: 2 }), null, false).rest).toBe('2명은 카톡을 안 쓰는 번호라 못 보냈어요. 그분들은 문자로 알려 주세요.')
  })

  it('AC-15005.3 한 명도 못 갔으면 `보낸 분이 없어요.`로 시작하고, 넘어간 분과 남은 분의 수를 적는다', () => {
    expect(resultText(tally({ noPhone: 1, booked: 2, left: 3 }), '연락함')).toEqual({
      head: '보낸 분이 없어요.',
      rest: '1명은 비트에서 휴대폰 번호를 찾지 못해 못 보냈어요. 2명은 이미 보냈거나 예약이 있어 보내지 않았어요. 남은 3명은 보내지 않았어요.',
    })
  })
})

describe('AC-15005.4 저절로 연락함이 찍힌 분과 리비짓 엑셀', () => {
  it('AC-15005.4 연락함이 찍혀도 리비짓 F/U 엑셀 줄에서 빠지지 않는다(안 넣은 분만 보아도)', () => {
    const rows = [fu('가', '1', { contacted: true }), fu('나', '2')]
    for (const unsentOnly of [false, true]) {
      const picked = revisitSource('followup', { rows, undecided: [] }, DAY, unsentOnly)
      expect(picked.rows.map(({ name }) => name)).toEqual(['가', '나'])
      expect(picked.hidden).toBe(0)
    }
  })

  it('AC-15005.4 이미 연락함인 분도 카톡 줄에서 빠지지 않는다', () => {
    const list: SendSource[] = followupSend({ rows: [fu('가', '1', { contacted: true })] }, DAY)
    expect(sendRows('fu', list, SEEN)).toMatchObject([{ name: '가', why: null }])
  })
})

// ── 보던 명단에 더한 분(spec kakao-add-easy) ───────────────
const tokenOf = (last: string) => `n:@${last.repeat(6)}`
const TOKEN = tokenOf('1234')
const bit = (name: string, chart: string, day = DAY) => addedSource({ name, chart, mask: `010-****-${chart.padStart(4, '0')}` }, day)
const typed = (name: string, last: string, day = DAY) => addedSource({ name, chart: tokenOf(last), mask: `010-****-${last}` }, day, `0100000${last}`)
const ADDED: AddedSeen = { sends: [], appts: new Map([[DAY, []]]), today: TODAY, template: linked('fu') }

describe('AC-15402.1 더한 분의 줄', () => {
  it('AC-15402.1 AC-15403.1 더한 분은 늘 종류 fu이고 명단 줄 열쇠가 없으며, 명단 줄은 그 명단의 종류다', () => {
    expect(addedRows([bit('이가상', '4433'), typed('김가상', '1234')], [], ADDED)).toMatchObject([
      { src: 'fu', manual: true, keys: [], chart: '4433', day: DAY, why: null },
      { src: 'fu', manual: true, keys: [], chart: TOKEN, directPhone: '01000001234', phone: '010-****-1234', why: null },
    ])
    const seen = { ...SEEN, names: new Map([['1920', '백도현']]) }
    expect(sendRows('gcal', gcalSend([gc('백도현', '1920', '11:00')], DAY), seen)).toMatchObject([{ src: 'gcal', why: null }])
  })

  it('AC-15401.4 같은 분이 명단에도 있으면 명단 줄 하나만 남는다(앞자리 0 · 예정일이 달라도)', () => {
    const list = recallSendRows([rc('가', '4433', '2026-12-20')])
    expect(addedRows([bit('가', '04433'), bit('나', '5')], list, ADDED).map(({ name }) => name)).toEqual(['나'])
  })

  it('AC-15402.3 이미 보낸 분 · 그날 예약이 있는 분은 고를 수 없고, 보낸 기록을 아직 못 읽은 날이면 기다린다', () => {
    const why = (seen: Partial<AddedSeen>) => addedRows([bit('이가상', '4433')], [], { ...ADDED, ...seen })[0]!.why?.text
    expect(why({ sends: [line('4433', { src: 'recall' })] })).toBe('오늘 정기 주사 명단에서 보냄')
    expect(why({ sends: [line('4433', { state: 'unsure', doneAt: null })] })).toBe('보냈는지 확인이 안 돼요')
    expect(why({ appts: new Map([[DAY, ['04433']]]) })).toBe('구글 예약 명단에 있어요')
    expect(why({ appts: new Map([['2026-12-17', []]]) })).toBe('보낸 기록을 확인하는 중이에요')
    expect(addedRows([typed('김가상', '1234')], [], { ...ADDED, sends: [line(TOKEN)] })[0]!.why?.text).toBe('12월 15일 14:21 보냄')
  })
})

describe('AC-15403.3 더한 분께 못 쓰는 문구', () => {
  it('AC-15403.3 진료항목이 드는 문구 · 지난 예정일 안내 · 지난 날이면 까닭과 함께 고를 수 없다', () => {
    const why = (seen: Partial<AddedSeen>, day = DAY) => addedRows([bit('이가상', '4433', day)], [], { ...ADDED, ...seen })[0]!.why?.text
    expect(why({ template: linked('pre', { 환자명: '환자명', 항목: '진료항목' }) })).toBe('이 문구에 넣을 진료항목이 없어요')
    expect(why({ template: linked('late') })).toBe('지난 예정일 안내는 직접 더한 분께 보낼 수 없어요')
    // 지난 날은 어느 문구로도 못 보낸다(DB는 종류 fu의 지난 날을 받지 않는다)
    for (const id of ['fu', 'late']) expect(why({ template: linked(id), appts: new Map([['2026-12-14', []]]) }, '2026-12-14')).toBe('날짜가 지났어요 · 빼고 다시 더해 주세요')
    expect(why({ template: linked('inj') })).toBeUndefined()
  })
})

describe('AC-15401.4 이미 있는 분 찾기', () => {
  const rows = [...addedRows([typed('김가상', '1234')], [], ADDED), ...sendRows('fu', followupSend({ rows: [fu('박가상', '2204')] }, DAY), SEEN)]

  it('AC-15401.4 차트번호가 같거나(앞자리 0 빼고), 가린 번호와 이름이 같으면 같은 분이다. 끝 번호만 같으면 모르는 것이다', () => {
    expect(twinOf(rows, bit('박가상', '02204'))).toMatchObject({ row: { chart: '2204' }, same: true })
    expect(twinOf(rows, typed('박 가상', '2204'))).toMatchObject({ row: { chart: '2204' }, same: true })
    expect(twinOf(rows, typed('다른분', '2204'))).toMatchObject({ row: { chart: '2204' }, same: false })
    expect(twinOf(rows, bit('다른분', '1234'))).toMatchObject({ row: { chart: TOKEN }, same: false })
    expect(twinOf(rows, bit('다른분', '9'))).toBeNull()
    // 비트 환자끼리는 가족이 한 번호를 쓸 수 있어 끝 번호로 막지 않는다
    expect(twinOf(rows, addedSource({ name: '가족분', chart: '77', mask: '010-****-2204' }, DAY))).toBeNull()
  })

  it('AC-15401.4 날을 바꾼 뒤 명단에 끝 번호가 같은 분이 생기면 직접 적은 번호로는 못 보낸다(한 분께 두 번 가지 않게)', () => {
    const list = followupSend({ rows: [fu('박가상', '1234')] }, DAY)
    expect(addedRows([typed('김가상', '1234')], list, ADDED)[0]!.why?.text).toBe('끝 번호가 같은 분이 명단에 있어요')
    expect(addedRows([typed('김가상', '1234'), bit('이가상', '1234')], [], ADDED).map(({ why }) => why?.text)).toEqual(['끝 번호가 같은 분이 명단에 있어요', undefined])
  })
})

describe('AC-15403.2 확인 글의 더한 분', () => {
  it('AC-15403.2 더한 분은 이름 · 차트번호(또는 직접 입력) · 가린 번호가 함께 보이고, 정기 주사에서는 그분의 날도 보인다', () => {
    const added = addedRows([bit('이가상', '4433'), typed('김가상', '1234')], [], ADDED)
    const listed = sendRows('fu', followupSend({ rows: [fu('박가상', '2204')] }, DAY), SEEN)
    expect(confirmOf('fu', [...added, ...listed], '진료 예정일 안내')).toMatchObject({
      title: '3명에게 진짜 카톡을 보낼까요?',
      names: '이가상 · 차트 4433 · 010-****-4433, 김가상 · 직접 입력 · 010-****-1234, 박가상',
      template: '진료 예정일 안내 · 오실 날 12월 16일 (수)',
    })
    const recall = confirmOf('recall', added.slice(0, 1), '주사 예정일 안내')
    expect(recall.names).toBe('이가상 · 차트 4433 · 010-****-4433 · 12월 16일 (수)')
    expect(recall.template).toBe('주사 예정일 안내 · 저마다 자기 날')
    expect(JSON.stringify([confirmOf('fu', added, '글'), recall])).not.toContain('01000001234')
  })
})
