// 확장의 검사·넘기기 순수 함수(TASK-3, REQ-003). 명령 표·origin은 src/lib/bridge/commands.json 하나에서 온다
import { describe, expect, it } from 'vitest'
import commands from '../../src/lib/bridge/commands.json'
import { checkRequest, INPUT_KEEP_MS, isOurOrigin, withExtensionInfo } from './relay'

const ORIGIN = commands.origin
/** 옛 주소: 옛 주소 → 새 주소 넘기기가 끝날 때까지 함께 받는다(REQ-6401) */
const OLD_ORIGIN = 'https://seoseungkwanapp.vercel.app'
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'

function request(over: Record<string, unknown> = {}) {
  return { v: commands.protocol, id: ID, cmd: 'hello', args: {}, ...over }
}

describe('AC-003.2 AC-6401.1 우리 사이트 origin(새 주소·옛 주소)만 받는다', () => {
  it('AC-6401.1: commands.json origin은 새 주소 https://n-medi.vercel.app이고, 글자까지 같으면 받는다', () => {
    expect(ORIGIN).toBe('https://n-medi.vercel.app')
    expect(isOurOrigin(ORIGIN)).toBe(true)
  })

  it('AC-6401.1: 옛 주소 https://seoseungkwanapp.vercel.app도 글자까지 같으면 받는다', () => {
    expect(isOurOrigin(OLD_ORIGIN)).toBe(true)
  })

  it.each([
    undefined,
    '',
    'null',
    // 옛 주소의 비슷한 꼴
    'http://seoseungkwanapp.vercel.app',
    'https://seoseungkwanapp.vercel.app/',
    'https://seoseungkwanapp.vercel.app:443',
    'https://SEOSEUNGKWANAPP.vercel.app',
    'https://evil.seoseungkwanapp.vercel.app',
    'https://seoseungkwanapp.vercel.app.evil.com',
    // 새 주소의 비슷한 꼴
    'http://n-medi.vercel.app',
    'https://n-medi.vercel.app/',
    'https://n-medi.vercel.app:443',
    'https://N-MEDI.vercel.app',
    'https://N-medi.vercel.app',
    'https://evil.n-medi.vercel.app',
    'https://n-medi.vercel.app.evil.com',
    'https://n-medi.vercel.app/dashboard',
    ' https://n-medi.vercel.app',
    // 다른 vercel.app·그 밖
    'https://nmedi.vercel.app',
    'https://other-app.vercel.app',
    'https://vercel.app',
    'http://localhost:3000',
    `chrome-extension://${commands.extensionId}`,
  ])('AC-6401.1: %s 는 거절한다', (origin) => {
    expect(isOurOrigin(origin)).toBe(false)
  })
})

// spec google-link TASK-10: 확장 코드는 그대로, 새 명령표(수납 명령 여덟)로 다시 묶은 0.5.0이 sheet.*를 통과시킨다
describe('AC-8511.1 수납 명령 sheet.* 여덟은 통과한다', () => {
  const SHEET_ARGS: Record<string, Record<string, unknown>> = {
    'sheet.status': {},
    'sheet.code': {},
    'sheet.link': { url: 'https://script.google.com/macros/s/AKfycbFAKE0123456789/exec', shareWith: ['desk@fake.test'] },
    'sheet.import': {},
    'sheet.ping': { settings: { templateUrl: 'x' } },
    'sheet.catalog': {},
    'sheet.months': { settings: {}, months: ['2026-10'] },
    'sheet.fill': { day: '2026-10-30', mode: 'fillEmpty', auto: true, settings: {} },
  }

  it('AC-8511.1 명령 표에 sheet.* 여덟이 있다', () => {
    expect(Object.keys(commands.commands).filter((c) => c.startsWith('sheet.'))).toEqual(Object.keys(SHEET_ARGS))
  })

  it.each(Object.keys(SHEET_ARGS))('AC-8511.1 %s 요청은 checkRequest를 지나고 봉투를 고치지 않는다', (cmd) => {
    const msg = request({ cmd, args: SHEET_ARGS[cmd] })
    const checked = checkRequest(msg)
    expect(checked.ok).toBe(true)
    if (checked.ok) expect(checked.req).toBe(msg)
  })

  it('AC-8511.1 비슷한 이름(sheet.delete·sheet.Fill)은 여전히 E-BRIDGE-REJECTED', () => {
    for (const cmd of ['sheet.delete', 'sheet.Fill', 'sheet']) {
      expect(checkRequest(request({ cmd })).ok, cmd).toBe(false)
    }
  })
})

// spec revisit-sync TASK-8: 확장 코드는 그대로, 새 명령표(리비짓 명령 넷)로 다시 묶은 0.6.0이 revisit.*를 통과시킨다(칸 검사는 도우미가 한다)
describe('AC-9715.1 리비짓 명령 revisit.* 넷은 통과한다', () => {
  const REVISIT_ARGS: Record<string, Record<string, unknown>> = {
    'revisit.status': {},
    'revisit.link': {},
    'revisit.ping': {},
    'revisit.push': { payload: '{"v":1,"run":"open","from":"2026-11-30","to":"2026-11-30","dry":false,"tagNames":["F/U예정"],"tags":{"900001":[0]}}' },
  }

  it('AC-9715.1 명령 표에 revisit.* 넷이 status·link·ping·push 차례로 있다', () => {
    expect(Object.keys(commands.commands).filter((c) => c.startsWith('revisit.'))).toEqual(Object.keys(REVISIT_ARGS))
  })

  it.each(Object.keys(REVISIT_ARGS))('AC-9715.1 %s 요청은 checkRequest를 지나고 봉투를 고치지 않는다', (cmd) => {
    const msg = request({ cmd, args: REVISIT_ARGS[cmd] })
    const before = structuredClone(msg)
    const checked = checkRequest(msg)
    expect(checked.ok).toBe(true)
    if (checked.ok) expect(checked.req).toBe(msg)
    expect(msg).toEqual(before)
  })

  it('AC-9715.1 비슷한 이름(revisit.key·revisit.Push·revisit)은 여전히 E-BRIDGE-REJECTED', () => {
    for (const cmd of ['revisit.key', 'revisit.Push', 'revisit', 'revisit.push ']) {
      expect(checkRequest(request({ cmd })).ok, cmd).toBe(false)
    }
  })
})

// spec erp-tab TASK-2: 확장 코드·판은 그대로다. 이 명령들은 늘 바로 잇기(route direct)로 보내고, 다음에 확장을 새로 묶으면 확장 길도 넘겨준다
// spec phone-erp AC-19406.2: 폰에서 시킨 채우기 명령 셋(erp.fill · fillState · fillStop)도 같다(이미 깔린 0.6.0은 이 이름을 몰라 바로 잇기로만 쓴다)
describe('AC-11402.1 AC-19406.2 ERP 마감 명령 closing.* 셋과 erp.*는 통과한다', () => {
  const ERP_ARGS: Record<string, Record<string, unknown>> = {
    'closing.codes': {},
    'closing.day': { date: '2026-11-09', groups: [{ key: 'carm', codes: ['CARM1'] }] },
    'closing.findCodes': { text: 'CARM' },
    'erp.open': { job: { v: 1 } },
    'erp.fill': { job: '{"v":1}', link: '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5', at: '1766400000000', nonce: 'AAECAwQFBgcICQoLDA0ODw==', sig: 'A' },
    'erp.fillState': {},
    'erp.fillStop': {},
  }

  it('AC-11402.1 AC-19406.2 명령 표에 closing.* 셋과 erp.open · erp.fill 셋이 있다', () => {
    expect(Object.keys(commands.commands).filter((c) => c.startsWith('closing.') || c.startsWith('erp.'))).toEqual(Object.keys(ERP_ARGS))
  })

  it.each(Object.keys(ERP_ARGS))('AC-11402.1 %s 요청은 checkRequest를 지나고 봉투를 고치지 않는다', (cmd) => {
    const msg = request({ cmd, args: ERP_ARGS[cmd] })
    const before = structuredClone(msg)
    const checked = checkRequest(msg)
    expect(checked.ok).toBe(true)
    if (checked.ok) expect(checked.req).toBe(msg)
    expect(msg).toEqual(before)
  })

  it('AC-11402.1 비슷한 이름(closing.month·closing.Day·erp.fil)은 여전히 E-BRIDGE-REJECTED', () => {
    for (const cmd of ['closing.month', 'closing.Day', 'closing', 'erp.fil', 'erp.Fill', 'erp', 'erp.open ']) {
      expect(checkRequest(request({ cmd })).ok, cmd).toBe(false)
    }
  })
})

// spec kakao-alimtalk TASK-6: 확장은 명령 이름만 본다 — 이미 깔린 0.6.0이 contact.targets {kind:'kakao', ask}를 그대로 넘긴다(새 판 없음)
describe('AC-11315.1 카톡알림 contact.targets kind kakao는 지금 확장(0.6.0)을 그대로 지난다', () => {
  it('AC-11315.1 ask가 든 요청은 checkRequest를 지나고 봉투를 고치지 않는다', () => {
    const period = { from: '2026-12-12', to: '2026-12-12' }
    for (const ask of [{ do: 'status' }, { do: 'people', charts: ['900001'], appts: [] }]) {
      const msg = request({ cmd: 'contact.targets', args: { kind: 'kakao', ...period, ask } })
      const before = structuredClone(msg)
      const checked = checkRequest(msg)
      expect(checked.ok).toBe(true)
      if (checked.ok) expect(checked.req).toBe(msg)
      expect(msg).toEqual(before)
    }
  })

  it('AC-11315.1 새 이름 kakao.*은 명령 표에 없어 E-BRIDGE-REJECTED다(그래서 kind로 보낸다), 명령 이름은 38개(ERP 마감 넷 · erp-tab TASK-2, 폰 넷 · phone-memo AC-19115.1, 폰으로 ERP 채우기 셋 · phone-erp AC-19406.2, 늘 연결 둘 · phone-always AC-19704.3을 더한 수)', () => {
    expect(Object.keys(commands.commands)).toHaveLength(38)
    for (const cmd of ['kakao.send', 'kakao.status', 'kakao']) expect(checkRequest(request({ cmd })).ok, cmd).toBe(false)
  })
})

describe('AC-003.3 봉투 {v, id, cmd, args} 검사', () => {
  it.each(Object.keys(commands.commands))('명령 표의 %s 는 통과하고 같은 객체를 그대로 돌려준다', (cmd) => {
    const msg = request({ cmd, args: cmd === 'bit.input' ? { payload: '{"items":[]}' } : {} })
    const checked = checkRequest(msg)
    expect(checked.ok).toBe(true)
    if (checked.ok) expect(checked.req).toBe(msg)
    // 검사가 봉투를 고치지 않는다
    expect(msg).toEqual(request({ cmd, args: cmd === 'bit.input' ? { payload: '{"items":[]}' } : {} }))
  })

  it.each([
    ['명령 표에 없는 cmd', request({ cmd: 'bit.delete' })],
    ['객체의 기본 속성 이름 cmd(__proto__)', request({ cmd: '__proto__' })],
    ['객체의 기본 속성 이름 cmd(constructor)', request({ cmd: 'constructor' })],
    ['객체의 기본 속성 이름 cmd(toString)', request({ cmd: 'toString' })],
    ['cmd가 글자가 아님', request({ cmd: 1 })],
    ['v가 protocol과 다름', request({ v: commands.protocol + 1 })],
    ['v가 글자', request({ v: String(commands.protocol) })],
    ['args가 없음', { v: commands.protocol, id: ID, cmd: 'hello' }],
    ['args가 목록', request({ args: [] })],
    ['args가 null', request({ args: null })],
    ['args가 글자', request({ args: '{}' })],
    ['모르는 칸이 더 있음', request({ extra: 1 })],
    ['cmd가 없음', { v: commands.protocol, id: ID, args: {} }],
  ])('%s → E-BRIDGE-REJECTED (요청 id를 돌려준다)', (_name, msg) => {
    expect(checkRequest(msg)).toEqual({
      ok: false,
      reply: { v: commands.protocol, id: ID, type: 'error', code: 'E-BRIDGE-REJECTED' },
    })
  })

  it.each([
    ['봉투가 객체가 아님(글자)', JSON.stringify(request())],
    ['봉투가 null', null],
    ['봉투가 목록', [request()]],
    ['봉투가 숫자', 1],
    ['id가 없음', { v: commands.protocol, cmd: 'hello', args: {} }],
    ['id가 숫자', request({ id: 1 })],
    ['id가 빈 글자', request({ id: '' })],
    ['id에 허용하지 않는 글자', request({ id: '<script>' })],
    ['id가 64자보다 김', request({ id: 'a'.repeat(65) })],
  ])('%s → E-BRIDGE-REJECTED (id는 빈 글자)', (_name, msg) => {
    expect(checkRequest(msg)).toEqual({
      ok: false,
      reply: { v: commands.protocol, id: '', type: 'error', code: 'E-BRIDGE-REJECTED' },
    })
  })
})

describe('AC-003.6 hello 답에 확장 버전·protocol을 붙인다', () => {
  const ext = { version: '0.1.0', protocol: commands.protocol }

  it('result의 data에 extensionVersion·extensionProtocol을 더하고 원래 답은 고치지 않는다', () => {
    const reply = { v: 1, id: ID, type: 'result', data: { helperVersion: '0.1.0', protocol: 1 } }
    const before = structuredClone(reply)
    expect(withExtensionInfo(reply, ext)).toEqual({
      v: 1,
      id: ID,
      type: 'result',
      data: { helperVersion: '0.1.0', protocol: 1, extensionVersion: '0.1.0', extensionProtocol: commands.protocol },
    })
    expect(reply).toEqual(before)
  })

  it.each([
    ['error 답', { v: 1, id: ID, type: 'error', code: 'E-HELPER-BAD-MESSAGE' }],
    ['data가 객체가 아닌 result', { v: 1, id: ID, type: 'result', data: 'x' }],
    ['객체가 아닌 답', 'x'],
  ])('%s 는 그대로(같은 객체) 돌려준다', (_name, reply) => {
    expect(withExtensionInfo(reply, ext)).toBe(reply)
  })
})

describe('AC-003.7 bit.input 붙잡는 시간', () => {
  it('30분이다', () => {
    expect(INPUT_KEEP_MS).toBe(30 * 60 * 1000)
  })
})
