import { describe, expect, it } from 'vitest'
import { makeWorld } from './world'
import { clearDemoCookie, DEMO_COOKIE, DEMO_EMAIL, DEMO_HOSPITAL, DEMO_STORE_PREFIX, demoCookie, isDemoCookie, isDemoInstalled, markDemoInstalled, readDemo } from './mode'

describe('AC-14001.2 체험 쿠키', () => {
  it('AC-14001.2: Path=/ · SameSite=Lax · Secure이고 만료가 없는 세션 쿠키다', () => {
    expect(demoCookie()).toBe('ssk_demo=1; Path=/; SameSite=Lax; Secure')
    expect(demoCookie()).not.toMatch(/Max-Age|Expires/i)
  })

  it('AC-14001.2: 지우는 글은 같은 속성에 Max-Age=0이다', () => {
    expect(clearDemoCookie()).toBe('ssk_demo=; Path=/; SameSite=Lax; Secure; Max-Age=0')
  })

  it('AC-14001.6: 값이 정확히 1일 때만 체험이다', () => {
    expect(isDemoCookie('1')).toBe(true)
    for (const bad of [undefined, null, '', '0', '11', 'true', ' 1']) expect(isDemoCookie(bad)).toBe(false)
  })

  it('AC-14001.6: 쿠키 글에서 이름이 똑같은 것만 읽는다', () => {
    expect(readDemo(`a=b; ${DEMO_COOKIE}=1; c=d`)).toBe(true)
    expect(readDemo('')).toBe(false)
    expect(readDemo('x_ssk_demo=1; ssk_demo2=1')).toBe(false)
    expect(readDemo('ssk_demo=2')).toBe(false)
  })
})

describe('AC-14002.1 체험 병원', () => {
  it('AC-14002.1: 이름과 메일은 정해 둔 지어낸 값이다', () => {
    expect(DEMO_HOSPITAL.name).toBe('샘플정형외과의원 · 체험판')
    expect(DEMO_HOSPITAL.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(DEMO_EMAIL).toBe('sample@example.com')
    expect(DEMO_STORE_PREFIX).toBe('ssk-demo:')
  })

  it('AC-14003.6: 설치했다고 적기 전에는 체험 통로가 아니다', () => {
    expect(isDemoInstalled()).toBe(false)
    markDemoInstalled()
    expect(isDemoInstalled()).toBe(true)
  })

  it('AC-14006.2: 세계 뼈대는 오늘 날짜를 그대로 들고 있다', () => {
    const w = makeWorld('2026-12-14')
    expect(w.today).toBe('2026-12-14')
    expect(w.visitsOn('2026-12-13')).toEqual([]) // 일요일
    expect(w.patient('없는 번호')).toBeNull()
  })
})
