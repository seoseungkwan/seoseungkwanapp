import { describe, expect, it } from 'vitest'
import { NOTE_TOKENS, noteHoles } from '@/lib/precheck/extras'
import type { DxLine, RxLine, Visit } from '@/types/precheck'
import { createMemoEngine, neutralPhrases, ourClinicPhrases, unfinished, type Phrases } from './index'

// 특정내역 문구로 글 만들기(specs/dx-input AC-18511.3). 차트 · 처방 · 상병은 모두 지어낸 값이다

const rx = (code: string, name = code, qty: number | null = 1): RxLine => ({ code, name, qty, benefit: false, pay: '비급여' })
const dx = (c: string, n: string, m: DxLine['m'] = true): DxLine => ({ c, n, m, s: '', d: '', t: '' })
const visit = (lines: string[], rows: RxLine[] = [rx('도수', '도수치료')], dxs: DxLine[] = []): Visit => ({
  key: 't1', chart: '900001', date: '2026-11-20', month: '2026-11', name: '가상환자01', lines, hints: lines.map(() => null), rx: rows, dx: dxs, memosInBit: [],
})
const made = (tpl: string, lines: string[], rows?: RxLine[], dxs?: DxLine[], phrases: Phrases = neutralPhrases(), ask = { code: '도수', name: '도수치료' }) =>
  createMemoEngine(phrases, {}).noteText(visit(lines, rows, dxs), { ...ask, tpl })

describe('AC-18511.3 부위 · 좌우', () => {
  it('AC-18511.3: 그 처방 이름이 적힌 차트 줄의 부위와 좌우를 쓰고, 다른 시술 줄의 부위는 섞지 않는다', () => {
    const lines = ['Rt shoulder pain', 'Rt SSNB', '도수치료 Lt knee']
    expect(made('{한글방향} {한글부위} 통증', lines)).toBe('좌측 슬관절 통증')
    expect(made('{좌우} {부위} pain', lines)).toBe('Lt knee pain')
  })

  it('AC-18511.3: 처방 이름이 차트에 없으면 진단 · 시술 줄에서 찾고, 부위가 둘 이상이면 고르지 않는다', () => {
    expect(made('{한글부위} 통증', ['A) Rt knee OA'])).toBe('슬관절 통증')
    expect(made('{한글부위} 통증', ['A) Rt knee OA', 'A) Lt shoulder impingement'])).toBe('[부위 확인] 통증')
  })

  it('AC-18511.3: 처방 줄에 부위가 여럿이면 모두 쓰고, 좌우가 다르면 부위마다 붙인다', () => {
    expect(made('{한글부위} 도수', ['도수치료 neck pain, 도수치료 Rt shoulder'].map((line) => line.replace('neck pain', '경추')))).toBe('경추부, 견관절 도수')
    expect(made('{한글방향} {한글부위} 도수', ['도수치료 경추, 도수치료 Rt shoulder'])).toBe('경추부, 우측 견관절 도수')
  })

  it('AC-18511.3: 한 줄에 다른 부위 시술이 함께 있으면 그 시술의 좌우를 가져오지 않고, 그 부위만 적은 다른 줄의 좌우를 본다', () => {
    expect(made('{한글방향} {한글부위}', ['도수치료 knee, Rt SSNB'])).toBe('[좌우 확인] 슬관절')
    expect(made('{한글방향} {한글부위}', ['도수치료 경추, Rt SSNB'])).toBe('경추부')
    expect(made('{한글방향} {한글부위}', ['Lt knee pain', '도수치료 knee, Rt SSNB'])).toBe('좌측 슬관절')
  })

  it('AC-18511.3: 차트에 부위가 없으면 주상병 이름에서 찾고, 그래도 없으면 확인 칸을 남긴다', () => {
    expect(made('{한글부위} 통증', ['통증 호전 중'], undefined, [dx('M5456', '요통, 요추부'), dx('M170', '무릎관절증', false)])).toBe('요추부 통증')
    expect(made('{한글부위} 통증', ['통증 호전 중'])).toBe('[부위 확인] 통증')
  })

  it('AC-18511.3: 좌우가 없으면 확인 칸을 남기되 척추 · 늑골은 빈칸이다', () => {
    expect(made('{한글방향} {한글부위} 통증', ['도수치료 knee'])).toBe('[좌우 확인] 슬관절 통증')
    expect(made('{한글방향} {한글부위} 통증', ['도수치료 경추'])).toBe('경추부 통증')
    expect(made('{좌우} {부위}', ['도수치료 both knee'])).toBe('both knee')
  })
})

describe('AC-18511.3 레벨 · 회차 · 투여량 · 이름', () => {
  it('AC-18511.3: 회차는 그 처방 이름이 적힌 줄에서만 읽고 "회차"를 두 번 쓰지 않는다', () => {
    expect(made('{처방명} {회차}회차 시행함.', ['도수치료 2회차 경추'])).toBe('도수치료 2회차 시행함.')
    expect(made('{처방명} {회차} 시행함.', ['도수치료 3차 경추'])).toBe('도수치료 3회차 시행함.')
    expect(made('{처방명} {회차}회차 시행함.', ['ESWT 4회차', '도수치료 경추'])).toBe('도수치료 [회차 확인] 시행함.')
    expect(made('{회차}', ['도수치료 2회차', '도수치료 3회차'])).toBe('[회차 확인]')
  })

  it('AC-18511.3: 레벨은 그 처방 줄에 척추 글자로 적은 것만이다. 30분 · 2회차는 레벨이 아니다', () => {
    expect(made('{레벨}', ['도수치료 L4-5'])).toBe('4-5')
    expect(made('{레벨}', ['도수치료 30분 2회차'])).toBe('[레벨 확인]')
    expect(made('{레벨}', ['HNP L4-5', '도수치료 요추'])).toBe('[레벨 확인]')
  })

  it('AC-18511.3: 코드 표의 메모 이름이 {시술}, 정한 이름(없으면 비트 처방 이름)이 {처방명}이다', () => {
    const p = ourClinicPhrases()
    expect(made('{시술} / {처방명}', ['Rt SSNB'], [rx('LA247', '견갑상신경차단술')], [], p, { code: 'la247', name: '' })).toBe('SSNB / 견갑상신경차단술')
    expect(made('{시술} / {처방명}', ['경추'], [rx('도수', '도수치료(30분)')], [], p, { code: '도수', name: '도수' })).toBe('도수 / 도수')
  })

  it('AC-18511.3: 투여량은 그 코드의 수량이고, 골절 · 주상병은 차트와 상병에 있는 것이다. 없으면 확인 칸이다', () => {
    expect(made('{투여량}', [''], [rx('도수', '도수치료', 1.5)])).toBe('1.5')
    expect(made('{투여량}', [''], [rx('도수', '도수치료', null)])).toBe('[투여량 확인]')
    expect(made('{골절}', ['Rt 3-5th rib fx'])).toBe('우측 늑골 3개 골절')
    expect(made('{골절}', ['chest pain'])).toBe('[골절 확인]')
    expect(made('{주상병}', [''], undefined, [dx('S2240', '늑골의 다발골절'), dx('M170', '무릎관절증', false)])).toBe('늑골의 다발골절')
    expect(made('{주상병}', [''])).toBe('[주상병 확인]')
  })
})

describe('AC-18511.3 글 다듬기', () => {
  it('AC-18511.3: 문구의 줄바꿈은 남기고 빈 자리로 겹친 빈칸은 하나로 줄인다. 자동 채움이 없는 문구는 그대로다', () => {
    expect(made('통증 부위: {좌우} {부위}\n{처방명}  시행함 .', ['도수치료 경추'])).toBe('통증 부위: neck\n도수치료 시행함.')
    expect(made('통증 조절 위해 시행함.', [''])).toBe('통증 조절 위해 시행함.')
  })

  it('AC-18511.3: 모든 자동 채움이 채워지거나 확인 칸으로 남고, 남은 칸은 청구메모의 못 채운 칸으로도 잡힌다', () => {
    for (const token of NOTE_TOKENS) {
      const text = made(`{${token}}`, ['기록 없음'], [rx('도수', '', null)], [], neutralPhrases(), { code: '도수', name: '' })
      expect(text, token).not.toContain('{')
      if (noteHoles(text).length) expect(unfinished(text), token).toBe(true)
      else expect(['시술', '처방명', '한글방향', '좌우'], token).toContain(token)
    }
  })

  it('AC-18511.3: 분석해 둔 진료로 만들어도 같고, 메모 글을 바꾸지 않는다', () => {
    const engine = createMemoEngine(ourClinicPhrases(), {})
    const raw = visit(['Rt SSNB', '도수치료 경추 2회차'], [rx('도수', '도수치료'), { ...rx('LA247', 'SSNB'), benefit: true }])
    const ready = engine.prepareVisit(raw)
    const before = engine.fullText(ready)
    const ask = { code: '도수', name: '도수치료', tpl: '{한글부위} {회차}' }
    expect(engine.noteText(ready, ask)).toBe(engine.noteText(raw, ask))
    expect(engine.fullText(ready)).toBe(before)
  })
})
