import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_TEMPLATES, SLOTS, checkTemplate, fillForHelper, fillTemplate, slotsOf, templateValues, templateWhen } from './template'

// 카톡알림 문구(spec kakao-alimtalk REQ-11305, design.md 3-1 template.ts). 이름·전화·병원 이름은 모두 지어낸 값이다.
// 처음 문구 여섯은 승인된 시안 docs/mockups/kakao-alimtalk/index.html의 TM에서 그대로 읽어 견준다(옮겨 적기 실수를 잡으려고)

const MOCKUP = readFileSync(join(process.cwd(), 'docs/mockups/kakao-alimtalk/index.html'), 'utf8')
const TM = [...MOCKUP.matchAll(/\{ id: '(\w+)', name: '([^']+)', when: '([^']+)', body: '([^']+)' \}/g)].map((m) => ({
  id: m[1]!,
  name: m[2]!,
  when: m[3]!,
  body: m[4]!.replace(/\\n/g, '\n'),
}))

const TIMES = { preAt: '20:00', dayAt: '08:00' }
const VALUES = templateValues({ name: '김하늘', hospital: '○○정형외과의원', tel: '0510000000', day: '2026-12-15', start: 600, kinds: '도수' })
const textOf = (parts: readonly { text: string }[]) => parts.map((p) => p.text).join('')

describe('AC-11305.1 처음 문구 여섯', () => {
  it('AC-11305.1: 시안 TM에서 문구 여섯을 찾는다', () => {
    expect(TM.map((t) => t.id)).toEqual(['ok', 'pre', 'day', 'inj', 'late', 'fu'])
  })

  it('AC-11305.1: DEFAULT_TEMPLATES의 id·이름·글은 시안 TM 글 그대로고 차례도 같다', () => {
    expect(DEFAULT_TEMPLATES.map(({ id, name, body }) => ({ id, name, body }))).toEqual(TM.map(({ id, name, body }) => ({ id, name, body })))
  })

  it('AC-11305.1: 여섯은 기본 문구(builtin)고 솔라피 문구 번호가 비었으며, DB가 주는 차례(sort · id)로 놓아도 시안 차례다', () => {
    expect(DEFAULT_TEMPLATES.every((t) => t.builtin && t.solapiId === null && t.talk === null)).toBe(true)
    expect(DEFAULT_TEMPLATES.map((t) => t.sort)).toEqual([0, 1, 2, 3, 3, 4])
    expect([...DEFAULT_TEMPLATES].sort((a, b) => a.sort - b.sort || (a.id < b.id ? -1 : 1))).toEqual(DEFAULT_TEMPLATES)
  })

  it('AC-11305.1: 이름 아래 글은 시안 그대로고(예약을 넣을 때 · 전날 20:00 · 당일 08:00 · 환자 탭에서 보낼 때) 전날·당일 시각은 설정을 따른다', () => {
    expect(TM.map((t) => templateWhen(t.id, TIMES))).toEqual(TM.map((t) => t.when))
    expect(templateWhen('pre', { preAt: '19:30', dayAt: '08:00' })).toBe('전날 19:30')
    expect(templateWhen('day', { preAt: '20:00', dayAt: '07:00' })).toBe('당일 07:00')
  })

  it('AC-11305.1: 더한 문구는 이름 아래 글이 없다', () => {
    expect(templateWhen('t1', TIMES)).toBe('')
  })
})

describe('AC-11305.3 문구 검사', () => {
  const LENGTH = '이름은 1~20자, 글은 1~1,000자로 적어 주세요'

  it('AC-11305.3: 처음 문구 여섯은 검사를 지난다', () => {
    for (const t of DEFAULT_TEMPLATES) expect(checkTemplate(t), t.id).toBeNull()
  })

  it.each([
    ['이름 없음', { name: '', body: '글' }],
    ['이름이 빈칸뿐', { name: '   ', body: '글' }],
    ['이름 21자', { name: '가'.repeat(21), body: '글' }],
    ['글 없음', { name: '이름', body: '' }],
    ['글이 빈 줄뿐', { name: '이름', body: ' \n ' }],
    ['글 1,001자', { name: '이름', body: '가'.repeat(1001) }],
  ])('AC-11305.3: %s → 길이 글', (_label, draft) => {
    expect(checkTemplate(draft)).toBe(LENGTH)
  })

  it('AC-11305.3: 이름 1자·20자, 글 1자·1,000자는 지난다(글자는 DB처럼 코드포인트로 센다)', () => {
    expect(checkTemplate({ name: '가', body: '나' })).toBeNull()
    expect(checkTemplate({ name: '가'.repeat(20), body: '나'.repeat(1000) })).toBeNull()
    expect(checkTemplate({ name: '😀'.repeat(20), body: '😀'.repeat(1000) })).toBeNull()
  })

  it('AC-11305.3: 다섯 칸 말고 다른 {…}가 있으면 그 칸을 말한다', () => {
    expect(checkTemplate({ name: '안내', body: '{환자명}님 {주소}로 오세요' })).toBe('쓸 수 없는 칸이 있어요: {주소}')
    expect(checkTemplate({ name: '안내', body: '{주소} {환자명} {나이} {주소}' })).toBe('쓸 수 없는 칸이 있어요: {주소} {나이}')
    // 빈 칸·앞뒤 빈칸이 든 칸도 다섯 칸이 아니다(채워지지 않는다)
    expect(checkTemplate({ name: '안내', body: '{}' })).toBe('쓸 수 없는 칸이 있어요: {}')
    expect(checkTemplate({ name: '안내', body: '{ 환자명 }' })).toBe('쓸 수 없는 칸이 있어요: { 환자명 }')
  })

  it('AC-11305.3: slotsOf는 글에 든 칸을 나온 차례로 한 번씩 준다', () => {
    expect(slotsOf('{병원명} {환자명} {병원명} {주소}')).toEqual(['병원명', '환자명', '주소'])
    expect(slotsOf('칸 없음 } {')).toEqual([])
    expect(SLOTS).toEqual(['환자명', '병원명', '예약일시', '진료항목', '병원전화'])
  })
})

describe('AC-11305.4 문구 채우기', () => {
  it('AC-11305.4: {예약일시}는 12월 15일 (화) 10:00, 시각이 없으면 12월 15일 (화), {병원전화}는 줄표다', () => {
    const body = '{예약일시}|{병원전화}'
    expect(textOf(fillTemplate(body, VALUES))).toBe('12월 15일 (화) 10:00|051-000-0000')
    const noTime = templateValues({ name: '김하늘', hospital: '', tel: '0510000000', day: '2026-12-15', start: null, kinds: null })
    expect(textOf(fillTemplate(body, noTime))).toBe('12월 15일 (화)|051-000-0000')
  })

  it('AC-11305.4: 전날 안내를 채운 글이 시안과 같고 채운 칸만 filled다', () => {
    const parts = fillTemplate(DEFAULT_TEMPLATES[1]!.body, VALUES)
    expect(textOf(parts)).toBe(
      '안녕하세요 김하늘님, ○○정형외과의원입니다.\n\n내일은 내원 예정일입니다.\n\n▶ 예약 일시: 12월 15일 (화) 10:00\n▶ 진료 항목: 도수\n\n변경이나 취소는 051-000-0000로 전화 주세요.',
    )
    expect(parts.filter((p) => p.filled).map((p) => p.text)).toEqual(['김하늘', '○○정형외과의원', '12월 15일 (화) 10:00', '도수', '051-000-0000'])
  })

  it('AC-11305.4: 값이 없는 칸은 빈 글이다(빈 조각은 주지 않는다)', () => {
    const empty = templateValues({ name: null, hospital: null, tel: null, day: '2026-12-15', start: null, kinds: null })
    expect(fillTemplate('▶ {진료항목}{환자명}끝', empty)).toEqual([
      { text: '▶ ', filled: false },
      { text: '끝', filled: false },
    ])
    expect(fillTemplate('{진료항목}', empty)).toEqual([])
  })

  it('AC-11305.4: HTML은 풀지 않고 글자 그대로이고, 값 안의 {칸}은 다시 채우지 않는다', () => {
    const parts = fillTemplate('<b>{환자명}</b> {진료항목}', { ...VALUES, 환자명: '<img src=x>', 진료항목: '{병원명}' })
    expect(parts).toEqual([
      { text: '<b>', filled: false },
      { text: '<img src=x>', filled: true },
      { text: '</b> ', filled: false },
      { text: '{병원명}', filled: true },
    ])
  })

  it('AC-11305.4: 다섯 칸이 아닌 {…}는 그대로 둔다', () => {
    expect(textOf(fillTemplate('{주소} {toString} {환자명}', VALUES))).toBe('{주소} {toString} 김하늘')
  })

  it('AC-11305.4: keepName이면 {환자명}만 칸으로 남고, fillForHelper는 그 글을 준다(이름은 도우미가 채우고 가린다)', () => {
    expect(fillTemplate('{환자명}님 {병원명}', VALUES, { keepName: true })).toEqual([
      { text: '{환자명}', filled: false },
      { text: '님 ', filled: false },
      { text: '○○정형외과의원', filled: true },
    ])
    const text = fillForHelper(DEFAULT_TEMPLATES[1]!.body, VALUES)
    expect(text).toContain('안녕하세요 {환자명}님, ○○정형외과의원입니다.')
    expect(text).not.toContain('김하늘')
    expect(slotsOf(text)).toEqual(['환자명'])
  })
})
