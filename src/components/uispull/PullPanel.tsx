'use client'

import type { ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ds } from '@/components/ui/classes'
import { monthDay, spanText } from '@/lib/erp/uisRuns'
import { boxMark, Caution, CloseButton, LEAD, NoticeBox, Progress, Steps, Sum, Updating } from './parts'
import { filledTo, savedWhen } from './pick'
import type { PullView } from './PullContext'

// 자료 불러오기 알림 상자(spec uis-helper AC-18112.4 ~ .6 · AC-18113.3 · AC-18110.4, 승인 시안 pullPanel). 날짜 · 숫자 · 처방 이름만 보인다

export type PullPanelProps = {
  view: PullView
  /** 새로 불러올 수 없는 곳: 도우미 없는 원장 PC(owner) · 보는 중인 관리자(admin) */
  away: 'owner' | 'admin' | null
  /** 도우미가 새 판으로 바뀌는 중 */
  updating: { from: string | null; to: string | null } | null
  today: string
  /** 서버 숫자가 마지막으로 올라온 때 */
  savedAt: string | null
  onStop(): void
  onResume(): void
  onClose(): void
  onRetryPublish(): void
  onReach(): void
  onBooks(): void
  onHelper(): void
}

type StepKey = 'visits' | 'income' | 'rx' | 'rsv' | 'book' | 'publish'
const STEPS: readonly (readonly [StepKey, string, string])[] = [
  ['visits', '환자 수', '내원일별환자현황'],
  ['income', '매출', '일일수입통계'],
  ['rx', '처방', '기간별처방통계'],
  ['rsv', '예약', '예약환자통계'],
  ['book', '새 엑셀 만들기', '환자 정보는 빼고 합계만 담아요'],
  ['publish', '서버에 올리기', '사용자와 관리자가 볼 수 있어요'],
]
const SHEET = { dayppl: '환자 목록', paid: '환자별 수납', paysum: '매출 합계' } as const
const TITLE_RUN = '의사랑에서 자료를 불러오고 있어요'
/** 엑셀 받기가 막대의 이만큼이고, 나머지는 새 엑셀 · 올리기 */
const PULL_PART = 94

export function PullPanel(props: PullPanelProps) {
  const { view, away, updating, today } = props
  if (updating !== null) return <Updating {...updating} />
  switch (view.kind) {
    case 'run':
      return <Running {...props} view={view} />
    case 'done':
      return <Done {...props} view={view} />
    case 'stopped':
      return <Stopped {...props} view={view} />
    default:
      return away === null ? null : <Away {...props} away={away} today={today} />
  }
}

type Of<K extends PullView['kind']> = PullPanelProps & { view: Extract<PullView, { kind: K }> }

function Running({ view: { span, progress }, today, onStop }: Of<'run'>) {
  const at = progress === null ? 0 : STEPS.findIndex(([key]) => key === progress.step)
  const saving = progress?.step === 'book' || progress?.step === 'publish'
  const pct = progress === null || progress.filesTotal === 0 ? 0 : saving ? PULL_PART + (progress.step === 'publish' ? 3 : 1) : Math.min(PULL_PART, Math.floor((progress.files / progress.filesTotal) * PULL_PART))
  return (
    <NoticeBox
      icon={<ReadSpin />}
      title={TITLE_RUN}
      chip={<span className={ds.chip.accent}>{spanText(span, today)}</span>}
      actions={
        <>
          <span className="text-small text-ink-2 tabular-nums">{progress === null ? '준비하는 중' : `엑셀 ${progress.files}/${Math.max(progress.files, progress.filesTotal)}개 · ${pct}%`}</span>
          {!saving && (
            <button type="button" className={ds.button.compact} onClick={onStop}>
              멈추기
            </button>
          )}
        </>
      }
    >
      <Progress label={TITLE_RUN} pct={pct} />
      {!saving && (
        <div className="mt-3">
          <Caution>끝날 때까지 이 PC의 마우스와 키보드를 쓰지 말아 주세요. 의사랑 도우미가 의사랑 통계 화면을 대신 누르고 있어요.</Caution>
        </div>
      )}
      <Steps
        className="grid-cols-3"
        at={at}
        started={progress !== null}
        steps={STEPS.map(([, name, sub], i) => ({ name, sub: progress !== null && i === at && progress.total > 0 ? `${sub} · ${progress.done}/${progress.total}` : sub }))}
      />
    </NoticeBox>
  )
}

function Done({ view, today, onClose, onReach, onBooks, onRetryPublish }: Of<'done'>) {
  const { span, days, files, cards, gaps, rsv, publish } = view
  const ok = publish === 'ok'
  const missed = [
    gaps.rx.length > 0 && `못 읽은 처방: ${gaps.rx.map((rx) => rx.name || rx.code).join(', ')}. 이 처방이 든 숫자는 적게 나올 수 있어요.`,
    gaps.sheets.length > 0 && `못 받은 표: ${gaps.sheets.map((gap) => `${monthDay(gap.day)} ${SHEET[gap.kind]}`).join(', ')}. 다시 받으려면 그 날을 골라 '이미 불러온 날도 다시 받기'를 켜 주세요.`,
    !rsv && '예약은 받지 못했어요.',
  ].filter((text) => text !== false)
  return (
    <NoticeBox
      icon={boxMark('check')}
      title="의사랑 자료를 불러왔어요"
      chip={<span className={ds.chip.positive}>{spanText(span, today)}</span>}
      actions={
        <>
          <button type="button" className={ds.link} onClick={onReach}>
            어디까지 보이나요?
          </button>
          <button type="button" className={ds.button.compact} onClick={onBooks}>
            <Icon name="doc" size={15} className="shrink-0" />
            올린 엑셀 보기
          </button>
          <CloseButton onClick={onClose} />
        </>
      }
    >
      <dl className="mt-4 grid grid-cols-4 gap-3">
        <Sum name="새로 불러온 진료일" value={`${days}일`} />
        <Sum name="받은 엑셀 · 읽고 바로 지웠어요" value={`${files}개`} />
        {cards !== null && (
          <>
            <Sum name={`채워진 통계 카드 (모두 ${cards.all}개)`} value={`${cards.filled}개`} tone="text-positive" />
            <Sum name="의사랑 자료가 더 필요한 카드" value={`${cards.need}개`} tone={cards.need > 0 ? 'text-warning' : undefined} />
          </>
        )}
      </dl>
      {missed.length > 0 && (
        <ul className="mt-3 grid list-none gap-1 rounded-control border border-warning-edge bg-warning-soft px-3.5 py-2.5 text-body text-warning">
          {missed.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Way icon="chart" name="대시보드 · 통계" chip={ok ? <span className={ds.chip.accent}>서버에 올림</span> : <span className={ds.chip.negative}>올리지 못했어요</span>}>
          {ok ? (
            '환자 정보를 뺀 새 엑셀만 올렸어요. 이 병원 사용자와 관리자가 어느 PC에서나 볼 수 있어요.'
          ) : (
            <span className="flex flex-wrap items-center justify-between gap-2">
              이 PC에서는 그대로 볼 수 있어요. 다른 PC에서는 아직 안 보여요.
              <button type="button" className={ds.button.compact} onClick={onRetryPublish}>
                다시 올리기
              </button>
            </span>
          )}
        </Way>
        <Way icon="shield" name="나머지 기능" chip={<span className={ds.chip.positive}>이 PC에서만</span>}>
          장기 미방문 · 정기 주사 · 예약 문자 명단과 재고를 바로 쓸 수 있어요. 이름과 전화번호는 서버에 올리지 않아요.
        </Way>
      </div>
    </NoticeBox>
  )
}

function Way({ icon, name, chip, children }: { icon: 'chart' | 'shield'; name: string; chip: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-tile border border-line px-4 py-3">
      <div className="flex items-center gap-2">
        {boxMark(icon)}
        <b className="text-body font-semibold text-ink">{name}</b>
        {chip}
      </div>
      <div className="mt-1.5 text-small text-ink-2">{children}</div>
    </div>
  )
}

function Stopped({ view: { span, left, code }, today, onResume, onClose }: Of<'stopped'>) {
  const again = (label: string) => (
    <>
      <button type="button" className={ds.button.primary} onClick={onResume}>
        {label}
      </button>
      <CloseButton onClick={onClose} />
    </>
  )
  if (code === 'E-AUTO-UIS-LOGIN') {
    return (
      <NoticeBox icon={boxMark('alert')} title="의사랑 통계에 로그인해 주세요" actions={again('로그인했어요. 다시 불러오기')}>
        <p className={LEAD}>이 PC에서 의사랑 통계 프로그램을 켜고 로그인한 다음 눌러 주세요. 비밀번호는 저장하지 않아서 대신 로그인할 수 없어요.</p>
      </NoticeBox>
    )
  }
  const day = filledTo(span, left)
  const moved = code === 'E-AUTO-NOT-IDLE'
  const text = [moved && '다른 사람이 마우스를 움직여서 멈췄어요.', '받은 날은 그대로 있어요.', left !== null && `남은 날은 ${spanText(left, today)}이에요.`].filter(Boolean).join(' ')
  return (
    <NoticeBox icon={boxMark('stop')} title="불러오다가 멈췄어요" chip={day === null ? undefined : <span className={ds.chip.warning}>{`${monthDay(day)}까지 채웠어요`}</span>} actions={again('이어서 불러오기')}>
      <p className={LEAD}>{text}</p>
      {code !== null && !moved && (
        <div className="mt-3">
          <ErrorCard code={code} />
        </div>
      )}
    </NoticeBox>
  )
}

function Away({ away, savedAt, today, onBooks, onHelper }: PullPanelProps & { away: 'owner' | 'admin' }) {
  const when = savedWhen(savedAt, today)
  return (
    <NoticeBox
      icon={boxMark('monitor')}
      title="의사랑 PC에서 올린 숫자를 보고 있어요"
      chip={when === null ? undefined : <span className={ds.chip.positive}>{when}</span>}
      actions={
        <>
          {away === 'owner' && (
            <button type="button" className={ds.link} onClick={onHelper}>
              의사랑 도우미 받기
            </button>
          )}
          <button type="button" className={ds.button.compact} onClick={onBooks}>
            <Icon name="doc" size={15} className="shrink-0" />
            올린 엑셀 보기
          </button>
        </>
      }
    >
      <p className={LEAD}>
        새로 불러오기는 의사랑 통계가 있는 PC에서만 할 수 있어요. 거기서 불러온 대시보드와 통계는 여기서도 보여요. 환자 명단은 의사랑 PC에서만 보여요.
        {away === 'owner' && ' 이 PC가 의사랑 PC라면 의사랑 도우미를 한 번만 깔아 주세요.'}
      </p>
    </NoticeBox>
  )
}
