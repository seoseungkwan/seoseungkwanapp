import { beforeAll, describe, expect, it } from 'vitest'
import dxNeeds from '@/lib/precheck/data/dxNeeds.json'
import { loadTables } from '@/workers/precheck/tables'
import type { Tables } from '@/types/precheck'
import type { SamDx } from '@/types/sam'
import { drugOf, findNeeds, needMiss } from './needs'

let tables: Tables
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error('표를 못 불렀다')
  tables = loaded.value
})
const dx = (...codes: string[]): SamDx[] => codes.map((code, i) => ({ code, pos: i ? '부' : '주' }))
const missOf = (ingredient: string, ...codes: string[]) => needMiss('123456789', ingredient, dx(...codes))?.need.id ?? null

describe('약 상병표', () => {
  it('AC-13006.1 허가된 쓰임의 상병이 하나도 없으면 걸리고, 부상병에 하나라도 있으면 괜찮다', () => {
    expect(missOf('rabeprazole sodium 10mg', 'M170')).toBe('drug:rabeprazole')
    expect(missOf('rabeprazole sodium 10mg', 'M170', 'K219')).toBeNull()
    expect(missOf('aceclofenac 0.1g', 'M170')).toBeNull()
    expect(missOf('aceclofenac 0.1g', 'K219')).toBe('drug:aceclofenac')
    expect(missOf('eperisone hydrochloride 50mg', 'M5456')).toBeNull()
  })

  it('AC-13006.1 시술에 딸린 약 · 표에 없는 약 · 상병이 없는 명세서는 보지 않는다', () => {
    expect(missOf('lidocaine hydrochloride 0.1g(20mg/mL)', 'J00')).toBeNull()
    expect(missOf('세상에 없는 성분 1mg', 'J00')).toBeNull()
    expect(missOf('rabeprazole sodium 10mg')).toBeNull()
    expect(needMiss('123456789', 'rabeprazole sodium 10mg', [{ code: 'M170', pos: '배제' }])).toBeNull()
  })

  it('AC-13006.1 맞는 상병이 배제된 상병으로만 있으면 걸리고 그 코드를 함께 알린다', () => {
    const only = [{ code: 'M170', pos: '주' }, { code: 'K219', pos: '배제' }] satisfies SamDx[]
    expect(needMiss('123456789', 'rabeprazole sodium 10mg', only)).toMatchObject({ need: { id: 'drug:rabeprazole' }, ruledOut: ['K219'] })
    expect(needMiss('123456789', 'rabeprazole sodium 10mg', dx('M170'))?.ruledOut).toEqual([])
    expect(needMiss('G7201', '', [{ code: 'M751', pos: '주' }, { code: 'M170', pos: '배제' }])?.ruledOut).toEqual(['M170'])
  })

  it('AC-13006.1 복합제는 낱낱 성분보다 먼저 맞는다', () => {
    const names = dxNeeds.drugs.map((drug) => drug.key)
    expect(new Set(names).size).toBe(names.length)
    const both = drugOf('acetaminophen 0.325g, tramadol hydrochloride 37.5mg')!
    expect(both.need.id).not.toBe('drug:acetaminophen')
    expect(both.need.name).toMatch(/트라마돌/)
  })

  it('AC-13006.1 표 모양: 정규식이 약제급여목록의 약에 걸리고 상병마다 이름이 있으며 출처 주소가 있다', () => {
    const ingredients = [...new Set(Object.values(tables.drugInfo.map).map((row) => String(row[2] ?? '').toLowerCase()))]
    const won = new Map<string, number>()
    for (const name of ingredients) {
      const id = drugOf(name)?.need.id
      if (id) won.set(id, (won.get(id) ?? 0) + 1)
    }
    for (const drug of dxNeeds.drugs) {
      expect(won.get(`drug:${drug.key}`) ?? 0, drug.key).toBeGreaterThan(0)
      for (const code of drug.dx) {
        expect(code, drug.key).toMatch(/^[A-Z]\d{0,4}$/)
        expect((dxNeeds.names as Record<string, string>)[code], `${drug.key} ${code}`).toBeTruthy()
      }
      if (drug.dx.length) expect(drug.source.url, drug.key).toMatch(/^https?:\/\//)
    }
  })
})

describe('갈래가 이름에 있는 처방', () => {
  it('AC-13006.3 물리치료 · 골절 정복술 · 상처 처치', () => {
    const id = (code: string, ...codes: string[]) => needMiss(code, '', dx(...codes))?.need.id ?? null
    expect(id('MM080', 'K219')).toBe('kind:pt')
    expect(id('MM080', 'K219', 'M5456')).toBeNull()
    expect(id('N0643080', 'S635')).toBe('kind:reduce-arm')
    expect(id('N0643080', 'S5250')).toBeNull()
    expect(id('M0111', 'M170')).toBe('kind:wound')
    expect(id('M0111', 'S610')).toBeNull()
    expect(id('SB021', 'M5456')).toBe('kind:suture')
    expect(id('SC032020', 'S610')).toBeNull()
    expect(id('S0021', 'D170')).toBeNull()
    expect(id('M0031', 'K219')).toBe('kind:foreign')
    expect(id('M0031', 'M7957')).toBeNull()
    expect(id('G1104', 'M170')).toBe('kind:xr-head')
    expect([id('G1104', 'S060'), id('G1104', 'R51'), id('G2002', 'S024'), id('G1601', 'K076')]).toEqual([null, null, null, null])
    expect(id('G1601', 'S934')).toBe('kind:xr-jaw')
  })
})

describe('처방별 상병 찾기', () => {
  it('AC-13006.6 처방 코드 · 약 코드로 찾으면 그 처방에 있어야 할 상병을 낸다', () => {
    const shank = findNeeds(tables, 't6154')
    expect(shank.map((need) => need.id)).toEqual(['site:splint-shank'])
    expect(shank[0].dx).toContainEqual({ code: 'S93', name: expect.stringContaining('발목') })
    expect(findNeeds(tables, '669502030').map((need) => need.id)).toContain('drug:rabeprazole')
    expect(findNeeds(tables, 'MM131').map((need) => need.id)).toEqual(['rule:TP-05'])
    expect(findNeeds(tables, 'MM131')[0]).toMatchObject({ from: '급여기준', dx: [{ code: 'M791', name: expect.any(String) }] })
  })

  it('AC-13006.6 이름 · 쓰임 · 상병 글로도 찾고, 빈 글이면 모두 낸다', () => {
    const ids = (query: string) => findNeeds(tables, query).map((need) => need.id)
    expect(ids('라베프라졸')).toContain('drug:rabeprazole')
    expect(ids('슬관절')).toContain('site:xr-knee')
    expect(ids('족저근막')).toContain('site:xr-foot')
    expect(ids('없는처방이름')).toEqual([])
    expect(ids('').length).toBeGreaterThan(100)
  })

  it('AC-13006.5 약은 많이 쓰는 상병을 먼저 보이고, 나머지 맞는 상병은 따로 둔다. 겹치지 않고 모두 그 약에 맞는다', () => {
    const drug = dxNeeds.drugs.find((item) => item.key === 'rabeprazole')!
    const need = drugOf('rabeprazole sodium 10mg')!.need
    expect(need.dx.map((item) => item.code)).toEqual(drug.show)
    expect(need.dx.length).toBeLessThanOrEqual(8)
    expect(need.also!.map((item) => item.code)).toContain('K28')
    for (const item of dxNeeds.drugs) {
      if (item.dx.length) expect(item.show.length, item.key).toBeGreaterThan(0)
      for (const code of item.show) expect(item.dx.some((prefix) => code.startsWith(prefix)), `${item.key} ${code}`).toBe(true)
      expect(item.tip.length, item.key).toBeLessThanOrEqual(70)
      // 상병을 넣으라고 권하는 말(없는 병을 적게 만든다)도 막는다
      expect(item.tip, item.key).not.toMatch(/니다|안전해요|상병.*넣/)
    }
  })

  it('AC-13006.5 모든 줄에 상병이나 쓰임 글, 근거가 있고 상병마다 이름이 있다', () => {
    for (const need of findNeeds(tables, '')) {
      expect(need.use || need.dx.length, need.id).toBeTruthy()
      expect(need.basis.length, need.id).toBeGreaterThan(0)
      for (const item of [...need.dx, ...(need.also ?? [])]) expect(item.name, `${need.id} ${item.code}`).toBeTruthy()
    }
  })
})
