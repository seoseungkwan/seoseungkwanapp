// 사이트가 주는 도우미 새 판 알림 파일 public/helper-update/latest.json(spec helper-direct AC-10811.2, design.md 7.1)
// - 판 낼 때 릴리스의 precheck-helper-latest.json을 이 자리로 옮기고 LATEST_HELPER를 같은 판으로 올려 배포한다(배포 = 의원 도우미들 새 판 시작)
// - 모양은 도우미 UpdateManifest.Parse(AC-10808.2)가 받는 그대로: 정확히 {version, url, sha256, signature}
// - 스스로 바뀌는 첫 판(AUTO_HELPER) 전에는 파일이 없어도 된다(옛 도우미는 이 파일을 읽지 않는다)
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LATEST_HELPER } from '@/lib/bridge/versions'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const LATEST_FILE = 'public/helper-update/latest.json'
const MANIFEST_CS = 'helper/src/Precheck.Core/Update/UpdateManifest.cs'

/** versions.ts의 AUTO_HELPER(스스로 바뀌는 첫 도우미 판, AC-10806.3)와 같은 값. 이 갈래에는 아직 AUTO_HELPER가 없어 여기 둔다 */
const AUTO_HELPER_MIRROR = '0.19.0'

const KEYS = ['version', 'url', 'sha256', 'signature']

function semver(text: string): [number, number, number] {
  const m = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.exec(text)
  if (!m) throw new Error(`판 모양이 X.Y.Z가 아니다: ${text}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

function atLeast(a: string, b: string): boolean {
  const [x, y] = [semver(a), semver(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return true
}

/** 도우미 UpdateManifest.ReleasePrefix(C# 원본에서 읽는다 — 두 곳이 어긋나지 않게) */
function releasePrefix(): string {
  const m = /public const string ReleasePrefix = "([^"]+)";/.exec(readFileSync(path.join(ROOT, MANIFEST_CS), 'utf8'))
  if (!m) throw new Error(`${MANIFEST_CS}에서 ReleasePrefix를 찾지 못했다`)
  return m[1]
}

/** UpdateManifest.Parse(AC-10808.2)와 같은 규칙. 틀린 곳 글 목록(비었으면 통과) */
function shapeProblems(value: unknown, prefix: string): string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return ['맨 위가 객체가 아니다']
  const obj = value as Record<string, unknown>
  const problems: string[] = []
  const keys = Object.keys(obj)
  if (keys.length !== KEYS.length || !KEYS.every((k) => keys.includes(k))) problems.push(`열쇠가 정확히 ${KEYS.join('·')}가 아니다: ${keys.join('·')}`)
  for (const k of KEYS) if (typeof obj[k] !== 'string') problems.push(`${k}가 글자가 아니다`)
  if (problems.length > 0) return problems
  const { version, url, sha256, signature } = obj as Record<string, string>
  if (!/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(version)) problems.push('version이 X.Y.Z가 아니다')
  if (url !== `${prefix}${version}/precheck-helper-${version}.zip`) problems.push('url이 그 판 github 릴리스 zip 주소가 아니다')
  if (!/^[0-9a-f]{64}$/.test(sha256)) problems.push('sha256이 소문자 16진 64자가 아니다')
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(signature) || signature.length === 0) {
    problems.push('signature가 줄바꿈 없는 표준 base64가 아니다')
  }
  return problems
}

describe('REQ-10811 사이트의 새 판 알림 파일 (public/helper-update/latest.json)', () => {
  it('AC-10811.2 모양 검사는 도우미와 같다: 네 칸·그 판 릴리스 주소·소문자 sha256·base64 서명만 받는다', () => {
    const prefix = releasePrefix()
    expect(prefix).toBe('https://github.com/seoseungkwan/seoseungkwanapp/releases/download/helper-v')
    const good = {
      version: '0.19.0',
      url: `${prefix}0.19.0/precheck-helper-0.19.0.zip`,
      sha256: 'a'.repeat(64),
      signature: 'QUJD',
    }
    expect(shapeProblems(good, prefix)).toEqual([])
    expect(shapeProblems({ ...good, extra: 'x' }, prefix)).not.toEqual([])
    expect(shapeProblems({ ...good, url: `${prefix}0.19.1/precheck-helper-0.19.1.zip` }, prefix)).not.toEqual([])
    expect(shapeProblems({ ...good, sha256: 'A'.repeat(64) }, prefix)).not.toEqual([])
    expect(shapeProblems({ ...good, signature: 'QUJD\nQUJD' }, prefix)).not.toEqual([])
    expect(shapeProblems({ ...good, version: 'v0.19.0' }, prefix)).not.toEqual([])
  })

  it('AC-10811.2 LATEST_HELPER가 스스로 바뀌는 첫 판(AUTO_HELPER) 이상이면 파일이 있고, 판이 LATEST_HELPER와 같고, 모양이 AC-10808.2와 같다', () => {
    const file = path.join(ROOT, LATEST_FILE)
    const required = atLeast(LATEST_HELPER, AUTO_HELPER_MIRROR)
    if (!existsSync(file)) {
      expect(required, `LATEST_HELPER ${LATEST_HELPER} ≥ ${AUTO_HELPER_MIRROR}인데 ${LATEST_FILE}이 없다(릴리스의 precheck-helper-latest.json을 옮긴다)`).toBe(false)
      return
    }
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''))
    expect(shapeProblems(parsed, releasePrefix())).toEqual([])
    expect((parsed as { version: string }).version).toBe(LATEST_HELPER)
  })
})
