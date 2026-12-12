import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ADDED, SPAN_BUTTONS, TEXT, emptyPeriod, emptyRegion, foldLabel, lateTitle, payDesc, pickRest, rankDesc, salesDesc, sideDesc, sortedText, untilChip, untilTitle } from './texts'

// 화면 글자(spec compare-all 요구사항 '화면 글자' 1표 · 2표)를 승인된 시안 · 요구사항 글과 글자 그대로 견준다
const read = (path: string) => readFileSync(fileURLToPath(new URL(`../../../../../${path}`, import.meta.url)), 'utf8')
const HTML = read('docs/mockups/compare-all/index.html')
const REQUIREMENTS = read('specs/compare-all/requirements.md')
const table = (from: string, to: string) => REQUIREMENTS.slice(REQUIREMENTS.indexOf(from), REQUIREMENTS.indexOf(to))
const TABLE1 = table('### 1. 시안 글자', '### 2. 시안에 없어')
const TABLE2 = table('### 2. 시안에 없어', '## 요구사항')

/** 글자 묶음의 모든 글('열쇠.열쇠' 이름과 함께) */
function leaves(value: unknown, path: string): [string, string][] {
  if (typeof value === 'string') return [[path, value]]
  return Object.entries(value as Record<string, unknown>).flatMap(([key, one]) => leaves(one, path === '' ? key : `${path}.${key}`))
}

describe('AC-12518.1 글자 표 = 시안 글자', () => {
  it('AC-12518.1: 1표의 고정 글은 모두 시안에 그대로 있고 요구사항 표에도 있다', () => {
    const texts = leaves(TEXT, '')
    expect(texts.length).toBeGreaterThanOrEqual(35)
    for (const [name, text] of texts) {
      expect(HTML.includes(text), `시안에 없는 글 ${name}: ${text}`).toBe(true)
      expect(TABLE1.includes(text), `요구사항 1표에 없는 글 ${name}: ${text}`).toBe(true)
    }
  })

  it('AC-12518.1: 1표에 적힌 고정 글이 빠짐없이 글자 표에 있다', () => {
    const texts = new Set(leaves(TEXT, '').map(([, text]) => text.trim()))
    const wanted = [
      '승인한 의원들의 숫자를 나란히 봐요. 의원마다 저장된 숫자로 세고, 환자 이름 같은 개인정보는 없어요.',
      '지역', '기간', '견줄 의원', '기간 고르기', '달 고르기', '앞 달', '다음 달', '모두 빼기', '모두 고르기',
      '의원 순위', '통계 나란히 보기', '직군별 월급', '매출·환자 수',
      '가장 높은 곳 · 가장 낮은 곳에 표시해요', '좋은 쪽', '아쉬운 쪽', '좋고 나쁨이 없는 숫자', '원래대로', '모두 접기',
      '왼쪽 화살표나 숫자를 누르면 카드가 펼쳐져요', '가운데값', '내 의원', '저장 안 됨', '의사랑', '도우미 옛 판', '높음', '낮음',
      '누르면 이 숫자로 의원을 줄 세워요', '펼쳐 보기', '접기', '의원마다 줄이 여럿이라 숫자 하나로 줄이지 않아요', '높고 낮음을 견주지 않는 카드',
      '이 화면이 이미 의원끼리 견주는 곳이라 따로 세지 않아요. 여기서는 가운데값 칸이 그 일을 해요.',
      '가운데값은 고른 의원 가운데 숫자가 있는 곳을 차례로 세웠을 때 한가운데 값이에요.', '–는 숫자가 없는 칸이에요.', '그림은 의원끼리 같은 눈금이에요.',
      '고른 의원 없음', '위에서 견줄 의원을 하나 이상 골라 주세요.',
    ]
    expect(wanted.filter((text) => !texts.has(text))).toEqual([])
  })

  it('AC-12518.1: 앞을 띄는 글은 시안처럼 빈칸으로 시작한다', () => {
    expect(TEXT.blankNote).toBe(' –는 숫자가 없는 칸이에요.')
    expect(TEXT.sameScale).toBe(' 그림은 의원끼리 같은 눈금이에요.')
    expect(ADDED.lateNote.startsWith(' 흐린 숫자는 ')).toBe(true)
  })

  it('AC-12518.1: 기간 단추 여섯은 시안의 차례와 글자다', () => {
    expect(SPAN_BUTTONS).toEqual([
      { kind: 'month', text: '한 달' },
      { kind: 'q7d', text: '최근 7일' },
      { kind: 'q30d', text: '최근 30일' },
      { kind: 'q90d', text: '최근 90일' },
      { kind: 'q12m', text: '최근 12달' },
      { kind: 'ytd', text: '올해 누적' },
    ])
    expect(HTML).toContain("['month', '한 달']")
    const quick = HTML.slice(HTML.indexOf('const QUICK = {'), HTML.indexOf('function period(key)'))
    expect([...quick.matchAll(/name: '([^']+)'/g)].map((m) => m[1])).toEqual(SPAN_BUTTONS.slice(1).map((one) => one.text))
  })

  it('AC-12518.1: 값이 드는 글도 시안 틀과 같다', () => {
    expect(HTML).toContain(`\`${emptyRegion('${r}')[1]}\``)
    expect(emptyRegion('대구')).toEqual(['의원 없음', '대구에 승인된 의원이 없어요. 지역을 바꾸거나 전체로 봐 주세요.'])
    expect(HTML).toContain(`\`${emptyPeriod('${p}')[1]}\``)
    expect(emptyPeriod('최근 30일')).toEqual(['자료 없음', '최근 30일에 저장된 숫자가 있는 의원이 없어요. 의원 PC에서 그 기간 통계를 불러와 저장하면 채워져요.'])
    expect(HTML).toContain(`'${sideDesc('X').slice('X · '.length)}'`)
    expect(sideDesc('2026년 11월')).toBe('2026년 11월 · 통계 탭과 같은 카드를 의원마다 나란히 · 이름을 누르면 그 숫자로 의원을 줄 세워요')
    expect([sortedText('신환 수', 'desc'), sortedText('신환 수', 'asc')]).toEqual(['‘신환 수’ 높은 차례', '‘신환 수’ 낮은 차례'])
    expect(HTML).toContain("‘${esc(s.title)}’ ${st.sort.dir === 'desc' ? '높은' : '낮은'} 차례")
    expect([foldLabel('신환 수', false), foldLabel('신환 수', true)]).toEqual(['신환 수 펼치기', '신환 수 접기'])
    expect(HTML).toContain("${esc(it.title)} ${open ? '접기' : '펼치기'}")
  })
})

describe('AC-12508.2 고르기 아래 줄', () => {
  it('AC-12508.2: 기간 이름 뒤에 날짜 · 지역 · 의원 수를 시안 꼴로 잇는다', () => {
    const all = { dates: '11월 12일 – 12월 11일', region: '전체', total: 6, picked: 6, old: false }
    expect(`최근 30일${pickRest(all)}`).toBe('최근 30일 · 11월 12일 – 12월 11일 · 의원 6곳')
    expect(`최근 30일${pickRest({ ...all, picked: 4 })}`).toBe('최근 30일 · 11월 12일 – 12월 11일 · 의원 6곳 가운데 4곳')
    expect(`최근 30일${pickRest({ ...all, region: '부산', total: 2, picked: 0 })}`).toBe('최근 30일 · 11월 12일 – 12월 11일 · 부산 의원 2곳 가운데 0곳')
  })

  it('AC-12508.3: 옛 달이면 옛 달 글이 붙고 그 글은 시안 글자다', () => {
    const line = pickRest({ dates: '11월 1일 – 11월 30일', region: '전체', total: 6, picked: 6, old: true })
    expect(line).toBe(' · 11월 1일 – 11월 30일 · 의원 6곳 · 12달이 넘은 달이라 날마다 저장한 숫자로 셀 수 있는 것만 보여요')
    expect(HTML).toContain("' · 12달이 넘은 달이라 날마다 저장한 숫자로 셀 수 있는 것만 보여요'")
    expect(HTML).toContain('의원 ${here.length}곳${n === here.length ?')
    expect(HTML).toContain('` 가운데 ${n}곳`')
  })
})

describe('AC-12516.2 옛 세 표 설명 글', () => {
  it('AC-12516.2: 한 달이면 지금 글 그대로다', () => {
    expect(rankDesc({ month: '2026-11', fixed: false })).toBe('2026년 11월 · 칸 이름을 누르면 그 숫자로 줄을 세워요. 한 번 더 누르면 거꾸로예요.')
    expect(payDesc({ month: '2026-11', fixed: false })).toBe('2026년 11월 급여 · 정규직·계약직 · 실수령 기준 · 평균과 가장 적은~많은')
    expect(salesDesc({ month: '2026-11', fixed: false })).toBe('2026년 11월 · 저장된 숫자 · 총진료비는 수납한 날 기준')
  })

  it('AC-12516.2: 달이 아닌 기간이면 달 안내가 붙고, 순위 표는 칸 이름 글 대신이다', () => {
    const fixed = { month: '2026-11', fixed: true }
    expect(rankDesc(fixed)).toBe('2026년 11월 · 달로만 세는 표라 2026년 11월 숫자예요')
    expect(payDesc(fixed)).toBe('2026년 11월 급여 · 정규직·계약직 · 실수령 기준 · 평균과 가장 적은~많은 · 달로만 세는 표라 2026년 11월 숫자예요')
    expect(salesDesc(fixed)).toBe('2026년 11월 · 저장된 숫자 · 총진료비는 수납한 날 기준 · 달로만 세는 표라 2026년 11월 숫자예요')
  })

  it('AC-12516.2: 글 조각이 시안에 그대로 있다', () => {
    for (const piece of [
      "' · 칸 이름을 누르면 그 숫자로 줄을 세워요. 한 번 더 누르면 거꾸로예요.'",
      '${when} 급여 · 정규직·계약직 · 실수령 기준 · 평균과 가장 적은~많은${note}',
      '${when} · 저장된 숫자 · 총진료비는 수납한 날 기준${note}',
      '`달로만 세는 표라 ${m} 숫자예요`',
    ]) expect(HTML).toContain(piece)
  })
})

describe('AC-12518.1 시안에 없어 더한 글자(2표)', () => {
  it('AC-12518.1: 2표의 고정 글은 모두 요구사항 표에 그대로 있다', () => {
    for (const [name, text] of leaves(ADDED, '')) expect(TABLE2.includes(text), `${name}: ${text}`).toBe(true)
  })

  it('AC-12518.1: 저장본 끝 날 글 — 머리 칸 title · 날짜 칩 · 흐린 칸 title', () => {
    expect(untilTitle('2026-12-08')).toBe('12월 8일까지 저장된 숫자')
    expect(untilChip('2026-12-08')).toBe('12/8까지')
    expect(untilChip('2026-10-31')).toBe('10/31까지')
    expect(lateTitle(null, '2026-12-08')).toBe('12월 8일까지 저장된 숫자')
    expect(lateTitle('도수치료 · 12월 1일 – 12월 5일', '2026-12-08')).toBe('도수치료 · 12월 1일 – 12월 5일 · 12월 8일까지 저장된 숫자')
  })
})
