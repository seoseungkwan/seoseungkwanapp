// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { KakaoHelper } from '@/components/kakao/useKakaoHelper'
import { readKakaoReply } from '@/lib/kakao/reply'
import type { SendRow } from '@/lib/patients/kakaoSend'
import type { KakaoAsk, KakaoTemplate } from '@/types/kakao'
import { useKakaoSend } from './useKakaoSend'

// 갔는지 모르는 카톡이 끝까지 '모름'으로 적히는지 본다(spec kakao-fu-send AC-15003.6): 도우미 답 글(helper KakaoPatient.test.cs UnclearAfterPost와 같은 글)
// → lib/kakao/reply → useKakaoSend → lib/storage/kakao report → kakao_report에 가는 값. 흉내는 도우미 글과 서버(rpc)뿐이다.
// 그 값(안 닿음 · 종류 null · E-KAKAO-NET)이 'unsure'가 되고 다시 차지되지 않는 것은 supabase/kakaoSend.rls.test.ts AC-15002.2가 증명한다. 이름 · 번호는 지어낸 것이다

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ rpc }) }))

const PC = 'a'.repeat(16)
const ID = '00000000-0000-4000-8000-000000000001'
const DAY = '2026-12-16'
const TALK = { channelId: 'KA01PF1', title: null, sub: null, vars: { 환자명: '환자명' } }
const FU: KakaoTemplate = { id: 'fu', name: '진료 예정일 안내', body: '{환자명}님', solapiId: 'KA01TP1', talk: TALK, builtin: true, sort: 1 } as KakaoTemplate
const TAKEN = {
  id: ID, person: 'c:2204', chart: '2204', name: null, day: DAY, stage: 'send', start_min: null, kinds: null, template: 'fu', due_at: '2026-12-15T05:20:00+00:00',
  state: 'going', why: null, msg_type: null, code: null, done_at: null, appt_id: null, body: FU.body, solapi_id: FU.solapiId, talk: TALK,
}
const row = (chart: string, over: Partial<SendRow> = {}): SendRow => ({ src: 'fu', key: `c:${chart}|${DAY}`, keys: [chart], name: '박가상', chart, phone: '010-****-8888', mobile: true, day: DAY, time: '', kind: '', note: '', why: null, ...over })

async function sendWith(text: string, rows = [row('2204'), row('3120')]) {
  rpc.mockReset().mockImplementation(async (name: string, args: { p_chart?: string }) => ({ data: name === 'kakao_send_claim' ? { ...TAKEN, chart: args.p_chart, person: `c:${args.p_chart}` } : true, error: null, status: 200 }))
  const ask = vi.fn(async (what: KakaoAsk) => {
    const reply = readKakaoReply(what.do, JSON.parse(text))
    return reply === null ? { ok: false, code: 'E-BRIDGE-BAD-REPLY' } : { ok: true, reply }
  })
  const helper: KakaoHelper = { bit: true, talk: true, patient: true, link: { linked: true, pcTag: PC, sender: null, test: null, sentToday: 0 }, phones: null, ask: ask as unknown as KakaoHelper['ask'], look: () => {} }
  const onStep = vi.fn()
  const { result } = renderHook(() => useKakaoSend({ helper, settings: { pcTag: PC }, clinic: { name: '가나의원', tel: null } }, onStep))
  await act(() => result.current.start({ template: FU, rows }))
  const of = (name: string) => rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args)
  return { claims: of('kakao_send_claim'), reports: of('kakao_report'), asks: ask.mock.calls.length, steps: onStep.mock.calls.map(([step]) => step), result: result.current.result }
}
const helperText = (code: string) => `{"v":1,"kind":"kakao","do":"patient","sent":false,"arrived":false,"type":"ATA","code":"${code}"}`

afterEach(cleanup)

describe('AC-15003.6 도우미 답 → 서버에 적는 값', () => {
  it.each([
    ['POST 뒤 갔는지 모름', helperText('E-KAKAO-NET')],
    ['못 읽는 답', '{"v":1}'],
  ])('AC-15003.6 %s이면 종류 null · E-KAKAO-NET으로 적고(DB가 unsure로 둔다) 다음 분은 차지하지 않는다', async (_why, text) => {
    const { claims, reports, asks, steps, result } = await sendWith(text)
    expect(reports).toEqual([{ p_id: ID, p_pc: PC, p_arrived: false, p_type: null, p_code: 'E-KAKAO-NET' }])
    expect([claims.length, asks]).toEqual([1, 1])
    expect(steps).toMatchObject([{ sent: false, line: { chart: '2204', state: 'unsure', code: 'E-KAKAO-NET' } }])
    expect(result).toMatchObject({ sent: 0, left: 1 })
  })

  it('AC-15003.6 POST 전에 멈춘 것(E-KAKAO-FAILED)은 모름이 아니라 실패로 적는다', async () => {
    const { reports, steps } = await sendWith(helperText('E-KAKAO-FAILED'))
    expect(reports).toEqual([{ p_id: ID, p_pc: PC, p_arrived: false, p_type: null, p_code: 'E-KAKAO-FAILED' }])
    expect(steps).toMatchObject([{ line: { state: 'fail' } }])
  })
})

describe('AC-15403.1 줄마다 자기 종류', () => {
  it('AC-15403.1 한 묶음에서 줄마다 그 줄의 종류로 차지한다', async () => {
    const { claims, result } = await sendWith(helperText('E-KAKAO-NOTALK'), [row('2204', { src: 'res' }), row('3120', { src: 'recall' }), row('2204')])
    expect(claims.map(({ p_src, p_chart }) => [p_src, p_chart])).toEqual([['res', '2204'], ['recall', '3120'], ['fu', '2204']])
    expect(result).toMatchObject({ noTalk: 3, added: { sent: 0, noTalk: 0 } })
  })
})
