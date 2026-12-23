'use client'

import { useState, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { isEveningTime } from '@/lib/revisit/schedule'
import { cardSummary } from '@/lib/revisit/text'
import type { RevisitSchedule } from '@/lib/storage/revisitSync'
import type { RevisitPlan } from '@/types/revisit'
import { ActButton } from './bits'

// '언제 · 무엇을 넣나요' 카드(spec revisit-sync AC-9707.1 · AC-9707.2 · AC-9707.3 · 9절, 시안 whenCard()).
// 세 체크 상자 · 저녁 시각은 [저장]을 눌러야 들어간다(네 값만). 시각은 HH:MM(00:00~23:59)만, 아니면 [저장]이 aria-disabled.
// 저장이 안 되면 바꾼 값을 두고 오류 줄 E-REVISIT-SAVE, [취소]는 저장된 값으로. 보는 중이면 모두 aria-disabled이고 바뀌지 않는다.
// 저장하는 동안에도 체크 상자 · 시각 칸 · 단추가 aria-disabled이고 바뀌지 않는다(저장 중 바꾼 값이 버려지지 않게, 9절)

const FIELDS = ['이름', '휴대폰 번호', '주민번호 앞 7자리 (900101-1******)', '성별', '생일', '차트번호', '마지막 내원일', '보험 종류', '꼬리표'] as const

// 이름 200px + 남는 폭. 자리가 모자라면(폰) 내용이 저절로 이름 아래로 내려간다(specs/phone-app REQ-19313).
// 폭은 px로 적는다: rem이면 글자를 크게 해 둔 폰에서 이름 칸까지 커진다
const ROW = 'flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-line py-3'
const KEY = 'w-[200px] shrink-0 pt-1.5 text-small font-semibold text-ink'
const VALUE = 'grid min-w-0 flex-1 basis-[320px] gap-1.5 text-small text-ink-2'
const LINE = 'flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-1.5'
const HINT = 'text-caption text-muted'

const scheduleOf = (p: RevisitPlan): RevisitSchedule => ({ autoOn: p.autoOn, firstOpenOn: p.firstOpenOn, eveningOn: p.eveningOn, eveningAt: p.eveningAt })

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className={ROW}>
      <div className={KEY}>{name}</div>
      <div className={VALUE}>{children}</div>
    </div>
  )
}

function Check(props: { label: string; checked: boolean; locked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={`inline-flex items-center gap-2 text-small text-ink ${props.locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
      <span className={ds.checkboxWrap}>
        <input
          type="checkbox"
          className={ds.checkbox}
          checked={props.checked}
          aria-disabled={props.locked || undefined}
          onChange={(event) => props.onChange(event.target.checked)}
        />
        <Icon name="check" className={ds.checkboxMark} />
      </span>
      {props.label}
    </label>
  )
}

export function WhenCard(props: { plan: RevisitPlan; open: boolean; readOnly: boolean; onSave: (v: RevisitSchedule) => Promise<boolean> }) {
  const { readOnly } = props
  const saved = scheduleOf(props.plan)
  const [draft, setDraft] = useState<RevisitSchedule | null>(null)
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)
  const [failed, setFailed] = useState(false)
  const v = draft ?? saved
  const timeOk = isEveningTime(v.eveningAt)
  const locked = readOnly || saving
  const canSave = !locked && timeOk

  const change = (patch: Partial<RevisitSchedule>) => {
    if (locked) return
    setDraft({ ...v, ...patch })
    setDone(false)
  }
  const save = async () => {
    if (!canSave) return
    setSaving(true)
    setFailed(false)
    setDone(false)
    const ok = await props.onSave(v)
    setSaving(false)
    if (ok) {
      setDraft(null)
      setDone(true)
    } else {
      setFailed(true)
    }
  }
  const cancel = () => {
    if (locked) return
    setDraft(null)
    setFailed(false)
    setDone(false)
  }

  return (
    <details open={props.open} className="group grid gap-2.5 rounded-float border border-line px-4.5 py-3.5">
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-x-4 gap-y-1 [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-1.5 text-body font-semibold text-ink">
          언제 · 무엇을 넣나요
          <Icon name="chev" size={14} className="text-muted transition group-open:rotate-180" />
        </span>
        <span className={HINT}>{cardSummary(saved)}</span>
      </summary>
      <Row name="저절로 넣기">
        <div className={LINE}>
          <Check label="켜기" checked={v.autoOn} locked={locked} onChange={(on) => change({ autoOn: on })} />
        </div>
        <span className={HINT}>비트 PC에서 웹앱이 열려 있을 때만 넣어요. 화면에는 아무것도 뜨지 않아요.</span>
      </Row>
      <Row name="넣는 때">
        <div className={LINE}>
          <Check label="그날 처음 웹앱을 열 때" checked={v.firstOpenOn} locked={locked} onChange={(on) => change({ firstOpenOn: on })} />
          <span className={HINT}>지난번 넣은 다음 날부터 어제까지 온 분</span>
        </div>
        <div className={LINE}>
          <Check label="저녁" checked={v.eveningOn} locked={locked} onChange={(on) => change({ eveningOn: on })} />
          <span className="w-20">
            <input
              type="text"
              inputMode="numeric"
              maxLength={5}
              aria-label="저녁 넣기 시각"
              className={ds.input}
              value={v.eveningAt}
              readOnly={locked}
              aria-disabled={locked || undefined}
              aria-invalid={timeOk ? undefined : true}
              onChange={(event) => change({ eveningAt: event.target.value })}
            />
          </span>
          <span className={HINT}>오늘 온 분 · 그때 웹앱이 열려 있어야 해요(못 넣으면 다음 날 처음 열 때 넣어요)</span>
        </div>
        <div className={LINE}>
          <span>[지금 넣기]</span>
          <span className={HINT}>오늘 지금까지 온 분 · 언제든 눌러요</span>
        </div>
      </Row>
      <Row name="같이 넣는 분">
        <span>
          그날 오지 않았어도 <b className="font-semibold text-ink">꼬리표가 바뀐 분</b>(예: 오늘로 6달이 된 장기 미방문, F/U 날짜가 지난 분)도 같이 넣어요.
        </span>
      </Row>
      <Row name="보내는 칸">
        <div className="flex flex-wrap gap-1.5">
          {FIELDS.map((field) => (
            <span key={field} data-chip className={ds.chip.accent}>
              {field}
            </span>
          ))}
        </div>
        <span className={HINT}>보내지 않는 칸: 주민번호 뒤 6자리 · 주소 · 집 전화 · 차트 메모 · 진단 · 금액 · 마케팅 동의일(비트에 없어요)</span>
      </Row>
      <Row name="보험 맞춤">
        <span>
          비트 마지막 내원의 보험 → 리비짓: 일반 → 일반 · 국민건강보험 → 건강보험 · 보호1종 → 1종 · 보호2종 → 2종 · 자보 → 자보 · 산재 → 산재 · 공상 · 행려 → 없음
        </span>
      </Row>
      <Row name="빼는 분">
        <span>휴대폰 번호(010 · 011 · 016~019)가 없는 분은 리비짓이 받지 않아 넣지 않고 ‘뺀 분’으로 세요.</span>
      </Row>
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3.5">
        <ActButton on={canSave} onPress={() => void save()} className={ds.button.primarySmall} label="저장" />
        <ActButton on={!locked} onPress={cancel} className={ds.button.secondarySmall} label="취소" />
        <span className={HINT}>바꾼 것은 [저장]을 눌러야 들어가요</span>
        {done && <span className="text-small font-medium text-positive">저장했어요</span>}
      </div>
      {failed && <ErrorCard code="E-REVISIT-SAVE" />}
    </details>
  )
}
