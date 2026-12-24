import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FIXED_FALLBACK, SITE_FALLBACK, neutralPhrases, styleChange, type Phrases, type PhraseTemplates } from '@/lib/precheck/memo'
import { applyStyleChange } from './claimSettings'

// 모양 고침을 잇달아 [모든 메모에] 해도 앞 것이 남는다(specs/style-keep REQ-20301).
// 고침은 진짜 셈(styleChange)이 만든 것을 쓴다: 손으로 만든 고침으로는 목록을 통째로 덮던 고장이 보이지 않았다. 시험 글은 모두 지어낸 값이다
vi.mock('./memoAuto', () => ({ noteHandSave: vi.fn(() => Promise.resolve()) }))

/** 병원 문구 한 줄을 정말로 쥐고 있는 가짜 서버(쓰면 다음 읽기에 보인다) */
let row: Phrases
let writes = 0
const sb = {
  from: () => ({
    select: () => ({ maybeSingle: async () => ({ data: { hospital_id: 'h1', phrases: structuredClone(row) }, error: null }) }),
    update: (body: { phrases: Phrases }) => ({
      eq: async () => {
        row = structuredClone(body.phrases)
        writes++
        return { error: null }
      },
    }),
  }),
} as unknown as SupabaseClient

const withTpl = (tpl: Partial<PhraseTemplates>): Phrases => {
  const base = neutralPhrases()
  return { ...base, TPL: { ...base.TPL, ...tpl } }
}
const FIXED = [
  { token: 'C-arm', text: 'C-arm guide 하에', on: true },
  { token: 'Sono', text: 'Sono guide 하에', on: true },
  { token: '끝말', text: '가상 문구임', on: false },
]
/** 메모를 볼 때의 설정(seen)에서 줄 하나를 고친 모양 고침 */
const changeOf = (old: string, next: string, seen: Phrases) => {
  const change = styleChange(old, next, seen)
  if (!change) throw new Error('모양 고침이 아니다')
  return change
}
const site = (from: string, to: string, seen: Phrases) => changeOf(`◈가상주사 Rt ${from}`, `◈가상주사 Rt ${to}`, seen)
const fixed = (from: string, to: string, seen: Phrases) => changeOf(`◈가상주사 시행 (${from})`, `◈가상주사 시행 (${to})`, seen)

beforeEach(() => {
  row = withTpl({ siteNames: { ...SITE_FALLBACK }, fixedPhrases: structuredClone(FIXED) })
  writes = 0
})

describe('REQ-20301 [모든 메모에]는 고친 한 줄만 바꾼다', () => {
  it('AC-20301.1: 같은 메모에서 고친 부위 표기 둘을 잇달아 저장하면 둘 다 남고 다른 부위는 그대로다', async () => {
    const seen = structuredClone(row)
    const [knee, shoulder] = [site('knee', 'knee joint', seen), site('shoulder', 'shoulder joint', seen)]
    expect(await Promise.all([applyStyleChange(sb, knee), applyStyleChange(sb, shoulder)])).toEqual(['ok', 'ok'])
    expect(row).toEqual({ ...seen, TPL: { ...seen.TPL, siteNames: { ...SITE_FALLBACK, knee: 'knee joint', shoulder: 'shoulder joint' } } })
  })

  it('AC-20301.2: 같은 메모에서 고친 고정 문구 둘을 잇달아 저장하면 둘 다 남고 다른 줄은 그대로다', async () => {
    const seen = structuredClone(row)
    const [arm, sono] = [fixed('C-arm guide 하에', 'C-arm 유도하에', seen), fixed('Sono guide 하에', 'Sono 유도하에', seen)]
    expect(await applyStyleChange(sb, arm)).toBe('ok')
    expect(await applyStyleChange(sb, sono)).toBe('ok')
    expect(row).toEqual({ ...seen, TPL: { ...seen.TPL, fixedPhrases: [{ ...FIXED[0], text: 'C-arm 유도하에' }, { ...FIXED[1], text: 'Sono 유도하에' }, FIXED[2]] } })
  })

  it('AC-20301.3: 메모를 본 뒤 다른 곳에서 바꾼 다른 부위 표기 · 더한 고정 문구 · 켜기 끄기는 그대로 남는다', async () => {
    const seen = structuredClone(row)
    const [knee, arm] = [site('knee', 'knee joint', seen), fixed('C-arm guide 하에', 'C-arm 유도하에', seen)]
    const added = { token: '새말', text: '다른 PC가 더한 문구', on: true }
    row.TPL.siteNames = { ...SITE_FALLBACK, ankle: '발목관절' }
    row.TPL.fixedPhrases = [added, FIXED[2], { ...FIXED[0], on: false }, FIXED[1]]
    expect(await applyStyleChange(sb, knee)).toBe('ok')
    expect(await applyStyleChange(sb, arm)).toBe('ok')
    expect(row.TPL.siteNames).toEqual({ ...SITE_FALLBACK, ankle: '발목관절', knee: 'knee joint' })
    expect(row.TPL.fixedPhrases).toEqual([added, FIXED[2], { ...FIXED[0], text: 'C-arm 유도하에', on: false }, FIXED[1]])
  })

  it('AC-20301.4: 고친 고정 문구 줄이 그사이 지워졌거나 고친 줄을 모르면 쓰지 않고 failed다', async () => {
    const seen = structuredClone(row)
    const [arm, knee] = [fixed('C-arm guide 하에', 'C-arm 유도하에', seen), site('knee', 'knee joint', seen)]
    row.TPL.fixedPhrases = FIXED.slice(1)
    const now = structuredClone(row)
    expect(await applyStyleChange(sb, arm)).toBe('failed')
    expect(await applyStyleChange(sb, { ...arm, at: undefined })).toBe('failed')
    expect(await applyStyleChange(sb, { ...knee, at: undefined })).toBe('failed')
    expect(writes).toBe(0)
    expect(row).toEqual(now)
  })

  it('AC-20301.5: 서버에 목록이 없으면 기본 목록에서 고친 줄만 바꿔 쓰고, 이미 그 글이면 쓰지 않고 ok다', async () => {
    row = withTpl({ siteNames: undefined, fixedPhrases: undefined })
    const seen = structuredClone(row)
    const [knee, arm] = [site('knee', 'knee joint', seen), fixed('C-arm guide 하에', 'C-arm 유도하에', seen)]
    expect(await applyStyleChange(sb, knee)).toBe('ok')
    expect(await applyStyleChange(sb, arm)).toBe('ok')
    expect(row.TPL.siteNames).toEqual({ ...SITE_FALLBACK, knee: 'knee joint' })
    expect(row.TPL.fixedPhrases).toEqual(FIXED_FALLBACK.map((one) => (one.token === 'C-arm' ? { ...one, text: 'C-arm 유도하에' } : one)))
    expect(writes).toBe(2)
    expect(await applyStyleChange(sb, knee)).toBe('ok')
    expect(await applyStyleChange(sb, arm)).toBe('ok')
    expect(writes).toBe(2)
  })

  it('AC-20301.6: 좌우 표기 · 레벨 고침은 지금처럼 그 값 하나를 바꾸고, 먼저 저장한 부위 표기는 그대로다', async () => {
    const seen = structuredClone(row)
    expect(await applyStyleChange(sb, site('knee', 'knee joint', seen))).toBe('ok')
    expect(await applyStyleChange(sb, changeOf('◈가상주사 Lt L3,4', '◈가상주사 좌측 L3,4', seen))).toBe('ok')
    expect(await applyStyleChange(sb, changeOf('◈가상주사 L4,5,S1', '◈가상주사 L4-5-S1', seen))).toBe('ok')
    expect(row.TPL).toEqual({ ...seen.TPL, siteNames: { ...SITE_FALLBACK, knee: 'knee joint' }, sideStyle: 'ko', levelSep: 'dash' })
  })
})
