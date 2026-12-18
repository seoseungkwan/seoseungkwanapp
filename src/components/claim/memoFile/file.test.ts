import { describe, expect, it } from 'vitest'
import { neutralPhrases } from '@/lib/precheck/memo'
import type { Phrases } from '@/lib/precheck/memo/types'
import { keepLearning, MEMO_FILE_KIND, memoFileName, memoFileText, readMemoFile } from './file'

const AT = new Date('2026-12-18T08:30:00Z') // 한국 17:30

function phrases(): Phrases {
  return neutralPhrases()
}

describe('readMemoFile', () => {
  it('AC-16201.1: 감싼 파일은 병원 문구 · 병원 이름 · 만든 때가, 병원 문구만 든 JSON은 병원 문구만 나온다', () => {
    const wrapped = readMemoFile(JSON.stringify({ kind: MEMO_FILE_KIND, version: 1, hospital: '가나정형외과', savedAt: '2026-12-18T08:30:00.000Z', phrases: phrases() }))
    expect(wrapped).toMatchObject({ ok: true, hospital: '가나정형외과', savedAt: '2026-12-18T08:30:00.000Z' })
    if (wrapped.ok) expect(wrapped.phrases.CODEMAP).toBeDefined()
    const bare = readMemoFile(JSON.stringify(phrases()))
    expect(bare).toMatchObject({ ok: true, hospital: null, savedAt: null })
  })

  it('AC-16201.2: JSON이 아니거나 병원 문구가 없거나 1MB가 넘으면 까닭 한 줄', () => {
    expect(readMemoFile('{깨짐')).toEqual({ ok: false, why: '파일을 읽지 못했어요. JSON 파일인지 확인해 주세요.', errors: [] })
    expect(readMemoFile(JSON.stringify({ hello: 1 }))).toEqual({ ok: false, why: '청구메모 설정 파일이 아니에요.', errors: [] })
    expect(readMemoFile(JSON.stringify({ kind: MEMO_FILE_KIND, version: 1, phrases: 3 }))).toEqual({ ok: false, why: '청구메모 설정 파일이 아니에요.', errors: [] })
    expect(readMemoFile(' '.repeat(1_000_001))).toEqual({ ok: false, why: '파일이 너무 커요. 1MB 아래 파일만 올릴 수 있어요.', errors: [] })
  })

  it('AC-16201.3: 검사에 걸리면 오류 칸 · 까닭이 모두 나온다', () => {
    const bad = phrases() as unknown as { TPL: Record<string, unknown> }
    bad.TPL.sideStyle = '아무거나'
    const read = readMemoFile(JSON.stringify(bad))
    expect(read.ok).toBe(false)
    if (!read.ok) {
      expect(read.why).toBe('설정 칸에 고칠 곳이 있어요.')
      expect(read.errors.length).toBeGreaterThan(0)
      expect(read.errors[0]).toHaveProperty('path')
      expect(read.errors[0]).toHaveProperty('message')
    }
  })
})

describe('keepLearning', () => {
  it('AC-16201.4: 학습 쪽은 지금 것 그대로, 나머지는 올린 것', () => {
    const now = { ...phrases(), learned: [{ id: 'l0000abcd' }], learnKinds: ['a'] } as unknown as Phrases
    const file = { ...phrases(), learnWait: [{ id: 'w0000abcd' }], chartWords: [{ term: '엠비비', target: 'MBB' }] } as unknown as Phrases
    const merged = keepLearning(file, now) as unknown as Record<string, unknown>
    expect(merged.learned).toEqual([{ id: 'l0000abcd' }])
    expect(merged.learnKinds).toEqual(['a'])
    expect('learnWait' in merged).toBe(false)
    expect(merged.chartWords).toEqual([{ term: '엠비비', target: 'MBB' }])
  })
})

describe('받을 글', () => {
  it('AC-16202.1: 감싼 모양 JSON과 <병원>-청구메모설정-YYYYMMDD-HHMM.json 이름', () => {
    const text = memoFileText(phrases(), '가나정형외과', AT)
    expect(JSON.parse(text)).toMatchObject({ kind: MEMO_FILE_KIND, version: 1, hospital: '가나정형외과', savedAt: AT.toISOString() })
    expect(readMemoFile(text).ok).toBe(true)
    expect(memoFileName('가나정형외과', AT)).toBe('가나정형외과-청구메모설정-20261218-1730.json')
    expect(memoFileName(' 가/나:의원? ', AT)).toBe('가나의원-청구메모설정-20261218-1730.json')
    expect(memoFileName(null, AT)).toBe('청구메모설정-20261218-1730.json')
  })
})
