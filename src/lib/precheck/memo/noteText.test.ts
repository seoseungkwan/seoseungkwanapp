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

describe('AC-18511.3 틀린 글을 지어내지 않는다(검토에서 나온 차트 모양)', () => {
  const T = '{한글방향} {한글부위}'

  it.each([
    [['neck pain', '도수치료 2회차, Rt SSNB'], '경추부'],
    [['ESWT Lt elbow, 도수치료'], '[좌우 확인] [부위 확인]'],
    [['ESWT Lt elbow, Rt shoulder, 도수치료'], '[좌우 확인] [부위 확인]'],
    [['도수치료 Lt knee ESWT'], '[좌우 확인] [부위 확인]'],
    [['목 통증', 'Rt SSNB', '도수치료 2회차'], '경추부'],
  ])('AC-18511.3: 다른 시술의 부위 · 좌우를 가져오지 않는다 %j', (lines, text) => {
    expect(made(T, lines)).toBe(text)
  })

  it.each([
    [['도수치료 Lt knee Rt shoulder'], '좌측 슬관절, 우측 견관절'],
    [['도수치료 Rt shoulder, neck'], '우측 견관절, 경추부'],
    [['Rt knee, 도수치료 2회차'], '우측 슬관절'],
    [['Rt/Lt knee 도수치료'], '양측 슬관절'],
    [['도수치료 Rt shoulder, 도수치료 knee'], '우측 견관절, [좌우 확인] 슬관절'],
    [['knee OA', 'Rt ANB'], '[좌우 확인] 슬관절'],
    [['Rt knee OA', 'Lt knee sprain'], '[좌우 확인] 슬관절'],
    [['Rt knee pain', 'knee OA'], '우측 슬관절'],
  ])('AC-18511.3: 좌우는 그 부위에 붙은 것만 쓰고, 어긋나면 확인 칸이다 %j', (lines, text) => {
    expect(made(T, lines)).toBe(text)
  })

  it.each([
    [['손목이 아파서 도수치료 2회차'], '수근관절'],
    [['발목은 호전', '도수치료'], '족관절'],
    [['등 통증으로 타 정형외과 치료받음', '도수치료 2회차'], '[부위 확인]'],
    [['뒷목이 뻐근', '도수치료'], '경추부'],
    [['neck 도수치료'], '경추부'],
    [['Rt femoral neck fx', '도수치료'], '[부위 확인]'],
  ])('AC-18511.3: 한글 낱말을 다른 부위로 읽지 않는다 %j', (lines, text) => {
    expect(made('{한글부위}', lines)).toBe(text)
  })

  it.each([
    [['neck pain', '다음주 Rt shoulder 도수치료 예정'], '경추부 [회차 확인]'],
    [['neck pain', '1주 뒤 도수치료 Rt shoulder 3회차'], '경추부 [회차 확인]'],
    [['neck pain', 'Rt shoulder 도수치료 취소'], '경추부 [회차 확인]'],
    [['도수치료 경추 2회차 시행, 1주 뒤 재내원'], '경추부 2회차'],
    [['도수치료 경추 2회차 시행함', '다음 주 도수치료 Rt shoulder 3회차 예정'], '경추부 2회차'],
  ])('AC-18511.3: 다음에 할 것 · 취소한 것 · 지난 것은 오늘 한 것이 아니다 %j', (lines, text) => {
    expect(made('{한글부위} {회차}', lines)).toBe(text)
  })

  it.each([
    ['도수치료 (5/10회차)', '[회차 확인]'],
    ['도수치료 1-2회차', '[회차 확인]'],
    ['도수치료 1.5회차', '[회차 확인]'],
    ['도수치료 후 ESWT 3회차', '[회차 확인]'],
    ['도수치료 경추 (ESWT 4회차)', '[회차 확인]'],
    ['도수치료 후 3차 병원 의뢰', '[회차 확인]'],
    ['도수치료 1회차 후 호전됨', '[회차 확인]'],
    ['지난주 도수치료 1회차', '[회차 확인]'],
    ['2회차 도수치료 경추', '2회차'],
    ['도수치료 경추, 2회차', '2회차'],
    ['도수치료(총 10회 중 3회차)', '3회차'],
  ])('AC-18511.3: 회차가 또렷하지 않으면 확인 칸이다 %s', (line, text) => {
    expect(made('{회차}', [line])).toBe(text)
  })

  it.each([
    [['neck pain', '지난주 Rt knee 도수치료 받음', '도수치료 2회차'], '경추부 2회차'],
    [['지난주 도수치료 Rt knee 1회차 받음'], '[부위 확인] [회차 확인]'],
    [['다음주 Rt knee 도수치료 시행'], '[부위 확인] [회차 확인]'],
    [['Rt knee 도수치료 거부했음'], '[부위 확인] [회차 확인]'],
    [['타병원에서 도수치료 10회차 시행함'], '[부위 확인] [회차 확인]'],
    [['3주 전부터 Rt knee pain', '도수치료 2회차'], '슬관절 2회차'],
    [['어제부터 허리 통증', '도수치료'], '요추부 [회차 확인]'],
    [['Rt knee 도수치료 2회차 (다음 예약 12/24)'], '슬관절 2회차'],
    [['Rt knee 도수치료 2회차 1주 후 재진'], '슬관절 2회차'],
  ])('AC-18511.3: 시행했다고 적었어도 지난 것 · 다음 것 · 남의 것이면 쓰지 않고, 아픈 지 얼마 됐다는 말은 지난 것이 아니다 %j', (lines, text) => {
    expect(made('{한글부위} {회차}', lines)).toBe(text)
  })

  const neck = [dx('M5422', '경추통, 경부')]
  it.each([
    [['Lt elbow 주사', '도수치료 2회차'], '경추부'],
    [['Lt elbow PDRN inj.', '도수치료 2회차'], '경추부'],
    [['작년 Lt ankle 수술', '도수치료 2회차'], '경추부'],
    [['Lt knee op 2020', '도수치료 2회차'], '경추부'],
    [['X-ray: Lt ankle n-s', '도수치료 2회차'], '경추부'],
    [['Lt knee pain', '도수치료 2회차'], '[부위 확인]'],
    [['Rt knee 도수치료 2회차'], '슬관절'],
  ])('AC-18511.3: 처방 줄이 아닌 곳의 부위가 주상병과 다르면 고르지 않는다 %j', (lines, text) => {
    expect(made('{한글부위}', lines, undefined, neck)).toBe(text)
  })

  it.each([
    [['도수치료 경추부, 요추부 2회차'], '경추부, 요추부'],
    [['경추부, 요추부 도수치료 2회차'], '경추부, 요추부'],
    [['도수치료 목, 허리'], '경추부, 요추부'],
    [['도수치료 목과 허리 2회차'], '경추부, 요추부'],
    [['목 도수치료'], '경추부'],
    [['도수치료 등, 어깨'], '[부위 확인]'],
    [['도수치료 T-spine, Rt shoulder'], '[부위 확인]'],
  ])('AC-18511.3: 나란히 적은 부위를 빠뜨리지 않는다. 우리 부위 이름이 없는 곳이 끼면 확인 칸이다 %j', (lines, text) => {
    expect(made('{한글부위}', lines)).toBe(text)
  })

  it.each([
    ['도수치료 경추 Rt 견관절 Lt', '경추부, [좌우 확인] 견관절'],
    ['도수치료 요추 Rt knee Lt', '요추부, [좌우 확인] 슬관절'],
    ['Rt shoulder 도수치료 (Lt는 정상)', '우측 견관절'],
    ['도수치료 Rt & Lt knee', '양측 슬관절'],
  ])('AC-18511.3: 좌우를 부위 앞에 적었는지 뒤에 적었는지 모르면 확인 칸이다 %s', (line, text) => {
    expect(made(T, [line])).toBe(text)
  })

  it.each([
    ['도수치료 총 10회차', '[회차 확인]'],
    ['도수치료 10회차 끊음', '[회차 확인]'],
    ['도수치료 1회차보다 호전', '[회차 확인]'],
    ['도수치료 1회차 효과 있음', '[회차 확인]'],
    ['도수치료 2, 3회차', '[회차 확인]'],
    ['도수치료 2·3회차', '[회차 확인]'],
    ['2차 사고 후 도수치료', '[회차 확인]'],
    ['도수치료 3회차째 시행', '3회차'],
    ['도수치료 3회차 Rt knee', '3회차'],
  ])('AC-18511.3: 회차 앞뒤 말이 오늘 회차가 아니면 확인 칸이다 %s', (line, text) => {
    expect(made('{회차}', [line])).toBe(text)
  })

  it.each([
    ['Lt shoulder pain, 도수치료 2회차', '좌측 견관절 2회차'],
    ['도수치료 5회차 Lt shoulder, ESWT 2회차 Rt knee', '좌측 견관절 5회차'],
    ['도수치료(5회차) Lt shoulder', '좌측 견관절 5회차'],
    ['Rt knee pain 호전, 도수치료 4회차 시행함.', '우측 슬관절 4회차'],
    ['오른쪽 무릎 도수치료 7회차 진행', '우측 슬관절 7회차'],
    ['도수치료 6회차 (Lt ankle)', '좌측 족관절 6회차'],
    ['도수치료 lumbar 2회차, 다음주 Rt knee MRI', '요추부 2회차'],
  ])('AC-18511.3: 흔한 차트 줄은 그대로 채운다 %s', (line, text) => {
    expect(made('{한글방향} {한글부위} {회차}', [line])).toBe(text)
  })

  it('AC-18511.3: 같은 시술의 다른 이름을 같은 것으로, 다른 시술은 다른 것으로 본다', () => {
    const eswt = { code: 'SZ084', name: '체외충격파' }
    const both = [rx('SZ084', '체외충격파치료[근골격계질환]'), rx('도수', '도수치료(30분)')]
    expect(made('{한글방향} {한글부위} {회차}', ['ESWT Rt shoulder 2회차'], both, [], undefined, eswt)).toBe('우측 견관절 2회차')
    expect(made('{한글방향} {한글부위} {회차}', ['도수치료 Rt shoulder', 'ESWT 3회차'], both, [], undefined, eswt)).toBe('[좌우 확인] [부위 확인] 3회차')
    expect(made('{한글부위} {회차}', ['ESWT Rt shoulder 2회차', '도수치료 경추 3회차'], both, [], undefined, { code: '도수', name: '' })).toBe('경추부 3회차')
  })

  it('AC-18511.3: 여러 레벨은 끝까지 쓴다. 자르거나 다른 시술의 레벨을 쓰지 않는다', () => {
    const mbb = (line: string) => made('{좌우} {부위} {레벨}', [line], [rx('LA358', '척수신경후지내측지차단술')], [], ourClinicPhrases(), { code: 'LA358', name: 'MBB' })
    expect(mbb('Rt L-MBB 3,4,5')).toBe('Rt lumbar 3,4,5')
    expect(mbb('Lt C-MBB 4,5,6')).toBe('Lt neck 4,5,6')
    expect(mbb('Rt SSNB, Lt C-MBB 4,5,6')).toBe('Lt neck 4,5,6')
    expect(made('{레벨}', ['도수치료 L4,5'])).toBe('4,5')
    expect(mbb('L4,5 MBB Rt')).toBe('Rt lumbar 4,5')
    expect(mbb('L-MBB (3,4,5) Rt')).toBe('Rt lumbar 3,4,5')
    expect(made('{레벨}', ['도수치료 L4-5, 2번째'])).toBe('4-5')
    expect(made('{레벨}', ['도수치료 L4-5, 5점'])).toBe('4-5')
    expect(made('{레벨}', ['도수치료 L4/5'])).toBe('4-5') // 메모와 같은 표기로 쓴다
    expect(made('{레벨}', ['도수치료 L4-5, L5-S1'])).toBe('4-5,L5-S1')
    expect(made('{레벨}', ['도수치료 L4-5, 3회차'])).toBe('4-5')
    expect(made('{레벨}', ['도수치료 요추 (MBB L4-5)'])).toBe('[레벨 확인]')
  })

  it('AC-18511.3: 처방 이름이 곧 부위인 시술(SSNB)은 다른 시술과 나란히 적어도 그 부위다. 좌우는 바로 앞에 붙은 것만이다', () => {
    const ssnb = (line: string) => made(T, [line], [rx('LA247', '견갑상신경차단술')], [], ourClinicPhrases(), { code: 'LA247', name: '' })
    expect(ssnb('Rt SSNB ANB')).toBe('우측 견관절')
    expect(ssnb('ESWT Lt SSNB')).toBe('좌측 견관절')
    expect(ssnb('SSNB Rt ESWT')).toBe('[좌우 확인] 견관절')
  })

  it('AC-18511.3: 좌우가 부위마다 다른데 문구에 부위 칸이 없거나 말이 섞이면 좌우를 말없이 버리지 않는다', () => {
    const lines = ['도수치료 Rt shoulder, 도수치료 Lt knee']
    expect(made('{한글방향} {부위} 통증', lines)).toBe('Rt shoulder, Lt knee 통증')
    expect(made('{좌우} {한글부위} 통증', lines)).toBe('우측 견관절, 좌측 슬관절 통증')
    expect(made('{한글방향} 통증', lines)).toBe('[좌우 확인] 통증')
    expect(made('{좌우} {한글부위}', ['도수치료 Lt knee, 도수치료 shoulder'])).toBe('좌측 슬관절, [좌우 확인] 견관절')
  })

  it('AC-18511.3: 부상병 · 배제상병 하나만 있으면 주상병으로 쓰지 않는다', () => {
    for (const m of [false, 'x'] as DxLine['m'][]) expect(made('{한글부위} {주상병}', ['호전 중'], undefined, [dx('M170', '무릎관절증', m)])).toBe('[부위 확인] [주상병 확인]')
  })

  it('AC-18511.3: 같은 코드가 두 줄이면 수량을 더하고 꼬리 숫자를 남기지 않는다', () => {
    expect(made('{투여량}', [''], [rx('도수', '도수치료', 0.7), rx('도수', '도수치료', 0.1)])).toBe('0.8')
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
