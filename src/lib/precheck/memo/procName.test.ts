import { describe, expect, it } from 'vitest'
import type { Visit } from '@/types/precheck'
import { allowedTokens, createMemoEngine, diffPhrases, neutralPhrases, validatePhrases } from './index'
import type { Phrases } from './types'

// {시술}은 이름만 · 척추 레벨 범위(specs/memo-code-text REQ-16403 · REQ-16404). 가짜 진료만 쓴다
function visit(chart: string, rx: string, phrases: Phrases): Visit {
  const lines = chart.split('\n').map((line) => line.trim()).filter(Boolean)
  return {
    key: 'try',
    chart: '1',
    date: '2026-01-05',
    month: '2026-01',
    name: '가짜 진료',
    lines,
    hints: lines.map(() => null),
    rx: rx.split('\n').map((line) => {
      const [code, qty] = line.trim().split(/\s+/)
      return { code, name: Object.hasOwn(phrases.CODEMAP, code) ? phrases.CODEMAP[code].n : code, qty: Number(qty) || 1, benefit: true, pay: '급여' }
    }),
    dx: [],
    memosInBit: [],
  } as Visit
}
function memo(chart: string, rx: string, change: (p: Phrases) => void): string {
  const p = neutralPhrases()
  p.TPL.mark = ''
  p.CODEMAP.LA354 = { ...p.CODEMAP.LA354, n: 'SNRB' }
  change(p)
  const checked = validatePhrases(p)
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors))
  return createMemoEngine(checked.value, {}).fullText(visit(chart, rx, checked.value))
}
const central = (tpl: string) => (p: Phrases) => {
  p.TPL.mainCentral = tpl
}
const periph = (tpl: string) => (p: Phrases) => {
  p.TPL.mainPeripheral = tpl
  p.TPL.sideMode = 'chart'
}
const count = (all: string, part: string) => all.split(part).length - 1

describe('REQ-16403: {시술}은 이름만, 좌우 · 레벨은 제 칸으로', () => {
  it('AC-16403.1: 좌우 · 레벨 칸이 함께 있으면 {시술}에 시술 이름만 넣는다', () => {
    expect(memo('LBP\nMBB L 3,4,5 both', 'LA358 3', central('{C-arm} {시술} {좌우} {레벨} {시행함}'))).toBe('C-arm guide 하에 MBB both 3,4,5 시행함')
    expect(memo('LBP\nRt L4,5 MBB 시행', 'LA358 2', central('{시술} {영문방향} {레벨} 시행함'))).toBe('MBB Rt 4,5 시행함')
  })

  it('AC-16403.1: 빈칸 없이 붙인 틀도 레벨 · 좌우를 두 번 내지 않는다', () => {
    const out = memo('LBP\nMBB L 3,4,5 both', 'LA358 3', central('{C-arm}{시술}{좌우}{레벨}{시행함}'))
    expect(count(out, '3,4,5')).toBe(1)
    expect(count(out, 'both')).toBe(1)
    expect(count(out, 'MBB')).toBe(1)
  })

  it('AC-16403.2: {시술}만 있는 틀은 지금처럼 차트 줄 글 그대로다', () => {
    expect(memo('LBP\nMBB L 3,4,5 both', 'LA358 3', central('C-arm 가이드하에 {시술} 시행함'))).toBe('C-arm 가이드하에 MBB L 3,4,5 both 시행함')
  })

  it('AC-16403.2: 차트 줄에서 시술 이름을 못 찾으면 줄 글 그대로다', () => {
    const out = memo('LBP\nMBB L 3,4,5 both', 'LA358 3', (p) => {
      p.TPL.mainCentral = '{시술} {레벨} 시행함'
      p.TPL.rename = 'MBB > 내측지차단술'
    })
    expect(out).toContain('내측지차단술')
  })
})

describe('REQ-16403: 빼면 안 되는 것은 남긴다', () => {
  it('AC-16403.1: 줄마다 좌우가 다르면 그 줄 차트의 좌우를 좌우 칸에 그대로 옮긴다', () => {
    const out = memo('shoulder pain\nRt SSNB\nLt ANB', 'LA247 1\nLA346 1', (p) => {
      p.TPL.mainPeripheral = '{시술} {좌우} 시행'
      p.TPL.sideMode = 'chart'
    })
    expect(out).toBe('SSNB Rt 시행\nANB Lt 시행')
  })

  it('AC-16403.1: 좌우 쓰지 않음으로 정한 코드는 좌우를 칸으로 옮기지 않는다', () => {
    const out = memo('shoulder pain\nRt shoulder SSNB', 'LA247 1', (p) => {
      p.TPL.mainPeripheral = '{한글방향} {시술} 시행'
      p.TPL.sideByCode = { LA247: 'omit' }
    })
    expect(out).toBe('SSNB 시행')
  })

  it('AC-16403.1: 한 줄에 시술이 둘이면 좌우 · 레벨을 빼지 않는다', () => {
    expect(memo('LBP\nMBB L4,5 both, SNRB L5 Rt', 'LA358 2\nLA354 1', central('{C-arm} {시술} {좌우} {레벨} {시행함}'))).toContain('MBB L4,5 both, SNRB L5 Rt')
  })

})

describe('REQ-16404: 척추 레벨은 그 부위에 있는 숫자만', () => {
  const level = (chart: string) => memo(`LBP\n${chart}`, 'LA358 1', central('레벨 {레벨}'))
  it('AC-16404.1: 부위 글자 뒤 숫자가 그 부위 범위 밖이면 건너뛰고 다음 묶음을 본다', () => {
    expect(level('MBB L 9 L4,5 Rt')).toBe('레벨 4,5')
    expect(level('MBB S 7')).toBe('레벨 [레벨 확인]')
  })
  it('AC-16404.1: 범위 안 숫자는 레벨이다(C8 신경근 · T12 · S1)', () => {
    expect(level('MBB C 7,8 Rt')).toBe('레벨 7,8')
    expect(level('MBB T11,12 Rt')).toBe('레벨 11,12')
    expect(level('MBB L5, S1 Rt')).toBe('레벨 5,S1')
  })
})

describe('REQ-16406: {시술}에 넣을 것을 고름', () => {
  it('AC-16403.1: 좌우 칸 없이 {레벨}만 있으면 용량 · 날짜 숫자(5 days)는 레벨로 빼지 않는다', () => {
    expect(memo('LBP\nMBB pain 5 days', 'LA358 1', central('{시술} / {레벨}'))).toBe('MBB pain 5 days / 5')
  })

  it('AC-16406.1: 틀에 {레벨}이 없으면 차트 레벨을 이름 뒤에 붙인다', () => {
    expect(memo('LBP\nMBB L4,5 Rt', 'LA358 2', central('{영문방향} {시술} 시행'))).toBe('Rt MBB L4,5 시행')
    expect(memo('LBP\nMBB Rt pain 5 days', 'LA358 1', central('{영문방향} {시술} 시행'))).toBe('Rt MBB 시행')
    expect(memo('LBP\nMBB Rt 2회차', 'LA358 1', (p) => {
      p.TPL.mainCentral = '{시술} 시행'
      p.TPL.procToken = 'name'
    })).toBe('MBB Rt 시행')
  })

  it('AC-16406.1: 줄에 좌우 · 레벨이 둘 이상이면 이름만 쓰지 않아 빠지는 것이 없다', () => {
    const twoSides = memo('LBP\nMBB L4 Rt, L5 Lt', 'LA358 2', central('{좌우} {레벨} {시술} 시행'))
    expect(twoSides).toContain('Rt')
    expect(twoSides).toContain('L5 Lt')
    expect(memo('LBP\nMBB L4,5 Rt, S1 Rt', 'LA358 3', central('{시술} {영문방향} {레벨} 시행'))).toContain('S1')
    const named = memo('LBP\nMBB L4 Rt, L5 Lt', 'LA358 2', (p) => {
      p.TPL.mainCentral = '{시술} 시행'
      p.TPL.procToken = 'name'
    })
    expect(named).toBe('MBB L4 Rt, L5 Lt 시행')
  })

  const NECK = 'neck pain\nBoth c4,5,6 경추통 호소하여 both c4,5,6 mbb 시행'
  const NECK_TPL = '{좌우} {부위} {레벨} 경추통 호소하여 {C-arm} {시술} {시행함}'
  it('AC-16406.1: 자동이면 좌우 · 레벨 칸이 있을 때 {시술}은 메모 이름만이다(차트의 다른 글이 딸려 오지 않음)', () => {
    const out = memo(NECK, 'LA358 3', central(NECK_TPL))
    expect(out).toContain('경추통 호소하여 C-arm guide 하에 MBB 시행함')
    expect(out.split('경추통 호소하여')).toHaveLength(2)
    expect(memo('LBP\nMBB 1.5cc L4,5 Rt', 'LA358 2', central('{시술} {영문방향} {레벨} 시행'))).toBe('MBB Rt 4,5 시행')
  })

  it('AC-16406.2: 메모 이름만으로 정하면 {시술}만 있는 틀도 차트의 다른 글을 넣지 않는다', () => {
    expect(memo('LBP\nMBB 경추통 호소하여 시행', 'LA358 3', (p) => {
      p.TPL.mainCentral = 'C-arm 가이드하에 {시술} 시행함'
      p.TPL.procToken = 'name'
    })).toBe('C-arm 가이드하에 MBB 시행함')
  })

  it('AC-16406.2: 메모 이름만이어도 틀에 칸이 없는 레벨 · 좌우는 이름 뒤에 붙이고 다른 차트 글은 넣지 않는다', () => {
    const named = (tpl: string) => (p: Phrases) => {
      p.TPL.mainCentral = tpl
      p.TPL.procToken = 'name'
    }
    expect(memo('LBP\nMBB L4,5 both 경추통 호소하여 시행', 'LA358 2', named('{시술} 시행'))).toBe('MBB L4,5 both 시행')
    expect(memo('LBP\nMBB L4,5 both 경추통 호소하여 시행', 'LA358 2', named('{시술} / {레벨}'))).toBe('MBB both / 4,5')
  })

  it('AC-16406.3: 차트 줄 그대로로 정하면 아무것도 빼지 않는다', () => {
    expect(memo('LBP\nMBB L 3,4,5 both', 'LA358 3', (p) => {
      p.TPL.mainCentral = '{시술} / {레벨}'
      p.TPL.procToken = 'line'
    })).toBe('MBB L 3,4,5 both / 3,4,5')
  })

  it('AC-16406.4: 고를 수 없는 값은 막고 바뀜 목록 이름은 {시술}에 넣을 것', () => {
    const bad = neutralPhrases() as unknown as { TPL: Record<string, unknown> }
    bad.TPL.procToken = 'all'
    const checked = validatePhrases(bad)
    expect(checked.ok).toBe(false)
    if (!checked.ok) expect(checked.errors.find((e) => e.path === 'TPL.procToken')?.message).toBe('{시술}에 넣을 것을 고르세요.')
    const good = neutralPhrases()
    const next = structuredClone(good)
    next.TPL.procToken = 'name'
    expect(diffPhrases(good, next).map((d) => d.label)).toContain('{시술}에 넣을 것')
  })
})

describe('REQ-16407: 숨긴 자동 채움 단추', () => {
  it('AC-16407.1: 문자열 목록은 받아 두고 메모 글은 바뀌지 않으며, 모양이 틀리면 막는다', () => {
    const before = memo('LBP\nMBB L 3,4,5 both', 'LA358 3', central('{시술} 시행'))
    expect(memo('LBP\nMBB L 3,4,5 both', 'LA358 3', (p) => {
      p.TPL.mainCentral = '{시술} 시행'
      p.TPL.hiddenTokens = ['KLG', '검사']
    })).toBe(before)
    const bad = neutralPhrases() as unknown as { TPL: Record<string, unknown> }
    for (const wrong of [[1], Array.from({ length: 51 }, (_, i) => `t${i}`), ['가'.repeat(21)]]) {
      bad.TPL.hiddenTokens = wrong
      const checked = validatePhrases(bad)
      expect(checked.ok).toBe(false)
      if (!checked.ok) expect(checked.errors.find((e) => e.path === 'TPL.hiddenTokens')?.message).toBe('숨긴 단추 목록을 확인해 주세요.')
    }
    const good = neutralPhrases()
    const next = structuredClone(good)
    next.TPL.hiddenTokens = Array.from({ length: 50 }, (_, i) => `t${i}`)
    expect(validatePhrases(next).ok).toBe(true)
    expect(diffPhrases(good, next).map((d) => d.label)).toContain('숨긴 자동 채움 단추')
  })
})

describe('REQ-16408: 시술 회차 칸', () => {
  it('AC-16408.1: 시술 문구마다 {회차} 단추가 있다', () => {
    const p = neutralPhrases()
    for (const path of ['TPL.main', 'TPL.mainCentral', 'TPL.mainPeripheral', 'TPL.byRegion.lumbar', 'TPL.byProc.SSNB', 'CODEMAP.LA358.memo']) expect(allowedTokens(path, p)).toContain('회차')
  })

  it('AC-16408.2: 차트의 n회차는 {회차}로 가고 {시술}에서는 빠진다', () => {
    expect(memo('shoulder pain\nSSNB Rt 2회차', 'LA247 1', periph('{시술} {영문방향} {회차} 시행'))).toBe('SSNB Rt 2회차 시행')
    expect(memo('shoulder pain\nSSNB Rt 2회차', 'LA247 1', periph('{회차} {시술} 시행'))).toBe('2회차 SSNB Rt 시행')
    expect(memo('shoulder pain\nSSNB 2회차', 'LA247 1', (p) => {
      p.TPL.mainPeripheral = '{시술} / {회차}'
      p.TPL.procToken = 'line'
    })).toBe('SSNB 2회차 /')
  })

  it('AC-16408.3: n회차가 없으면 빈칸이고 {회차}회차로 써도 겹치지 않는다', () => {
    expect(memo('shoulder pain\nSSNB Rt', 'LA247 1', periph('{시술} {회차}회차 시행'))).toBe('SSNB Rt 시행')
    expect(memo('shoulder pain\nSSNB Rt 3회차', 'LA247 1', periph('{시술} {회차}회차 시행'))).toBe('SSNB Rt 3회차 시행')
  })

  it('AC-16408.3: 한 줄에 회차가 둘이면 빼지 않고, 묶을 때 시술마다 그리고, 회차 숫자는 레벨이 아니다', () => {
    expect(memo('shoulder pain\nRt SSNB 2회차, Lt ANB 3회차', 'LA247 1\nLA346 1', periph('{시술} {회차} 시행'))).toBe('Rt SSNB 2회차, Lt ANB 3회차 시행')
    expect(memo('shoulder pain\nRt SSNB 2회차\nLt ANB 3회차', 'LA247 1\nLA346 1', (p) => {
      p.TPL.mainPeripheral = '{시술} {회차} 시행'
      p.TPL.sideMode = 'chart'
      p.TPL.joinSameFrame = true
    })).toBe('Rt SSNB 2회차, Lt ANB 3회차 시행')
    expect(memo('LBP\nMBB L4,5 Rt 2회차', 'LA358 2', central('{시술} {영문방향} {레벨} {회차} 시행'))).toBe('MBB Rt 4,5 2회차 시행')
    expect(memo('LBP\nMBB 2회차 L4,5 Rt', 'LA358 2', central('{시술} {영문방향} {레벨} {회차} 시행'))).toBe('MBB Rt 4,5 2회차 시행')
  })
})

describe('REQ-16409: 수량 1이면 차트 좌우, 1.5 이상이면 both', () => {
  const tpl = (p: Phrases) => {
    p.TPL.mainPeripheral = '{시술} {영문방향} 시행'
  }
  it('AC-16409.1: 코드별로 고르면 1은 차트 좌우, 1.5 이상은 both', () => {
    const byCode = (p: Phrases) => {
      tpl(p)
      p.TPL.sideByCode = { LA247: 'quantityChart' }
    }
    expect(memo('shoulder pain\nSSNB Rt', 'LA247 1', byCode)).toBe('SSNB Rt 시행')
    expect(memo('shoulder pain\nLt SSNB', 'LA247 1', byCode)).toBe('SSNB Lt 시행')
    expect(memo('shoulder pain\nSSNB Rt', 'LA247 1.5', byCode)).toBe('SSNB both 시행')
    expect(memo('shoulder pain\nSSNB', 'LA247 2', byCode)).toBe('SSNB both 시행')
  })

  it('AC-16409.1: 좌우 기본 표기로 고르면 코드마다 고르지 않아도 같다', () => {
    const byMode = (p: Phrases) => {
      tpl(p)
      p.TPL.sideMode = 'quantityChart'
    }
    expect(memo('shoulder pain\nSSNB Rt', 'LA247 1', byMode)).toBe('SSNB Rt 시행')
    expect(memo('shoulder pain\nSSNB Rt', 'LA247 1.5', byMode)).toBe('SSNB both 시행')
  })

  it('AC-16409.2: 검사가 받고 바뀜 목록에 같은 글로 보인다', () => {
    const good = neutralPhrases()
    const next = structuredClone(good)
    next.TPL.sideMode = 'quantityChart'
    next.TPL.sideByCode = { LA247: 'quantityChart' }
    expect(validatePhrases(next).ok).toBe(true)
    const rows = diffPhrases(good, next)
    expect(rows.find((row) => row.path === 'TPL.sideMode')?.after).toBe('1이면 차트 Lt/Rt, 1.5 이상이면 both')
    expect(rows.find((row) => row.path === 'TPL.sideByCode.LA247')?.after).toBe('1이면 차트 좌우 · 1.5 이상 both')
  })
})

describe('REQ-16410: 시술 코드마다 수량 뜻 고르기', () => {
  const tpl = '{시술} {영문방향} {레벨} 시행'
  it('AC-16410.1: 값이 없으면 기준 코드 LA358은 레벨 수라 좌우 규칙을 안 따른다', () => {
    expect(memo('LBP\nMBB L4,5', 'LA358 2', (p) => {
      p.TPL.mainCentral = tpl
      p.TPL.sideByCode = { LA358: 'quantityChart' }
    })).toBe('MBB 4,5 시행')
  })

  it('AC-16410.1: LA358을 양쪽으로 고르면 좌우 규칙을 따른다', () => {
    expect(memo('LBP\nMBB L4,5', 'LA358 2', (p) => {
      p.TPL.mainCentral = tpl
      p.TPL.sideByCode = { LA358: 'quantityChart' }
      p.TPL.procedureTypes = { LA358: 'side' }
    })).toBe('MBB both 4,5 시행')
  })

  it('AC-16410.1: 양쪽 코드를 레벨 수로 고르면 수량으로 both를 붙이지 않고 차트 좌우 그대로다', () => {
    const out = (types?: Record<string, string>) =>
      memo('shoulder pain\nSSNB Rt', 'LA247 2', (p) => {
        p.TPL.mainPeripheral = '{시술} {영문방향} 시행'
        p.TPL.sideByCode = { LA247: 'quantity' }
        if (types) p.TPL.procedureTypes = types
      })
    expect(out()).toBe('SSNB both 시행')
    expect(out({ LA247: 'level' })).toBe('SSNB Rt 시행')
  })

  it('AC-16410.2: 바뀜 목록 이름 · 값', () => {
    const good = neutralPhrases()
    const next = structuredClone(good)
    next.TPL.procedureTypes = { LA358: 'side' }
    const row = diffPhrases(good, next).find((r) => r.path === 'TPL.procedureTypes.LA358')
    expect(row?.label).toBe('LA358 · 수량 뜻')
    expect(row?.after).toBe('양쪽')
  })
})

describe('REQ-16408 · REQ-16406: 수량 both와 회차', () => {
  const us = (tpl: string, token: 'auto' | 'name' | 'line') => (p: Phrases) => {
    p.TPL.mainPeripheral = tpl
    p.TPL.procToken = token
  }
  it('AC-16408.3: 수량 1.5 이상이라 both를 붙여도 2회차의 2는 레벨이 아니다', () => {
    expect(memo('shoulder pain\nSSNB Rt 2회차', 'LA247 2', us('US guide하 {시술} {회차} 시행함', 'name'))).toBe('US guide하 SSNB both 2회차 시행함')
    expect(memo('shoulder pain\nSSNB Rt 2회차', 'LA247 2', us('US guide하 {시술} 시행함', 'auto'))).toBe('US guide하 SSNB both 2회차 시행함')
  })

  it('AC-16406.2: 메모 이름만에서 수량 규칙이 both면 차트 Rt가 있어도 both 한 가지로 본다', () => {
    expect(memo('Rt shoulder pain\nRt shoulder SSNB 2회차 시행', 'LA247 2', us('US guide하 {시술} {회차} 시행함', 'name'))).toBe('US guide하 SSNB both 2회차 시행함')
  })

  it('AC-16406.2: 회차가 둘인 줄은 수량 both여도 이름만 쓰지 않아 회차가 빠지지 않는다', () => {
    const out = memo('shoulder pain\nSSNB Rt 2회차, Lt 3회차', 'LA247 2', us('{시술} {회차} 시행', 'name'))
    expect(out).toContain('2회차')
    expect(out).toContain('3회차')
  })

  it('AC-16406.2: 회차가 둘인 줄은 수량 1이어도 이름만 쓰지 않아 회차가 빠지지 않는다', () => {
    const out = memo('shoulder pain\nSSNB Rt 2회차, 3회차', 'LA247 1', (p) => {
      us('{시술} {회차} 시행', 'name')(p)
      p.TPL.sideMode = 'chart'
    })
    expect(out).toContain('2회차')
    expect(out).toContain('3회차')
  })

  it('AC-16408.2: 차트 줄 그대로면 {회차}를 비워 2회차를 두 번 쓰지 않는다', () => {
    expect(memo('shoulder pain\nSSNB Rt 2회차', 'LA247 1', (p) => { us('US guide하 {시술} {회차} 시행함', 'line')(p); p.TPL.sideMode = 'chart' })).toBe('US guide하 SSNB Rt 2회차 시행함')
  })
})
