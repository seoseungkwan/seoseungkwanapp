import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readErpFile } from '@/lib/parsers/uisarang/erp/read'
import { DAY, dayPatientRows, dayRxRows, dayVisitsRows, erpRsvPatientRows, erpRsvRows } from '@/lib/parsers/uisarang/erp/testErpBooks'
import { bookBytes, FAKE_TEXTS, incomeRows, TODAY } from '@/lib/parsers/uisarang/testBooks'
import type { ErpUisFile } from '@/types/erp'
import { readErpUis } from './readErpUis'

// Worker 안의 ERP 묶음 읽기(specs/erp-tab design.md 4절). 파일 이름은 받지 않는다 — 차례로만 가른다

const SLOW = { timeout: 60_000 }
const books = () => [incomeRows({ span: DAY }), dayRxRows(), dayVisitsRows(), dayPatientRows(), erpRsvRows(), erpRsvPatientRows()].map((rows) => bookBytes(rows))
const tag = (f: ErpUisFile) => (f.status === 'read' ? f.read.kind : f.status === 'same' ? `same:${f.kind}` : `refused:${f.code}`)

afterEach(() => {
  vi.doUnmock('@/lib/parsers/uisarang/erp/read')
  vi.resetModules()
})

describe('AC-11406.1 readErpUis — 파일 차례 그대로 파일마다 결과', () => {
  it('AC-11406.1: 여섯 종류 + 모르는 파일 → 같은 차례 · 하나씩 읽은 것과 같다', () => {
    const files = [...books(), new TextEncoder().encode('이름,금액\n가,1')]
    const results = readErpUis(files, TODAY)
    expect(results.map(tag)).toEqual(['income', 'rx', 'visits', 'visitPatients', 'rsv', 'rsvPatients', 'refused:E-UIS-KIND'])
    expect(results).toStrictEqual(files.map((bytes) => readErpFile(bytes, TODAY)))
  })

  it('AC-11406.1: 화면이 바이트를 꺼내지 못한 자리는 그 번호로', () => {
    const results = readErpUis(['E-UIS-TOO-BIG', bookBytes(incomeRows({ span: DAY })), 'E-UIS-UNREADABLE'], TODAY)
    expect(results.map(tag)).toEqual(['refused:E-UIS-TOO-BIG', 'income', 'refused:E-UIS-UNREADABLE'])
    expect(results[0]).toStrictEqual({ status: 'refused', code: 'E-UIS-TOO-BIG', kind: null, span: null })
  })

  it('AC-11406.1: 빈 묶음 → 빈 목록 · 오늘이 날짜가 아니면 던진다(Worker가 번호만 보낸다)', () => {
    expect(readErpUis([], TODAY)).toEqual([])
    expect(() => readErpUis([bookBytes(incomeRows())], '비밀-글자')).toThrow(RangeError)
  })

  it('AC-11406.1: 파일 하나가 예외를 내도 그 파일만 E-UIS-UNREADABLE, 예외 글은 결과에 없다', async () => {
    vi.resetModules()
    vi.doMock('@/lib/parsers/uisarang/erp/read', async (importOriginal) => {
      const original = await importOriginal<typeof import('@/lib/parsers/uisarang/erp/read')>()
      return {
        ...original,
        readErpFile: (bytes: Uint8Array, today: string) => {
          if (bytes[0] === 0xee) throw new Error('터짐: 홍길동 900101-1234567')
          return original.readErpFile(bytes, today)
        },
      }
    })
    const { readErpUis: readWithMock } = await import('./readErpUis')
    const results = readWithMock([bookBytes(incomeRows({ span: DAY })), new Uint8Array([0xee, 1, 2]), bookBytes(dayRxRows())], TODAY)
    expect(results.map(tag)).toEqual(['income', 'refused:E-UIS-UNREADABLE', 'rx'])
    expect(JSON.stringify(results)).not.toContain('터짐')
  })
})

describe('AC-11406.5 readErpUis — 같은 날 같은 종류 둘', () => {
  it('AC-11406.5: 같은 엑셀 둘(형식이 달라도) → 첫 것만 쓰고 둘째는 same', () => {
    const results = readErpUis([bookBytes(incomeRows({ span: DAY })), bookBytes(incomeRows({ span: DAY }), 'xlsx')], TODAY)
    expect(results.map(tag)).toEqual(['income', 'same:income'])
    expect(results[1]).toStrictEqual({ status: 'same', kind: 'income', date: DAY })
  })

  it('AC-11406.5: 같은 날 숫자가 다르면 둘 다 E-UIS-TWICE, 다른 날은 둘 다 받는다', () => {
    const other = bookBytes(incomeRows({ span: DAY, total: { 카드수납액: 400_001 } }))
    expect(readErpUis([bookBytes(incomeRows({ span: DAY })), other], TODAY).map(tag)).toEqual(['refused:E-UIS-TWICE', 'refused:E-UIS-TWICE'])
    expect(readErpUis([bookBytes(incomeRows({ span: DAY })), bookBytes(incomeRows({ span: '2026-11-24' }))], TODAY).map(tag)).toEqual(['income', 'income'])
  })
})

describe('AC-11406.6 답에 환자 글자가 없고 환자 자료 구역 울타리 안에 있다', SLOW, () => {
  it('AC-11406.6: 가짜 이름 · 차트번호 · 주민번호 · 전화 · 주소 · 보험구분 · 진료실 글자가 하나도 없다', () => {
    const json = JSON.stringify(readErpUis(books(), TODAY))
    for (const text of FAKE_TEXTS) expect(json).not.toContain(text)
    expect(json).toContain('ESWT 1부위') // 처방 코드 · 처방명은 있다
  })

  it('AC-11406.6: 새 파일은 eslint 오류가 없고 그 자리에 네트워크 · console · 저장소 · React · supabase 울타리가 걸려 있다', async () => {
    const eslint = new ESLint({ cwd: fileURLToPath(new URL('../..', import.meta.url)) })
    const results = await eslint.lintFiles(['src/lib/parsers/uisarang/erp/*.ts', 'src/workers/erpUis.worker.ts', 'src/workers/readErpUis*.ts', 'src/workers/runErpUis*.ts'])
    expect(results.length).toBeGreaterThanOrEqual(11)
    expect(results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${r.filePath}: ${m.ruleId}`))).toEqual([])
    const probes: Array<[string, string]> = [
      ["fetch('x')", 'no-restricted-globals'],
      ['console.log(1)', 'no-console'],
      ['localStorage.setItem("a", "b")', 'no-restricted-globals'],
      ["import React from 'react'", 'no-restricted-imports'],
      ["import x from '@/lib/supabase/browser'", 'no-restricted-imports'],
    ]
    for (const filePath of ['src/lib/parsers/uisarang/erp/probe.ts', 'src/workers/erpUis.probe.ts', 'src/workers/runErpUis.probe.ts']) {
      for (const [code, rule] of probes) {
        const [result] = await eslint.lintText(code, { filePath })
        expect(result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId)).toContain(rule)
      }
    }
  })
})
