import { useState } from 'react'
import { isLive } from '@/lib/kakao/view'
import type { KakaoSettings } from '@/types/kakao'
import { dayLimitOf } from './model'
import { Card, Check, HINT, INPUT, LINE, SaveNote, Why } from './ui'
import { useSettingsSave } from './useSettingsSave'

// 설정 '안전장치'(spec kakao-alimtalk AC-11307.3 · AC-11307.4, 시안 ?s=set 넷째 칸). 시안에 [저장]이 없어 하루 건수는 칸을 떠나거나 Enter를 누르면 저장된다.
// '카톡이 실패하면 문자로 대신 보내기'는 바꿀 길이 없는 막힌 칸이다.
// '환자에게 보내기'를 켠 의원에는 문자로 대신 보내는 길이 없다고 적는다(spec kakao-fu-send, ADR-089)

export function SafeCard({ settings, onSettings }: { settings: KakaoSettings; onSettings(next: KakaoSettings): void }) {
  const live = isLive(settings)
  const { state, save, clear } = useSettingsSave(onSettings)
  const [draft, setDraft] = useState<string | null>(null)
  const [wrong, setWrong] = useState(false)

  const submit = async () => {
    if (draft === null) return
    const dayLimit = dayLimitOf(draft)
    setWrong(dayLimit === null)
    if (dayLimit === null) return
    if (dayLimit === settings.dayLimit || (await save({ dayLimit }))) setDraft(null)
  }

  return (
    <Card title="안전장치">
      <div className={`${LINE} text-small text-ink-2`}>
        <span>하루</span>
        <span className="w-18">
          <input
            type="text"
            inputMode="numeric"
            maxLength={5}
            autoComplete="off"
            aria-label="하루 건수"
            aria-invalid={wrong || undefined}
            readOnly={state === 'busy'}
            className={`${INPUT} text-right`}
            value={draft ?? String(settings.dayLimit)}
            onChange={(event) => {
              setDraft(event.target.value)
              setWrong(false)
              clear()
            }}
            onBlur={() => void submit()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
          />
        </span>
        <span>건을 넘으면 멈추고 알려 주기</span>
        {state === 'done' && <SaveNote state={state} />}
      </div>
      {wrong && <Why>1~1,000건으로 적어 주세요</Why>}
      {state === 'failed' && <SaveNote state={state} />}
      <div className={LINE}>
        <Check label="카톡이 실패하면 문자로 대신 보내기" checked={!live} />
        <span className={HINT}>{live ? '문자로 대신 보내지 않아요. 못 보낸 분은 [명단 복사]로 문자를 보내 주세요.' : '‘환자에게 보내기’가 열린 뒤에 쓰여요.'}</span>
      </div>
    </Card>
  )
}
