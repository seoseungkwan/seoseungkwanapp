import { describe, expect, it } from 'vitest'
import type { RevisitTagRule } from '@/types/revisit'
import {
  DEFAULT_TAGS,
  NAME_FIX_HINT,
  NEW_TAG_DRAFT,
  TAG_KINDS,
  TAG_MAX,
  TAG_NAME_MAX,
  condText,
  defaultParams,
  nameCountText,
  nameErrors,
  nextSort,
  paramsErrors,
  readRule,
} from './tags'

// 꼬리표 규칙 순수 계산(spec revisit-sync design.md 3-2 tags.ts). 환자 정보 아님 — 이름·조건 숫자뿐.
// 이름·번호는 지어낸 값이다.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const fu = (over: Partial<RevisitTagRule> = {}): RevisitTagRule =>
  ({ id: id(1), name: 'F/U', enabled: true, sort: 0, kind: 'fu', params: { split: 'all', days: 30, cond: false }, ...over }) as RevisitTagRule

const row = (over: Record<string, unknown> = {}) => ({
  id: id(1),
  name: 'F/U',
  enabled: true,
  kind: 'fu',
  params: { split: 'all', days: 30, cond: false },
  sort: 0,
  ...over,
})

const EMPTY = '꼬리표 이름을 넣어 주세요.'
const SPACE = '띄어쓰기를 넣을 수 없어요. 붙여 써 주세요(예: 장기미방문).'
const SAME = '같은 이름의 꼬리표가 이미 있어요.'
const long = (n: number) => `20자까지 넣을 수 있어요. 지금 ${n}자예요.`

describe('AC-9708.4 꼬리표 이름 막는 글(nameErrors)', () => {
  const others = [fu(), fu({ id: id(2), name: '정기주사', sort: 1 }), fu({ id: id(3), name: '장기미방문', sort: 2 })]

  it('AC-9708.4 빈 이름이면 `꼬리표 이름을 넣어 주세요.` 하나다', () => {
    expect(nameErrors('', others, null)).toEqual([EMPTY])
  })

  it('AC-9708.4 빈칸 글자가 있으면 띄어쓰기 글이다(앞뒤 빈칸·탭·전각 빈칸 포함)', () => {
    expect(nameErrors('충격 파', others, null)).toEqual([SPACE])
    expect(nameErrors('충격파 ', others, null)).toEqual([SPACE])
    expect(nameErrors('충격\t파', others, null)).toEqual([SPACE])
    expect(nameErrors('충격　파', others, null)).toEqual([SPACE])
  })

  it('AC-9708.4 21자 이상이면 `20자까지 넣을 수 있어요. 지금 {N}자예요.`이고 20자는 된다', () => {
    expect(nameErrors('가'.repeat(20), others, null)).toEqual([])
    expect(nameErrors('가'.repeat(21), others, null)).toEqual([long(21)])
  })

  it('AC-9708.4 글자 수는 코드 포인트로 센다(그림 글자 하나 = 1자)', () => {
    expect(nameErrors('😀'.repeat(20), others, null)).toEqual([])
    expect(nameErrors('😀'.repeat(21), others, null)).toEqual([long(21)])
  })

  it('AC-9708.4 같은 이름은 대소문자를 가리지 않고 앞뒤 빈칸을 뺀 글자로 본다', () => {
    expect(nameErrors('f/u', others, null)).toEqual([SAME])
    expect(nameErrors('정기주사', others, null)).toEqual([SAME])
  })

  it('AC-9708.4 고치는 자기 줄은 같은 이름에서 뺀다', () => {
    expect(nameErrors('F/U', others, id(1))).toEqual([])
    expect(nameErrors('f/u', others, id(1))).toEqual([])
    expect(nameErrors('정기주사', others, id(1))).toEqual([SAME])
  })

  it('AC-9708.4 여러 글이 함께 나오면 차례는 빈 이름 → 빈칸 → 길이 → 같은 이름이다(시안 tags-err)', () => {
    expect(nameErrors('무릎 연골주사 6개월 지난 분 다시 연락', others, null)).toEqual([SPACE, long(22)])
    expect(nameErrors(' F/U', others, null)).toEqual([SPACE, SAME])
    expect(nameErrors('   ', others, null)).toEqual([EMPTY, SPACE])
  })

  it('AC-9708.4 세는 글은 `{글자 수} / 20자 · 띄어쓰기 없이 · 리비짓에 이 이름 그대로 생겨요`다', () => {
    expect(nameCountText('장기미방문')).toBe('5 / 20자 · 띄어쓰기 없이 · 리비짓에 이 이름 그대로 생겨요')
    expect(nameCountText('')).toBe('0 / 20자 · 띄어쓰기 없이 · 리비짓에 이 이름 그대로 생겨요')
    expect(nameCountText('😀😀')).toBe('2 / 20자 · 띄어쓰기 없이 · 리비짓에 이 이름 그대로 생겨요')
  })

  it('AC-9708.4 막는 글이 있을 때 [저장] 옆 글은 `이름을 고치면 저장할 수 있어요`다', () => {
    expect(NAME_FIX_HINT).toBe('이름을 고치면 저장할 수 있어요')
  })
})

describe('AC-9708.2 처음 꼬리표 셋 · AC-9708.5 새 꼬리표 처음 값', () => {
  it('AC-9708.2 한도는 10개 · 이름 20자다', () => {
    expect(TAG_MAX).toBe(10)
    expect(TAG_NAME_MAX).toBe(20)
  })

  it('AC-9708.2 처음 셋은 F/U(전체 · 30일 · 조건부 빼기) · 정기주사(전체 · 30일 · 지난 예정 빼기) · 장기미방문(6달), 모두 켜짐이다(서버 채우기와 같음)', () => {
    expect(DEFAULT_TAGS).toEqual([
      { name: 'F/U', enabled: true, kind: 'fu', params: { split: 'all', days: 30, cond: false }, sort: 0 },
      { name: '정기주사', enabled: true, kind: 'recall', params: { rule: 'all', days: 30, past: false }, sort: 1 },
      { name: '장기미방문', enabled: true, kind: 'lapsed', params: { months: 6 }, sort: 2 },
    ])
  })

  it('AC-9708.2 처음 셋은 이름 막는 글이 없고 readRule로 읽힌다', () => {
    for (const [i, t] of DEFAULT_TAGS.entries()) {
      expect(nameErrors(t.name, [], null)).toEqual([])
      expect(readRule({ ...t, id: id(i + 1) })).toEqual({ ...t, id: id(i + 1) })
    }
  })

  it('AC-9708.5 새 꼬리표 처음 값은 F/U 예정 · 전체 · 30일 · 조건부 빼기 · 켜짐 · 빈 이름이다', () => {
    expect(NEW_TAG_DRAFT).toEqual({ id: null, name: '', enabled: true, kind: 'fu', params: { split: 'all', days: 30, cond: false } })
  })

  it('AC-9708.5 처음 값은 바꿀 수 없다(얼려 둠)', () => {
    expect(Object.isFrozen(NEW_TAG_DRAFT)).toBe(true)
    expect(Object.isFrozen(NEW_TAG_DRAFT.params)).toBe(true)
    expect(Object.isFrozen(DEFAULT_TAGS)).toBe(true)
    expect(DEFAULT_TAGS.every((t) => Object.isFrozen(t) && Object.isFrozen(t.params))).toBe(true)
  })

  it('AC-9708.5 조건 넷의 이름·설명은 시안 글 그대로다', () => {
    expect(TAG_KINDS).toEqual([
      { kind: 'fu', title: 'F/U 예정', desc: '원장님이 차트에 쓴 다음 날짜가 다가온 분 · 환자 탭 F/U 명단과 같은 계산' },
      { kind: 'recall', title: '정기 주사', desc: '연골주사 · 비타민D처럼 때마다 맞는 주사의 다음 날이 다가온 분 · 정기 주사 문자 명단과 같은 계산' },
      { kind: 'lapsed', title: '장기 미방문', desc: '마지막 내원 뒤 오래 안 오신 분 · 장기 미방문 명단과 같은 계산(2년이 넘으면 빠져요)' },
      { kind: 'rx', title: '마지막 진료', desc: '마지막 내원 때 고른 처방 묶음(통계 탭 처방 추세 묶음)의 처방이 있었던 분' },
    ])
  })

  it('AC-9708.5 조건을 바꾸면 그 조건의 처음 값(처음 셋과 같은 값, 마지막 진료는 첫 묶음 · 묶음 없으면 빈 글자)', () => {
    const groups = [
      { id: 'g-1', name: '도수치료', codes: ['MM1'] },
      { id: 'g-2', name: '체외충격파', codes: ['MM2'] },
    ]
    expect(defaultParams('fu', groups)).toEqual({ split: 'all', days: 30, cond: false })
    expect(defaultParams('recall', groups)).toEqual({ rule: 'all', days: 30, past: false })
    expect(defaultParams('lapsed', groups)).toEqual({ months: 6 })
    expect(defaultParams('rx', groups)).toEqual({ group: 'g-1' })
    expect(defaultParams('rx', [])).toEqual({ group: '' })
  })
})

describe('AC-9708.5 조건 세부 검사(paramsErrors)', () => {
  it('AC-9708.5 F/U 날 수는 1~90 정수만 되고 아니면 `1~90일로 넣어 주세요.`다', () => {
    for (const days of [1, 30, 90]) expect(paramsErrors('fu', { split: 'all', days, cond: false })).toEqual([])
    for (const days of [0, 91, 1.5, Number.NaN, -3]) {
      expect(paramsErrors('fu', { split: '주사', days, cond: true })).toEqual(['1~90일로 넣어 주세요.'])
    }
  })

  it('AC-9708.5 정기 주사 날 수는 1~180 정수만 되고 아니면 `1~180일로 넣어 주세요.`다', () => {
    for (const days of [1, 180]) expect(paramsErrors('recall', { rule: 'cartilage', days, past: false })).toEqual([])
    for (const days of [0, 181, 2.5]) {
      expect(paramsErrors('recall', { rule: 'vitamin-d', days, past: true })).toEqual(['1~180일로 넣어 주세요.'])
    }
  })

  it('AC-9708.5 마지막 진료는 묶음을 골라야 하고 없으면 처방 추세 안내 글이다', () => {
    expect(paramsErrors('rx', { group: 'g-1' })).toEqual([])
    expect(paramsErrors('rx', { group: '' })).toEqual(['통계 탭 처방 추세에서 묶음을 먼저 만들어 주세요'])
  })

  it('AC-9708.5 장기 미방문은 1·3·6·12달만, 틀린 모양(구분·주사·참거짓·모르는 조건)은 `조건을 다시 골라 주세요.`다', () => {
    for (const months of [1, 3, 6, 12]) expect(paramsErrors('lapsed', { months } as never)).toEqual([])
    const again = ['조건을 다시 골라 주세요.']
    expect(paramsErrors('lapsed', { months: 2 } as never)).toEqual(again)
    expect(paramsErrors('fu', { split: '전체', days: 30, cond: false } as never)).toEqual(again)
    expect(paramsErrors('recall', { rule: 'all', days: 30, past: 'no' } as never)).toEqual(again)
    expect(paramsErrors('age' as never, { months: 6 } as never)).toEqual(again)
  })
})

describe('readRule — 서버 줄 → 꼬리표 규칙(모르는 kind·틀린 params → null)', () => {
  it('AC-9708.2 네 조건의 맞는 줄은 정한 칸만 골라 새로 만든다', () => {
    expect(readRule(row())).toEqual(fu())
    expect(readRule(row({ kind: 'recall', params: { rule: 'vitamin-d', days: 180, past: true } }))).toEqual({
      ...row(),
      kind: 'recall',
      params: { rule: 'vitamin-d', days: 180, past: true },
    })
    expect(readRule(row({ kind: 'lapsed', params: { months: 12 }, enabled: false, sort: 99 }))).toEqual({
      ...row(),
      kind: 'lapsed',
      params: { months: 12 },
      enabled: false,
      sort: 99,
    })
    expect(readRule(row({ kind: 'rx', params: { group: 'g-1' } }))).toEqual({ ...row(), kind: 'rx', params: { group: 'g-1' } })
  })

  it('AC-9708.2 params의 모르는 칸·줄의 모르는 칸은 버린다', () => {
    const read = readRule({ ...row({ params: { split: 'F/U', days: 7, cond: true, chart: '12345' } }), created_at: 'x' })
    expect(read).toEqual(fu({ params: { split: 'F/U', days: 7, cond: true } }))
    expect(Object.keys(read ?? {})).toEqual(['id', 'name', 'enabled', 'sort', 'kind', 'params'])
  })

  it('AC-9708.2 모르는 kind는 null이다', () => {
    expect(readRule(row({ kind: 'age' }))).toBeNull()
    expect(readRule(row({ kind: undefined }))).toBeNull()
  })

  it('AC-9708.2 params가 범위 밖이거나 모양이 틀리면 null이다', () => {
    for (const params of [
      { split: 'all', days: 91, cond: false },
      { split: 'all', days: 0, cond: false },
      { split: '전체', days: 30, cond: false },
      { split: 'all', days: 30 },
      { split: 'all', days: '30', cond: false },
    ]) {
      expect(readRule(row({ params }))).toBeNull()
    }
    expect(readRule(row({ kind: 'recall', params: { rule: 'all', days: 181, past: false } }))).toBeNull()
    expect(readRule(row({ kind: 'recall', params: { rule: 'botox', days: 30, past: false } }))).toBeNull()
    expect(readRule(row({ kind: 'lapsed', params: { months: 24 } }))).toBeNull()
    expect(readRule(row({ kind: 'lapsed', params: { months: '6' } }))).toBeNull()
    expect(readRule(row({ kind: 'rx', params: { group: '' } }))).toBeNull()
    expect(readRule(row({ kind: 'rx', params: { group: 'g'.repeat(65) } }))).toBeNull()
    expect(readRule(row({ params: null }))).toBeNull()
    expect(readRule(row({ params: [] }))).toBeNull()
  })

  it('AC-9708.2 id(uuid)·이름(1~20자 · 빈칸 없음)·켜기(참거짓)·sort(0~99 정수)가 틀리면 null이다', () => {
    expect(readRule(row({ id: 'abc' }))).toBeNull()
    expect(readRule(row({ id: 7 }))).toBeNull()
    expect(readRule(row({ name: '' }))).toBeNull()
    expect(readRule(row({ name: '장기 미방문' }))).toBeNull()
    expect(readRule(row({ name: '가'.repeat(21) }))).toBeNull()
    expect(readRule(row({ enabled: 'true' }))).toBeNull()
    expect(readRule(row({ sort: 100 }))).toBeNull()
    expect(readRule(row({ sort: -1 }))).toBeNull()
    expect(readRule(row({ sort: 1.5 }))).toBeNull()
    expect(readRule(null)).toBeNull()
    expect(readRule('F/U')).toBeNull()
    expect(readRule([row()])).toBeNull()
  })
})

describe('AC-9708.1·AC-9708.5 조건 글(condText) — 시안 condText 그대로', () => {
  const groups = [
    { id: 'g-1', name: '도수치료', codes: ['MM1'] },
    { id: 'g-2', name: '체외충격파', codes: ['MM2'] },
  ]

  it('AC-9708.5 F/U 예정: `F/U 예정 · 구분 {전체|주사|F/U} · 다음 날짜가 {N}일 안{ · 조건부 포함}`', () => {
    expect(condText({ kind: 'fu', params: { split: 'all', days: 30, cond: false } }, groups)).toBe('F/U 예정 · 구분 전체 · 다음 날짜가 30일 안')
    expect(condText({ kind: 'fu', params: { split: '주사', days: 14, cond: true } }, groups)).toBe(
      'F/U 예정 · 구분 주사 · 다음 날짜가 14일 안 · 조건부 포함',
    )
    expect(condText({ kind: 'fu', params: { split: 'F/U', days: 7, cond: false } }, groups)).toBe('F/U 예정 · 구분 F/U · 다음 날짜가 7일 안')
  })

  it('AC-9708.5 정기 주사: `정기 주사 · {연골주사 · 비타민D|연골주사|비타민D} · 다음 예정일이 {N}일 안{ · 지난 예정 포함}`', () => {
    expect(condText({ kind: 'recall', params: { rule: 'all', days: 30, past: false } }, groups)).toBe(
      '정기 주사 · 연골주사 · 비타민D · 다음 예정일이 30일 안',
    )
    expect(condText({ kind: 'recall', params: { rule: 'cartilage', days: 30, past: false } }, groups)).toBe(
      '정기 주사 · 연골주사 · 다음 예정일이 30일 안',
    )
    expect(condText({ kind: 'recall', params: { rule: 'vitamin-d', days: 14, past: true } }, groups)).toBe(
      '정기 주사 · 비타민D · 다음 예정일이 14일 안 · 지난 예정 포함',
    )
  })

  it('AC-9708.5 장기 미방문: `장기 미방문 · 마지막 내원 뒤 {1달|3달|6달|1년} 넘음`', () => {
    expect(condText({ kind: 'lapsed', params: { months: 1 } }, groups)).toBe('장기 미방문 · 마지막 내원 뒤 1달 넘음')
    expect(condText({ kind: 'lapsed', params: { months: 3 } }, groups)).toBe('장기 미방문 · 마지막 내원 뒤 3달 넘음')
    expect(condText({ kind: 'lapsed', params: { months: 6 } }, groups)).toBe('장기 미방문 · 마지막 내원 뒤 6달 넘음')
    expect(condText({ kind: 'lapsed', params: { months: 12 } }, groups)).toBe('장기 미방문 · 마지막 내원 뒤 1년 넘음')
  })

  it('AC-9708.5 마지막 진료: `마지막 진료 · 처방 묶음 ‘{묶음 이름}’`, 못 찾으면 ‘(지운 묶음)’', () => {
    expect(condText({ kind: 'rx', params: { group: 'g-2' } }, groups)).toBe('마지막 진료 · 처방 묶음 ‘체외충격파’')
    expect(condText({ kind: 'rx', params: { group: 'g-9' } }, groups)).toBe('마지막 진료 · 처방 묶음 ‘(지운 묶음)’')
    expect(condText({ kind: 'rx', params: { group: 'g-1' } }, [])).toBe('마지막 진료 · 처방 묶음 ‘(지운 묶음)’')
  })

  it('AC-9708.5 서버에서 읽은 규칙도 그대로 받는다', () => {
    expect(condText(fu(), groups)).toBe('F/U 예정 · 구분 전체 · 다음 날짜가 30일 안')
  })
})

describe('nextSort — 새 꼬리표의 sort(맨 아래, 0~99)', () => {
  it('AC-9708.5 비면 0, 아니면 가장 큰 sort + 1이고 99를 넘지 않는다', () => {
    expect(nextSort([])).toBe(0)
    expect(nextSort([{ sort: 0 }, { sort: 1 }, { sort: 2 }])).toBe(3)
    expect(nextSort([{ sort: 5 }, { sort: 2 }])).toBe(6)
    expect(nextSort([{ sort: 98 }])).toBe(99)
    expect(nextSort([{ sort: 99 }, { sort: 3 }])).toBe(99)
  })
})
