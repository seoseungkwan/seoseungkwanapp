import { beforeAll, describe, expect, it } from 'vitest'
import { loadTables } from '@/workers/precheck/tables'
import type { Tables } from '@/types/precheck'
import type { SamDx } from '@/types/sam'
import { EXAMS, GOSI } from './exams'
import { findNeeds, needMiss } from './needs'
import { SITE_PAIRS } from './sites'

let tables: Tables
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error('표를 못 불렀다')
  tables = loaded.value
})
const dx = (...codes: string[]): SamDx[] => codes.map((code, i) => ({ code, pos: i ? '부' : '주' }))
/** '맞음' · '알림' · '참고' */
const look = (code: string, ...codes: string[]) => {
  const miss = needMiss(code, '', dx(...codes))
  return miss ? (miss.sure ? '알림' : '참고') : '맞음'
}

describe('고시가 쓰임을 정한 검사 · 영상', () => {
  it('AC-13006.8 피검사: 그 병의 상병이 없으면 알림, 부상병에라도 있으면 괜찮다', () => {
    for (const [code, ok, bad] of [
      ['D3065004Z', 'E119', 'M170'],
      ['D3065004Z', 'R730', 'M5456'],
      ['D3090004', 'E1149', 'M170'],
      ['D3002004', 'I109', 'M170'],
      ['D1073004', 'I8020', 'M170'],
      ['D0142004', 'J189', 'M170'],
      ['D0522014', 'D509', 'M170'],
      ['D4062004', 'I500', 'M170'],
      ['D3250014Z', 'E039', 'M170'],
      ['D3230044Z', 'F329', 'M170'],
      ['D5010014', 'M8108', 'M170'],
      ['D5020014', 'N185', 'M170'],
      ['D8130004Z', 'M0690', 'K219'],
      ['D841302D', 'M459', 'M170'],
    ]) {
      expect([look(code, ok), look(code, bad), look(code, bad, ok)], `${code} ${ok} ${bad}`).toEqual(['맞음', '알림', '맞음'])
    }
    // 항CCP는 류마티스관절염이 의심될 때라 관절이 아픈 상병이면 맞는 것으로 본다
    for (const ok of ['M1990', 'M1399', 'M2559']) expect(look('D8130004Z', ok), ok).toBe('맞음')
  })

  it('AC-13006.8 CT · MRI · 장기 초음파: 찍은 곳의 병이 없으면 알림', () => {
    for (const [code, ok, bad] of [
      ['HA451006', 'S060', 'M170'],
      ['HA451006', 'R51', 'M5456'],
      ['HA405', 'J329', 'M170'],
      ['HA453', 'R590', 'M170'],
      ['HA434', 'R91', 'M170'],
      ['HA464006', 'S2240', 'M170'],
      ['HA425', 'N200', 'M170'],
      ['HA465006', 'K810', 'M170'],
      ['HI101', 'I639', 'M170'],
      ['HI235', 'I671', 'M170'],
      ['HI106', 'H905', 'M170'],
      ['HI133', 'K805', 'J00'],
      ['HI125', 'C341', 'M170'],
      ['HI124', 'I420', 'M170'],
      ['EB414', 'E041', 'M170'],
      ['EB415', 'R590', 'M170'],
      ['EB421', 'N63', 'M170'],
      ['EB422', 'S2231', 'M170'],
      ['EB422', 'M940', 'M751'],
      ['EB432', 'I489', 'M170'],
      ['EB441', 'K760', 'M170'],
      ['EB443', 'K359', 'M170'],
      ['EB448', 'N200', 'M170'],
      ['EB451', 'N40', 'M170'],
      ['EB455', 'D259', 'M170'],
      ['EB411', 'H330', 'M170'],
      ['EB511', 'Z340', 'M170'],
    ])
      expect([look(code, ok), look(code, bad)], `${code} ${ok} ${bad}`).toEqual(['맞음', '알림'])
    // 종양과 추적 검사는 어느 영상이든 맞는 것으로 본다
    for (const code of ['HA451', 'HA465', 'HI125', 'HI111', 'HE120', 'HA458', 'EB422']) for (const ok of ['C794', 'D481', 'Z080']) expect(look(code, ok), `${code} ${ok}`).toBe('맞음')
  })

  it('AC-13006.8 정형외과에서 함께 나오는 정당한 짝은 걸리지 않는다', () => {
    for (const [codes, ok] of [
      // 갈비뼈 초음파: 등 통증 · 골다공증 골절 · 몸통 근육 · 흉쇄관절
      ['EB422', 'M5494 M5484 M8008 M8088 M6288 M6268 S4320 S2231 J90'],
      // 강직척추염이 의심되는 허리 · 관절 통증
      ['D841302D', 'M5456 M2555 M4726 M7666'],
      // 뼈와 관절의 결핵은 어느 부위 영상에도 맞는다
      ['HE120 HE117 HA457 HA458 EB466 HA425', 'A180 A1802'],
      // 배 · 골반 영상에 골반뼈와 고관절
      ['HA435 HI128', 'S7200 M1690 M8705 M4618 M8448 M8008 M458 M5456'],
      ['HA434 G2101', 'Q676 S4320 S4200 M546 M8008 D869'],
      ['HI101', 'O149 O159'],
      ['HA413', 'E230'],
    ])
      for (const code of codes.split(' ')) for (const dx of ok.split(' ')) expect(look(code, dx), `${code} ${dx}`).toBe('맞음')
    expect([look('HA435', 'M170'), look('HI128', 'M170'), look('EB422', 'M170')]).toEqual(['알림', '알림', '알림'])
  })

  it('AC-13006.8 근거마다 고시 번호 · 시행일 · 심평원 책의 쪽 주소가 있다', () => {
    for (const [key, item] of Object.entries(GOSI)) {
      expect(item.number, key).toMatch(/^보건복지부 고시 제\d{4}-\d+호$/)
      expect(item.effective, key).toMatch(/^20\d\d-\d\d-\d\d$/)
      expect(item.url, key).toMatch(/^https:\/\/www\.hira\.or\.kr\/ebooksc\/2026\/08\/BZ202608113877543\.pdf#page=\d+$/)
    }
    // 한 쪽에 다른 고시가 함께 있는 것: 책에서 그 기준 끝에 적힌 번호다
    expect(findNeeds(tables, 'HI124')[0].basis[0]).toMatchObject({ number: '보건복지부 고시 제2019-229호', effective: '2019-11-01' })
    expect(findNeeds(tables, 'EB458')[0].basis[0]).toMatchObject({ number: '보건복지부 고시 제2023-293호', effective: '2024-01-01' })
    const a1c = findNeeds(tables, 'D3065')
    expect(a1c).toHaveLength(1)
    expect(a1c[0]).toMatchObject({ from: '급여기준', basis: [GOSI.a1c] })
    expect(a1c[0].dx.map((item) => item.code)).toContain('E11')
  })

  it('AC-13006.9 척추 · 팔다리 CT · MRI · 관절 초음파는 부위를 본다', () => {
    for (const [code, ok, bad] of [
      ['HA456', 'M5126', 'M170'],
      ['HA459', 'S2200', 'M170'],
      ['HA527', 'S4220', 'M5456'],
      ['HA528', 'S8210', 'M751'],
      ['HA458', 'S3240', 'M751'],
      ['HI109', 'M501', 'M5456'],
      ['HI110', 'S2200', 'M542'],
      ['HI211', 'M4806', 'M542'],
      ['HE115', 'M751', 'M170'],
      ['HE120', 'S835', 'M751'],
      ['HE121', 'M8697', 'M751'],
      ['HE118', 'M8705', 'M542'],
      ['EB464', 'M170', 'M751'],
      ['EB466', 'M751', 'M170'],
      ['EB468', 'S934', 'M170'],
    ])
      expect([look(code, ok), look(code, bad)], `${code} ${ok} ${bad}`).toEqual(['맞음', '알림'])
    // 척수 · 신경 병은 척추 영상에만 맞는다
    for (const ok of ['G952', 'G834', 'G35']) expect([look('HI211', ok), look('HA456', ok)], ok).toEqual(['맞음', '맞음'])
    expect(look('HE120', 'G834')).not.toBe('맞음')
    expect(look('HA458', 'M1990')).toBe('참고')
    expect(findNeeds(tables, 'HI111')[0].basis.map((item) => item.number)).toContain('보건복지부 고시 제2023-293호')
  })

  it("AC-13006.10 고시에 상병이 없는 검사 · 촬영은 '참고'이고 심평원 목록이 아니라고 적는다", () => {
    for (const [code, ok, bad] of [
      ['G2101', 'S2231', 'M170'],
      ['G2101', 'J209', 'M751'],
      ['D2310004Z', 'M1099', 'K219'],
      ['D7813004Z', 'M0690', 'K219'],
      ['D7842004', 'M329', 'S934'],
      ['D2611004', 'E785', 'M170'],
      ['D0521034', 'D509', 'M170'],
      ['D0327004Z', 'M1396', 'K219'],
      ['EB470', 'D170', 'K219'],
      ['EB489', 'I839', 'J00'],
      ['HI126', 'C509', 'M170'],
    ]) {
      expect([look(code, ok), look(code, bad)], `${code} ${ok} ${bad}`).toEqual(['맞음', '참고'])
      const need = needMiss(code, '', dx(bad))!.need
      expect([need.from, need.basis[0].doc], code).toEqual(['갈래', expect.stringContaining('심평원 목록이 아님')])
    }
  })

  it('AC-13006.11 여러 병에 두루 쓰는 검사는 상병으로 걸지 않고 까닭을 적는다', () => {
    for (const code of ['D0002014Z', 'D0013004', 'D0100014Z', 'D0113004Z', 'D1850004Z', 'D1860004Z', 'D2280004Z', 'D2300004Z', 'D2800024Z', 'D3022004Z', 'D2253004']) {
      expect(look(code, 'M170'), code).toBe('맞음')
      const [need] = findNeeds(tables, code)
      expect([need.dx, need.use], code).toEqual([[], expect.stringContaining('두루 쓰는 검사')])
    }
  })

  it('AC-13006.8 표 모양: 앞자리가 겹치지 않고, 보여 줄 상병은 모두 맞는 상병이며 이름이 있다', () => {
    const codes = [...EXAMS.flatMap((exam) => exam.codes), ...SITE_PAIRS.flatMap((pair) => pair.codes)]
    expect(new Set(codes).size).toBe(codes.length)
    expect(codes.filter((code) => codes.some((other) => code !== other && code.startsWith(other)))).toEqual([])
    for (const exam of EXAMS) {
      for (const code of exam.shown) expect(look(exam.codes[0], code), `${exam.id} ${code}`).toBe('맞음')
      // 상병을 넣으라고 권하는 말은 쓰지 않는다
      expect(exam.use, exam.id).not.toMatch(/넣/)
    }
    expect(findNeeds(tables, '').flatMap((need) => [...need.dx, ...(need.also ?? [])].filter((item) => !item.name).map((item) => `${need.id} ${item.code}`))).toEqual([])
  })
})
