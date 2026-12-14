import { useCallback, useEffect, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { loadCalendarSettings } from '@/lib/storage/calendar'
import { saveKakaoSettings } from '@/lib/storage/kakao'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { CalKind } from '@/types/calendar'
import type { KakaoKindMap, KakaoSettings, KakaoTemplate } from '@/types/kakao'
import { HINT, SELECT } from './ui'

// 문구 탭 아래 '진료 종류마다 보낼 문구'(spec kakao-alimtalk AC-11306.1, 시안 ?s=tmpl 아래 표). 종류는 예약 설정에서 읽는다.
// 고르면 바로 저장한다. kindMap은 한 칸(jsonb)이라 늘 통째로 간다 → 저장을 한 줄로 세우고, 앞 저장 중에 또 고르면 그 값 위에 얹어 마지막 것만 보낸다

const STAGES = ['pre', 'day'] as const
/** 예약 문구 셋(예정일 안내 둘은 환자 탭에서만 쓴다) */
const APPT_WORDS: readonly string[] = ['ok', 'pre', 'day']
const NONE = '' // '보내지 않음' → null

const picksOf = (map: KakaoKindMap, kind: string) => (Object.hasOwn(map, kind) ? map[kind]! : { pre: 'pre', day: 'day' })

type Props = {
  templates: readonly KakaoTemplate[]
  settings: KakaoSettings
  onSettings(next: KakaoSettings): void
  /** 예약 설정에서 읽은 종류 번호(아래 표에 나오는 것) */
  onKinds(ids: string[]): void
}

export function KindWords({ templates, settings, onSettings, onKinds }: Props) {
  const [kinds, setKinds] = useState<CalKind[] | 'loading' | 'failed'>('loading')
  /** 아직 저장이 끝나지 않은 고름(화면에 먼저 보인다) */
  const [held, setHeld] = useState<KakaoKindMap | null>(null)
  const [failed, setFailed] = useState(false)
  const latest = useRef<KakaoKindMap | null>(null)
  const queue = useRef(Promise.resolve())

  const read = useCallback(async () => {
    setKinds('loading')
    try {
      const { kinds: found } = await loadCalendarSettings(supabaseBrowser())
      setKinds(found)
      onKinds(found.map(({ id }) => id))
    } catch {
      setKinds('failed')
    }
  }, [onKinds])
  useEffect(() => void read(), [read])

  const map = held ?? settings.kindMap
  const hold = (next: KakaoKindMap | null) => {
    latest.current = next
    setHeld(next)
  }
  const pick = (kind: string, stage: (typeof STAGES)[number], value: string) => {
    const base = latest.current ?? settings.kindMap
    const next: KakaoKindMap = { ...base, [kind]: { ...picksOf(base, kind), [stage]: value === NONE ? null : value } }
    hold(next)
    setFailed(false)
    queue.current = queue.current.then(async () => {
      if (latest.current !== next) return // 뒤에 고른 것이 이 고름까지 함께 보낸다
      try {
        onSettings(await saveKakaoSettings({ kindMap: next }))
        if (latest.current === next) hold(null)
      } catch {
        if (latest.current !== next) return
        hold(null)
        setFailed(true)
      }
    })
  }

  const words = templates.filter(({ id, builtin }) => !builtin || APPT_WORDS.includes(id))
  return (
    <section aria-labelledby="kakao-kind-words" className="grid gap-3 border-t border-line pt-4">
      <div>
        <h2 id="kakao-kind-words" className="text-body font-semibold text-ink">
          진료 종류마다 보낼 문구
        </h2>
        <p className={HINT}>예약 탭의 종류와 같아요. 종류를 더하면 여기에도 생겨요.</p>
      </div>
      {kinds === 'failed' && (
        <div className="grid justify-items-start gap-3">
          <ErrorCard code="E-KAKAO-READ" />
          <button type="button" className={ds.button.secondary} onClick={() => void read()}>
            다시 불러오기
          </button>
        </div>
      )}
      {failed && <ErrorCard code="E-KAKAO-SAVE" />}
      {Array.isArray(kinds) && (
        <div className={ds.table.wrap}>
          <table className={`${ds.table.table} max-w-190`}>
            <thead>
              <tr>
                <th className={ds.table.th}>종류</th>
                <th className={ds.table.th}>전날 {settings.preAt}</th>
                <th className={ds.table.th}>당일 {settings.dayAt}</th>
              </tr>
            </thead>
            <tbody>
              {kinds.map(({ id, name }) => (
                <tr key={id} className={ds.table.row}>
                  <td className={`${ds.table.td} font-semibold`}>{name}</td>
                  {STAGES.map((stage) => (
                    <td key={stage} className={`${ds.table.td} py-1`}>
                      <select
                        aria-label={`${name} ${stage === 'pre' ? '전날' : '당일'}`}
                        className={SELECT}
                        value={picksOf(map, id)[stage] ?? NONE}
                        onChange={(event) => pick(id, stage, event.target.value)}
                      >
                        {words.map((word) => (
                          <option key={word.id} value={word.id}>
                            {word.name}
                          </option>
                        ))}
                        <option value={NONE}>보내지 않음</option>
                      </select>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
