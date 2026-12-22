import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// specs/android-app: 크롬이 TWA 앱(app.vercel.seoseungkwanapp.twa)을 주소 줄 없이 띄우려면
// 사이트의 /.well-known/assetlinks.json에 그 앱 서명 지문이 있어야 한다
const FILE = join(process.cwd(), 'public', '.well-known', 'assetlinks.json')
const PACKAGE = 'app.vercel.seoseungkwanapp.twa'
const FINGERPRINT =
  'BA:42:E8:C8:4D:DC:02:4C:60:59:18:A8:8A:64:16:F6:BF:14:76:7B:28:54:87:67:C6:41:0B:17:29:61:43:31'

describe('android-app 확인 파일', () => {
  it('AC-18901.1 assetlinks.json은 문장 하나뿐이고, 권한 · 패키지 · 지문이 그 앱 하나다', () => {
    expect(existsSync(FILE)).toBe(true)
    const statements: unknown = JSON.parse(readFileSync(FILE, 'utf8'))
    expect(statements).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: PACKAGE, sha256_cert_fingerprints: [FINGERPRINT] },
      },
    ])
  })

  it('AC-18901.1 지문은 SHA-256 모양(두 자리 16진수 32개, 대문자, 쌍점으로 나눔)이다', () => {
    expect(FINGERPRINT).toMatch(/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/)
  })
})
