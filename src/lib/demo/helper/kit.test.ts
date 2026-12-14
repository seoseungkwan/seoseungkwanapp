// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://n-medi.vercel.app/kakao" }
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { openAskLane } from '@/components/kakao/auto/askLane'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DemoPack } from '../types'
import { openDemoPage } from './kit.test.data'

// 뒤 묶음의 화면 시험이 기대는 도구를 확인한다: 진짜 화면 부품 → 체험 통로 → 진짜 Worker 코드 → 화면
const sent = vi.fn()
const pack: DemoPack = {
  tables: () => ({ kakao_templates: [{ id: 'k1', name: '전날 안내' }] }),
  bit: {
    'contact.targets': (args) => {
      sent(args.kind, args.ask)
      return { text: JSON.stringify({ v: 1, kind: 'kakao', do: 'ping', ok: true, code: null }) }
    },
  },
}

beforeAll(() => openDemoPage({ packs: [pack] }))

describe('AC-14005.1 화면 시험 도구', () => {
  it('AC-14005.1: 진짜 Worker가 묶음의 원본 답을 읽어 화면에 준다', async () => {
    const lane = openAskLane()
    expect((await lane.hello()).state).toBe('ready')
    expect(await lane.ask({ do: 'ping' })).toEqual({ ok: true, reply: { do: 'ping', ok: true, code: null } })
    expect(sent).toHaveBeenCalledWith('kakao', { do: 'ping' })
    lane.close()
  })

  it('AC-14003.2: 화면의 저장소 클라이언트가 묶음의 표를 읽는다', async () => {
    expect((await supabaseBrowser().from('kakao_templates').select('name')).data).toEqual([{ name: '전날 안내' }])
  })
})
