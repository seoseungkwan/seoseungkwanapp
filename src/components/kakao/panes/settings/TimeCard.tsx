import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { KakaoSettings } from '@/types/kakao'
import { sendTimeOf } from './model'
import { Card, Check, HINT, INPUT, KEY, LINE, SaveNote, Why } from './ui'
import { useSettingsSave } from './useSettingsSave'

// 설정 '보낼 시간'(spec kakao-alimtalk AC-11307.3, 시안 ?s=set 둘째 칸). 시각 둘과 확정 안내 체크는 [저장]을 눌러야 들어간다.
// 이미 만든 줄의 시각은 DB가 그대로 둔다. 시각은 글로 적는다(크롬의 시각 칸은 '오후 08:00'으로 보여 시안과 다르다)

type Draft = Pick<KakaoSettings, 'preAt' | 'dayAt' | 'confirmDefault'>

const TIMES = [
  { key: 'preAt', label: '전날' },
  { key: 'dayAt', label: '당일' },
] as const

export function TimeCard({ settings, onSettings }: { settings: KakaoSettings; onSettings(next: KakaoSettings): void }) {
  const { state, save, clear } = useSettingsSave(onSettings)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [wrong, setWrong] = useState(false)
  const now = draft ?? settings

  const change = (patch: Partial<Draft>) => {
    if (state === 'busy') return
    setDraft({ preAt: now.preAt, dayAt: now.dayAt, confirmDefault: now.confirmDefault, ...patch })
    setWrong(false)
    clear()
  }
  const submit = async () => {
    const [preAt, dayAt] = [sendTimeOf(now.preAt), sendTimeOf(now.dayAt)]
    setWrong(preAt === null || dayAt === null)
    if (preAt !== null && dayAt !== null && (await save({ preAt, dayAt, confirmDefault: now.confirmDefault }))) setDraft(null)
  }

  return (
    <Card title="보낼 시간">
      <div className={LINE}>
        {TIMES.map(({ key, label }) => (
          <label key={key} className={`${KEY} inline-flex items-center gap-3 not-first:ml-3`}>
            {label}
            <span className="w-22 font-normal">
              <input
                type="text"
                inputMode="numeric"
                maxLength={5}
                autoComplete="off"
                aria-label={label}
                aria-invalid={(wrong && sendTimeOf(now[key]) === null) || undefined}
                className={INPUT}
                value={now[key]}
                onChange={(event) => change({ [key]: event.target.value })}
              />
            </span>
          </label>
        ))}
        <span className={HINT}>한국 시간이에요. 바꾸면 그 뒤에 새로 넣는 예약부터 써요.</span>
      </div>
      <Check label="예약을 넣을 때 ‘확정 안내’를 처음부터 켜 두기" checked={now.confirmDefault} onChange={(on) => change({ confirmDefault: on })} />
      {wrong && <Why>시각은 06:00~22:00으로 적어 주세요</Why>}
      <div className={LINE}>
        <button type="button" aria-busy={state === 'busy' || undefined} className={ds.button.primary} onClick={() => void submit()}>
          저장
        </button>
        {state === 'done' && <SaveNote state={state} />}
      </div>
      {state === 'failed' && <SaveNote state={state} />}
    </Card>
  )
}
