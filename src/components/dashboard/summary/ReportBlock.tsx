'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { DayPayload } from '@/types/payload'
import { longDate, reportSentence, todayView } from './view'

// 원장님 보고 문장 + [복사] — 연결 뒤 일별 현황 숫자 칸 아래 한 단락(dashboard-ux AC-2705.1, 앞 tab-frame REQ-317, design.md '원장님 보고 문장'·'복사',
// 시안 docs/mockups/dashboard-home/index.html 화면 3 + 메모 §3 '원장님 보고 문장', 문구는 메모 §4 그대로).
// 문장은 view.ts의 reportSentence(오늘 줄의 totals만)로 만든다 — 환자 이름·차트번호·처방 이름은 쓰지 않는다.
// 이름 줄은 "{오늘|M월 D일} 보고 문장" + 칩 "자동 집계 요약"이다 — 계산 틀로 만든 문장이라 AI 요약("Claude Opus 기반 분석")과 구분한다(dashboard-ux AC-2705.1).
// 문장은 h1이 아니라 body 크기 한 단락(첫 문장 조각 · 나머지 조각)이다. 숫자가 있는 화면의 h1은 머리 줄 "대시보드" 하나다(AC-2701.3).
// 복사 결과 문구는 이 파일 안에 둔다(로그인 화면 [주소 복사]와 같은 방식, 오류 번호가 없는 안내라 lib/errors.ts 틀에 맞지 않는다).
// selected(bit-dashboard AC-605.2·AC-605.4·AC-605.9)는 고른 날이다. 없으면 오늘이고, 지난 날짜면 문장의 "오늘"이 그 날 글자로 바뀐다.
// 그 지난 날 줄이 덜 끝났으면 reportSentence가 "…명까지 확인됐어요." 두 줄을 주고, [복사]도 그 두 줄이다

const NO_TODAY = { first: '오늘 받은 진료 자료가 아직 없어요', rest: '오늘 자료가 들어오면 이 자리에 보고 문장이 올라와요.' }
const NO_PAST_DAY = { first: '이 날은 진료 자료가 없어요', rest: '진료가 없었거나 비트에 접수 기록이 없는 날이에요.' }
// 의사랑 의원(uisarang-upload AC-8811.4, requirements.md '시안에 없어 이 명세가 정한 글'): 그날 줄이 없을 때만 두 글이 의사랑 글이다
const UIS_NO_TODAY = { first: '오늘 받은 진료 자료가 아직 없어요', rest: '오늘 엑셀을 올리면 이 자리에 보고 문장이 올라와요.' }
const UIS_NO_PAST_DAY = { first: '이 날은 진료 자료가 없어요', rest: '진료가 없었거나 그날 의사랑 엑셀을 아직 올리지 않은 날이에요.' }
const COPIED = '복사했어요'
const COPY_FAILED = '복사하지 못했어요. 문장을 길게 눌러 직접 복사해 주세요.'
const COPIED_MS = 2000

// 막힌 [복사]의 툴팁: 올림·초점에 보인다. 나타날 때만 투명 → 보임 + 아래 2px에서 제자리(150ms), 닫힐 때는 바로
const TOOLTIP = `${ds.layer} pointer-events-none invisible absolute right-0 bottom-full z-10 mb-1.5 translate-y-0.5 whitespace-nowrap px-2 py-1.5 text-caption font-medium text-ink opacity-0 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-hover:transition group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 group-focus-within:transition`

/**
 * uis: 의사랑 의원(uisarang-upload AC-8811.4). 그날 줄이 없을 때의 글만 바뀐다. 기본 거짓 = 지금 그대로.
 * 모양(ui-mockb AC-17204.1, 시안 .panel.report): 카드(패널) 하나 — 제목 줄(문서 아이콘 · 이름 · 칩 · [복사]) → 보고 문장(lead · 줄 28px, 첫 문장 card-title 19px) → 안심 줄.
 * 등장 늦춤(AC-17204.5 보고 590ms)은 놓는 쪽(DataBoard)이 감싸서 준다 — 칸은 글자·참거짓 같은 화면 값뿐이다(source.test AC-312.2)
 */
export function ReportBlock({ today, days, selected = today, uis = false }: { today: string; days: readonly DayPayload[]; selected?: string; uis?: boolean }) {
  const past = selected !== today
  const sentence = reportSentence(todayView(selected, days), past ? longDate(selected) : undefined)
  const shown = sentence ?? (past ? (uis ? UIS_NO_PAST_DAY : NO_PAST_DAY) : uis ? UIS_NO_TODAY : NO_TODAY)
  const [status, setStatus] = useState<'idle' | 'done' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const alive = useRef(false)
  const tipId = useId()

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (timer.current !== null) clearTimeout(timer.current)
    }
  }, [])

  // 성공 뒤 2초 되돌림 타이머. 새 결과(성공·실패)가 오면 먼저 지운다 — 남은 타이머가 실패 안내를 지우지 않게
  function clearTimer() {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }

  async function copy(text: string) {
    try {
      if (!navigator.clipboard) throw new Error('clipboard')
      await navigator.clipboard.writeText(text)
    } catch {
      if (!alive.current) return
      clearTimer()
      setStatus('failed')
      return
    }
    if (!alive.current) return
    clearTimer()
    setStatus('done')
    timer.current = setTimeout(() => {
      timer.current = null
      setStatus('idle')
    }, COPIED_MS)
  }

  const blocked = sentence === null
  // 지난 날은 앞으로 문장이 생기는 날이 아니라 툴팁 없이 단추만 막는다(시안 applyDay)
  const tip = blocked && !past

  return (
    <div className={`${ds.panel} px-6 pt-5.5 pb-5`}>
      <div className="flex min-h-7.5 items-center justify-between gap-3">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-card-title font-semibold text-ink">
          <Icon name="doc" size={21} className="shrink-0 text-accent" />
          {`${past ? longDate(selected) : '오늘'} 보고 문장`}
          <span className={ds.chip.neutral}>자동 집계 요약</span>
        </p>
        <span className="group relative inline-flex shrink-0">
          <button
            type="button"
            aria-disabled={blocked || undefined}
            aria-describedby={tip ? tipId : undefined}
            onClick={sentence === null ? undefined : () => void copy(sentence.full)}
            className={`${ds.button.secondarySmall} min-w-28 transition not-disabled:not-aria-disabled:active:translate-y-px`}
          >
            {status === 'done' ? (
              <>
                <Icon name="check" size={14} className="text-positive" />
                <span>{COPIED}</span>
              </>
            ) : (
              <>
                <Icon name="copy" size={14} className="text-ink-2" />
                <span>복사</span>
              </>
            )}
          </button>
          {tip && (
            <span id={tipId} role="tooltip" className={TOOLTIP}>
              문장이 생기면 복사할 수 있어요
            </span>
          )}
        </span>
      </div>

      {/* 한 단락: 첫 문장(600 ink) 다음에 나머지 문장. 큰 문장(h1·display)이 아니다 */}
      <p className="mt-3.25 max-w-[96%] text-lead leading-7 text-ink-2">
        <span className="text-card-title font-semibold text-ink">{shown.first}</span> <span>{shown.rest}</span>
      </p>

      <p className="mt-4.25 flex items-start gap-1.5 text-small text-muted">
        <Icon name="shield" size={14} className="mt-px shrink-0 text-positive" />
        <span>보고 문장은 숫자만 쓰고 환자 이름은 쓰지 않아요.</span>
      </p>

      {/* 복사 결과: 성공은 화면 읽기에만(단추 글자가 보인다), 실패·클립보드 없음은 보이는 안내 */}
      <p aria-live="polite" className="text-caption text-ink-2">
        {status === 'done' && <span className="sr-only">{COPIED}</span>}
        {status === 'failed' && <span className="mt-2 block">{COPY_FAILED}</span>}
      </p>
    </div>
  )
}
