import { describe, expect, it } from 'vitest'
import { ourClinicPhrases, TS_WORDS_FALLBACK, type LearnRule, type LearnWait, type Phrases } from '@/lib/precheck/memo'
import { saveDiffRows } from './saveDiffRows'

// 저장 전 비교 표의 줄(memo-settings AC-3007.5, clinic-profile AC-6608.5·AC-6612.1·AC-6613.3). diffPhrases 위에 코드 칸·시술별 약·부위 칸·약 역할을 쉬운 이름표로 바꾼다(AC-3006.2: 골든이 diffPhrases의 코드 칸 이름표를 원본 그대로 보므로 화면에서 바꾼다)

const our = ourClinicPhrases
const changed = (edit: (p: Phrases) => void) => {
  const value = our()
  edit(value)
  return value
}
const rowsOf = (edit: (p: Phrases) => void) => saveDiffRows(our(), changed(edit)).map(({ label, before, after }) => ({ label, before, after }))

describe('AC-3006.2 코드 칸 이름표', () => {
  it('AC-3006.2: 코드 칸은 "코드 · 칸 이름"으로, 구분·부위는 쉬운 말로 보인다', () => {
    expect(
      rowsOf((p) => {
        p.CODEMAP.KK090 = { ...p.CODEMAP.KK090, n: 'IA주사', k: 'skip', rg: 'knee', memo: '관절강내 주사' }
      }),
    ).toEqual([
      { label: 'KK090 · 구분', before: '시술', after: '제외' },
      { label: 'KK090 · 메모 문구', before: '(없음)', after: '관절강내 주사' },
      { label: 'KK090 · 메모 이름', before: 'IA', after: 'IA주사' },
      { label: 'KK090 · 부위', before: '자동', after: '무릎' },
    ])
  })

  it('AC-3006.2: 새 코드는 칸마다 (없음)에서 바뀐 값으로 보인다', () => {
    expect(
      rowsOf((p) => {
        p.CODEMAP.AA254 = { n: '재진진찰료', k: 'skip', rg: null }
      }),
    ).toEqual([
      { label: 'AA254 · 구분', before: '(없음)', after: '제외' },
      { label: 'AA254 · 메모 이름', before: '(없음)', after: '재진진찰료' },
      { label: 'AA254 · 부위', before: '(없음)', after: '자동' },
    ])
  })

  it('AC-3006.2: 지운 코드 목록은 쉬운 이름표와 코드 목록으로 보인다', () => {
    expect(rowsOf((p) => p.CODEMAP_DEL.push('LA247'))).toEqual([{ label: '지운 코드', before: '(없음)', after: 'LA247' }])
  })

  it('AC-3006.2: memoRules 칸은 diffPhrases 이름표 그대로다', () => {
    expect(rowsOf((p) => (p.memoRules = { iaSide: true, order: { KK090: 1 } }))).toEqual([
      { label: 'IA·건초내주사 줄에 좌우 넣기', before: '끔', after: '켬' },
      { label: 'KK090 · 줄 순서', before: '(없음)', after: '1' },
    ])
  })
})

describe('AC-3007.5 비교 표 줄', () => {
  it('AC-3007.5: 문구 칸은 원본 이름표로 전·후가 보인다', () => {
    expect(rowsOf((p) => (p.TPL.mark = '★'))).toEqual([{ label: '줄머리 기호', before: '◈', after: '★' }])
  })

  it('AC-3007.5: 시술별 약은 시술·약 한 줄로 넣기·빼기와 자리를 보인다', () => {
    expect(
      rowsOf((p) => {
        p.procedureDrugs.KK090 = { ...p.procedureDrugs.KK090, 트리암: { use: 'exclude' }, 새약: { use: 'include', place: 'ownLine', label: 'new' } }
      }),
    ).toEqual([
      { label: 'KK090 · 새약', before: '(안 정함)', after: '넣기 · 따로 한 줄 · 표기 new' },
      { label: 'KK090 · 트리암', before: '넣기 · 시술 뒤 · 표기 triam', after: '빼기' },
    ])
  })

  it('AC-3007.5: 시술 이름별·부위별 문구와 부위 영어 표기는 칸 이름과 함께 보인다', () => {
    expect(
      rowsOf((p) => {
        p.TPL.byProc = { SSNB: '{C-arm} SSNB' }
        p.TPL.byRegion = { knee: '{좌우} knee {시술}' }
        p.TPL.siteNames = { cervical: 'C', lumbar: 'L', shoulder: 'shoulder', knee: 'Knee', ankle: 'ankle', elbow: 'elbow', wrist: 'wrist', hand: 'hand', hip: 'hip', chest: 'rib', foot: 'foot', upper: 'upper extremity' }
      }),
    ).toEqual([
      { label: '시술 이름별 문구 · SSNB', before: '(없음)', after: '{C-arm} SSNB' },
      { label: '부위별 문구 · 무릎', before: '(없음)', after: '{좌우} knee {시술}' },
      { label: '부위 영어 표기 · 무릎', before: 'knee', after: 'Knee' },
    ])
  })

  it('AC-3007.5: 고정 멘트는 단추 이름과 글로 보인다(칸이 없으면 처음 멘트)', () => {
    expect(rowsOf((p) => (p.TPL.fixedPhrases = [{ token: 'C-arm', text: 'C-arm 하에', on: true }, { token: 'Sono', text: 'Sono guide 하에', on: false }]))).toEqual([
      { label: '고정 멘트', before: '{C-arm} C-arm guide 하에 · {Sono} Sono guide 하에 · {시행함} 시행함', after: '{C-arm} C-arm 하에 · {Sono} Sono guide 하에 (끔)' },
    ])
  })

  it('AC-3007.5: 바뀐 것이 없으면 빈 목록이다', () => {
    expect(saveDiffRows(our(), our())).toEqual([])
  })
})

describe('AC-6608.5 약 역할 줄', () => {
  it('AC-6608.5: 약 역할 깃발은 칸마다가 아니라 "코드 · 역할" 한 줄로 고른 이름이 보인다', () => {
    expect(rowsOf((p) => (p.CODEMAP.A15 = { ...p.CODEMAP.A15, steroid: true }))).toEqual([{ label: 'A15 · 역할', before: '자동', after: '스테로이드' }])
    expect(rowsOf((p) => (p.CODEMAP.A19 = { ...p.CODEMAP.A19, steroid: false, localAnesthetic: false, cartilage: false }))).toEqual([{ label: 'A19 · 역할', before: '자동', after: '아님' }])
    const steroid = changed((p) => (p.CODEMAP.A15 = { ...p.CODEMAP.A15, steroid: true }))
    const local = changed((p) => (p.CODEMAP.A15 = { ...p.CODEMAP.A15, localAnesthetic: true }))
    expect(saveDiffRows(steroid, local).map(({ label, before, after }) => ({ label, before, after }))).toEqual([{ label: 'A15 · 역할', before: '스테로이드', after: '마취약' }])
  })

  it('AC-6608.5: 새 코드에 역할을 고르면 다른 칸과 함께 역할 줄이 보인다', () => {
    expect(rowsOf((p) => (p.CODEMAP.A55 = { n: '소론도정', k: 'drug', rg: null, cartilage: true }))).toEqual([
      { label: 'A55 · 역할', before: '자동', after: '연골주사' },
      { label: 'A55 · 구분', before: '(없음)', after: '약' },
      { label: 'A55 · 메모 이름', before: '(없음)', after: '소론도정' },
      { label: 'A55 · 부위', before: '(없음)', after: '자동' },
    ])
  })
})

describe('AC-6612.1·AC-6613 새 칸 줄', () => {
  it("AC-6612.1: 차트 줄임말은 '차트 줄임말' 한 줄로 '적으면 = 읽어요'가 보인다", () => {
    expect(rowsOf((p) => (p.chartWords = [{ term: '무주', target: 'IA' }, { term: '묵', target: 'MBB' }]))).toEqual([{ label: '차트 줄임말', before: '(없음)', after: '무주 = IA, 묵 = MBB' }])
  })

  it("AC-6613.1·AC-6613.3: '두 사유가 겹칠 때'는 고르기 이름으로 보이고, 값 없음과 'twoSite'는 같은 '2부위 사유 먼저'다", () => {
    expect(rowsOf((p) => (p.TPL.reasonPriority = 'interval'))).toEqual([{ label: '두 사유가 겹칠 때', before: '2부위 사유 먼저', after: '주사 간격 사유 먼저' }])
    expect(rowsOf((p) => (p.TPL.reasonPriority = 'both'))).toEqual([{ label: '두 사유가 겹칠 때', before: '2부위 사유 먼저', after: '둘 다' }])
    expect(rowsOf((p) => delete p.TPL.reasonPriority)).toEqual([])
  })

  it('AC-6613.1·AC-6613.3: 비운 코드 칸은 엔진 기본값을 쓴다고 보이고, 고친 칸은 phrases.ts 이름표로 보인다', () => {
    expect(rowsOf((p) => delete p.TPL.intervalCodes)).toEqual([{ label: '주사 간격을 볼 처방코드', before: 'LA358, KK090', after: '기본값: LA358, KK090' }])
    expect(rowsOf((p) => (p.TPL.mainCentralCodes = 'LA321'))).toEqual([{ label: 'Central 시술 처방코드', before: 'LA321, LA323, LA326, LA354, LA356, LA357, LA358, LA359', after: 'LA321' }])
    expect(rowsOf((p) => (p.TPL.twoSiteRules = 'KK090'))).toEqual([{ label: '2부위로 보는 처방', before: 'KK090 = LA274, LA272\nKK061\nKK062', after: 'KK090' }])
  })
})

describe('AC-9304.2 학습 줄', () => {
  const RULE: LearnRule = {
    id: 'l0000abcd',
    name: 'LA358 · 허리',
    kind: 'replace',
    from: '{좌우} {레벨} MBB 시행 (C-arm guide 하에)',
    to: '{좌우} {레벨} 내측지 신경차단술(MBB) 시행',
    after: '',
    when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] },
    on: true,
    left: 2,
    made: '2026-11-28',
  }
  const ADD: LearnRule = { ...RULE, id: 'l0000abce', kind: 'add', from: '', to: '시술 후 30분 관찰함', after: '{좌우} {레벨} MBB 시행 (C-arm guide 하에)' }
  const REMOVE: LearnRule = {
    ...RULE,
    id: 'l0000abcf',
    name: 'KK062 · 손목',
    kind: 'remove',
    from: '{좌우} wrist 건초내주사 시행',
    to: '',
    when: { codes: ['KK062'], regions: ['wrist'], chartWords: ['C-arm'], withCodes: ['KK001'], doctors: ['D01'] },
  }
  const rows = (before: LearnRule[], after: LearnRule[]) => saveDiffRows({ ...our(), learned: before }, { ...our(), learned: after }).map(({ label, before, after }) => ({ label, before, after }))

  it("AC-9304.2: 바뀐 학습은 '학습: {이름}' 줄로 할 일·조건·문장·켜짐이 보이고, 지운 학습·더한 학습은 (없음)과 견준다", () => {
    expect(rows([RULE, ADD], [{ ...RULE, on: false, to: '{좌우} {레벨} MBB 시행' }, REMOVE])).toEqual([
      { label: '학습: LA358 · 허리', before: '줄 바꿈 · 처방 LA358 · 부위 허리 · {좌우} {레벨} 내측지 신경차단술(MBB) 시행 · 켜짐', after: '줄 바꿈 · 처방 LA358 · 부위 허리 · {좌우} {레벨} MBB 시행 · 꺼짐' },
      { label: '학습: KK062 · 손목', before: '(없음)', after: '줄 뺌 · 처방 KK062 · 부위 손목 · 차트 말 ‘C-arm’ · 함께 한 다른 시술 KK001 · 진료한 원장님 D01 · (빼는 줄) · 켜짐' },
      { label: '학습: LA358 · 허리', before: '줄 더함 · 처방 LA358 · 부위 허리 · 시술 후 30분 관찰함 · 켜짐', after: '(없음)' },
    ])
  })

  it('AC-9304.2: 이름을 바꾸면 새 이름으로 줄이 서고 전·후에 이름이 보인다', () => {
    expect(rows([RULE], [{ ...RULE, name: '허리 MBB' }])).toEqual([
      { label: '학습: 허리 MBB', before: '이름 LA358 · 허리 · 줄 바꿈 · 처방 LA358 · 부위 허리 · {좌우} {레벨} 내측지 신경차단술(MBB) 시행 · 켜짐', after: '이름 허리 MBB · 줄 바꿈 · 처방 LA358 · 부위 허리 · {좌우} {레벨} 내측지 신경차단술(MBB) 시행 · 켜짐' },
    ])
  })

  it('AC-9304.2: 남은 확인만 바뀌면(다른 PC가 셈) 줄이 없다', () => {
    expect(rows([RULE], [{ ...RULE, left: 1 }])).toEqual([])
  })
})

describe('AC-9308.4 건초 말 줄', () => {
  it("AC-9308.4: '건초내주사로 알아볼 차트 말'은 비우면 지금 말(기본값)을 쓴다고 보인다", () => {
    expect(rowsOf((p) => (p.TPL.tsWords = `${TS_WORDS_FALLBACK}, TSI`))).toEqual([{ label: '건초내주사로 알아볼 차트 말', before: `기본값: ${TS_WORDS_FALLBACK}`, after: `${TS_WORDS_FALLBACK}, TSI` }])
  })
})

// ── claim-memo-tune TASK-6: 레벨 글자 붙여 쓰기·후보·다시 켠 학습 줄(requirements.md '화면 글', 시안 ?s=learn·rules) ─────────────
describe('AC-9402.5 레벨 글자 붙여 쓰기 줄', () => {
  it("AC-9402.5: TPL.levelTight를 켜면 '레벨 글자 붙여 쓰기' 줄이 끔 → 켬이다(칸 없음 = 끔)", () => {
    expect(rowsOf((p) => (p.TPL.levelTight = true))).toEqual([{ label: '레벨 글자 붙여 쓰기', before: '끔', after: '켬' }])
    const on = changed((p) => (p.TPL.levelTight = true))
    expect(saveDiffRows(on, our()).map(({ label, before, after }) => ({ label, before, after }))).toEqual([{ label: '레벨 글자 붙여 쓰기', before: '켬', after: '끔' }])
    expect(saveDiffRows(on, changed((p) => (p.TPL.levelTight = false))).map(({ label, before, after }) => ({ label, before, after }))).toEqual([{ label: '레벨 글자 붙여 쓰기', before: '켬', after: '끔' }])
  })

  it('AC-9402.5: 칸 없음과 끔은 같은 끔이라 줄이 없다', () => {
    expect(rowsOf((p) => (p.TPL.levelTight = false))).toEqual([])
  })
})

describe("AC-9403.8 후보 줄 '후보: {이름}'", () => {
  const WHEN = (codes: string[], regions: string[]) => ({ codes, regions, chartWords: [], withCodes: [], doctors: [], line: true as const })
  const WAITS: LearnWait[] = [
    { id: 'w0000aaa1', name: 'KK090 · 어깨', kind: 'replace', from: 'IA inject of joint- {좌우} {부위}', to: 'IA inject of joint - {좌우} {부위} (US guide)', after: '', when: WHEN(['KK090'], ['shoulder']), made: '2026-11-26' },
    { id: 'w0000aaa2', name: 'LA358 · 목', kind: 'add', from: '', to: '시술 후 30분 관찰함', after: 'MBB {레벨} {좌우}', when: WHEN(['LA358'], ['cervical']), made: '2026-11-24' },
    { id: 'w0000aaa3', name: 'KK062 · 손', kind: 'remove', from: '{좌우} hand 건초내주사 시행', to: '', after: '', when: WHEN(['KK062'], ['hand']), made: '2026-11-18' },
  ]
  const rows = (before: LearnWait[] | undefined, after: LearnWait[] | undefined) =>
    saveDiffRows({ ...our(), ...(before ? { learnWait: before } : {}) }, { ...our(), ...(after ? { learnWait: after } : {}) }).map(({ label, before, after }) => ({ label, before, after }))

  it("AC-9403.8: 지운 후보는 '후보: {이름}' 줄로 할 일 · 조건 · 문장(켜짐 없음)과 (없음)을 견준다", () => {
    expect(rows(WAITS, [WAITS[1]])).toEqual([
      { label: '후보: KK090 · 어깨', before: '줄 바꿈 · 처방 KK090 · 부위 어깨 · IA inject of joint - {좌우} {부위} (US guide)', after: '(없음)' },
      { label: '후보: KK062 · 손', before: '줄 뺌 · 처방 KK062 · 부위 손 · (빼는 줄)', after: '(없음)' },
    ])
    expect(rows(WAITS, [])).toEqual([
      { label: '후보: KK090 · 어깨', before: '줄 바꿈 · 처방 KK090 · 부위 어깨 · IA inject of joint - {좌우} {부위} (US guide)', after: '(없음)' },
      { label: '후보: LA358 · 목', before: '줄 더함 · 처방 LA358 · 부위 목 · 시술 후 30분 관찰함', after: '(없음)' },
      { label: '후보: KK062 · 손', before: '줄 뺌 · 처방 KK062 · 부위 손 · (빼는 줄)', after: '(없음)' },
    ])
  })

  it('AC-9403.8: 더한 후보는 (없음)에서 견주고, 후보가 그대로거나 칸 없음 ↔ 빈 목록이면 줄이 없다', () => {
    expect(rows(undefined, [WAITS[1]])).toEqual([{ label: '후보: LA358 · 목', before: '(없음)', after: '줄 더함 · 처방 LA358 · 부위 목 · 시술 후 30분 관찰함' }])
    expect(rows(WAITS, WAITS)).toEqual([])
    expect(rows(undefined, [])).toEqual([])
  })
})

describe('AC-9406.4·AC-9406.5 다시 켠 학습 줄', () => {
  const TODAY = '2026-11-29'
  const BASE: LearnRule = {
    id: 'l0000aaa2',
    name: 'KK062 · 손목',
    kind: 'replace',
    from: '{좌우} {부위} 건초내주사 시행',
    to: '{좌우} {부위} 건초내주사 시행 (US guide)',
    after: '',
    when: { codes: ['KK062'], regions: ['wrist'], chartWords: [], withCodes: [], doctors: [], line: true },
    on: false,
    off: 'edited',
    left: 0,
    made: '2026-10-20',
    used: '2026-11-20',
  }
  const reOn: LearnRule = { ...BASE, on: true, used: TODAY }
  delete reOn.off
  const RESTING: LearnRule = { ...BASE, id: 'l0000aaa3', name: 'LA247 · 어깨', on: true, made: '2026-08-14' }
  delete RESTING.off
  delete RESTING.used
  const rows = (before: LearnRule[], after: LearnRule[], today?: string) => saveDiffRows({ ...our(), learned: before }, { ...our(), learned: after }, today).map(({ label, before, after }) => ({ label, before, after }))

  it("AC-9406.5: 꺼진 학습을 다시 켜면 '학습: {이름}' 줄이 꺼짐 → 켜짐이다(꺼진 까닭·마지막 쓴 날은 글에 없다)", () => {
    expect(rows([BASE], [reOn], TODAY)).toEqual([
      { label: '학습: KK062 · 손목', before: '줄 바꿈 · 처방 KK062 · 부위 손목 · {좌우} {부위} 건초내주사 시행 (US guide) · 꺼짐', after: '줄 바꿈 · 처방 KK062 · 부위 손목 · {좌우} {부위} 건초내주사 시행 (US guide) · 켜짐' },
    ])
  })

  it('AC-9406.5: 마지막 쓴 날·잇달아 고침만 바뀌면(청구 화면이 셈) 줄이 없다', () => {
    expect(rows([{ ...reOn, used: '2026-11-01' }], [{ ...reOn, miss: 1 }], TODAY)).toEqual([])
  })

  it('AC-9406.4: 오늘을 주면 90일 쉰 학습은 꺼짐으로 보여, 다시 켜 마지막 쓴 날이 오늘이 되면 꺼짐 → 켜짐 줄이 있다. 오늘이 없으면 쉼을 보지 않는다', () => {
    const awake = { ...RESTING, used: TODAY }
    expect(rows([RESTING], [awake], TODAY)).toEqual([
      { label: '학습: LA247 · 어깨', before: '줄 바꿈 · 처방 KK062 · 부위 손목 · {좌우} {부위} 건초내주사 시행 (US guide) · 꺼짐', after: '줄 바꿈 · 처방 KK062 · 부위 손목 · {좌우} {부위} 건초내주사 시행 (US guide) · 켜짐' },
    ])
    expect(rows([RESTING], [awake])).toEqual([])
  })
})

// ── claim-memo-tune TASK-13: 저절로 학습 줄(requirements.md '화면 글' 바뀐 것 보기 이름 `저절로 학습`, design.md 11-6절, 시안 ?s=learntab2) ─────────────
describe("AC-9415.2 '저절로 학습' 줄", () => {
  const rules = (before: Phrases['memoRules'], after: Phrases['memoRules']) =>
    saveDiffRows({ ...our(), ...(before ? { memoRules: before } : {}) }, { ...our(), ...(after ? { memoRules: after } : {}) }).map(({ path, label, before, after }) => ({ path, label, before, after }))

  it("AC-9415.2: 칸을 끄면 '저절로 학습' 줄이 켬 → 끔이고(칸 없음 = 켬), 다시 켜면 끔 → 켬이다", () => {
    expect(rules(undefined, { autoLearn: false })).toEqual([{ path: 'memoRules.autoLearn', label: '저절로 학습', before: '켬', after: '끔' }])
    expect(rules({ autoLearn: true }, { autoLearn: false })).toEqual([{ path: 'memoRules.autoLearn', label: '저절로 학습', before: '켬', after: '끔' }])
    expect(rules({ autoLearn: false }, { autoLearn: true })).toEqual([{ path: 'memoRules.autoLearn', label: '저절로 학습', before: '끔', after: '켬' }])
  })

  it('AC-9415.2: 칸 없음 ↔ true는 같은 켬이라 줄이 없다', () => {
    expect(rules(undefined, { autoLearn: true })).toEqual([])
    expect(rules({ autoLearn: true }, undefined)).toEqual([])
  })

  it('AC-9415.2: 다른 memoRules 칸과 함께 바뀌면 칸마다 한 줄이고, 학습 줄과도 따로다', () => {
    expect(rules({ order: { KK090: 1 } }, { order: { KK090: 1 }, autoLearn: false, iaSide: true })).toEqual([
      { path: 'memoRules.autoLearn', label: '저절로 학습', before: '켬', after: '끔' },
      { path: 'memoRules.iaSide', label: 'IA·건초내주사 줄에 좌우 넣기', before: '끔', after: '켬' },
    ])
    const RULE: LearnRule = {
      id: 'l0000abcd',
      name: 'LA358 · 허리',
      kind: 'replace',
      from: 'MBB {레벨} {좌우}',
      to: 'MBB {레벨} {좌우} (C-arm guide)',
      after: '',
      when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [], line: true },
      on: true,
      left: 0,
      made: '2026-11-12',
    }
    const labels = saveDiffRows({ ...our(), learned: [RULE] }, { ...our(), learned: [{ ...RULE, on: false }], memoRules: { autoLearn: false } }).map(({ label, before, after }) => [label, before, after])
    expect(labels).toContainEqual(['저절로 학습', '켬', '끔'])
    expect(labels).toContainEqual(['학습: LA358 · 허리', '줄 바꿈 · 처방 LA358 · 부위 허리 · MBB {레벨} {좌우} (C-arm guide) · 켜짐', '줄 바꿈 · 처방 LA358 · 부위 허리 · MBB {레벨} {좌우} (C-arm guide) · 꺼짐'])
    expect(labels).toHaveLength(2)
  })
})

// ── claim-memo-tune TASK-17: 부위로 알아볼 차트 말·건초내주사 부위마다 한 줄 줄(requirements.md '화면 글' 바뀐 것 보기, design.md 14-6, 시안 ?s=sitewords). 처방코드·차트 말은 지어낸 값이다 ─────────────
describe("AC-9420.14 '부위로 알아볼 차트 말'·'건초내주사 부위마다 한 줄' 줄", () => {
  const FNB = { codes: ['KK062'], word: 'FNB', site: 'knee' }
  const SNB = { codes: ['KK062'], word: 'SNB', site: 'knee', text: '무릎' }

  it("AC-9420.14: 줄을 더하고 tsEach를 켜면 '부위로 알아볼 차트 말' (없음) → 'KK062 · FNB → 무릎 / KK062 · SNB → 무릎 (무릎)'과 '건초내주사 부위마다 한 줄' 끔 → 켬 두 줄이다", () => {
    expect(
      rowsOf((p) => {
        p.TPL.siteWords = [FNB, SNB]
        p.TPL.tsEach = true
      }),
    ).toEqual([
      { label: '부위로 알아볼 차트 말', before: '(없음)', after: 'KK062 · FNB → 무릎 / KK062 · SNB → 무릎 (무릎)' },
      { label: '건초내주사 부위마다 한 줄', before: '끔', after: '켬' },
    ])
  })

  it('AC-9420.14: 처방코드가 여럿이면 쉼표·빈칸으로 잇고, 부위는 한글 이름이며, 줄을 모두 지우면 (없음)이다', () => {
    const rows = [{ codes: ['KK062', 'KK090'], word: 'FNB', site: 'knee' }, { codes: ['X9001'], word: '경추', site: 'cervical', text: 'C-spine' }]
    expect(rowsOf((p) => (p.TPL.siteWords = rows))).toEqual([{ label: '부위로 알아볼 차트 말', before: '(없음)', after: 'KK062, KK090 · FNB → 무릎 / X9001 · 경추 → 목(경추) (C-spine)' }])
    const had = changed((p) => (p.TPL.siteWords = rows))
    expect(saveDiffRows(had, our()).map(({ label, before, after }) => ({ label, before, after }))).toEqual([{ label: '부위로 알아볼 차트 말', before: 'KK062, KK090 · FNB → 무릎 / X9001 · 경추 → 목(경추) (C-spine)', after: '(없음)' }])
    expect(saveDiffRows(had, changed((p) => (p.TPL.siteWords = [rows[1]]))).map(({ path, label, before, after }) => ({ path, label, before, after }))).toEqual([
      { path: 'TPL.siteWords', label: '부위로 알아볼 차트 말', before: 'KK062, KK090 · FNB → 무릎 / X9001 · 경추 → 목(경추) (C-spine)', after: 'X9001 · 경추 → 목(경추) (C-spine)' },
    ])
  })

  it('AC-9420.14: 보이는 값이 같으면 줄을 내지 않는다(칸 없음 ↔ 빈 목록, 칸 없음 ↔ 끔)', () => {
    expect(rowsOf((p) => (p.TPL.siteWords = []))).toEqual([])
    expect(rowsOf((p) => (p.TPL.tsEach = false))).toEqual([])
    const had = changed((p) => (p.TPL.siteWords = [FNB]))
    expect(saveDiffRows(had, changed((p) => (p.TPL.siteWords = [{ ...FNB }])))).toEqual([])
  })

  it("AC-9420.14: tsEach를 끄면 '건초내주사 부위마다 한 줄'이 켬 → 끔이다(false·칸 없음 모두)", () => {
    const on = changed((p) => (p.TPL.tsEach = true))
    expect(saveDiffRows(on, our()).map(({ label, before, after }) => ({ label, before, after }))).toEqual([{ label: '건초내주사 부위마다 한 줄', before: '켬', after: '끔' }])
    expect(saveDiffRows(on, changed((p) => (p.TPL.tsEach = false))).map(({ label, before, after }) => ({ label, before, after }))).toEqual([{ label: '건초내주사 부위마다 한 줄', before: '켬', after: '끔' }])
  })
})
