import { Icon } from '@/components/common/Icon'
import type { KakaoSettings, KakaoTemplate } from '@/types/kakao'
import type { KakaoHelper } from '../useKakaoHelper'
import type { Solapi } from '../useSolapi'
import { ModeCard } from './settings/ModeCard'
import { SafeCard } from './settings/SafeCard'
import { SolapiCard } from './settings/SolapiCard'
import { TimeCard } from './settings/TimeCard'

// 안 탭 '설정'(spec kakao-alimtalk REQ-11307 · REQ-11308 · REQ-11323 · REQ-11326, 시안 ?s=ka0|ka, 원장만). 제목 · 안 탭은 KakaoScreen이 그린다.
// 칸 넷(settings/**, 솔라피 연결이 맨 위)이 저마다 저장하고 저장된 설정을 onSettings에 준다
export type SettingsPaneProps = {
  settings: KakaoSettings
  /** 시험 문자 · 시험 카톡의 {병원명} · {병원전화} */
  clinic: { name: string; tel: string | null }
  /** helper.bit 아니면 '비트 PC에서 도우미 0.21.0 이상이면 쓸 수 있어요'. 이 PC가 보내는 PC = helper.link?.pcTag === settings.pcTag(둘 다 있을 때) */
  helper: KakaoHelper
  /** 솔라피에 이어 둔 채널 · 문구(보내는 PC에서만 읽음) */
  solapi: Solapi
  /** 시험 카톡으로 고를 문구 · '통과한 문구' 줄의 수 */
  templates: KakaoTemplate[]
  /** [문구 고르기]가 가는 곳(문구 탭) */
  tmplHref: string
  onSettings(next: KakaoSettings): void
  /** 시험 문자 · 시험 카톡을 보낸 뒤 오늘 기록을 다시 읽는다 */
  refresh(): Promise<void>
}

export function SettingsPane({ settings, clinic, helper, solapi, templates, tmplHref, onSettings, refresh }: SettingsPaneProps) {
  return (
    <div className="grid gap-4">
      <SolapiCard settings={settings} helper={helper} solapi={solapi} templates={templates} tmplHref={tmplHref} onSettings={onSettings} />
      <ModeCard settings={settings} clinic={clinic} helper={helper} templates={templates} onSettings={onSettings} refresh={refresh} />
      <TimeCard settings={settings} onSettings={onSettings} />
      <SafeCard settings={settings} onSettings={onSettings} />
      <div className="flex items-start gap-2 rounded-control border border-warning/30 bg-warning-soft px-3 py-2 text-small text-ink">
        <Icon name="lock" className="mt-0.5 shrink-0 text-warning" />
        <span>
          환자 휴대폰 번호는 <b className="font-semibold">웹앱 서버에 저장하지 않아요</b>. 접수 PC 도우미가 비트에서 찾아 솔라피로 바로 보내요. 비트에는 아무것도 쓰지 않아요.
        </span>
      </div>
    </div>
  )
}
