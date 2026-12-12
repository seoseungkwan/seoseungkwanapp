import { useRef, useState } from 'react'
import { saveKakaoSettings, type KakaoSettingsPatch } from '@/lib/storage/kakao'
import type { KakaoSettings } from '@/types/kakao'

// 설정 카드마다 하나씩 쓰는 저장(spec kakao-alimtalk AC-11307.3). 준 칸만 보내고 저장된 설정을 화면에 준다. 저장하는 동안 또 부르면 하지 않는다

export type SaveState = 'idle' | 'busy' | 'done' | 'failed'

export function useSettingsSave(onSettings: (next: KakaoSettings) => void) {
  const [state, setState] = useState<SaveState>('idle')
  const busy = useRef(false)

  /** 되면 참. 던지지 않는다 */
  const save = async (patch: KakaoSettingsPatch): Promise<boolean> => {
    if (busy.current) return false
    busy.current = true
    setState('busy')
    try {
      onSettings(await saveKakaoSettings(patch))
      setState('done')
      return true
    } catch {
      setState('failed')
      return false
    } finally {
      busy.current = false
    }
  }

  return { state, save, clear: () => setState('idle') }
}
