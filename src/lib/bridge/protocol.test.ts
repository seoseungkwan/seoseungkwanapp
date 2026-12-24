import { readFileSync } from 'node:fs'
import { describe, expect, expectTypeOf, it } from 'vitest'
import commands from './commands.json'
import { EXTENSION_ID } from './extensionId'
import type { ArgsOf, CallCommand, CommandName, ErpFillState, PatientSendCommand, ResultOf, SheetCommand } from '@/types/bridge'
import type { FillJob } from '@/lib/erp/fillJob'
import {
  CODE_PATTERN,
  GROUP_KEYS,
  MAX_CODE_LENGTH,
  PREFIX_PATTERN,
  type ClosingCodes,
  type ClosingCommand,
  type ClosingDay,
  type ClosingDayArgs,
  type FoundCodes,
} from '@/types/closing'
import type { KakaoAsk } from '@/types/kakao'
import type { RevisitLink, RevisitPing, RevisitStatus } from '@/types/revisit'
import {
  BridgeError,
  COMMANDS,
  PATIENT_COMMANDS,
  PROTOCOL,
  SEND_COMMANDS,
  SMALL_COMMANDS,
  checkHello,
  checkResult,
  isErrorCode,
  isPatient,
  isPatientCommand,
  isSendCommand,
  isSmallCommand,
} from './protocol'
import {
  CAL_HELPER,
  CAL_PAST_HELPER,
  KAKAO_HELPER,
  LATEST_HELPER,
  MIN_EXTENSION,
  MIN_HELPER,
  PHONE_ERP_HELPER,
  PHONE_HELPER,
  REVISIT_EXTENSION,
  REVISIT_HELPER,
  SHEET_EXTENSION,
  SHEET_HELPER,
  TALK_HELPER,
} from './versions'

describe('AC-004.1 확장 ID는 commands.json 한 곳에서', () => {
  it('AC-004.1 EXTENSION_ID는 commands.json의 extensionId 그대로다', () => {
    expect(EXTENSION_ID).toBe(commands.extensionId)
    expect(EXTENSION_ID).toMatch(/^[a-p]{32}$/)
  })

  it('AC-004.1 PROTOCOL은 commands.json의 protocol(1)이다', () => {
    expect(PROTOCOL).toBe(commands.protocol)
    expect(PROTOCOL).toBe(1)
  })
})

describe('AC-035.5 bit.input 묶음의 직접 확인 표시', () => {
  it('AC-035.5 items의 칸은 visitKey·chart·name·date·memo와 고르는 checkedByHand(참·거짓)다', () => {
    const payload = commands.commands['bit.input'].args.payload
    const fields = payload.fields.items.items.fields as Record<string, { type: string; optional?: boolean }>
    expect(Object.keys(fields).sort()).toEqual(['appends', 'chart', 'checkedByHand', 'date', 'dx', 'extraOnly', 'memo', 'name', 'notes', 'replaces', 'visitKey'])
    expect(fields.checkedByHand).toEqual({ type: 'bool', optional: true })
  })

  it('AC-18505.1 AC-18505.2 특정내역(notes) · 상병(dx) · extraOnly는 고르는 칸이다. memo도 고르는 칸이 되고, 메모 없이 온 사람은 도우미가 거절한다', () => {
    const fields = commands.commands['bit.input'].args.payload.fields.items.items.fields
    expect(fields.memo).toEqual({ type: 'string', min: 1, max: 32000, optional: true })
    expect(fields.extraOnly).toEqual({ type: 'bool', optional: true })
    expect(fields.notes).toMatchObject({ type: 'array', min: 1, max: 10, optional: true })
    expect(Object.keys(fields.notes.items.fields).sort()).toEqual(['code', 'ifEmpty', 'text'])
    expect(fields.notes.items.fields.ifEmpty).toEqual({ type: 'bool', optional: true }) // 문구로 만든 글(AC-18506.7)
    expect(fields.notes.items.fields.text).toEqual({ type: 'string', min: 1, max: 700 })
    const code = new RegExp(fields.notes.items.fields.code.pattern)
    for (const ok of ['eb422', '도수', 'C8140010']) expect(code.test(ok), ok).toBe(true)
    for (const bad of ['도 수', '', '가나다라마바사아자차카']) expect(code.test(bad), bad).toBe(false)
    expect(fields.dx).toMatchObject({ type: 'array', min: 1, max: 8, optional: true })
    const dx = new RegExp(fields.dx.items.pattern)
    for (const ok of ['M4806', 'S335']) expect(dx.test(ok), ok).toBe(true)
    for (const bad of ['m4806', 'M48.06', 'M4']) expect(dx.test(bad), bad).toBe(false)
  })
})

describe('AC-037.1 bit.input 묶음의 승인한 비트 메모', () => {
  it('AC-037.1 replaces는 고르는 글자 칸이고 1~4,000자다(AC-016.1의 메모 한도)', () => {
    const fields = commands.commands['bit.input'].args.payload.fields.items.items.fields as Record<string, unknown>
    expect(fields.replaces).toEqual({ type: 'string', min: 1, max: 4000, optional: true })
  })

  it('AC-037.5 AC-037.1 명령 표 어디에도 묻지 않기 칸과 originals가 없다: 사이트는 켤 수도 쓸 수도 없다', () => {
    const table = JSON.stringify(commands.commands)
    expect(table).not.toMatch(/noAsk|no_ask|originals|previousMemo/i)
  })
})

describe('AC-036.1 bit.input 묶음의 처방코드', () => {
  const field = () => commands.commands['bit.input'].args.payload.fields.code
  const shape = () => new RegExp(field().pattern)

  it('AC-036.1 code는 고르는 글자 칸이고 도우미가 처방 코드를 읽을 때의 허용 목록과 같다', () => {
    expect(field()).toEqual({ type: 'string', min: 1, max: 20, pattern: '^[0-9A-Z][0-9A-Z.-]{0,19}$', optional: true })
    expect(commands.commands['bit.input'].args.payload.fields.items.min).toBe(1)
  })

  it('AC-036.1 코드 표 42개가 대문자로 모두 든다', () => {
    // 표 파일은 tables.ts만 import한다(AC-007.4). 시험은 파일 글자로 읽는다
    const codeMap = JSON.parse(readFileSync(new URL('../precheck/data/codeMap.json', import.meta.url), 'utf-8')) as Record<string, unknown>
    const codes = Object.keys(codeMap)
    expect(codes).toHaveLength(42)
    expect(codes.filter((code) => !shape().test(code.toUpperCase()))).toEqual([])
  })

  it.each(['', 'la358', '처방코드', ' LA358', 'LA358 ', 'LA 358', '.LA358', '-LA358', 'ABCDEFGHIJ0123456789X'])('AC-036.1 틀린 모양(%j)은 표에서 걸린다', (code) => {
    expect(shape().test(code)).toBe(false)
  })
})

describe('AC-004.5·AC-004.6·AC-004.9 명령 표 읽기', () => {
  const table = commands.commands as Record<string, { patient: boolean; send?: boolean }>

  it('AC-004.5 웹이 아는 명령 이름은 commands.json의 명령과 같다(빠짐·더함 없음)', () => {
    expect([...COMMANDS].sort()).toEqual(Object.keys(table).sort())
  })

  it.each(Object.keys(table))('AC-004.5 isPatient(%s)는 표의 patient 값이다', (cmd) => {
    expect(isPatient(cmd)).toBe(table[cmd].patient)
  })

  it('AC-004.5 모르는 명령은 환자 자료로 보지도 숫자 명령으로 보지도 않는다', () => {
    expect(isPatient('nope')).toBe(false)
    expect(isPatient('constructor')).toBe(false)
    expect(SMALL_COMMANDS).not.toContain('constructor')
  })

  it('AC-004.6 숫자·상태 명령은 hello를 뺀 patient:false 명령이다', () => {
    const small = Object.keys(table).filter((c) => !table[c].patient && c !== 'hello')
    expect([...SMALL_COMMANDS].sort()).toEqual(small.sort())
  })

  it('AC-004.5 조각으로 받는 환자 자료 명령은 patient:true이고 send가 아닌 명령이다', () => {
    const patient = Object.keys(table).filter((c) => table[c].patient && !table[c].send)
    expect([...PATIENT_COMMANDS].sort()).toEqual(patient.sort())
  })

  // spec patients-bit-lists: 새 명단 둘은 명령 이름을 더하지 않고 contact.targets의 kind 값만 더한다(크롬 확장은 명령 이름만 본다)
  // spec clinic-calendar: 예약 탭 비트 찾기·접수와 비트 예약도 kind 값(calfind·calday)과 선택 칸 q만 더한다(확장 새 판 없음)
  // spec revisit-sync AC-9715.1: 리비짓 꼬리표 판정용 마지막 내원 줄도 kind 값(lastvisit)만 더한다(다른 칸 그대로)
  // spec kakao-alimtalk AC-11315.1: 카톡알림도 kind 값(kakao)과 선택 칸 ask(json 객체)만 더한다(확장 새 판 없음)
  it('AC-2801.5·AC-4902.1·AC-5903.4·AC-9715.1·AC-11315.1 contact.targets kind 값은 followup·injection·lapsed·reservation·sunap·calfind·calday·lastvisit·kakao이고 칸은 kind·from·to + 선택 q(글자 1~20)·ask(json 객체), 명령 이름은 그대로(환자 자료 조각 명령)다', () => {
    const targets = commands.commands['contact.targets']
    expect(targets.args.kind).toEqual({
      type: 'enum',
      values: ['followup', 'injection', 'lapsed', 'reservation', 'sunap', 'calfind', 'calday', 'lastvisit', 'kakao'],
    })
    const lastvisit: ArgsOf<'contact.targets'> = { kind: 'lastvisit', from: '2024-12-01', to: '2026-11-30' }
    expect(Object.keys(lastvisit)).toEqual(['kind', 'from', 'to'])
    expect(Object.keys(targets.args)).toEqual(['kind', 'from', 'to', 'q', 'ask'])
    expect((targets.args as Record<string, unknown>).q).toEqual({ type: 'string', min: 1, max: 20, optional: true })
    expect((targets.args as Record<string, unknown>).ask).toEqual({ type: 'json', of: 'object', optional: true })
    expect(targets.maxDays).toBe(1100)
    expect(COMMANDS).toContain('contact.targets')
    expect(PATIENT_COMMANDS).toContain('contact.targets')
    expect(Object.keys(table).filter((c) => c.startsWith('contact.'))).toEqual(['contact.targets'])
  })

  // spec sunap-ilji: 수납일지 고친 칸은 달 파일의 새 칸 sunap으로 저장한다(새 명령 없음)
  it('AC-4902.5 store.save payload 칸은 month·drafts·done·journal·sunap·contact·settings·visits(phone-always)이고 sunap은 고르는 객체 칸이다', () => {
    const fields = commands.commands['store.save'].args.payload.fields as Record<string, unknown>
    expect(Object.keys(fields)).toEqual(['month', 'drafts', 'done', 'journal', 'sunap', 'contact', 'settings', 'visits'])
    expect(fields.sunap).toEqual({ type: 'json', of: 'object', optional: true })
  })

  // spec revisit-sync AC-9715.1: Worker가 만든 차트 → 꼬리표 표를 도우미에 주는 revisit.push가 셋째 보내기 명령이다
  it('AC-004.9·AC-9715.1 보내는 명령은 store.save·bit.input·revisit.push 셋이다(표의 send:true)', () => {
    const send = Object.keys(table).filter((c) => table[c].send)
    expect([...SEND_COMMANDS].sort()).toEqual(['bit.input', 'revisit.push', 'store.save'])
    expect(send.sort()).toEqual(['bit.input', 'revisit.push', 'store.save'])
  })
})

describe('AC-004.6 오류 번호 모양', () => {
  it.each(['E-BRIDGE-BAD-REPLY', 'E-HELPER-MISSING', 'E-BIT-NOT-FOUND', 'E-X1'])('AC-004.6 %s는 오류 번호다', (code) => {
    expect(isErrorCode(code)).toBe(true)
  })

  it.each(['', 'E-', 'e-bridge', 'E-BRIDGE-', 'E--X', 'E-BRIDGE\n', 'E-가상환자01', `E-${'A'.repeat(70)}`, 1, null])(
    'AC-004.6 %j는 오류 번호가 아니다',
    (code) => {
      expect(isErrorCode(code)).toBe(false)
    },
  )

  it('AC-004.6 BridgeError는 번호만 싣는다', () => {
    const e = new BridgeError('E-BRIDGE-BAD-REPLY')
    expect(e).toBeInstanceOf(Error)
    expect(e.code).toBe('E-BRIDGE-BAD-REPLY')
    expect(e.message).toBe('E-BRIDGE-BAD-REPLY')
  })
})

// spec google-link TASK-10(REQ-8511·REQ-8541): 도우미 0.14.0 수납 명령 여덟 + 크롬 확장 0.5.0(새 명령표로 다시 묶음)
describe('AC-8511.1 수납 명령 여덟(sheet.*) — commands.json 모양', () => {
  const SHEET = ['sheet.status', 'sheet.code', 'sheet.link', 'sheet.import', 'sheet.ping', 'sheet.catalog', 'sheet.months', 'sheet.fill'] as const
  type Spec = { patient: boolean; send?: boolean; confirm?: boolean; maxDays?: number; args: Record<string, unknown> }
  const table = commands.commands as Record<string, Spec>
  const SETTINGS = { type: 'json', of: 'object' }

  it('AC-8511.1 commands.json에 sheet.* 여덟이 그 차례로 revenue.days 뒤에 있고 모두 patient:false·send 아님이다', () => {
    const names = Object.keys(table)
    expect(names.filter((c) => c.startsWith('sheet.'))).toEqual([...SHEET])
    expect(names.indexOf('sheet.status')).toBe(names.indexOf('revenue.days') + 1)
    for (const name of SHEET) {
      expect(table[name].patient, name).toBe(false)
      expect(table[name].send, name).toBeUndefined()
      expect(table[name].maxDays, name).toBeUndefined()
      expect(COMMANDS).toContain(name)
      expect(PATIENT_COMMANDS).not.toContain(name)
      expect(SEND_COMMANDS).not.toContain(name)
    }
  })

  it('AC-8511.1 confirm:true는 sheet.link 하나이고(확인 창은 도우미가 띄움), 주소·메일 칸(url·shareWith)도 sheet.link에만 있다', () => {
    expect(SHEET.filter((c) => table[c].confirm === true)).toEqual(['sheet.link'])
    for (const name of SHEET) {
      if (name === 'sheet.link') continue
      expect(table[name], name).not.toHaveProperty('confirm')
      const keys = Object.keys(table[name].args)
      for (const forbidden of ['url', 'shareWith', 'scriptUrl', 'webAppUrl', 'token', 'secret']) expect(keys, name).not.toContain(forbidden)
    }
  })

  it('AC-8511.1 args 모양: status·code·import {} · link {url 1~600자, shareWith 메일 0~10개} · ping {settings} · catalog {hospital?} · months {settings, months 1~13개} · fill {day, mode, auto, settings}', () => {
    expect(table['sheet.status'].args).toEqual({})
    expect(table['sheet.code'].args).toEqual({})
    expect(table['sheet.import'].args).toEqual({})
    const link = table['sheet.link'].args as Record<string, Record<string, unknown>>
    expect(Object.keys(link)).toEqual(['url', 'shareWith'])
    expect(link.url).toEqual({ type: 'string', min: 1, max: 600 })
    expect(link.shareWith).toMatchObject({ type: 'array', min: 0, max: 10, items: { type: 'string', min: 6, max: 254 } })
    const mail = new RegExp(String((link.shareWith.items as { pattern: string }).pattern))
    expect(mail.test('desk@fake.test')).toBe(true)
    for (const bad of ['not-a-mail', 'a@b', 'desk@fake.test' + String.fromCharCode(10), 'des k@fake.test', '가상@fake.test', 'desk@@fake.test']) expect(mail.test(bad), bad).toBe(false)
    expect(table['sheet.ping'].args).toEqual({ settings: SETTINGS })
    expect(table['sheet.catalog'].args).toEqual({ hospital: { type: 'string', min: 1, max: 32, optional: true } })
    expect(table['sheet.months'].args).toEqual({ settings: SETTINGS, months: { type: 'array', min: 1, max: 13, items: { type: 'month' } } })
    expect(table['sheet.fill'].args).toEqual({
      day: { type: 'date' },
      mode: { type: 'enum', values: ['fillEmpty', 'overwrite'] },
      auto: { type: 'bool' },
      settings: SETTINGS,
    })
  })

  it('AC-8511.1 types/bridge.ts의 SheetCommand·ArgsOf가 명령 표와 같은 모양이다', () => {
    const names: readonly SheetCommand[] = SHEET
    const asCommand: readonly CommandName[] = names
    expect(asCommand).toHaveLength(8)
    const fill: ArgsOf<'sheet.fill'> = { day: '2026-10-30', mode: 'fillEmpty', auto: true, settings: {} }
    const link: ArgsOf<'sheet.link'> = { url: 'https://script.google.com/macros/s/AKfycbFAKE0123456789/exec', shareWith: [] }
    const months: ArgsOf<'sheet.months'> = { settings: {}, months: ['2026-10'] }
    const catalog: ArgsOf<'sheet.catalog'> = {}
    expect(Object.keys(fill)).toEqual(Object.keys(table['sheet.fill'].args))
    expect(Object.keys(link)).toEqual(Object.keys(table['sheet.link'].args))
    expect(Object.keys(months)).toEqual(Object.keys(table['sheet.months'].args))
    expect(catalog).toEqual({})
  })

  // TASK-23 (라): 통로가 sheet.* 답을 모두 E-BRIDGE-BAD-REPLY로 거절하던 것(checkResult에 경우 없음)을 고친다 — 명령마다 정해 둔 읽기 함수로 본다
  it('AC-004.6 checkResult는 sheet.* 여덟마다 검사가 있다 — 맞는 답은 참, 빈 묶음·판(v) 없는 답은 거짓', () => {
    const TAG = '0123456789abcdef'
    const good: Record<SheetCommand, unknown> = {
      'sheet.status': { v: 1, secretTag: null, bitsheet: false, codeVersion: '0', url: null, shareWith: [], verified: false },
      'sheet.code': { v: 1, secretTag: TAG, codeVersion: '8' },
      'sheet.link': { v: 1, ok: true },
      'sheet.import': { v: 1, secretTag: TAG, settings: {} },
      'sheet.ping': { v: 1, ok: false, code: 'E-GSHEET-NET' },
      'sheet.catalog': { v: 1, hospitals: [], depts: [], rx: [], hospitalName: '' },
      'sheet.months': { v: 1, version: '8', months: [] },
      'sheet.fill': { v: 1, unchanged: true, rows: 0 },
    }
    for (const cmd of SHEET) {
      expect(isSmallCommand(cmd), cmd).toBe(true)
      expect(checkResult(cmd, good[cmd]), cmd).toBe(true)
      expect(checkResult(cmd, {}), cmd).toBe(false)
      expect(checkResult(cmd, { ...(good[cmd] as object), v: undefined }), cmd).toBe(false)
      expect(checkResult(cmd, null), cmd).toBe(false)
    }
  })
})

describe('AC-8511.1·AC-8541.2·AC-9317.5·AC-9715.2·AC-10018.1·AC-10042.1·AC-11325.6·AC-19115.1 판 글자 — 도우미 0.34.0(리비짓 명령은 0.16.0부터, 수납 시트·지난 도착 400일은 0.14.0부터) · 크롬 확장 0.6.0(sheet.*는 0.5.0부터)', () => {
  const root = new URL('../../../', import.meta.url)

  it('AC-10204.1 AC-005.16 AC-8511.1 AC-9317.5 AC-9715.2 AC-10018.1 AC-10042.1 AC-11203.1 AC-11325.6 AC-19115.1 LATEST_HELPER는 0.34.0이고 helper/Directory.Build.props와 같다, SHEET_HELPER·CAL_PAST_HELPER는 0.14.0 그대로다', () => {
    expect(LATEST_HELPER).toBe('0.34.0')
    expect(SHEET_HELPER).toBe('0.14.0')
    expect(CAL_PAST_HELPER).toBe('0.14.0')
    const props = readFileSync(new URL('helper/Directory.Build.props', root), 'utf8')
    expect(props.match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe(LATEST_HELPER)
  })

  it('AC-8511.1 AC-9715.2 SHEET_EXTENSION은 0.5.0 그대로이고 extension/manifest.json version(0.6.0 = REVISIT_EXTENSION)은 그보다 높다', () => {
    expect(SHEET_EXTENSION).toBe('0.5.0')
    const manifest = JSON.parse(readFileSync(new URL('extension/manifest.json', root), 'utf8')) as { version: string }
    expect(manifest.version).toBe(REVISIT_EXTENSION)
    expect(manifest.version.localeCompare(SHEET_EXTENSION, undefined, { numeric: true })).toBeGreaterThan(0)
  })

  it('AC-9715.2 REVISIT_HELPER는 0.16.0(LATEST_HELPER 0.34.0보다 낮음), REVISIT_EXTENSION은 0.6.0 = extension/manifest.json version이다', () => {
    expect(REVISIT_HELPER).toBe('0.16.0')
    expect(REVISIT_HELPER.localeCompare(LATEST_HELPER, undefined, { numeric: true })).toBeLessThan(0)
    expect(REVISIT_EXTENSION).toBe('0.6.0')
    const manifest = JSON.parse(readFileSync(new URL('extension/manifest.json', root), 'utf8')) as { version: string }
    expect(manifest.version).toBe('0.6.0')
    expect(REVISIT_HELPER.localeCompare(SHEET_HELPER, undefined, { numeric: true })).toBeGreaterThan(0)
  })

  it('AC-11325.6 TALK_HELPER는 0.23.0이고 LATEST_HELPER 이하다(0.23.0을 내보낼 때 같다). KAKAO_HELPER 0.21.0 · MIN_HELPER 0.3.0 · 확장 0.6.0은 그대로다', () => {
    expect(TALK_HELPER).toBe('0.23.0')
    expect(TALK_HELPER.localeCompare(LATEST_HELPER, undefined, { numeric: true })).toBeLessThanOrEqual(0)
    expect(KAKAO_HELPER).toBe('0.21.0')
    expect(MIN_HELPER).toBe('0.3.0')
    expect((JSON.parse(readFileSync(new URL('extension/manifest.json', root), 'utf8')) as { version: string }).version).toBe('0.6.0')
  })

  it('AC-8541.2 AC-9715.2 MIN_HELPER·MIN_EXTENSION은 그대로(0.3.0·0.1.0) — 옛 도우미·확장 PC도 다른 도구는 막지 않는다, 예약 탭 비트 읽기 판(CAL_HELPER 0.10.0)도 그대로', () => {
    expect(MIN_HELPER).toBe('0.3.0')
    expect(MIN_EXTENSION).toBe('0.1.0')
    expect(CAL_HELPER).toBe('0.10.0')
    expect(SHEET_HELPER.localeCompare('0.13.2', undefined, { numeric: true })).toBeGreaterThan(0)
    expect(SHEET_EXTENSION.localeCompare('0.4.0', undefined, { numeric: true })).toBeGreaterThan(0)
  })
})

// spec kakao-alimtalk TASK-6(REQ-11315, design.md 3-5): 새 명령 이름 없이 contact.targets kind 'kakao' + 선택 칸 ask. 확장은 명령 이름만 보므로 0.6.0 그대로다
describe('AC-11315.1·AC-11315.3 카톡알림 통로 — kind kakao · ask · 도우미 0.21.0', () => {
  const root = new URL('../../../', import.meta.url)
  const TODAY = '2026-12-12'
  const ID = '11111111-2222-4333-8444-555555555555'

  it('AC-11315.1 AC-19115.1 AC-19406.2 명령 이름 목록은 38개다(ERP 마감 넷 · 폰 넷 · 폰으로 ERP 채우기 셋 · 늘 연결 둘을 더한 수): kakao.* 명령이 없고 kakao를 아는 곳은 contact.targets kind 하나다', () => {
    const names = Object.keys(commands.commands)
    expect(names).toHaveLength(38)
    expect(names.filter((name) => /kakao|solapi/i.test(name))).toEqual([])
    const kinds = names.filter((name) => JSON.stringify((commands.commands as Record<string, unknown>)[name]).includes('"kakao"'))
    expect(kinds).toEqual(['contact.targets'])
    expect(commands.protocol).toBe(1)
  })

  it('AC-11315.1 명령 표에 전화번호·열쇠 칸이 없다(ask 안쪽은 도우미 KakaoAsk가 칸마다 본다)', () => {
    const targets = JSON.stringify(commands.commands['contact.targets'])
    expect(targets).not.toMatch(/phone|apiKey|secret|"to":\{"type":"string"/i)
  })

  it('AC-11315.1 types/bridge.ts: kind kakao는 ask와 함께만, 다른 kind에는 ask가 없다(타입 검사 — tsc)', () => {
    const period = { from: TODAY, to: TODAY }
    const asks: KakaoAsk[] = [
      { do: 'status' },
      { do: 'link' },
      { do: 'ping' },
      { do: 'people', charts: ['900001'], appts: [ID] },
      { do: 'keep', appt: ID, phone: null },
      { do: 'send', id: ID, text: '{환자명}님', chart: '900001' },
    ]
    const args = asks.map((ask): ArgsOf<'contact.targets'> => ({ kind: 'kakao', ...period, ask }))
    expect(args.map((a) => (a.kind === 'kakao' ? a.ask.do : null))).toEqual(['status', 'link', 'ping', 'people', 'keep', 'send'])
    // @ts-expect-error kakao에는 ask가 꼭 있다
    const without: ArgsOf<'contact.targets'> = { kind: 'kakao', ...period }
    // @ts-expect-error 다른 kind에는 ask가 없다
    const other: ArgsOf<'contact.targets'> = { kind: 'lapsed', ...period, ask: { do: 'status' } }
    expect([without.kind, other.kind]).toEqual(['kakao', 'lapsed'])
  })

  it('AC-11315.3 KAKAO_HELPER는 0.21.0(LATEST_HELPER = helper/Directory.Build.props 이하)이고 MIN_HELPER 0.3.0·MIN_EXTENSION 0.1.0·확장 판 0.6.0은 그대로다', () => {
    expect(KAKAO_HELPER).toBe('0.21.0')
    expect(KAKAO_HELPER.localeCompare(LATEST_HELPER, undefined, { numeric: true })).toBeLessThanOrEqual(0)
    const props = readFileSync(new URL('helper/Directory.Build.props', root), 'utf8')
    expect(props.match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe(LATEST_HELPER)
    expect(MIN_HELPER).toBe('0.3.0')
    expect(MIN_EXTENSION).toBe('0.1.0')
    expect(REVISIT_EXTENSION).toBe('0.6.0')
    const manifest = JSON.parse(readFileSync(new URL('extension/manifest.json', root), 'utf8')) as { version: string }
    expect(manifest.version).toBe('0.6.0')
  })
})

// spec revisit-sync TASK-8(REQ-9715): 리비짓 명령 넷(design.md 3-9) — status·link·ping은 환자 자료 아님(result 하나), push는 보내기 명령(조각 답)
describe('AC-9715.1 리비짓 명령 넷(revisit.*) — commands.json 모양', () => {
  const REVISIT = ['revisit.status', 'revisit.link', 'revisit.ping', 'revisit.push'] as const
  const SMALL = ['revisit.status', 'revisit.link', 'revisit.ping'] as const
  type Spec = { patient: boolean; send?: boolean; confirm?: boolean; maxDays?: number; args: Record<string, unknown> }
  const table = commands.commands as Record<string, Spec>

  // design.md 3-9 글 그대로
  const DESIGN: Record<(typeof REVISIT)[number], unknown> = {
    'revisit.status': { patient: false, args: {} },
    'revisit.link': { patient: false, confirm: true, args: {} },
    'revisit.ping': { patient: false, args: {} },
    'revisit.push': {
      patient: true,
      send: true,
      args: {
        payload: {
          type: 'payload',
          fields: {
            v: { type: 'int', min: 1, max: 1 },
            run: { type: 'enum', values: ['first', 'open', 'evening', 'manual'] },
            from: { type: 'date', optional: true },
            to: { type: 'date', optional: true },
            dry: { type: 'bool' },
            tagNames: { type: 'array', min: 0, max: 10, items: { type: 'string', min: 1, max: 20, pattern: '^\\S{1,20}$' } },
            tags: { type: 'json', of: 'object' },
          },
        },
      },
    },
  }

  it('AC-9715.1 commands.json에 revisit.* 넷이 status·link·ping·push 차례로 sheet.fill 바로 뒤에 있고 design.md 3-9 글 그대로다', () => {
    const names = Object.keys(table)
    expect(names.filter((c) => c.startsWith('revisit.'))).toEqual([...REVISIT])
    const after = names.indexOf('sheet.fill') + 1
    expect(names.slice(after, after + 4)).toEqual([...REVISIT])
    for (const name of REVISIT) expect(table[name], name).toEqual(DESIGN[name])
  })

  it('AC-9715.1 status·link·ping은 patient:false·send 아님·인자 없음({})이고 웹은 숫자·상태 명령(call)으로 안다', () => {
    for (const name of SMALL) {
      expect(table[name].patient, name).toBe(false)
      expect(table[name].send, name).toBeUndefined()
      expect(table[name].maxDays, name).toBeUndefined()
      expect(table[name].args, name).toEqual({})
      expect(isPatient(name), name).toBe(false)
      expect(isSmallCommand(name), name).toBe(true)
      expect(SMALL_COMMANDS, name).toContain(name)
      expect(PATIENT_COMMANDS, name).not.toContain(name)
      expect(SEND_COMMANDS, name).not.toContain(name)
    }
  })

  it('AC-9715.1 revisit.push는 patient:true·send:true·args {payload}이고 웹은 보내기 명령으로만 안다(call·stream 목록에 없음)', () => {
    const push = table['revisit.push']
    expect(push.patient).toBe(true)
    expect(push.send).toBe(true)
    expect(push).not.toHaveProperty('confirm')
    expect(push).not.toHaveProperty('maxDays')
    expect(Object.keys(push.args)).toEqual(['payload'])
    expect(isPatient('revisit.push')).toBe(true)
    expect(isSendCommand('revisit.push')).toBe(true)
    expect(isSmallCommand('revisit.push')).toBe(false)
    expect(isPatientCommand('revisit.push')).toBe(false)
    expect(SEND_COMMANDS).toContain('revisit.push')
    expect(SMALL_COMMANDS).not.toContain('revisit.push')
    expect(PATIENT_COMMANDS).not.toContain('revisit.push')
  })

  it('AC-9715.1 confirm:true는 수납·리비짓 명령 가운데 sheet.link·revisit.link 둘이다(열쇠 창은 그 PC 도우미가 띄움)', () => {
    const outside = Object.keys(table).filter((c) => c.startsWith('sheet.') || c.startsWith('revisit.'))
    expect(outside.filter((c) => table[c].confirm === true)).toEqual(['sheet.link', 'revisit.link'])
  })

  it('AC-9715.1 revisit.push payload 칸 이름은 v·run·from·to·dry·tagNames·tags이고 열쇠·이름·전화·주민번호 칸은 리비짓 명령 어디에도 없다', () => {
    const payload = table['revisit.push'].args.payload as { type: string; fields: Record<string, { optional?: boolean }> }
    expect(payload.type).toBe('payload')
    expect(Object.keys(payload.fields)).toEqual(['v', 'run', 'from', 'to', 'dry', 'tagNames', 'tags'])
    expect(Object.keys(payload.fields).filter((k) => payload.fields[k].optional === true)).toEqual(['from', 'to'])
    const text = JSON.stringify(REVISIT.map((c) => table[c]))
    expect(text).not.toMatch(/clientId|secret|token|key"|name"|phone|rrn|chart"/i)
  })

  it('AC-9715.1 tagNames 글자 꼴 ^\\S{1,20}$: 빈칸 없는 1~20자만', () => {
    const items = (table['revisit.push'].args.payload as { fields: { tagNames: { items: { pattern: string } } } }).fields.tagNames.items
    const shape = new RegExp(items.pattern)
    for (const ok of ['F/U예정', '장기미방문', '가', 'a'.repeat(20)]) expect(shape.test(ok), ok).toBe(true)
    for (const bad of ['', 'F/U 예정', ' 가', '가 ', 'a'.repeat(21), '가\n']) expect(shape.test(bad), JSON.stringify(bad)).toBe(false)
  })

  it('AC-9715.1 types/bridge.ts: SmallCommand·CallCommand에 셋, PatientSendCommand에 revisit.push, ArgsOf는 빈 묶음이다(타입 검사 — tsc)', () => {
    const small: readonly CallCommand[] = SMALL
    const send: PatientSendCommand = 'revisit.push'
    const asName: readonly CommandName[] = [...SMALL, send]
    expect(asName).toHaveLength(4)
    const empty: [ArgsOf<'revisit.status'>, ArgsOf<'revisit.link'>, ArgsOf<'revisit.ping'>] = [{}, {}, {}]
    expect(empty).toEqual([{}, {}, {}])
    expect(small).toEqual(['revisit.status', 'revisit.link', 'revisit.ping'])
    expectTypeOf<ResultOf<'revisit.status'>>().toEqualTypeOf<RevisitStatus>()
    expectTypeOf<ResultOf<'revisit.ping'>>().toEqualTypeOf<RevisitPing>()
    expectTypeOf<ResultOf<'revisit.link'>>().toEqualTypeOf<RevisitLink>()
    expectTypeOf<PatientSendCommand>().toEqualTypeOf<'store.save' | 'bit.input' | 'revisit.push'>()
  })
})

// spec revisit-sync AC-9715.3: 통로가 revisit.status·ping·link 답을 lib/revisit/reply 읽기 함수로 본다(정한 칸 · 숫자 · 참거짓 · 64자 이하 글자만)
describe('AC-9715.3 checkResult — revisit.status·ping·link 답 모양', () => {
  const TAG = '0123456789abcdef'
  const AT = '2026-12-01T08:47:00+09:00'
  const STATUS = { v: 1, hasKey: true, hospital: 1234, pcTag: TAG, testedAt: AT }
  const NO_KEY = { v: 1, hasKey: false, hospital: null, pcTag: null, testedAt: null }
  const PING = { v: 1, ok: true, hospital: 1234, testedAt: AT }
  const LINKED = { v: 1, saved: true, hospital: 1234, pcTag: TAG, testedAt: AT }
  const CANCELED = { v: 1, saved: false }

  it.each([
    ['revisit.status', STATUS],
    ['revisit.status', NO_KEY],
    ['revisit.ping', PING],
    ['revisit.link', LINKED],
    ['revisit.link', CANCELED],
  ] as const)('AC-9715.3 %s의 맞는 답 %j는 참이다', (cmd, data) => {
    expect(checkResult(cmd, data)).toBe(true)
  })

  it.each([
    ['revisit.status', { ...STATUS, secret: 'fake-secret' }],
    ['revisit.status', { ...STATUS, clientId: 'fake-client' }],
    ['revisit.status', { ...STATUS, name: '가상환자01' }],
    ['revisit.status', { ...STATUS, v: 2 }],
    ['revisit.status', { hasKey: true, hospital: 1234, pcTag: TAG, testedAt: AT }],
    ['revisit.status', { ...STATUS, hasKey: 'yes' }],
    ['revisit.status', { ...STATUS, hospital: 0 }],
    ['revisit.status', { ...STATUS, hospital: 1.5 }],
    ['revisit.status', { ...STATUS, hospital: '1234' }],
    ['revisit.status', { ...STATUS, pcTag: 'NOT-A-TAG' }],
    ['revisit.status', { ...STATUS, pcTag: TAG + '0' }],
    ['revisit.status', { ...STATUS, testedAt: `${AT}${'0'.repeat(64)}` }],
    ['revisit.status', { ...STATUS, testedAt: 'x'.repeat(65) }],
    ['revisit.status', { ...STATUS, testedAt: '2026-12-01' }],
    ['revisit.ping', { ...PING, ok: false }],
    ['revisit.ping', { ...PING, message: '리비짓이 준 글' }],
    ['revisit.ping', { ...PING, hospital: null }],
    ['revisit.ping', { v: 1, ok: true, testedAt: AT }],
    ['revisit.link', { ...CANCELED, hospital: 1234 }],
    ['revisit.link', { ...LINKED, secret: 'fake-secret' }],
    ['revisit.link', { ...LINKED, pcTag: null }],
    ['revisit.link', { v: 1, saved: true }],
    ['revisit.link', { v: 1, saved: 'false' }],
    ['revisit.link', {}],
    ['revisit.link', null],
    ['revisit.status', []],
  ] as const)('AC-9715.3 %s의 틀린 답 %j는 거짓(→ E-BRIDGE-BAD-REPLY)', (cmd, data) => {
    expect(checkResult(cmd, data)).toBe(false)
  })

  it('AC-9715.3 명령마다 제 모양만 받는다(status 답을 ping·link로, ping 답을 status로 받지 않는다)', () => {
    expect(checkResult('revisit.ping', STATUS)).toBe(false)
    expect(checkResult('revisit.link', STATUS)).toBe(false)
    expect(checkResult('revisit.status', PING)).toBe(false)
    expect(checkResult('revisit.status', LINKED)).toBe(false)
  })
})

// spec erp-tab TASK-2(REQ-11402, design.md 2-2): ERP 마감 명령 셋과 erp.open — 모두 환자 자료 아님(날짜별 집계·처방 코드·채울 숫자 쪽지), 답은 result 하나.
// 표 밖 인자·잘못된 코드 글자는 이 표를 똑같이 싣는 도우미가 비트를 열기 전에 막는다(helper CommandTable.test.cs). 여기서는 표 글자가
// 화면이 코드를 고를 때 쓰는 꼴(types/closing.ts)과 같은지까지 본다 — 화면에서 지난 코드는 도우미에서도 지난다
describe('AC-11402.1 ERP 마감 명령 셋과 erp.open — commands.json 모양', () => {
  const CLOSING = ['closing.codes', 'closing.day', 'closing.findCodes'] as const
  const NAMES = [...CLOSING, 'erp.open'] as const
  type Spec = { patient: boolean; send?: boolean; confirm?: boolean; maxDays?: number; args: Record<string, unknown> }
  const table = commands.commands as unknown as Record<string, Spec>
  const code = { type: 'string', min: 1, max: 20, pattern: '^\\S(?: ?\\S)*$' }

  // design.md 2-2(ERP 도우미 명령 표 세 덩어리 그대로 + erp.open)
  const DESIGN: Record<(typeof NAMES)[number], Spec> = {
    'closing.codes': { patient: false, args: {} },
    'closing.day': {
      patient: false,
      args: {
        date: { type: 'date' },
        groups: {
          type: 'array',
          min: 0,
          max: 19,
          items: {
            type: 'object',
            fields: {
              key: { type: 'enum', values: [...GROUP_KEYS] },
              codes: { type: 'array', min: 1, max: 20, items: code },
              amountPrefixes: {
                type: 'array',
                optional: true,
                min: 0,
                max: 5,
                items: { type: 'string', min: 1, max: 10, pattern: '^\\S{1,10}$' },
              },
              amountCodes: { type: 'array', optional: true, min: 0, max: 20, items: code },
              exclude: {
                type: 'array',
                optional: true,
                min: 0,
                max: 20,
                items: {
                  type: 'object',
                  fields: { code, with: { type: 'array', min: 1, max: 5, items: code }, all: { type: 'bool', optional: true } },
                },
              },
            },
          },
        },
      },
    },
    'closing.findCodes': { patient: false, args: { text: { type: 'string', min: 2, max: 20, pattern: '^\\S(?:.*\\S)?$' } } },
    'erp.open': { patient: false, args: { job: { type: 'json', of: 'object' } } },
  }

  // spec phone-erp AC-19406.2: 폰으로 채우기 명령 셋이 erp.open 뒤에 더해져 맨 끝에서 넷이 아니라 일곱째부터다
  it('AC-11402.1 AC-19406.2 commands.json 끝(erp.fill 셋 바로 앞)에 closing.codes·closing.day·closing.findCodes·erp.open이 있고 인자 모양은 design.md 2-2와 같다', () => {
    const names = Object.keys(table)
    expect(names.slice(-7, -3)).toEqual([...NAMES])
    expect(names.indexOf('closing.codes')).toBe(names.indexOf('revisit.push') + 1)
    for (const name of NAMES) expect(table[name], name).toEqual(DESIGN[name])
  })

  it('AC-11402.1 넷 다 patient:false·send 아님·확인 창(confirm) 없음이고 웹은 숫자·상태 명령(call)으로만 안다', () => {
    for (const name of NAMES) {
      expect(table[name].patient, name).toBe(false)
      expect(table[name], name).not.toHaveProperty('send')
      expect(table[name], name).not.toHaveProperty('confirm')
      expect(isPatient(name), name).toBe(false)
      expect(isSmallCommand(name), name).toBe(true)
      expect(isPatientCommand(name), name).toBe(false)
      expect(isSendCommand(name), name).toBe(false)
      expect(SMALL_COMMANDS, name).toContain(name)
      expect(PATIENT_COMMANDS, name).not.toContain(name)
      expect(SEND_COMMANDS, name).not.toContain(name)
    }
    // 비슷한 이름은 모르는 명령이다
    for (const name of ['closing.month', 'closing.Day', 'closing', 'erp.close', 'erp']) expect(isSmallCommand(name), name).toBe(false)
  })

  it('AC-11402.1 묶음 key 19개·코드 꼴·앞글자 꼴은 화면이 쓰는 types/closing.ts 값과 같다(화면에서 지난 코드가 도우미에서 막히지 않는다)', () => {
    const fields = (table['closing.day'].args.groups as { max: number; items: { fields: Record<string, { items: { max: number; pattern: string } }> } })
    expect(fields.max).toBe(GROUP_KEYS.length)
    expect(GROUP_KEYS).toHaveLength(19)
    const { codes, amountPrefixes, amountCodes } = fields.items.fields
    for (const spec of [codes, amountCodes]) {
      expect(spec.items.pattern).toBe(CODE_PATTERN.source)
      expect(spec.items.max).toBe(MAX_CODE_LENGTH)
    }
    expect(amountPrefixes.items.pattern).toBe(PREFIX_PATTERN.source)
  })

  it('AC-11402.1 인자에는 환자를 가리키는 칸(차트번호·이름·진료번호·생년월일)이 없다', () => {
    expect(JSON.stringify(NAMES.map((name) => table[name]))).not.toMatch(/chart|"name|ocm|birth|phone|rrn/i)
  })

  it('AC-11402.1 types/bridge.ts: SmallCommand에 넷, 인자·답 모양은 types/closing.ts·lib/erp/fillJob.ts 그대로다(타입 검사 — tsc)', () => {
    const names: readonly CallCommand[] = NAMES
    expect(names).toHaveLength(4)
    expectTypeOf<(typeof CLOSING)[number]>().toEqualTypeOf<ClosingCommand>()
    expectTypeOf<ArgsOf<'closing.day'>>().toEqualTypeOf<ClosingDayArgs>()
    expectTypeOf<ArgsOf<'closing.findCodes'>>().toEqualTypeOf<{ text: string }>()
    expectTypeOf<ArgsOf<'erp.open'>>().toEqualTypeOf<{ job: FillJob }>()
    const empty: ArgsOf<'closing.codes'> = {}
    expect(empty).toEqual({})
    expectTypeOf<ResultOf<'closing.codes'>>().toEqualTypeOf<ClosingCodes>()
    expectTypeOf<ResultOf<'closing.day'>>().toEqualTypeOf<ClosingDay>()
    expectTypeOf<ResultOf<'closing.findCodes'>>().toEqualTypeOf<FoundCodes>()
    expectTypeOf<ResultOf<'erp.open'>>().toEqualTypeOf<{ v: 1; opened: true; browser: 'chrome' | 'edge' }>()
  })
})

describe('REQ-10806 hello 두 모양(spec helper-direct)', () => {
  const EXT = { helperVersion: '0.18.2', protocol: 1, extensionVersion: '0.6.0', extensionProtocol: 1 }
  const DIRECT = { helperVersion: '0.19.0', protocol: 1, link: 'direct' }

  it('AC-10806.2: 확장 길 네 칸(helperVersion·protocol·extensionVersion·extensionProtocol)은 받고 link extension을 붙인다', () => {
    expect(checkHello(EXT)).toEqual({ link: 'extension', ...EXT })
  })

  it('AC-10806.2: 바로 잇기 세 칸 {helperVersion, protocol, link: direct}는 받고 확장 판 칸이 없다', () => {
    expect(checkHello(DIRECT)).toEqual({ link: 'direct', helperVersion: '0.19.0', protocol: 1 })
  })

  it.each([
    ['두 칸(도우미 네이티브 답 그대로)', { helperVersion: '0.19.0', protocol: 1 }],
    ['link가 direct가 아님', { ...DIRECT, link: 'extension' }],
    ['link가 다른 글자', { ...DIRECT, link: 'DIRECT' }],
    ['link가 글자가 아님', { ...DIRECT, link: true }],
    ['바로 잇기 모양에 칸이 더 있음', { ...DIRECT, extensionVersion: '0.6.0' }],
    ['바로 잇기 모양에 모르는 칸', { ...DIRECT, port: 47613 }],
    ['확장 모양에 link까지', { ...EXT, link: 'direct' }],
    ['확장 모양에 link extension까지', { ...EXT, link: 'extension' }],
    ['확장 모양에서 칸 하나 빠짐', { helperVersion: '0.18.2', protocol: 1, extensionVersion: '0.6.0' }],
    ['바로 잇기 도우미 판이 x.y.z가 아님', { ...DIRECT, helperVersion: 'v0.19' }],
    ['바로 잇기 protocol이 정수가 아님', { ...DIRECT, protocol: '1' }],
    ['확장 판이 x.y.z가 아님', { ...EXT, extensionVersion: '0.6' }],
    ['확장 protocol이 정수가 아님', { ...EXT, extensionProtocol: 1.5 }],
    ['배열', [DIRECT]],
    ['null', null],
    ['글자', 'direct'],
  ])('AC-10806.2: %s이면 거절한다(null)', (_name, data) => {
    expect(checkHello(data)).toBeNull()
  })
})

// spec phone-memo TASK-3(REQ-19115, design.md 6-1): 도우미 0.32.0이 폰 짝 명령 셋 · 비트 기간 읽기 · bit.input remote를 더한다
describe('AC-19115.1 AC-19105.1 폰 명령 — commands.json 모양(phone.pair에 PC 한 번 값 pcNonce, design 2-2) · 답 모양 · 판', () => {
  type Spec = { patient: boolean; send?: boolean; confirm?: boolean; maxDays?: number; args: Record<string, unknown> }
  const table = commands.commands as Record<string, Spec>
  const PHONE = ['bit.listPeriod', 'phone.pair', 'phone.off', 'phone.links'] as const
  const LINK = { type: 'string', min: 36, max: 36, pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' }
  const KEY = { type: 'string', min: 88, max: 88, pattern: '^B[A-Za-z0-9+/]{86}=$' }
  const DESIGN: Record<(typeof PHONE)[number], Spec> = {
    'bit.listPeriod': { patient: false, args: {} },
    'phone.pair': {
      patient: false,
      confirm: true,
      args: { link: LINK, pcKey: KEY, phoneKey: KEY, signKey: KEY, pcNonce: { type: 'string', min: 24, max: 24, pattern: '^[A-Za-z0-9+/]{22}==$' }, label: { type: 'string', min: 1, max: 20 } },
    },
    'phone.off': { patient: false, args: { link: LINK } },
    'phone.links': { patient: false, args: {} },
  }
  const REMOTE = {
    type: 'object',
    optional: true,
    fields: {
      link: LINK,
      at: { type: 'string', min: 1, max: 16, pattern: '^[0-9]{1,16}$' },
      nonce: { type: 'string', min: 24, max: 24, pattern: '^[A-Za-z0-9+/]{22}==$' },
      sig: { type: 'string', min: 88, max: 88, pattern: '^[A-Za-z0-9+/]{86}==$' },
      all: { type: 'array', min: 1, max: 500, items: { type: 'string', min: 129, max: 129, pattern: '^[0-9a-f]{64}:[0-9a-f]{64}$' } },
      from: { type: 'int', min: 0, max: 499 },
      of: { type: 'int', min: 1, max: 500 },
    },
  }
  const ID = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'

  it('AC-19115.1 commands.json에 bit.listPeriod · phone.pair · phone.off · phone.links가 bit.input 바로 뒤에 그 차례로 있고 design.md 6-1 글 그대로다', () => {
    const names = Object.keys(table)
    const after = names.indexOf('bit.input') + 1
    expect(names.slice(after, after + 4)).toEqual([...PHONE])
    expect(names.filter((c) => c.startsWith('phone.'))).toEqual(['phone.pair', 'phone.off', 'phone.links', 'phone.host', 'phone.hostSay'])
    for (const name of PHONE) expect(table[name], name).toEqual(DESIGN[name])
  })

  it('AC-19115.1 넷 다 환자 자료 아님 · send 아님이고 웹은 숫자 · 상태 명령(call)으로만 안다, 확인 창은 phone.pair 하나', () => {
    for (const name of PHONE) {
      expect(isPatient(name), name).toBe(false)
      expect(isSmallCommand(name), name).toBe(true)
      expect(isPatientCommand(name), name).toBe(false)
      expect(isSendCommand(name), name).toBe(false)
      expect(SMALL_COMMANDS, name).toContain(name)
      expect(table[name].confirm === true, name).toBe(name === 'phone.pair')
    }
    for (const name of ['phone', 'phone.Pair', 'phone.input', 'bit.listperiod']) expect(isSmallCommand(name), name).toBe(false)
  })

  it('AC-19115.1 bit.input payload에 선택 칸 remote(link · at · nonce · sig · all · from · of)가 맨 끝에 있고 items · code는 그대로다', () => {
    const fields = commands.commands['bit.input'].args.payload.fields as Record<string, unknown>
    expect(Object.keys(fields)).toEqual(['code', 'items', 'remote'])
    expect(fields.remote).toEqual(REMOTE)
    expect((fields.items as { max: number }).max).toBe(500)
  })

  it('AC-19115.1 AC-19406.2 PHONE_HELPER는 0.32.1 그대로이고, PHONE_ERP_HELPER는 0.33.0 그대로(LATEST_HELPER 이하)이며 MIN_HELPER 0.3.0 · 확장 0.6.0은 그대로다', () => {
    expect(PHONE_HELPER).toBe('0.32.1')
    expect(PHONE_ERP_HELPER).toBe('0.33.0')
    expect(PHONE_ERP_HELPER.localeCompare(LATEST_HELPER, undefined, { numeric: true })).toBeLessThanOrEqual(0)
    expect(MIN_HELPER).toBe('0.3.0')
    const root = new URL('../../../', import.meta.url)
    expect(readFileSync(new URL('helper/Directory.Build.props', root), 'utf8').match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe(LATEST_HELPER)
    expect((JSON.parse(readFileSync(new URL('extension/manifest.json', root), 'utf8')) as { version: string }).version).toBe('0.6.0')
  })

  it('AC-19115.1 답 모양: phone.pair {paired} · phone.off {ok:true} · phone.links {links} · bit.listPeriod {from,to,idle}은 받는다', () => {
    expect(checkResult('phone.pair', { paired: true })).toBe(true)
    expect(checkResult('phone.pair', { paired: false })).toBe(true)
    expect(checkResult('phone.off', { ok: true })).toBe(true)
    expect(checkResult('phone.links', { links: [] })).toBe(true)
    expect(checkResult('phone.links', { links: [{ link: ID, label: 'Android 폰', pairedAt: '2026-12-23T01:02:03.456Z' }] })).toBe(true)
    expect(checkResult('bit.listPeriod', { from: '2026-12-01', to: '2026-12-22', idle: 240 })).toBe(true)
    expect(checkResult('bit.listPeriod', { from: null, to: null, idle: null })).toBe(true)
  })

  const LINK_ROW = { link: ID, label: 'Android 폰', pairedAt: '2026-12-23T01:02:03.456Z' }
  it.each([
    ['phone.pair', { paired: 'yes' }],
    ['phone.pair', { paired: true, code: '474582' }],
    ['phone.pair', {}],
    ['phone.off', { ok: false }],
    ['phone.off', { ok: true, link: ID }],
    ['phone.links', { links: {} }],
    ['phone.links', { links: [LINK_ROW], more: 1 }],
    ['phone.links', { links: [{ ...LINK_ROW, signKey: 'B' }] }],
    ['phone.links', { links: [{ ...LINK_ROW, link: ID.toUpperCase() }] }],
    ['phone.links', { links: [{ ...LINK_ROW, label: '' }] }],
    ['phone.links', { links: [{ ...LINK_ROW, label: '스물한 글자가 넘는 아주 긴 폰 이름입니다요' }] }],
    ['phone.links', { links: [{ ...LINK_ROW, pairedAt: '2026-12-23' }] }],
    ['phone.links', { links: [{ ...LINK_ROW, pairedAt: 1766400000000 }] }],
    ['phone.links', { links: Array.from({ length: 21 }, () => LINK_ROW) }],
    ['bit.listPeriod', { from: '2026-12-01', idle: 1 }],
    ['bit.listPeriod', { from: '2026-12-01', to: null, idle: 1 }],
    ['bit.listPeriod', { from: '2026-13-01', to: '2026-12-22', idle: 1 }],
    ['bit.listPeriod', { from: '20261201', to: '20261222', idle: 1 }],
    ['bit.listPeriod', { from: '2026-12-01', to: '2026-12-22' }],
    ['bit.listPeriod', { from: '2026-12-01', to: '2026-12-22', idle: -1 }],
    ['bit.listPeriod', { from: '2026-12-01', to: '2026-12-22', idle: '1' }],
    ['bit.listPeriod', { from: '2026-12-01', to: '2026-12-22', idle: 1, code: 'LA358' }],
  ] as const)('AC-19115.1 %s 답 %j는 거절한다', (cmd, data) => {
    expect(checkResult(cmd, data)).toBe(false)
  })

  it('AC-19115.1 types/bridge.ts: 인자 · 답 모양(타입 검사 — tsc)', () => {
    const names: readonly CallCommand[] = PHONE
    expect(names).toHaveLength(4)
    expectTypeOf<ArgsOf<'phone.pair'>>().toEqualTypeOf<{ link: string; pcKey: string; phoneKey: string; signKey: string; pcNonce: string; label: string }>()
    expectTypeOf<ArgsOf<'phone.off'>>().toEqualTypeOf<{ link: string }>()
    expectTypeOf<ResultOf<'phone.pair'>>().toEqualTypeOf<{ paired: boolean }>()
    expectTypeOf<ResultOf<'phone.off'>>().toEqualTypeOf<{ ok: true }>()
    expectTypeOf<ResultOf<'phone.links'>>().toEqualTypeOf<{ links: { link: string; label: string; pairedAt: string }[] }>()
    expectTypeOf<ResultOf<'bit.listPeriod'>>().toEqualTypeOf<{ from: string | null; to: string | null; idle: number | null }>()
    const empty: ArgsOf<'phone.links'> = {}
    const none: ArgsOf<'bit.listPeriod'> = {}
    expect([empty, none]).toEqual([{}, {}])
  })
})

// spec phone-erp TASK-2(REQ-19403 · 19404 · 19406, design.md 4절): 도우미 0.33.0이 폰에서 시킨 채우기 명령 셋을 더한다. 답에는 셈 · 날짜 · 걸음만 있다
describe('AC-19404.2 AC-19406.2 폰으로 ERP 채우기 명령 — commands.json 모양 · 답 모양', () => {
  type Spec = { patient: boolean; send?: boolean; confirm?: boolean; maxDays?: number; args: Record<string, unknown> }
  const table = commands.commands as Record<string, Spec>
  const FILL = ['erp.fill', 'erp.fillState', 'erp.fillStop'] as const
  const RUN = { id: 'job-1', from: '2026-12-01', to: '2026-12-04', days: 3, i: 2, of: 3, day: '2026-12-02', step: 'save' }
  const REPORT = { s: 'done', days: 3, cells: 46, skipped: 1, failed: 0, missed: 0, why: 'none' }
  const END = { id: 'job-1', at: 1_766_400_000_000, from: '2026-12-01', to: '2026-12-04', days: 3, blank: 2, report: REPORT }
  const run = (over: Record<string, unknown>) => ({ v: 1, state: 'run', run: { ...RUN, ...over } })
  const end = (over: Record<string, unknown>) => ({ v: 1, state: 'end', end: { ...END, ...over } })

  it('AC-19406.2 commands.json 맨 끝에 erp.fill · erp.fillState · erp.fillStop이 있고, 승인 네 칸은 bit.input remote와 같은 모양이다', () => {
    expect(Object.keys(table).slice(-3)).toEqual([...FILL])
    const remote = commands.commands['bit.input'].args.payload.fields.remote.fields
    expect(table['erp.fill']).toEqual({
      patient: false,
      args: { job: { type: 'string', min: 2, max: 2_000_000 }, link: remote.link, at: remote.at, nonce: remote.nonce, sig: remote.sig },
    })
    expect(table['erp.fillState']).toEqual({ patient: false, args: {} })
    expect(table['erp.fillStop']).toEqual({ patient: false, args: {} })
  })

  it('AC-19406.2 셋 다 환자 자료 아님 · 보내기 아님 · 확인 창 없음이고 웹은 숫자 · 상태 명령(call)으로만 안다', () => {
    for (const name of FILL) {
      expect(isPatient(name), name).toBe(false)
      expect(isSmallCommand(name), name).toBe(true)
      expect(isPatientCommand(name), name).toBe(false)
      expect(isSendCommand(name), name).toBe(false)
      expect(SMALL_COMMANDS, name).toContain(name)
      expect(table[name], name).not.toHaveProperty('confirm')
    }
    for (const name of ['erp.Fill', 'erp.fillstate', 'erp.state', 'erp.stop']) expect(isSmallCommand(name), name).toBe(false)
  })

  it('AC-19404.2 답 모양: erp.fill {v,started,browser} · erp.fillState none · run · end(결과 모름은 report null) · erp.fillStop {v,ok}은 받는다', () => {
    for (const browser of ['chrome', 'edge']) expect(checkResult('erp.fill', { v: 1, started: true, browser })).toBe(true)
    expect(checkResult('erp.fillStop', { v: 1, ok: true })).toBe(true)
    expect(checkResult('erp.fillState', { v: 1, state: 'none' })).toBe(true)
    for (const step of ['scan', 'fill', 'save']) expect(checkResult('erp.fillState', run({ step }))).toBe(true)
    expect(checkResult('erp.fillState', run({ i: 0, of: 0, day: null, step: 'open' }))).toBe(true)
    expect(checkResult('erp.fillState', end({}))).toBe(true)
    expect(checkResult('erp.fillState', end({ report: null }))).toBe(true)
    for (const s of ['done', 'failed', 'blocked', 'stopped', 'login', 'hospital', 'elsewhere']) expect(checkResult('erp.fillState', end({ report: { ...REPORT, s } })), s).toBe(true)
  })

  it.each([
    ['erp.fill', { v: 1, started: true }],
    ['erp.fill', { v: 1, started: false, browser: 'chrome' }],
    ['erp.fill', { v: 1, opened: true, browser: 'chrome' }],
    ['erp.fill', { v: 1, started: true, browser: 'firefox' }],
    ['erp.fill', { v: 1, started: true, browser: 'chrome', hospital: '샘플정형외과의원' }],
    ['erp.fillStop', { v: 1, ok: false }],
    ['erp.fillStop', { ok: true }],
    ['erp.fillState', { v: 2, state: 'none' }],
    ['erp.fillState', { v: 1, state: 'won' }],
    ['erp.fillState', { v: 1, state: 'none', run: RUN }],
    ['erp.fillState', { v: 1, state: 'none', busy: true }],
    ['erp.fillState', { v: 1, state: 'run' }],
    ['erp.fillState', { v: 1, state: 'run', end: END }],
    ['erp.fillState', { ...run({}), end: END }],
    ['erp.fillState', run({ hospital: '샘플정형외과의원' })],
    ['erp.fillState', run({ id: '' })],
    ['erp.fillState', run({ id: 'x'.repeat(65) })],
    ['erp.fillState', run({ from: '2026-13-01' })],
    ['erp.fillState', run({ day: '20261202' })],
    ['erp.fillState', run({ i: -1 })],
    ['erp.fillState', run({ of: 1.5 })],
    ['erp.fillState', run({ step: 'won' })],
    ['erp.fillState', end({ at: '2026-12-23' })],
    ['erp.fillState', end({ blank: -1 })],
    ['erp.fillState', end({ report: { ...REPORT, s: 'won' } })],
    ['erp.fillState', end({ report: { ...REPORT, why: '화면 글' } })],
    ['erp.fillState', end({ report: { ...REPORT, cells: '46' } })],
    ['erp.fillState', end({ report: { ...REPORT, values: ['98765'] } })],
    ['erp.fillState', end({ report: undefined })],
  ] as const)('AC-19404.9 %s 답 %j는 거절한다(정해 둔 칸 밖 · 틀린 꼴)', (cmd, data) => {
    expect(checkResult(cmd, data)).toBe(false)
  })

  it('AC-19404.2 types/bridge.ts: 인자 · 답 모양(타입 검사 — tsc)', () => {
    const names: readonly CallCommand[] = FILL
    expect(names).toHaveLength(3)
    expectTypeOf<ArgsOf<'erp.fill'>>().toEqualTypeOf<{ job: string; link: string; at: string; nonce: string; sig: string }>()
    expectTypeOf<ResultOf<'erp.fill'>>().toEqualTypeOf<{ v: 1; started: true; browser: 'chrome' | 'edge' }>()
    expectTypeOf<ResultOf<'erp.fillState'>>().toEqualTypeOf<ErpFillState>()
    expectTypeOf<ResultOf<'erp.fillStop'>>().toEqualTypeOf<{ v: 1; ok: true }>()
    const empty: ArgsOf<'erp.fillState'> = {}
    const none: ArgsOf<'erp.fillStop'> = {}
    expect([empty, none]).toEqual([{}, {}])
  })
})

// spec phone-always TASK-1(design.md 3절): 도우미 0.34.0이 늘 연결 명령 둘과 store.save 선택 칸 visits를 더한다
describe('AC-19704.3 늘 연결 명령 — 환자 글자 없는 약속', () => {
  type Spec = { patient: boolean; args: Record<string, unknown> }
  const table = commands.commands as unknown as Record<string, Spec>
  const ID = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
  const UUID = { type: 'string', min: 36, max: 36, pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' }
  const DEVICE = { link: ID, label: 'Android 폰', pairedAt: '2026-12-24T01:02:03.456Z', seen: '2026-12-24T01:12:03.456Z' }
  const SAY = { v: 1, devices: [DEVICE], wait: false, adding: false, run: null, erp: null, working: false, code: null }
  const HOST = { on: true, phase: 'up', say: SAY, age: 2, code: null }

  it('AC-19704.3 commands.json: 시키는 phone.host와 알리는 phone.hostSay가 phone.links 바로 뒤에 있고 둘 다 환자 자료 아님이다', () => {
    const names = Object.keys(table)
    const after = names.indexOf('phone.links') + 1
    expect(names.slice(after, after + 2)).toEqual(['phone.host', 'phone.hostSay'])
    expect(table['phone.host']).toEqual({
      patient: false,
      args: { do: { type: 'enum', values: ['state', 'on', 'login', 'cancelLogin', 'close', 'pair', 'cancelPair', 'unpair', 'stop'] }, link: { ...UUID, optional: true } },
    })
    expect(table['phone.hostSay']).toEqual({ patient: false, args: { login: { type: 'enum', values: ['ok', 'needed'] }, say: { type: 'json', of: 'object' } } })
    for (const name of ['phone.host', 'phone.hostSay']) {
      expect(isSmallCommand(name), name).toBe(true)
      expect(SMALL_COMMANDS, name).toContain(name)
    }
  })

  it('AC-19704.3 phone.host 답은 정해 둔 칸만 받는다', () => {
    const good = [
      HOST,
      { on: false, phase: 'off', say: null, age: null, code: null },
      { on: true, phase: 'login', say: null, age: null, code: null },
      { on: true, phase: 'starting', say: null, age: null, code: null },
      { on: true, phase: 'lost', say: SAY, age: 130, code: 'E-PHONE-HOST' },
      { ...HOST, say: { ...SAY, devices: [{ ...DEVICE, seen: null }] } },
      { ...HOST, say: { ...SAY, run: { day: '2026-12-23', total: 14, stopping: true }, working: true } },
      { ...HOST, say: { ...SAY, erp: { from: '2026-12-22', to: '2026-12-23' }, wait: true, adding: true, code: 'E-PHONE-BAD' } },
    ]
    for (const data of good) expect(checkResult('phone.host', data), JSON.stringify(data)).toBe(true)
  })

  it.each([
    { ...HOST, on: 'yes' },
    { ...HOST, phase: 'sleep' },
    { ...HOST, age: -1 },
    { ...HOST, code: '메모' },
    { ...HOST, more: 1 },
    { ...HOST, say: { ...SAY, v: 2 } },
    { ...HOST, say: { ...SAY, name: '가상환자01' } },
    { ...HOST, say: { ...SAY, code: '가상환자01' } },
    { ...HOST, say: { ...SAY, devices: [{ ...DEVICE, chart: '1' }] } },
    { ...HOST, say: { ...SAY, devices: [{ ...DEVICE, label: '스물한 글자가 넘는 아주 긴 폰 이름입니다요' }] } },
    { ...HOST, say: { ...SAY, devices: Array.from({ length: 21 }, () => DEVICE) } },
    { ...HOST, say: { ...SAY, run: { day: '2026-13-01', total: 1, stopping: false } } },
    { ...HOST, say: { ...SAY, run: { day: '2026-12-23', total: 1, stopping: false, name: '가상환자01' } } },
    { ...HOST, say: { ...SAY, erp: { from: '20261222', to: '20261223' } } },
  ])('AC-19704.3 phone.host 답이 틀리면 받지 않는다 %#', (data) => {
    expect(checkResult('phone.host', data)).toBe(false)
  })

  it('AC-19704.3 phone.hostSay 답: 창인가와 시킨 일만', () => {
    expect(checkResult('phone.hostSay', { window: false, do: [] })).toBe(true)
    expect(checkResult('phone.hostSay', { window: true, do: [{ k: 'pair' }, { k: 'unpair', link: ID }, { k: 'signOut' }, { k: 'close' }] })).toBe(true)
    for (const bad of [
      { window: 1, do: [] },
      { window: false },
      { window: false, do: [{ k: 'input' }] },
      { window: false, do: [{ k: 'unpair' }] },
      { window: false, do: [{ k: 'stop', link: ID }] },
      { window: false, do: [], url: 'https://example.com' },
      { window: false, do: Array.from({ length: 21 }, () => ({ k: 'stop' })) },
    ]) {
      expect(checkResult('phone.hostSay', bad), JSON.stringify(bad)).toBe(false)
    }
  })

  it('AC-19705.3 store.save payload에 선택 칸 visits(바뀐 진료 번호)가 더해지고 나머지는 그대로다', () => {
    const fields = commands.commands['store.save'].args.payload.fields as Record<string, unknown>
    expect(Object.keys(fields)).toEqual(['month', 'drafts', 'done', 'journal', 'sunap', 'contact', 'settings', 'visits'])
    expect(fields.visits).toEqual({ type: 'array', min: 1, max: 10000, items: { type: 'string', min: 1, max: 64 }, optional: true })
  })
})
