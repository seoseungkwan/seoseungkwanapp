import { describe, expect, it } from 'vitest'
import type { Ask, Change, HandVia } from '@/types/memoAuto'
import { askAnswered, askButtons, askQuestion, firstLine, fixedText, floorPct, lastLine, num, resetRow, valueOnlyText, viaText, whyText } from './autoText'

// 화면 둘(청구 탭 띠 · 설정 [저절로 바뀐 것])이 함께 쓰는 글(specs/memo-auto requirements AC-10703.7 · AC-10711.4~.8 · AC-10712.4 · AC-10713.3 · .5 · AC-10714.1 · .2, design.md 13절)

const change = (patch: Partial<Change>): Change => ({
  id: 'c1',
  at: '2026-12-09',
  who: 'auto',
  kind: 'line',
  label: '처방 문구',
  what: 'KK062 건초내주사',
  before: '',
  after: '',
  edits: [],
  ...patch,
})

const split: Ask = {
  id: 'a1',
  at: '2026-12-09',
  kind: 'split',
  key: 'split:/TPL/byProc/IA',
  label: '처방 문구',
  what: 'KK090 관절강내주사',
  a: { text: 'Rt knee', n: 12, edits: [] },
  b: { text: '우측 무릎', n: 9, edits: [] },
  of: 21,
}
const hand: Ask = {
  id: 'a2',
  at: '2026-12-09',
  kind: 'hand',
  key: 'hand:/TPL/byProc/MBB',
  label: '처방 문구 · 원장님이 정한 문구',
  what: 'LA358 후지내측지신경차단술',
  a: { text: 'MBB L4,5 Rt', n: 1, edits: [] },
  b: { text: 'MBB Rt L4,5', n: 6, edits: [] },
  of: 7,
}

describe('숫자 글', () => {
  it('AC-10713.3: % 숫자는 버림이다(63/236 → 26), 진료가 없으면 0', () => {
    expect(floorPct(63, 236)).toBe(26)
    expect(floorPct(1, 3)).toBe(33)
    expect(floorPct(2, 3)).toBe(66)
    expect(floorPct(5, 5)).toBe(100)
    expect(floorPct(0, 0)).toBe(0)
  })

  it('AC-10711.4: 숫자는 세 자리마다 쉼표다', () => {
    expect(num(1240)).toBe('1,240')
    expect(num(1234567)).toBe('1,234,567')
    expect(num(7)).toBe('7')
    expect(num(0)).toBe('0')
  })
})

describe('AC-10711.4 · AC-10711.6 · AC-10713.5 근거 글', () => {
  it('AC-10711.4: 처음 만듦 모양은 지난 메모 {of}건 중 {n}건이 이렇게 씀', () => {
    expect(whyText(change({ group: 'first', kind: 'shape', label: '글 모양', n: 1102, of: 1240 }))).toEqual({ text: '지난 메모 1,240건 중 1,102건이 이렇게 씀', sub: '' })
  })

  it('AC-10711.4: 처음 만듦 처방 문구 · 원장님마다는 진료 {of}번 중 {n}번이 이렇게 씀 + 환자 {p}명', () => {
    expect(whyText(change({ group: 'first', n: 176, of: 214, p: 61 }))).toEqual({ text: '진료 214번 중 176번이 이렇게 씀', sub: '환자 61명' })
    expect(whyText(change({ group: 'first', kind: 'doctor', label: '원장님마다', n: 30, of: 40, p: 12 }))).toEqual({ text: '진료 40번 중 30번이 이렇게 씀', sub: '환자 12명' })
  })

  it('AC-10711.4: 차트 말은 진료 {of}번 중 {n}번이 짝', () => {
    expect(whyText(change({ group: 'first', kind: 'word', label: '차트 말', n: 21, of: 23, p: 15 }))).toEqual({ text: '진료 23번 중 21번이 짝', sub: '환자 15명' })
    expect(whyText(change({ kind: 'word', label: '차트 말', n: 8, of: 9, p: 6 }))).toEqual({ text: '진료 9번 중 8번이 짝', sub: '환자 6명' })
  })

  it('AC-10711.6: 다듬기는 진료 {of}번 중 {n}번 이렇게 고침 + 환자 {p}명(모양은 환자 {p}명 · 처방 {k}가지)', () => {
    expect(whyText(change({ n: 6, of: 7, p: 5 }))).toEqual({ text: '진료 7번 중 6번 이렇게 고침', sub: '환자 5명' })
    expect(whyText(change({ kind: 'shape', label: '글 모양', n: 40, of: 52, p: 38, k: 9 }))).toEqual({ text: '진료 52번 중 40번 이렇게 고침', sub: '환자 38명 · 처방 9가지' })
    expect(whyText(change({ n: 1240, of: 2105, p: 1001 }))).toEqual({ text: '진료 2,105번 중 1,240번 이렇게 고침', sub: '환자 1,001명' })
  })

  it('AC-10713.5: 사람 줄의 근거는 via 글뿐이고(환자 · 진료 날짜 없음), 기록 다시 시작 줄은 빈칸이다', () => {
    expect(whyText(change({ who: 'hand', via: 'learn' }))).toEqual({ text: '고친 자리에서 [앞으로도 이렇게]', sub: '' })
    expect(whyText(change({ who: 'auto', kind: 'reset', label: '기록', what: '기록을 새로 시작함', fixed: true, seen: true }))).toEqual({ text: '', sub: '' })
  })

  it('design.md 13절: via 글', () => {
    const table: Record<HandVia, string> = {
      learn: '고친 자리에서 [앞으로도 이렇게]',
      ask: '청구 탭 물음에 답함',
      settings: '설정 화면에서 [저장]',
      admin: '관리자가 [저장]',
      'first-run': '처음 질문',
      'first-learn': '처음 학습 [고치기]',
      style: '[모든 메모에]',
      drug: '약 [앞으로도]',
      'revert-learn': '학습 되돌림',
    }
    for (const [via, text] of Object.entries(table)) expect(viaText(via as HandVia)).toBe(text)
  })
})

describe('AC-10711.7 물음 글', () => {
  it("AC-10711.7: split은 '직원마다 다르게 써요: ‘a’ n번 / ‘b’ n번 — 하나로 정해 주세요' + 작은 글, 단추는 [a로/으로] [b로/으로]", () => {
    expect(askQuestion(split)).toEqual({ text: '직원마다 다르게 써요: ‘Rt knee’ 12번 / ‘우측 무릎’ 9번 — 하나로 정해 주세요', note: '정하기 전엔 많이 쓴 쪽으로 써요.' })
    expect(askButtons(split)).toEqual(['Rt knee로', '우측 무릎으로'])
    expect(askButtons({ ...split, a: { ...split.a, text: '… 시행함' }, b: { ...split.b, text: '… 시행' } })).toEqual(['… 시행함으로', '… 시행으로'])
    expect(askButtons({ ...split, a: { ...split.a, text: 'L4,5' }, b: { ...split.b, text: '좌측 손' } })).toEqual(['L4,5로', '좌측 손으로'])
  })

  it("AC-10711.7: hand는 '설정은 ‘a’인데 직원은 ‘b’로/으로 고쳐요(진료 of번 중 n번)' + 작은 글, 단추는 [고친 대로 바꾸기] [그대로]", () => {
    expect(askQuestion(hand)).toEqual({ text: '설정은 ‘MBB L4,5 Rt’인데 직원은 ‘MBB Rt L4,5’로 고쳐요(진료 7번 중 6번)', note: '원장님이 직접 정한 문구라 저절로 바꾸지 않았어요.' })
    expect(askQuestion({ ...hand, b: { ...hand.b, text: '우측 무릎' } }).text).toBe('설정은 ‘MBB L4,5 Rt’인데 직원은 ‘우측 무릎’으로 고쳐요(진료 7번 중 6번)')
    expect(askButtons(hand)).toEqual(['고친 대로 바꾸기', '그대로'])
  })

  it("AC-10711.7: 답하면 '정했어요' + 고른 글 + '. 다음 환자 메모부터 이렇게 나와요.'", () => {
    expect(askAnswered(split)).toBeNull()
    expect(askAnswered({ ...split, answer: 'a', answered: '2026-12-10' })).toEqual({ head: '정했어요', text: '‘Rt knee’로 써요. 다음 환자 메모부터 이렇게 나와요.' })
    expect(askAnswered({ ...split, answer: 'b', answered: '2026-12-10' })).toEqual({ head: '정했어요', text: '‘우측 무릎’으로 써요. 다음 환자 메모부터 이렇게 나와요.' })
    expect(askAnswered({ ...hand, answer: 'b', answered: '2026-12-10' })).toEqual({ head: '정했어요', text: '‘MBB Rt L4,5’로 바꿨어요. 다음 환자 메모부터 이렇게 나와요.' })
    expect(askAnswered({ ...hand, answer: 'a', answered: '2026-12-10' })).toEqual({ head: '정했어요', text: '지금 설정 그대로 둬요. 다음 환자 메모부터 이렇게 나와요.' })
  })
})

describe('AC-10712.4 값만 고친 줄', () => {
  it("AC-10712.4: '이 환자만 다른 {종류들}{라|이라} 배우지 않아요.' — 종류는 '·'로 잇고 마지막 받침으로 라/이라", () => {
    expect(valueOnlyText(['좌우'])).toBe('이 환자만 다른 좌우라 배우지 않아요.')
    expect(valueOnlyText(['부위'])).toBe('이 환자만 다른 부위라 배우지 않아요.')
    expect(valueOnlyText(['레벨'])).toBe('이 환자만 다른 레벨이라 배우지 않아요.')
    expect(valueOnlyText(['약'])).toBe('이 환자만 다른 약이라 배우지 않아요.')
    expect(valueOnlyText(['좌우', '레벨'])).toBe('이 환자만 다른 좌우·레벨이라 배우지 않아요.')
    expect(valueOnlyText(['약', '부위'])).toBe('이 환자만 다른 약·부위라 배우지 않아요.')
    expect(valueOnlyText([])).toBe('')
  })
})

describe('AC-10711.4 · AC-10713.3 잰 것 한 줄', () => {
  it('AC-10711.4: 처음 만듦 띠 글', () => {
    expect(firstLine({ at: '2026-12-10', memos: 1240, made: 15, visits: 412, before: 128, after: 305 })).toBe(
      '지난 메모 1,240건으로 이 병원 메모 설정을 만들었어요. 이번 기간 메모의 74%가 그대로 나와요(전에는 31%).',
    )
  })

  it('AC-10713.3: 마지막으로 잰 것 — {M월 D일} 불러오기: 진료 {visits}번 중 {same}번({pct}%) 그대로 나옴', () => {
    expect(lastLine({ at: '2026-12-09', from: '2026-11-10', to: '2026-12-09', visits: 412, same: 305, first: null, warns: [] })).toBe('12월 9일 불러오기: 진료 412번 중 305번(74%) 그대로 나옴')
    expect(lastLine({ at: '2026-01-05', from: '2025-12-06', to: '2026-01-05', visits: 2105, same: 63, first: null, warns: [] })).toBe('1월 5일 불러오기: 진료 2,105번 중 63번(2%) 그대로 나옴')
  })
})

describe('AC-10703.7 · AC-10708.9 고정 글', () => {
  it('AC-10703.7: 되돌릴 수 없는 바뀜의 작은 글', () => {
    expect(fixedText).toBe('값이 커서 여기서는 되돌릴 수 없어요. 설정에서 손으로 고쳐 주세요.')
  })

  it("AC-10708.9: 기록을 다시 쓴 줄은 종류 '기록' · 이름 '기록을 새로 시작함' · 누가 '—'", () => {
    expect(resetRow).toEqual({ label: '기록', what: '기록을 새로 시작함', who: '—' })
  })
})
