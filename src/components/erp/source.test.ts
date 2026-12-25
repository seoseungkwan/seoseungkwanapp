import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

// ERP 마감 탭 소스 검사(specs/erp-tab AC-11420.2 폰 모양 없음 · AC-11419.3 서버로 가는 것은 코드 설정 한 줄뿐).
// src/components/erp · src/lib/erp의 시험 밖 소스를 글자로 읽는다

const ROOT = process.cwd()
const DIRS = ['src/components/erp', 'src/lib/erp', 'src/app/(app)/erp']
const SOURCES = DIRS.flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .map((rel) => `${dir}/${rel.split(sep).join('/')}`)
    .filter((rel) => /\.tsx?$/.test(rel) && !/\.test\.(tsx?|data\.ts)$/.test(rel)),
).sort()
/** 주석을 뺀 코드 */
const code = (rel: string) =>
  readFileSync(join(ROOT, rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
const importsOf = (rel: string) => [...code(rel).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!)

const WIDTH_PREFIX = /(^|[\s'"`{])(sm|md|lg|xl|2xl|max-[a-z0-9]+):/
const NETWORK = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/
const STORAGE = /\b(localStorage|sessionStorage|indexedDB)\b|document\s*\.\s*cookie/
const CONSOLE = /\bconsole\s*\./
/** 서버로 가는 길: supabase 클라이언트 · 저장 함수 · 서버 액션 */
const SERVER = /supabase|\/storage\/|\/api\//

describe('ERP 마감 탭 소스', () => {
  it('AC-11420.2: 빈 검사가 아니고 규칙이 잡아야 할 것을 잡는다', () => {
    for (const name of ['ErpScreen.tsx', 'HelperGate.tsx', 'useErpSettings.ts', 'bit/BitListPanel.tsx', 'uis/UisListPanel.tsx', 'list/ErpTable.tsx', 'settings/SettingsPanel.tsx', 'fill/FillDialog.tsx'])
      expect(SOURCES).toContain(`src/components/erp/${name}`)
    expect(SOURCES).toContain('src/lib/erp/job.ts')
    expect(SOURCES.filter((rel) => /\.test\./.test(rel))).toEqual([])
    for (const bad of ['"md:flex"', "'max-md:hidden'", '`lg:grid`']) expect(WIDTH_PREFIX.test(bad), bad).toBe(true)
    expect(NETWORK.test('await fetch(url)')).toBe(true)
    expect(STORAGE.test('window.localStorage')).toBe(true)
    expect(SERVER.test('@/lib/supabase/browser')).toBe(true)
  })

  it.each(SOURCES)('AC-11420.2: %s에 폭에 따라 바뀌는 클래스가 없다', (rel) => {
    expect(
      code(rel)
        .split('\n')
        .filter((line) => WIDTH_PREFIX.test(line)),
    ).toEqual([])
  })

  it.each(SOURCES)('AC-11419.3: %s는 바로 보내기 · 브라우저 저장소 · console을 쓰지 않는다', (rel) => {
    expect(code(rel)).not.toMatch(NETWORK)
    expect(code(rel)).not.toMatch(STORAGE)
    expect(code(rel)).not.toMatch(CONSOLE)
  })

  it('AC-11419.3 AC-19402.4 AC-20502.2: 서버에 닿는 파일은 useErpSettings.ts · 폰 숫자용 읽기 erpPc.ts · 의사랑 도우미 판 적기 UisPhoneHost.tsx 셋이고, ERP 자료를 쓰는 것은 코드 설정 저장 함수뿐이다(표 erp_settings)', () => {
    const HOOK = 'src/components/erp/useErpSettings.ts'
    const reach = SOURCES.filter((rel) => importsOf(rel).some((from) => SERVER.test(from)))
    // 코드 설정 화면(useDraft)과 의사랑 도우미 코드 잇기(useUisCodes)는 저장 실패의 번호를 알아보는 오류 종류만 가져온다
    const ONLY_ERROR = ['src/components/erp/settings/useDraft.ts', 'src/components/erp/uis/useUisCodes.ts']
    // 폰이 숫자를 부를 때 PC 청구 탭이 병원 이름과 코드 설정을, 의사랑 폰을 잇는 쪽이 쓰는 EMR을 읽는다(specs/phone-erp design.md 6절, specs/phone-erp-uis AC-20002.3). 읽는 함수만 가져온다
    const PHONE_READ = 'src/components/erp/phone/erpPc.ts'
    // 의사랑 폰을 잇는 쪽은 이어진 도우미의 판과 때만 적는다(specs/uis-helper-status AC-20502.2). 적는 함수 하나만 가져오고 숫자는 주지 않는다
    const NOTE_VERSION = 'src/components/erp/uis/phone/UisPhoneHost.tsx'
    expect(reach).toEqual([PHONE_READ, ...ONLY_ERROR, NOTE_VERSION, HOOK].sort())
    expect(importsOf(NOTE_VERSION).filter((from) => SERVER.test(from))).toEqual(['@/lib/storage/helperSeen'])
    expect(code(NOTE_VERSION).match(/import[^;\n]*helperSeen'/g)).toEqual(["import { keepUisNoted } from '@/lib/storage/helperSeen'"])
    expect(code(NOTE_VERSION).match(/keepUisNoted\(.*/g)).toEqual(["keepUisNoted(mine, hospitalId, () => now.call('uis.phone.state', {}))"])
    expect(code(NOTE_VERSION)).not.toMatch(/\.(from|rpc|storage|channel|functions)\b/)
    expect(code(PHONE_READ).match(/import[^;\n]*(?:storage|supabase)\/[^;\n]*/g)).toEqual([
      "import { loadClinicProfile, loadSignup, loadSignupEmr } from '@/lib/storage/clinicProfile'",
      "import { loadErpSettings } from '@/lib/storage/erpSettings'",
      "import { supabaseBrowser } from '@/lib/supabase/browser'",
    ])
    expect(code(PHONE_READ)).not.toMatch(/\.(from|rpc|storage|channel|functions)\b/)
    for (const rel of ONLY_ERROR) {
      expect(code(rel).match(/import[^;\n]*erpSettings'/g), rel).toEqual(["import { ErpStorageError } from '@/lib/storage/erpSettings'"])
      expect(importsOf(rel).filter((from) => SERVER.test(from)), rel).toEqual(['@/lib/storage/erpSettings'])
    }
    expect(importsOf(HOOK).filter((from) => SERVER.test(from)).sort()).toEqual(['@/lib/storage/erpSettings', '@/lib/supabase/browser'])
    expect(code(HOOK)).not.toMatch(/\.(from|rpc|storage|channel|functions)\b/)
    const storage = code('src/lib/storage/erpSettings.ts')
    expect([...storage.matchAll(/\.from\(([^)]*)\)/g)].map((m) => m[1])).toEqual(['TABLE', 'TABLE'])
    expect(storage).toMatch(/const TABLE = 'erp_settings'/)
    expect(storage).not.toMatch(/\.rpc\(/)
  })
})
