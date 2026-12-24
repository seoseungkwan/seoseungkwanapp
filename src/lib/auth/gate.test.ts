import { describe, expect, it } from 'vitest'
import { decideRoute, isPublicPath, type GateInput, type HospitalState } from './gate'

const ALL_STATES: HospitalState[] = ['none', 'pending', 'approved', 'rejected', 'unknown', 'desk']

function signedIn(path: string, hospital: HospitalState, isAdmin = false): GateInput {
  return { path, signedIn: true, hospital, isAdmin }
}

describe('isPublicPath()', () => {
  it.each(['/', '/login', '/auth/callback'])('AC-002.1: %s는 공개 경로다', (path) => {
    expect(isPublicPath(path)).toBe(true)
  })

  it.each(['/signup', '/pending', '/dashboard', '/admin', '/login/x', '/auth', '/auth/callbackx', ''])(
    'AC-002.1: %s는 공개 경로가 아니다',
    (path) => {
      expect(isPublicPath(path)).toBe(false)
    },
  )
})

// specs/notices REQ-7416: Vercel Cron이 세션 없이 부르는 모으기 경로 하나만 공개로 더한다(지키는 것은 경로의 CRON_SECRET 검사, ADR-036)
const COLLECT = '/api/ai/notices/collect'

describe('고시·공지 모으기 경로 (notices AC-7416.3)', () => {
  it('AC-7416.3: /api/ai/notices/collect는 공개 경로다', () => {
    expect(isPublicPath(COLLECT)).toBe(true)
  })

  it('AC-7416.3: 로그인 안 한 요청의 /api/ai/notices/collect는 /login으로 보내지 않는다(병원 상태·관리자 여부와 상관없이)', () => {
    for (const hospital of ALL_STATES) {
      for (const isAdmin of [true, false]) {
        expect(decideRoute({ path: COLLECT, signedIn: false, hospital, isAdmin })).toBeNull()
      }
    }
  })

  it("AC-7416.3: middleware(병원 상태 'unknown')는 로그인한 요청의 /api/ai/notices/collect도 그대로 연다", () => {
    expect(decideRoute(signedIn(COLLECT, 'unknown'))).toBeNull()
  })

  it.each([
    '/api/ai/notices/collect/',
    '/api/ai/notices/collect/x',
    '/api/ai/notices/collectx',
    '/api/ai/notices/collect?x=1',
    '/API/ai/notices/collect',
    '/api/ai/notices',
    '/api/ai/notices/ask',
    '/api/ai/report',
    '/api/ai/forms',
    '/api',
  ])('AC-7416.3: %s는 공개 경로가 아니고 로그인 안 하면 지금처럼 /login으로 보낸다', (path) => {
    expect(isPublicPath(path)).toBe(false)
    for (const hospital of ALL_STATES) {
      expect(decideRoute({ path, signedIn: false, hospital, isAdmin: false })).toBe('/login')
    }
  })

  it('AC-7416.3·AC-18205.1: 공개 경로는 /, /login, /auth/callback과 모으기 경로, 조용한 쪽 다섯뿐이다', () => {
    const candidates = ['/', '/login', '/auth/callback', COLLECT, '/quiet', '/uis-pull', '/uis-pull/x', '/signup', '/pending', '/dashboard', '/admin', '/notices', '/api/ai/notices/ask']
    expect(candidates.filter(isPublicPath)).toEqual(['/', '/login', '/auth/callback', COLLECT, '/quiet', '/uis-pull'])
  })
})

// specs/quiet-upload REQ-18205: 도우미가 켠 조용한 브라우저가 로그인 없이 여는 쪽 하나(지키는 것은 도우미가 주는 올리기 열쇠, ADR-100)
describe('조용한 쪽 경로 (quiet-upload AC-18205.1)', () => {
  it('AC-18205.1: 로그인하지 않아도, 로그인돼 있어도(병원 상태를 모르는 middleware) /quiet을 그대로 연다', () => {
    for (const hospital of ALL_STATES) expect(decideRoute({ path: '/quiet', signedIn: false, hospital, isAdmin: false })).toBeNull()
    expect(decideRoute(signedIn('/quiet', 'unknown'))).toBeNull()
  })

  it.each(['/quiet/', '/quiet/x', '/quietx', '/QUIET', '/quiet?x=1', '/x/quiet'])('AC-18205.1: %s는 지금처럼 /login으로 보낸다', (path) => {
    for (const hospital of ALL_STATES) expect(decideRoute({ path, signedIn: false, hospital, isAdmin: false })).toBe('/login')
  })
})

describe('decideRoute() — 로그인 안 함', () => {
  it.each(['/', '/login', '/auth/callback'])('AC-002.1: %s는 그대로 연다', (path) => {
    for (const hospital of ALL_STATES) {
      expect(decideRoute({ path, signedIn: false, hospital, isAdmin: false })).toBeNull()
    }
  })

  it.each(['/signup', '/pending', '/dashboard', '/admin', '/admin/x', '/stats', '/login/x'])(
    'AC-002.1: %s는 /login으로 보낸다',
    (path) => {
      for (const hospital of ALL_STATES) {
        expect(decideRoute({ path, signedIn: false, hospital, isAdmin: true })).toBe('/login')
      }
    },
  )
})

describe('decideRoute() — 병원 줄 없음', () => {
  it.each(['/login', '/pending', '/dashboard', '/admin', '/stats'])(
    'AC-002.2: %s는 /signup으로 보낸다',
    (path) => {
      expect(decideRoute(signedIn(path, 'none'))).toBe('/signup')
      expect(decideRoute(signedIn(path, 'none', true))).toBe('/signup')
    },
  )

  it('AC-002.2: /signup은 그대로 연다', () => {
    expect(decideRoute(signedIn('/signup', 'none'))).toBeNull()
  })
})

describe('decideRoute() — 승인 대기·거절', () => {
  it.each(['pending', 'rejected'] as const)('AC-002.3: %s면 /pending 밖은 /pending으로 보낸다', (hospital) => {
    for (const path of ['/login', '/signup', '/dashboard', '/admin', '/stats']) {
      expect(decideRoute(signedIn(path, hospital))).toBe('/pending')
      expect(decideRoute(signedIn(path, hospital, true))).toBe('/pending')
    }
  })

  it.each(['pending', 'rejected'] as const)('AC-002.3: %s면 /pending은 그대로 연다', (hospital) => {
    expect(decideRoute(signedIn('/pending', hospital))).toBeNull()
  })
})

describe('decideRoute() — 승인됨', () => {
  it.each(['/login', '/signup', '/pending'])('AC-002.4: %s는 /dashboard로 보낸다', (path) => {
    expect(decideRoute(signedIn(path, 'approved'))).toBe('/dashboard')
    expect(decideRoute(signedIn(path, 'approved', true))).toBe('/dashboard')
  })

  it('AC-002.4: /dashboard는 그대로 연다', () => {
    expect(decideRoute(signedIn('/dashboard', 'approved'))).toBeNull()
  })

  it.each(['/admin', '/admin/x'])('AC-002.5: 관리자는 %s를 연다', (path) => {
    expect(decideRoute(signedIn(path, 'approved', true))).toBeNull()
  })

  it.each(['/admin', '/admin/x'])('AC-002.5: 관리자가 아니면 %s에서 /dashboard로 보낸다', (path) => {
    expect(decideRoute(signedIn(path, 'approved', false))).toBe('/dashboard')
  })

  it('AC-8017.1: /admin/compare(의원 비교)는 관리자 경로다 — 관리자는 연다, 관리자 아닌 원장 /dashboard, 데스크 /sunap, 로그인 안 함 /login', () => {
    expect(decideRoute(signedIn('/admin/compare', 'approved', true))).toBeNull()
    expect(decideRoute(signedIn('/admin/compare', 'approved', false))).toBe('/dashboard')
    expect(decideRoute(signedIn('/admin/compare', 'desk', true))).toBe('/sunap')
    expect(decideRoute({ path: '/admin/compare', signedIn: false, hospital: 'approved', isAdmin: true })).toBe('/login')
  })

  it('AC-002.5: /administrator 같은 이름은 관리자 경로로 보지 않는다', () => {
    expect(decideRoute(signedIn('/administrator', 'approved', false))).toBeNull()
  })
})

describe('decideRoute() — 랜딩·콜백', () => {
  it('AC-002.6: /는 로그인 여부·병원 상태·관리자 여부와 상관없이 그대로 연다', () => {
    for (const s of [true, false]) {
      for (const hospital of ALL_STATES) {
        for (const isAdmin of [true, false]) {
          expect(decideRoute({ path: '/', signedIn: s, hospital, isAdmin })).toBeNull()
        }
      }
    }
  })

  // 콜백은 코드 교환을 스스로 처리하고 /dashboard로 보낸다
  it('AC-002.1: 로그인했어도 /auth/callback은 병원 상태와 상관없이 그대로 연다', () => {
    for (const hospital of ALL_STATES) {
      expect(decideRoute(signedIn('/auth/callback', hospital))).toBeNull()
    }
  })
})

// specs/location REQ-7901: 입지 분석(/location과 그 아래)은 /admin과 같이 관리자 경로다
describe('decideRoute() — 입지 분석 /location (location AC-7901.2)', () => {
  const LOCATION_PATHS = ['/location', '/location/x', '/location/report/1']

  it.each(LOCATION_PATHS)('AC-7901.2: 승인된 병원의 관리자는 %s를 연다(null)', (path) => {
    expect(decideRoute(signedIn(path, 'approved', true))).toBeNull()
  })

  it.each(LOCATION_PATHS)('AC-7901.2: 관리자가 아닌 원장은 %s에서 /dashboard로 간다', (path) => {
    expect(decideRoute(signedIn(path, 'approved', false))).toBe('/dashboard')
  })

  it.each(LOCATION_PATHS)('AC-7901.2: 데스크는 %s에서 /sunap으로 간다(관리자 값과 상관없이)', (path) => {
    expect(decideRoute(signedIn(path, 'desk'))).toBe('/sunap')
    expect(decideRoute(signedIn(path, 'desk', true))).toBe('/sunap')
  })

  it.each(LOCATION_PATHS)('AC-7901.2: 로그인 안 했으면 %s에서 /login으로 간다(공개 경로가 아니다)', (path) => {
    expect(isPublicPath(path)).toBe(false)
    for (const hospital of ALL_STATES) {
      for (const isAdmin of [true, false]) expect(decideRoute({ path, signedIn: false, hospital, isAdmin })).toBe('/login')
    }
  })

  it.each(LOCATION_PATHS)("AC-7901.2: middleware(병원 상태 'unknown')는 %s를 페이지 guard에 맡기고(null), 승인 대기·병원 줄 없음은 지금처럼 /pending·/signup", (path) => {
    expect(decideRoute(signedIn(path, 'unknown'))).toBeNull()
    expect(decideRoute(signedIn(path, 'pending', true))).toBe('/pending')
    expect(decideRoute(signedIn(path, 'none', true))).toBe('/signup')
  })

  it.each(['/locations', '/location-x', '/locationx', '/api/ai/location/query', '/api/ai/location/keys'])(
    'AC-7901.2: %s 같은 이름·서버 경로는 관리자 화면 경로로 보지 않는다(서버 경로는 스스로 관리자를 본다)',
    (path) => {
      expect(decideRoute(signedIn(path, 'approved', false))).toBeNull()
      expect(decideRoute(signedIn(path, 'desk'))).toBeNull()
    },
  )

  it('AC-7901.2: /admin은 그대로 관리자 경로다', () => {
    expect(decideRoute(signedIn('/admin', 'approved', false))).toBe('/dashboard')
    expect(decideRoute(signedIn('/admin', 'approved', true))).toBeNull()
    expect(decideRoute(signedIn('/admin', 'desk'))).toBe('/sunap')
  })
})

// specs/consulting REQ-13201: 컨설팅(/consulting과 그 아래 아홉 주소)도 /admin과 같이 관리자 경로다
describe('decideRoute() — 컨설팅 /consulting (consulting AC-13201.2)', () => {
  const PATHS = ['', '/analysis', '/meeting', '/journey', '/simulator', '/benchmark', '/work', '/outcome', '/report'].map((p) => `/consulting${p}`)

  it.each(PATHS)('AC-13201.2: %s — 관리자만 연다. 관리자 아닌 원장·데스크·대기·거절·병원 없음·로그인 안 함은 /admin과 똑같이 보낸다', (path) => {
    expect(decideRoute(signedIn(path, 'approved', true))).toBeNull()
    expect(decideRoute(signedIn(path, 'approved', false))).toBe('/dashboard')
    for (const isAdmin of [true, false]) {
      expect(decideRoute(signedIn(path, 'desk', isAdmin))).toBe('/sunap')
      expect(decideRoute(signedIn(path, 'pending', isAdmin))).toBe('/pending')
      for (const hospital of ALL_STATES) {
        expect(decideRoute(signedIn(path, hospital, isAdmin)), hospital).toBe(decideRoute(signedIn('/admin', hospital, isAdmin)))
        expect(decideRoute({ path, signedIn: false, hospital, isAdmin }), hospital).toBe('/login')
      }
    }
    expect(isPublicPath(path)).toBe(false)
  })

  it.each(['/consultings', '/consulting-x', '/consult', '/api/ai/consulting'])('AC-13201.2: %s 같은 이름·서버 경로는 관리자 화면 경로로 보지 않는다', (path) => {
    expect(decideRoute(signedIn(path, 'approved', false))).toBeNull()
  })
})

// middleware는 DB를 읽지 않으므로 병원 상태를 'unknown'으로 넘긴다
describe("decideRoute() — 병원 상태 'unknown'(middleware)", () => {
  it('AC-002.4: 로그인한 사람이 /login을 열면 /dashboard로 보낸다', () => {
    expect(decideRoute(signedIn('/login', 'unknown'))).toBe('/dashboard')
  })

  it.each(['/signup', '/pending', '/dashboard', '/admin', '/stats'])(
    'AC-002.1: 로그인한 사람의 %s는 페이지 guard에 맡긴다(null)',
    (path) => {
      expect(decideRoute(signedIn(path, 'unknown'))).toBeNull()
    },
  )
})

// desk-feedback REQ-6305: 데스크(내 병원 줄 없음 + 데스크 줄)는 가입·대기·관리자 화면 대신 수납일지로. 앱 경로는 연다 —
// '/dashboard'도 연다: (app) 레이아웃이 경로와 상관없이 '/dashboard'로 판정하므로 여기서 돌리면 모든 화면이 수납일지로 간다(화면 쪽 DeskGate가 바꾼다)
describe("decideRoute() — 데스크 'desk' (desk-feedback AC-6305.2)", () => {
  it.each(['/login', '/signup', '/pending', '/admin', '/admin/x'])('AC-6305.2: %s는 /sunap으로 보낸다(관리자 값과 상관없이)', (path) => {
    expect(decideRoute(signedIn(path, 'desk'))).toBe('/sunap')
    expect(decideRoute(signedIn(path, 'desk', true))).toBe('/sunap')
  })

  it.each(['/dashboard', '/sunap', '/worklog', '/calendar', '/calendar/x', '/stats', '/claim/setup', '/settings', '/administrator'])(
    'AC-6305.2: %s는 그대로 연다(null — 막힌 화면·첫 화면 바꾸기는 DeskGate 몫)',
    (path) => {
      expect(decideRoute(signedIn(path, 'desk'))).toBeNull()
      expect(decideRoute(signedIn(path, 'desk', true))).toBeNull()
    },
  )

  it('AC-6305.2: 로그인 안 했으면 데스크 상태여도 지금과 같다(/login), 랜딩·콜백은 연다', () => {
    expect(decideRoute({ path: '/sunap', signedIn: false, hospital: 'desk', isAdmin: false })).toBe('/login')
    expect(decideRoute({ path: '/login', signedIn: false, hospital: 'desk', isAdmin: false })).toBeNull()
    expect(decideRoute(signedIn('/', 'desk'))).toBeNull()
    expect(decideRoute(signedIn('/auth/callback', 'desk'))).toBeNull()
  })

  it('AC-6305.2: 데스크가 보내지는 곳은 같은 origin의 고정 경로 /sunap 하나뿐이다(받은 경로로 만들지 않는다)', () => {
    for (const path of ['/login', '/signup', '/pending', '/admin', '/admin//evil.example', '//evil.example', 'https://evil.example/']) {
      const to = decideRoute(signedIn(path, 'desk'))
      expect([null, '/sunap'], path).toContain(to)
    }
  })
})

// specs/phone-always AC-19702.3: 비트 PC 도우미가 여는 이어 주는 쪽. 로그인이 없어도 열리고 로그인은 페이지가 스스로 본다
describe('폰을 이어 주는 쪽 /phone-host (phone-always AC-19702.3)', () => {
  it('AC-19702.3: 로그인 없이도, 로그인한 채(unknown)로도 그대로 연다. 정확히 그 주소 하나만이다', () => {
    expect(isPublicPath('/phone-host')).toBe(true)
    expect(decideRoute({ path: '/phone-host', signedIn: false, hospital: 'unknown', isAdmin: false })).toBeNull()
    expect(decideRoute(signedIn('/phone-host', 'unknown'))).toBeNull()
    for (const path of ['/phone-host/', '/phone-host/x', '/phone-hosts', '/Phone-Host']) {
      expect(isPublicPath(path), path).toBe(false)
      expect(decideRoute({ path, signedIn: false, hospital: 'unknown', isAdmin: false }), path).toBe('/login')
    }
  })
})

// specs/phone-erp-uis AC-20002.2 · AC-20002.4: 의사랑 PC 도우미가 여는 이어 주는 쪽. /phone-host와 같은 취급이다
describe('의사랑 폰을 이어 주는 쪽 /uis-phone (phone-erp-uis REQ-20002)', () => {
  it('AC-20002.4: 로그인 없이도, 로그인한 채(unknown)로도 그대로 연다. 정확히 그 주소 하나만이다', () => {
    expect(isPublicPath('/uis-phone')).toBe(true)
    expect(decideRoute({ path: '/uis-phone', signedIn: false, hospital: 'unknown', isAdmin: false })).toBeNull()
    expect(decideRoute(signedIn('/uis-phone', 'unknown'))).toBeNull()
    for (const path of ['/uis-phone/', '/uis-phone/x', '/uis-phones', '/Uis-Phone', '/erp']) {
      expect(isPublicPath(path), path).toBe(false)
      expect(decideRoute({ path, signedIn: false, hospital: 'unknown', isAdmin: false }), path).toBe('/login')
    }
  })
})
