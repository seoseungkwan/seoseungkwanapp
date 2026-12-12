import { compareVersions } from '@/lib/bridge/handshake'
import { ERP_HELPER } from '@/lib/bridge/versions'
import type { BridgeState, HelloResult } from '@/types/bridge'
import type { HelperGate } from '@/types/erp'

// 도우미 관문(specs/erp-tab design.md 7절 표, AC-11414.5). 통로 상태(useBridge)를 화면이 쓰는 여덟 가지로 줄인다.
// ready는 상태가 ready이고 판이 ERP_HELPER부터일 때뿐이고, 표에 없는 값은 모두 missing(막음)이다. 순수 함수

export type GateInput = {
  state: BridgeState
  hello: Pick<HelloResult, 'helperVersion'> | null
  helloError: string | null
}

export function helperGate({ state, hello, helloError }: GateInput): HelperGate {
  // hello가 오류로 끝나면 상태는 connecting에 머문다 → 찾는 중보다 먼저 본다
  if (helloError !== null) return 'error'
  switch (state) {
    case 'ready': {
      const version = hello?.helperVersion
      if (version === undefined) return 'missing'
      return compareVersions(version, ERP_HELPER) >= 0 ? 'ready' : 'old'
    }
    case 'update-helper':
      return 'old'
    case 'connecting':
      return 'wait'
    case 'asking':
      return 'ask'
    case 'not-allowed':
      return 'blocked'
    case 'busy':
      return 'busy'
    default:
      // no-helper · no-extension · disconnected · update-extension(바로 잇기에는 없음) · 모르는 이름
      return 'missing'
  }
}
