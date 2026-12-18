import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { KakaoDo } from '@/types/kakao'
import { readKakaoReply } from './reply'

// 도우미 카톡 답 읽기(spec kakao-alimtalk AC-11315.4, design.md 3-5 답 모양 · 3-1 reply.ts).
// 여덟 답의 정확한 칸만 받고, 전체 전화번호 꼴이 한 군데라도 보이면 통째로 거절한다(부르는 쪽이 E-BRIDGE-BAD-REPLY). 값은 모두 지어낸 값이다.
// talks(솔라피 채널 · 문구)만 예외다 — 문구 글에는 의원 전화가 있을 수 있어 칸 꼴 · 길이 · 개수로 본다(design.md 3-8)

type Rec = Record<string, unknown>
const TAG = '0123456789abcdef' // 01 + 숫자 여덟이 이어져도 꼬리표는 전화번호가 아니다
const APPT = '01012345-6789-4012-8345-678901234567' // 예약 id도 마찬가지
const head = (what: string) => ({ v: 1, kind: 'kakao', do: what })
const LINKED = { linked: true, pcTag: TAG, sender: '010-****-0000', test: '010-****-0000', sentToday: 3 }
const NOT_LINKED = { linked: false, pcTag: null, sender: null, test: null, sentToday: 0 }
const ROWS = [
  ['1042', '김하늘', '010-****-1101', 'm'],
  ['76', '정민호', '051-***-1105', 't'],
  ['2213', '박서준', '', 'n'],
]
/** [번호, 이름, 검색용 아이디] */
const CHANNEL = ['KA01PF_fake-1', '가짜정형외과', '@가짜정형외과'] as const
const TEMPLATE = {
  id: 'KA01TP_fake-1',
  channel: CHANNEL[0],
  name: '내원 예정일 안내',
  state: 'ok',
  content: '안녕하세요 #{환자명}님, 문의는 031-000-0000 · 010-0000-0000으로 주세요.',
  title: '내원 예정일 안내',
  sub: null,
}

const GOOD: Record<KakaoDo, Rec> = {
  status: { ...head('status'), ...LINKED },
  link: { ...head('link'), saved: true, ...LINKED },
  ping: { ...head('ping'), ok: false, code: 'E-KAKAO-NET' },
  people: { ...head('people'), people: ROWS, kept: [[APPT, '010-****-7777']] },
  keep: { ...head('keep'), ok: true },
  send: { ...head('send'), sent: true, arrived: false, type: 'LMS', code: null },
  talks: { ...head('talks'), code: null, channels: [CHANNEL], templates: [TEMPLATE] },
  talk: { ...head('talk'), sent: true, arrived: true, type: 'ATA', code: null },
  token: { ...head('token'), token: 'a'.repeat(24) },
  lookup: { ...head('lookup'), people: ROWS, kept: [] },
  direct: { ...head('direct'), sent: true, arrived: true, type: 'ATA', code: null },
  patient: { ...head('patient'), sent: true, arrived: false, type: 'ATA', code: null },
}
const DOES = Object.keys(GOOD) as KakaoDo[]
const without = (x: Rec, key: string) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== key))

describe('AC-11315.4 여덟 답의 정확한 칸', () => {
  it('AC-11315.4: status · link · ping · keep · send는 정한 칸 그대로 읽는다', () => {
    expect(readKakaoReply('status', GOOD.status)).toEqual({ do: 'status', ...LINKED })
    expect(readKakaoReply('status', { ...head('status'), ...NOT_LINKED })).toEqual({ do: 'status', ...NOT_LINKED })
    expect(readKakaoReply('link', GOOD.link)).toEqual({ do: 'link', saved: true, ...LINKED })
    expect(readKakaoReply('link', { ...head('link'), saved: false, ...NOT_LINKED })).toEqual({ do: 'link', saved: false, ...NOT_LINKED })
    expect(readKakaoReply('ping', GOOD.ping)).toEqual({ do: 'ping', ok: false, code: 'E-KAKAO-NET' })
    expect(readKakaoReply('ping', { ...head('ping'), ok: true, code: null })).toEqual({ do: 'ping', ok: true, code: null })
    expect(readKakaoReply('keep', GOOD.keep)).toEqual({ do: 'keep', ok: true })
    expect(readKakaoReply('send', GOOD.send)).toEqual({ do: 'send', sent: true, arrived: false, type: 'LMS', code: null })
    const refused = { sent: false, arrived: false, type: null, code: 'E-KAKAO-LIMIT' }
    expect(readKakaoReply('send', { ...head('send'), ...refused })).toEqual({ do: 'send', ...refused })
  })

  it('AC-11315.4: people은 줄을 사람 · 넣어 둔 번호 모양으로 바꾼다', () => {
    expect(readKakaoReply('people', GOOD.people)).toEqual({
      do: 'people',
      people: [
        { chart: '1042', name: '김하늘', mask: '010-****-1101', kind: 'm' },
        { chart: '76', name: '정민호', mask: '051-***-1105', kind: 't' },
        { chart: '2213', name: '박서준', mask: '', kind: 'n' },
      ],
      kept: [{ apptId: APPT, mask: '010-****-7777' }],
    })
    expect(readKakaoReply('people', { ...head('people'), people: [], kept: [] })).toEqual({ do: 'people', people: [], kept: [] })
  })

  it.each(DOES)('AC-11315.4: %s에 모르는 칸이 있거나 칸이 하나라도 빠지면 null이다', (what) => {
    expect(readKakaoReply(what, GOOD[what])).not.toBeNull()
    expect(readKakaoReply(what, { ...GOOD[what], phone: null })).toBeNull()
    expect(readKakaoReply(what, { ...GOOD[what], extra: 1 })).toBeNull()
    for (const key of Object.keys(GOOD[what])) expect(readKakaoReply(what, without(GOOD[what], key)), key).toBeNull()
  })

  it.each(DOES)('AC-11315.4: %s의 판 · kind · do가 물은 것과 다르면 null이다', (what) => {
    expect(readKakaoReply(what, { ...GOOD[what], v: 2 })).toBeNull()
    expect(readKakaoReply(what, { ...GOOD[what], kind: 'followup' })).toBeNull()
    for (const other of DOES.filter((d) => d !== what)) expect(readKakaoReply(what, GOOD[other]), other).toBeNull()
  })

  it.each([null, undefined, 'ok', 1, true, [], [GOOD.status]])('AC-11315.4: 묶음이 아니면(%j) null이다', (json) => {
    for (const what of DOES) expect(readKakaoReply(what, json), what).toBeNull()
  })

  it('AC-11315.4: status에는 saved가 없고 link에는 있어야 한다', () => {
    expect(readKakaoReply('status', { ...GOOD.status, saved: true })).toBeNull()
    expect(readKakaoReply('link', without(GOOD.link, 'saved'))).toBeNull()
  })

  it.each<[KakaoDo, Rec]>([
    ['status', { linked: 'true' }],
    ['status', { pcTag: 'ABCDEF0123456789' }],
    ['status', { pcTag: TAG.slice(1) }],
    ['status', { sender: '' }],
    ['status', { test: '시험 번호' }],
    ['status', { sentToday: -1 }],
    ['status', { sentToday: 1.5 }],
    ['status', { sentToday: '3' }],
    ['link', { saved: null }],
    ['ping', { ok: 1 }],
    ['ping', { code: '솔라피가 거절함' }],
    ['ping', { code: 'e-kakao-net' }],
    ['keep', { ok: null }],
    ['send', { sent: null }],
    ['send', { arrived: 'yes' }],
    ['send', { type: 'ATA' }], // 문자로 물었다
    ['talk', { type: 'SMS' }], // 카톡으로 물었다
    ['talk', { sent: 1 }],
    ['patient', { type: 'SMS' }], // 문자로 대신 보내지 않는다
    ['patient', { arrived: null }],
    ['patient', { phone: '010-****-1101' }],
    ['patient', { name: '김하늘' }],
    ['talk', { code: '솔라피가 거절함' }],
    ['send', { code: '' }],
    ['people', { people: null }],
    ['people', { kept: {} }],
    ['people', { people: [['1042', '김하늘', '010-****-1101']] }],
    ['people', { people: [['1042', '김하늘', '010-****-1101', 'm', '1990']] }],
    ['people', { people: [['A-77', '김하늘', '010-****-1101', 'm']] }],
    ['people', { people: [[1042, '김하늘', '010-****-1101', 'm']] }],
    ['people', { people: [['1042', null, '010-****-1101', 'm']] }],
    ['people', { people: [['1042', '가'.repeat(41), '010-****-1101', 'm']] }],
    ['people', { people: [['1042', '김하늘', '010-****-1101', 'x']] }],
    ['people', { people: [['1042', '김하늘', '', 'm']] }], // 번호가 있다면서 가린 글이 없음
    ['people', { people: [['1042', '김하늘', '010-****-1101', 'n']] }], // 없다면서 가린 글이 있음
    ['people', { people: Array.from({ length: 101 }, (_, i) => [String(i + 1), '김하늘', '', 'n']) }],
    ['people', { kept: [['1042', '010-****-7777']] }],
    ['people', { kept: [[APPT, '']] }],
    ['people', { kept: [[APPT]] }],
  ])('AC-11315.4: %s의 칸 값이 틀리면(%j) null이다', (what, over) => {
    expect(readKakaoReply(what, { ...GOOD[what], ...over })).toBeNull()
  })

  it('AC-11315.4: 받은 묶음을 그대로 넘기지 않고 정한 칸으로 새로 만든다', () => {
    const read = readKakaoReply('people', GOOD.people)
    expect(read?.people).not.toBe(ROWS)
    expect(Object.keys(read ?? {})).toEqual(['do', 'people', 'kept'])
  })
})

describe('AC-11325.1 솔라피 채널 · 문구 목록', () => {
  const read = (over: Rec) => readKakaoReply('talks', { ...GOOD.talks, ...over })
  const withTemplate = (over: Rec) => read({ templates: [{ ...TEMPLATE, ...over }] })
  const [id, name, searchId] = CHANNEL

  it('AC-11325.1: 채널(번호 · 이름 · 검색용 아이디)과 문구 일곱 칸을 새로 만들어 준다. 글에 전화번호가 있어도 버리지 않는다', () => {
    const { channel, ...rest } = TEMPLATE
    expect(readKakaoReply('talks', GOOD.talks)).toEqual({ do: 'talks', code: null, channels: [{ id, name, searchId }], templates: [{ ...rest, channelId: channel }] })
  })

  it('AC-11325.1: 거절(열쇠 없음 · 끊김)은 code와 빈 목록 둘로 온다', () => {
    expect(read({ code: 'E-KAKAO-NOKEY', channels: [], templates: [] })).toEqual({ do: 'talks', code: 'E-KAKAO-NOKEY', channels: [], templates: [] })
    expect(read({ code: '열쇠 없음' })).toBeNull()
    expect(readKakaoReply('talks', without(GOOD.talks, 'code'))).toBeNull()
  })

  it('AC-11325.1: 열쇠 · 남은 돈 · 전화번호 같은 모르는 칸이 있거나 칸이 빠지면 null이다', () => {
    for (const extra of [{ apiKey: 'x' }, { balance: 100 }, { phoneNumber: '01000000000' }]) {
      expect(read(extra)).toBeNull()
      expect(withTemplate(extra)).toBeNull()
    }
    for (const key of Object.keys(TEMPLATE)) expect(read({ templates: [without(TEMPLATE, key)] }), key).toBeNull()
  })

  it.each<[string, Rec]>([
    ['채널이 목록이 아님', { channels: null }],
    ['채널 줄이 묶음', { channels: [{ id, name, searchId }] }],
    ['채널 줄 칸이 모자람', { channels: [[id, name]] }],
    ['채널 줄 칸이 더 있음', { channels: [[...CHANNEL, '01000000000']] }],
    ['채널 번호 꼴', { channels: [['KA01 PF', name, searchId]] }],
    ['채널 번호 길이', { channels: [['K'.repeat(65), name, searchId]] }],
    ['채널 이름 없음', { channels: [[id, '', searchId]] }],
    ['채널 이름 길이', { channels: [[id, '가'.repeat(201), searchId]] }],
    ['채널 수', { channels: Array.from({ length: 101 }, () => CHANNEL) }],
    ['문구 수', { templates: Array.from({ length: 201 }, () => TEMPLATE) }],
    ['문구 번호 꼴', { templates: [{ ...TEMPLATE, id: '문구' }] }],
    ['문구 채널 번호 없음', { templates: [{ ...TEMPLATE, channel: null }] }],
    ['모르는 상태', { templates: [{ ...TEMPLATE, state: 'APPROVED' }] }],
    ['상태가 물려받은 이름', { templates: [{ ...TEMPLATE, state: 'toString' }] }],
    ['글이 글자가 아님', { templates: [{ ...TEMPLATE, content: null }] }],
    ['글 길이', { templates: [{ ...TEMPLATE, state: 'off', content: '가'.repeat(1_001) }] }],
    ['제목이 숫자', { templates: [{ ...TEMPLATE, title: 1 }] }],
    ['제목 길이', { templates: [{ ...TEMPLATE, title: '가'.repeat(201) }] }],
    ['작은 제목 길이', { templates: [{ ...TEMPLATE, sub: '가'.repeat(201) }] }],
  ])('AC-11325.1: %s이(가) 틀리면 null이다', (_, over) => {
    expect(read(over)).toBeNull()
  })

  it('AC-11325.1: 고를 수 있는(통과) 문구는 이름 · 글이 비면 안 된다. 쓸 수 없음 · 심사 중 · 반려 문구 하나가 비었다고 목록을 버리지 않는다', () => {
    for (const bad of [{ content: '' }, { name: '' }]) {
      expect(withTemplate(bad), JSON.stringify(bad)).toBeNull()
      for (const state of ['off', 'wait', 'reject']) expect(withTemplate({ ...bad, state }), state).not.toBeNull()
    }
    expect(withTemplate({ content: '가'.repeat(1_000) })).not.toBeNull()
    expect(read({ channels: Array.from({ length: 100 }, () => CHANNEL), templates: Array.from({ length: 200 }, () => TEMPLATE) })?.templates).toHaveLength(200)
  })

  it('AC-11325.5: talk 답은 send와 같은 네 칸이고 종류는 ATA뿐이다. 거절은 code로 온다', () => {
    expect(readKakaoReply('talk', GOOD.talk)).toEqual({ do: 'talk', sent: true, arrived: true, type: 'ATA', code: null })
    const refused = { sent: false, arrived: false, type: null, code: 'E-KAKAO-TALK' }
    expect(readKakaoReply('talk', { ...head('talk'), ...refused })).toEqual({ do: 'talk', ...refused })
    expect(readKakaoReply('talk', { ...GOOD.talk, code: 'E-01012341101' })).toBeNull()
  })
})

describe('AC-11315.4 전체 전화번호 꼴이 섞이면 통째로 거절', () => {
  const FULL = [
    '01012341101',
    '010-1234-1101',
    '010 1234 1101',
    '010.1234.1101',
    '(010)1234-1101',
    '0111231101',
    '011-123-1101',
    '+82 10-1234-1101',
    '０１０-１２３４-１１０１',
    '010‑1234–1101',
  ]

  it.each(FULL)('AC-11315.4: 가린 번호 자리에 전체 번호 %s가 오면 null이다', (phone) => {
    expect(readKakaoReply('people', { ...GOOD.people, people: [['1042', '김하늘', phone, 'm']] })).toBeNull()
    expect(readKakaoReply('people', { ...GOOD.people, kept: [[APPT, phone]] })).toBeNull()
    expect(readKakaoReply('status', { ...GOOD.status, sender: phone })).toBeNull()
    expect(readKakaoReply('status', { ...GOOD.status, test: phone })).toBeNull()
    expect(readKakaoReply('link', { ...GOOD.link, test: phone })).toBeNull()
  })

  it.each(FULL)('AC-11315.4: 이름에 전체 번호 %s가 섞인 줄 하나가 있으면 다른 줄까지 모두 안 준다', (phone) => {
    expect(readKakaoReply('people', { ...GOOD.people, people: [...ROWS, ['587', '이도윤', '010-****-1103', 'm']] })).not.toBeNull()
    expect(readKakaoReply('people', { ...GOOD.people, people: [...ROWS, ['587', `이도윤 ${phone}`, '010-****-1103', 'm']] })).toBeNull()
  })

  it('AC-11315.4: 차트번호 · 오류 번호 자리에 숨은 전체 번호도 거절한다', () => {
    expect(readKakaoReply('people', { ...GOOD.people, people: [['0111231101', '김하늘', '010-****-1101', 'm']] })).toBeNull()
    expect(readKakaoReply('ping', { ...GOOD.ping, code: 'E-010-1234-1101' })).toBeNull()
    expect(readKakaoReply('send', { ...GOOD.send, code: 'E-01012341101' })).toBeNull()
  })

  it('AC-11315.4: 비트에 적힌 짧은 번호 · 대표 번호처럼 꼴이 다른 가린 번호 한 줄 때문에 100명 답을 버리지 않는다', () => {
    for (const mask of ['1588-****', '***-1105', '02-****-1105', '011-***-1101', '****', '0505-****-1105']) {
      const people = [...ROWS, ['587', '이도윤', mask, 't']]
      expect(readKakaoReply('people', { ...GOOD.people, people })?.people.at(-1), mask).toEqual({ chart: '587', name: '이도윤', mask, kind: 't' })
    }
  })

  it('AC-11315.4: 덜 가려진 번호는 가린 꼴이 아니라 거절한다', () => {
    for (const mask of ['051-123-1105', '0511231105', '010-12**-1101', '010-****-11012', '****'.repeat(6)]) {
      expect(readKakaoReply('people', { ...GOOD.people, people: [['1042', '김하늘', mask, 'm']] }), mask).toBeNull()
    }
  })

  it('AC-11315.4: 꼬리표 · 예약 id에 01로 시작하는 숫자 열이 있어도 전화번호로 보지 않는다', () => {
    expect(readKakaoReply('status', GOOD.status)?.pcTag).toBe(TAG)
    expect(readKakaoReply('people', GOOD.people)?.kept).toHaveLength(1)
  })
})

describe('AC-11315.4 환자 값이 지나는 자리', () => {
  const DIR = join(process.cwd(), 'src/lib/kakao')
  const sources = () => readdirSync(DIR).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  const imports = (src: string) => [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]!)

  it('AC-11315.4: reply.ts는 모양(@/types/kakao)만 import한다', () => {
    expect(imports(readFileSync(join(DIR, 'reply.ts'), 'utf8'))).toEqual(['@/types/kakao'])
  })

  it('AC-11315.4: lib/kakao 소스 다섯은 네트워크 · console · 저장소 · React · supabase · 통로를 쓰지 않는다', () => {
    expect(sources().sort()).toEqual(['reply.ts', 'talk.ts', 'template.ts', 'view.ts', 'when.ts'])
    for (const name of sources()) {
      const src = readFileSync(join(DIR, name), 'utf8')
      expect(src, name).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|console|localStorage|sessionStorage|indexedDB|postMessage)\b\s*[.(]/)
      expect(src, name).not.toMatch(/\bimport\s*\(/)
      for (const from of imports(src)) {
        expect(from, name).toMatch(/^(@\/types\/(kakao|clinicProfile)|@\/lib\/analytics\/dates|@\/lib\/clinic\/format|@\/lib\/errors|\.\/(when|template))$/)
      }
    }
  })
})

describe('AC-15003.1 환자에게 보낸 답(patient)', () => {
  it('AC-15003.1: talk와 같은 네 칸이고 종류는 ATA뿐이다. 거절 번호 셋도 code로 온다', () => {
    expect(readKakaoReply('patient', GOOD.patient)).toEqual({ do: 'patient', sent: true, arrived: false, type: 'ATA', code: null })
    for (const code of ['E-KAKAO-NIGHT', 'E-KAKAO-NOTALK', 'E-KAKAO-PHONE']) {
      const refused = { sent: false, arrived: false, type: 'ATA', code }
      expect(readKakaoReply('patient', { ...head('patient'), ...refused })).toEqual({ do: 'patient', ...refused })
    }
    expect(readKakaoReply('patient', GOOD.talk)).toBeNull()
    expect(readKakaoReply('patient', { ...GOOD.patient, code: 'E-01012341101' })).toBeNull()
  })
})
