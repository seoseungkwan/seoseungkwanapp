import { describe, expect, it } from 'vitest'
import { GROUP_KEYS, type ExcludeRule } from '@/types/closing'
import { UIS_COUNT_KEYS, UIS_SALES_KEYS, type BitErpSettings, type UisErpSettings } from '@/types/erp'
import { ETC_CLASH_ROWS } from './bitCells'
import { bitAll } from './erp.test.data'
import { allPicked } from './uis.test.data'
import { buildUisList } from './uisList'
import { bitProblems, cleanCode, cleanEtcName, cleanPrefix, emptyBitSettings, emptyUisSettings, isEmptyUis, isFirstTime, MAX_CODES, MAX_ETC_NAME, MAX_PREFIXES, MAX_RULES, MAX_WITH, readBitSettings, readUisCodes, readUisSettings, ruleCodes, toGroups, uisProblems, withRules } from './settings'

// 코드 설정 모양 · 검사(specs/erp-tab REQ-11404, design.md 3절). 코드 · 이름은 모두 지어낸 값

const NAMES = { etc1: '', etc2: '', etc3: '', etc4: '' }
const NO_RULE = { prefixes: [], codes: [] }
const bit = (over: Partial<BitErpSettings>): BitErpSettings => ({ ...emptyBitSettings(), ...over })
const uis = (over: Partial<UisErpSettings>): UisErpSettings => ({ ...emptyUisSettings(), ...over })
const rule = (code: string, withs: string[], all = false): ExcludeRule => ({ code, with: withs, all })
const many = Array.from({ length: 25 }, (_, i) => `C${i}`)

describe('AC-11404.1 readBitSettings — 서버에서 온 비트 설정 다듬기', () => {
  it('AC-11404.1: 처음 값은 모두 비어 있고 같이 받은 진료만 "둘 다"다. 부를 때마다 새 값이다', () => {
    const empty = { v: 1, picks: {}, etcNames: NAMES, reservations: {}, amounts: { carm: NO_RULE, sono: NO_RULE }, excludes: {}, overlap: 'both' }
    const one = emptyBitSettings()
    expect(one).toEqual(empty)
    one.picks.carm = ['X']
    one.amounts.carm.codes.push('X')
    one.etcNames.etc1 = '바뀜'
    expect(emptyBitSettings()).toEqual(empty)
  })

  it.each([
    ['null', null],
    ['없음', undefined],
    ['글자', 'bit'],
    ['배열', [1]],
    ['판 없음', { picks: { carm: ['A1'] } }],
    ['판 2', { v: 2, picks: { carm: ['A1'] } }],
    ['판이 글자', { v: '1', picks: { carm: ['A1'] } }],
  ])('AC-11404.1: 모양이 아니면(%s) 빈 설정이다', (_name, raw) => {
    expect(readBitSettings(raw)).toEqual(emptyBitSettings())
  })

  it('AC-11404.1: 맞는 설정은 그대로이고, 받은 값을 고치지 않는 새 물건이다', () => {
    const saved = bitAll({
      amounts: { carm: { prefixes: ['CA'], codes: ['CA101'] }, sono: NO_RULE },
      excludes: { carm: [rule('C-carm', ['US1'], true)] },
      overlap: 'sono',
    })
    const got = readBitSettings(saved)
    expect(got).toEqual(saved)
    got.picks.carm?.push('NEW')
    got.excludes.carm?.[0].with.push('NEW')
    expect(saved.picks.carm).toEqual(['C-carm'])
    expect(saved.excludes.carm).toEqual([rule('C-carm', ['US1'], true)])
  })

  it('AC-11404.1: 모르는 칸 · 틀린 코드 글자 · 겹친 코드(대소문자만 다른 것도) · 20개 넘는 코드는 버린다', () => {
    const got = readBitSettings({
      v: 1,
      picks: { carm: ['CA1', ' CA1 ', 'ca1', 'A  B', '', 3, null, 'X'.repeat(21), 'A\tB'], sono: many, nope: ['X'], ct: [], eswt: 'E1' },
      etcNames: { etc1: 7, etc2: ' 크라이오 ', etc5: '없는 줄' },
      reservations: { manual: ['14', '14 ', 5], wrong: ['1'] },
      extra: true,
    })
    expect(got).toEqual({
      ...emptyBitSettings(),
      picks: { carm: ['CA1', 'A B'], sono: many.slice(0, MAX_CODES) },
      etcNames: { ...NAMES, etc2: '크라이오' },
      reservations: { manual: ['14'] },
    })
    expect(MAX_CODES).toBe(20)
  })

  it('AC-11404.1: 씨암 · SONO 매출 규칙은 앞글자 5개(빈칸 없는 1~10자) · 코드 20개까지', () => {
    const got = readBitSettings({
      v: 1,
      amounts: { carm: { prefixes: ['CA', 'ca', ' CB ', 'A B', '', 'X'.repeat(11), 'P1', 'P2', 'P3', 'P4'], codes: [...many, 1] }, sono: 'x' },
    })
    expect(MAX_PREFIXES).toBe(5)
    expect(got.amounts).toEqual({ carm: { prefixes: ['CA', 'CB', 'P1', 'P2', 'P3'], codes: many.slice(0, 20) }, sono: NO_RULE })
  })

  it('AC-11404.1: 읽지 않을 처방은 건수 줄에만, 그 줄 코드(씨암 · SONO는 매출 코드도)일 때만, 같이 있을 처방 1~5개', () => {
    const picks = { carm: ['CA1'], arthro: ['AR1'], injection: ['IN1'], ptVisit: ['PT1'] }
    const got = readBitSettings({
      v: 1,
      picks,
      amounts: { carm: { prefixes: [], codes: ['CB1'] } },
      excludes: {
        carm: [
          rule('CA1', ['W1', ' W1 ', 'w1', 'CA1', 'A\tB', 'W2', 'W3', 'W4', 'W5', 'W6']),
          rule('CB1', ['W1'], true),
          rule('ZZ', ['W1']),
          rule('CA1', []),
          { code: 'CA1', with: 'W1' },
          { code: 'CA1', with: ['W9'], all: 'true' },
          null,
        ],
        arthro: [rule('CB1', ['W1'])],
        injection: [rule('IN1', ['W1'])],
        ptVisit: [rule('PT1', ['W1'])],
      },
    })
    expect(MAX_WITH).toBe(5)
    expect(got.excludes).toEqual({ carm: [rule('CA1', ['W1', 'W2', 'W3', 'W4', 'W5']), rule('CB1', ['W1'], true), rule('CA1', ['W9'])] })
  })

  it('AC-11404.1: 똑같은 규칙(같이 있을 처방은 차례 상관없이)은 하나만, 줄마다 20개까지', () => {
    const rules = [rule('CA1', ['W1', 'W2']), rule('CA1', ['W2', 'W1']), rule('CA1', ['W1', 'W2'], true), rule('CA1', ['W1'])]
    const read = (carm: ExcludeRule[]) => readBitSettings({ v: 1, picks: { carm: ['CA1'] }, excludes: { carm } }).excludes.carm
    expect(read(rules)).toEqual([rules[0], rules[2], rules[3]])
    expect(read(many.map((code) => rule('CA1', [code])))).toHaveLength(MAX_RULES)
    expect(MAX_RULES).toBe(20)
  })

  it('AC-11404.1: 같이 받은 진료 고르기는 셋 가운데 하나, 틀리면 "둘 다"', () => {
    for (const choice of ['carm', 'sono', 'both']) expect(readBitSettings({ v: 1, overlap: choice }).overlap).toBe(choice)
    for (const bad of [undefined, null, 'all', 1]) expect(readBitSettings({ v: 1, overlap: bad }).overlap).toBe('both')
  })

  it('AC-11404.1: 직접 적은 글자 다듬기 — 코드 · 앞글자 · 기타 이름', () => {
    expect([cleanCode('  PROLO   C '), cleanCode('도수'), cleanCode('A\tB'), cleanCode('A　B'), cleanCode('')]).toEqual(['PROLO C', '도수', null, null, null])
    expect([cleanPrefix(' CA '), cleanPrefix('C A'), cleanPrefix('X'.repeat(11))]).toEqual(['CA', null, null])
    expect(MAX_ETC_NAME).toBe(20)
    expect([cleanEtcName('  크라이오  2 '), cleanEtcName('가'.repeat(25)), cleanEtcName('   ')]).toEqual(['크라이오 2', '가'.repeat(20), ''])
    // 쪽지(readFillJob)가 받지 않는 제어 글자는 이름에 남지 않는다
    expect(cleanEtcName('크라\n이오\u0001\u0085끝')).toBe('크라 이오 끝')
  })

  it('AC-11404.1: 읽지 않을 처방에서 고를 코드는 그 줄 코드에 이어 매출 코드(겹치면 하나)', () => {
    const s = bit({ picks: { carm: ['CA1', 'CA2'], arthro: ['AR1'] }, amounts: { carm: { prefixes: ['CA'], codes: ['CA2', 'CB1'] }, sono: NO_RULE } })
    expect([ruleCodes(s, 'carm'), ruleCodes(s, 'arthro'), ruleCodes(s, 'sono')]).toEqual([['CA1', 'CA2', 'CB1'], ['AR1'], []])
    // 받은 목록(지난 1년)을 주면 매출 앞글자에 드는 것도 이어서. 앞글자 바로 뒤가 숫자인 코드만이고 씨암 · SONO 말고는 없다
    const listed = ['ca9', 'CA2', 'CAX1', 'CA', 'MT1']
    expect([ruleCodes(s, 'carm', listed), ruleCodes(s, 'arthro', listed), ruleCodes(s, 'sono', listed)]).toEqual([['CA1', 'CA2', 'CB1', 'ca9'], ['AR1'], []])
  })

  it('AC-11404.1·AC-11404.2: 씨암 · SONO는 매출 앞글자에 드는 코드의 읽지 않을 처방도 남기고 보낸다(앞글자 바로 뒤가 숫자인 코드만)', () => {
    const carm = [rule('LA272', ['LA274']), rule('la9', ['W1']), rule('LAYLA', ['W1']), rule('LA', ['W1']), rule('MT1', ['W1'])]
    const s = readBitSettings({ v: 1, picks: { carm: ['CA1'], arthro: ['AR1'] }, amounts: { carm: { prefixes: ['la'], codes: [] } }, excludes: { carm, arthro: carm } })
    expect(s.excludes).toEqual({ carm: carm.slice(0, 2) })
    expect(toGroups(s)).toEqual([
      { key: 'carm', codes: ['CA1'], amountPrefixes: ['la'], amountCodes: [], exclude: carm.slice(0, 2) },
      { key: 'arthro', codes: ['AR1'] },
    ])
    // 앞글자를 빼면 그 규칙도 빠진다
    expect(readBitSettings({ ...s, amounts: {} }).excludes).toEqual({})
  })
})

describe('AC-11404.1 readUisSettings — 서버에서 온 의사랑 설정 다듬기', () => {
  it('AC-11404.1: 처음 값은 비어 있고, 모양이 아니면 빈 설정이다', () => {
    expect(emptyUisSettings()).toEqual({ v: 1, counts: {}, sales: {}, etcNames: NAMES })
    for (const raw of [null, undefined, 'x', [1], { v: 2, counts: { carm: ['A1'] } }, { counts: { carm: ['A1'] } }]) {
      expect(readUisSettings(raw)).toEqual(emptyUisSettings())
    }
    expect(readUisSettings({ v: 1, counts: ['A1'], sales: 'x', etcNames: null })).toEqual(emptyUisSettings())
  })

  it('AC-11404.1: 건수 13묶음 · 매출 10묶음만 받고 코드는 비트와 같은 꼴로 다듬는다. 비트 칸은 버린다', () => {
    expect(readUisSettings(allPicked())).toEqual(allPicked())
    const got = readUisSettings({
      v: 1,
      counts: { carm: [' CA1 ', 'ca1', 'A\tB', 'B  C'], pt: ['P1'], etc1: ['E1'], injection: ['I1'], ptVisit: ['V1'], ct: [] },
      sales: { ptVisit: ['V1'], eswtStd: ['S1'], etc4: many },
      etcNames: { etc1: ' 크라이오 ', etc2: 3 },
      picks: { carm: ['X'] },
      overlap: 'carm',
    })
    expect(got).toEqual({
      v: 1,
      counts: { carm: ['CA1', 'B C'], ptVisit: ['V1'] },
      sales: { etc4: many.slice(0, 20) },
      etcNames: { ...NAMES, etc1: '크라이오' },
    })
    expect([UIS_COUNT_KEYS.length, UIS_SALES_KEYS.length]).toEqual([13, 10])
  })
})

describe('AC-11404.2 toGroups — closing.day 묶음', () => {
  it('AC-11404.2: 코드를 고른 묶음만 정한 차례로, 빈 설정이면 빈 목록', () => {
    const s = bit({ picks: { ptVisit: ['PT1'], injection: ['IN1'], carm: [], eswtStd: ['ES1'], sono: ['US1', 'US2'] } })
    expect(toGroups(s)).toEqual([
      { key: 'sono', codes: ['US1', 'US2'] },
      { key: 'eswtStd', codes: ['ES1'] },
      { key: 'injection', codes: ['IN1'] },
      { key: 'ptVisit', codes: ['PT1'] },
    ])
    expect(toGroups(emptyBitSettings())).toEqual([])
    expect(toGroups(bitAll()).map((g) => g.key)).toEqual([...GROUP_KEYS])
  })

  it('AC-11404.2: 매출 규칙 두 칸은 씨암 · SONO에만, 앞글자나 코드가 있을 때만 함께 붙는다', () => {
    const picks = { carm: ['CA1'], sono: ['US1'], arthro: ['AR1'] }
    expect(toGroups(bit({ picks, amounts: { carm: { prefixes: ['CA'], codes: [] }, sono: { prefixes: [], codes: ['US9'] } } }))).toEqual([
      { key: 'carm', codes: ['CA1'], amountPrefixes: ['CA'], amountCodes: [] },
      { key: 'sono', codes: ['US1'], amountPrefixes: [], amountCodes: ['US9'] },
      { key: 'arthro', codes: ['AR1'] },
    ])
    // 코드를 고르지 않은 씨암은 규칙이 있어도 보내지 않는다
    expect(toGroups(bit({ picks: { sono: ['US1'] }, amounts: { carm: { prefixes: ['CA'], codes: ['CA9'] }, sono: NO_RULE } }))).toEqual([{ key: 'sono', codes: ['US1'] }])
  })

  it('AC-11404.2: 읽지 않을 처방은 규칙이 있는 묶음에만 붙고, 그 줄에서 뺀 코드의 규칙은 보내지 않는다', () => {
    const s = bit({ picks: { carm: ['CA1'], manual: ['MT1'] }, excludes: { carm: [rule('CA1', ['US1'], true), rule('CA9', ['US1'])], ct: [rule('CT1', ['W1'])] } })
    expect(toGroups(s)).toEqual([
      { key: 'carm', codes: ['CA1'], exclude: [{ code: 'CA1', with: ['US1'], all: true }] },
      { key: 'manual', codes: ['MT1'] },
    ])
  })

  it('AC-11404.2: 돌려준 묶음을 고쳐도 설정은 그대로다', () => {
    const s = bit({ picks: { carm: ['CA1'] }, excludes: { carm: [rule('CA1', ['US1'])] } })
    const [group] = toGroups(s)
    group.codes.push('X')
    group.exclude?.[0].with.push('X')
    expect([s.picks.carm, s.excludes.carm]).toEqual([['CA1'], [rule('CA1', ['US1'])]])
  })
})

describe('AC-11404.3 [저장] 전 검사', () => {
  const fixed = (n: number, name: string, particle: string) => `기타${n} 줄 이름 ‘${name}’${particle} 업무일지 2에 이미 있는 줄 이름이에요. 다른 이름을 넣어 주세요.`
  const same = (rows: string, name: string, particle: string) => `${rows} 줄 이름이 ‘${name}’${particle} 같아요. 서로 다르게 넣어 주세요.`
  const noName = (n: number) => `기타${n}에 코드를 골랐는데 ERP 줄 이름이 비어 있어요. 업무일지 2 줄 이름과 똑같이 넣어 주세요.`

  /** 기타 이름 검사는 비트 · 의사랑이 같다 */
  const both = (names: Partial<typeof NAMES>, picked: string[] = []) => {
    const codes = Object.fromEntries(picked.map((key) => [key, ['E1']]))
    const a = bitProblems(bit({ etcNames: { ...NAMES, ...names }, picks: codes }))
    const b = uisProblems(uis({ etcNames: { ...NAMES, ...names }, sales: codes }))
    expect(b).toEqual(a)
    return a
  }

  it('AC-11404.3: 걸릴 것이 없으면 빈 목록(빈 설정 · 다 고른 설정)', () => {
    expect([bitProblems(emptyBitSettings()), uisProblems(emptyUisSettings()), bitProblems(bitAll())]).toEqual([[], [], []])
    expect(both({ etc1: '크라이오', etc2: '도수2', etc3: '물리 치료', etc4: '기타3' }, ['etc1'])).toEqual([])
  })

  it('AC-11404.3: 코드를 골랐는데 기타 이름이 빈 줄', () => {
    expect(both({ etc1: '크라이오', etc2: '  ' }, ['etc1', 'etc2', 'etc4'])).toEqual([
      { row: 'etc2', text: noName(2) },
      { row: 'etc4', text: noName(4) },
    ])
  })

  it('AC-11404.3: 기타 이름이 고정 줄 이름과 같음(코드를 안 골라도 · 빈칸과 대소문자는 달라도)', () => {
    expect(both({ etc1: '도수', etc2: ' sono ', etc3: 'Sono(주사)' }, ['etc1'])).toEqual([
      { row: 'etc1', text: fixed(1, '도수', '는') },
      { row: 'etc2', text: fixed(2, 'sono', '는') },
      { row: 'etc3', text: fixed(3, 'Sono(주사)', '는') },
    ])
    for (const name of ETC_CLASH_ROWS) expect(both({ etc4: name }).map((p) => p.row), name).toEqual(['etc4'])
  })

  it('AC-11404.3: 기타 이름끼리 같음은 그 줄마다 알린다(고정 줄 이름이면 그것만)', () => {
    expect(both({ etc1: '핫팩', etc3: '핫팩', etc4: '수액' })).toEqual([
      { row: 'etc1', text: same('기타1 · 기타3', '핫팩', '으로') },
      { row: 'etc3', text: same('기타1 · 기타3', '핫팩', '으로') },
    ])
    expect(both({ etc1: 'Hot Pack', etc2: 'hot   pack' }).map((p) => p.row)).toEqual(['etc1', 'etc2'])
    expect(both({ etc1: '도수', etc2: '도수' }).map((p) => p.text)).toEqual([fixed(1, '도수', '는'), fixed(2, '도수', '는')])
  })

  it('AC-11404.3: 한 예약 메모 번호가 두 줄 이상에 있으면 그 줄마다 알린다', () => {
    const memo = (no: string, rows: string) => `예약 메모 ${no}번이 ${rows} 줄에 함께 있어요. 한 줄에만 두세요.`
    const s = bit({ reservations: { manual: ['14', '20'], eswt: ['1', '14'], etc: ['14', '20'] }, etcNames: { ...NAMES, etc1: '도수' } })
    expect(bitProblems(s)).toEqual([
      { row: 'etc1', text: fixed(1, '도수', '는') },
      { row: 'manual', text: memo('14', '도수 · 충격파 · 기타(수액,드레싱등)') },
      { row: 'manual', text: memo('20', '도수 · 기타(수액,드레싱등)') },
      { row: 'eswt', text: memo('14', '도수 · 충격파 · 기타(수액,드레싱등)') },
      { row: 'etc', text: memo('14', '도수 · 충격파 · 기타(수액,드레싱등)') },
      { row: 'etc', text: memo('20', '도수 · 기타(수액,드레싱등)') },
    ])
    expect(bitProblems(bit({ reservations: { manual: ['14', '20'], eswt: ['1'] } }))).toEqual([])
  })

  it('AC-11404.3: 의사랑 목록에서 기타 줄과 자리가 겹칠 수 있는 줄 이름은 모두 막는 이름이다', () => {
    const cards = ['치료별 신환/90일초진/재진 건수', '치료별 매출']
    const names = buildUisList([], emptyUisSettings()).lines.flatMap((line) =>
      line.kind === 'row' && line.where !== null && 'card' in line.where && cards.includes(line.where.card) ? [line.where.row] : [],
    )
    const fixedNames = [...new Set(names)].filter((name) => !/^기타[1-4]$/.test(name))
    expect(fixedNames.sort()).toEqual([...ETC_CLASH_ROWS].sort())
  })
})

describe('AC-11404.4 처음 한 번', () => {
  it('AC-11404.4: 서버 칸이 비어 있을 때만 처음 한 번이고, 빈 설정을 저장했으면 아니다', () => {
    expect([isFirstTime(null), isFirstTime(undefined)]).toEqual([true, true])
    expect([isFirstTime(emptyBitSettings()), isFirstTime(emptyUisSettings()), isFirstTime({})]).toEqual([false, false, false])
  })
})

describe('AC-18114.5 의사랑 도우미의 코드 설정', () => {
  const raw = {
    ...uis({ counts: { manual: ['MX122', 'MX123'] }, sales: { manual: ['MX122'] } }),
    excludes: { manual: [{ code: 'mx122', with: ['PT1', 'PT1'], all: true }, { code: 'ZZ9', with: ['PT1'], all: false }], eswt: [] },
  }

  it('AC-18114.5: 웹이 아는 칸은 다듬어 읽고, 같이 있으면 세지 않을 처방은 받은 그대로 든다', () => {
    const codes = readUisCodes(raw)
    expect(codes).toMatchObject({ counts: { manual: ['MX122', 'MX123'] }, sales: { manual: ['MX122'] } })
    expect(codes.excludes).toEqual(raw.excludes)
    expect('excludes' in readUisCodes(uis({}))).toBe(false)
    expect('excludes' in readUisCodes({ ...uis({}), excludes: '틀림' })).toBe(false)
  })

  it('AC-18114.5: 웹에서 고친 설정을 도우미에 되쓸 때 규칙이 사라지지 않는다', () => {
    const next = uis({ counts: { manual: ['MX122'] }, sales: {} })
    expect(withRules(next, readUisCodes(raw))).toEqual({ ...next, excludes: raw.excludes })
    expect(withRules(next, null)).toEqual(next)
  })

  it('AC-18114.5: 고른 코드도 기타 이름도 없으면 빈 설정이다', () => {
    expect(isEmptyUis(emptyUisSettings())).toBe(true)
    expect(isEmptyUis(uis({ sales: { pt: ['A1'] } }))).toBe(false)
    expect(isEmptyUis(uis({ etcNames: { ...NAMES, etc1: '크라이오' } }))).toBe(false)
  })
})
