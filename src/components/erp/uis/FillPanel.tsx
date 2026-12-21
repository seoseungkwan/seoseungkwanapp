'use client'

import { useId, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ds } from '@/components/ui/classes'
import type { UisLink } from '@/components/uispull/UisDoorContext'
import { dayText, spanText, type FillResult } from '@/lib/erp/uisRuns'
import type { DateRange } from '@/types/dates'
import type { UisState } from '@/types/uisDoor'
import type { UisFillHook } from './useUisFill'

// [마감하기] 맨 위 알림 상자(spec uis-helper AC-18114.2 · .6, 승인 시안 erpPanel). 도는 중 · 끝 · 멈춤 · 로그인 · 도우미 없음 · 새 판

const STEPS: readonly (readonly [string, string])[] = [
  ['의사랑 엑셀 받기', '치료별 건수 · 매출 · 환자'],
  ['숫자 세기', '코드 설정대로'],
  ['ERP 창 열기', '따로 연 크롬 창'],
  ['칸 채우기', '업무일지 1 · 2'],
  ['저장 확인', '저장됐는지 봐요'],
]
const LEAD = 'mt-2.5 text-small text-ink-2'

type BoxProps = { icon: ReactNode; title: string; chip?: ReactNode; actions?: ReactNode; children?: ReactNode }
function Box({ icon, title, chip, actions, children }: BoxProps) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={`${ds.panel} px-6 py-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          {icon}
          <h2 id={id} className={ds.panelTitle}>
            {title}
          </h2>
          {chip}
        </div>
        {actions !== undefined && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

const mark = (name: 'check' | 'stop' | 'alert' | 'monitor') => <Icon name={name} size={18} className="shrink-0 text-accent" />

export function FillPanel({ fill, link, onHelper }: { fill: UisFillHook; link: UisLink; onHelper(): void }) {
  const { phase, today, error } = fill
  return (
    <>
      {error !== null && <ErrorCard code={error} />}
      {phase.kind === 'update' && <Updating from={link.version} to={link.status?.update.version ?? null} />}
      {phase.kind === 'gate' && <Gate link={link} onHelper={onHelper} />}
      {phase.kind === 'other' && (
        <Box icon={<ReadSpin />} title={phase.busy === 'pull' ? '자료를 불러오는 중이에요' : '의사랑 코드를 받는 중이에요'}>
          <p className={LEAD}>끝난 뒤에 ERP에 채울 수 있어요.</p>
        </Box>
      )}
      {phase.kind === 'starting' && <Running title={spanText(phase.span, today)} run={null} onStop={fill.stop} />}
      {phase.kind === 'run' && <Running title={spanText(phase.run, today)} run={phase.run} onStop={fill.stop} />}
      {phase.kind === 'end' && <Ended fill={fill} span={phase.span} result={phase.result} />}
    </>
  )
}

const TITLE_RUN = 'ERP 마감일지를 채우고 있어요'

function Running({ title, run, onStop }: { title: string; run: UisState['erp']['run']; onStop(): Promise<void> }) {
  const pct = run === null ? 0 : run.pct
  return (
    <Box
      icon={<ReadSpin />}
      title={TITLE_RUN}
      chip={<span className={ds.chip.accent}>{title}</span>}
      actions={
        <>
          <span className="text-small text-ink-2 tabular-nums">{pct}%</span>
          <button type="button" className={ds.button.compact} onClick={() => void onStop()}>
            멈추기
          </button>
        </>
      }
    >
      <div role="progressbar" aria-label={TITLE_RUN} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="mt-4 h-2 overflow-clip rounded-control bg-line">
        <div className="h-full rounded-control bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-3 flex items-center gap-2 rounded-control border border-warning-edge bg-warning-soft px-3.5 py-2.5 text-body font-medium text-warning">
        <Icon name="alert" className="shrink-0" />
        끝날 때까지 이 PC의 마우스와 키보드를 쓰지 말아 주세요. 의사랑 도우미가 대신 누르고 있어요.
      </p>
      {run !== null && run.from !== run.to && <p className={LEAD}>{`지금 ${dayText(run.day)} 채우는 중이에요.`}</p>}
      <ol className="mt-3 grid list-none grid-cols-5 gap-x-6">
        {STEPS.map(([name, sub], i) => {
          const at = run === null ? 0 : run.step - 1
          const now = i === at
          const look = i < at ? 'border-positive-edge bg-positive-soft text-positive' : now ? 'border-accent text-accent' : 'border-line-strong text-muted'
          return (
            <li key={name} aria-current={now && run !== null ? 'step' : undefined} className="flex min-w-0 items-start gap-2.5 border-t border-line pt-3">
              <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full border text-caption tabular-nums ${look}`}>
                {i < at ? <Icon name="check" size={14} /> : i + 1}
              </span>
              <div className="min-w-0">
                <b className={`block text-body font-medium ${now ? 'text-accent' : 'text-ink'}`}>{name}</b>
                <span className="mt-0.5 block text-small text-ink-2">{sub}</span>
              </div>
            </li>
          )
        })}
      </ol>
    </Box>
  )
}

function Ended({ fill, span, result }: { fill: UisFillHook; span: DateRange; result: FillResult }) {
  const { kind, filled, cells, skipped, failed, why } = result
  const close = (
    <button type="button" aria-label="닫기" className={ds.iconButton} onClick={fill.dismiss}>
      <Icon name="x" />
    </button>
  )
  const openErp = (
    <button type="button" className={ds.button.compact} onClick={() => void fill.openWindow()}>
      ERP 창 열기
    </button>
  )
  const again = (label: string) => (
    <button type="button" className={ds.button.primarySmall} onClick={() => void fill.start(span)}>
      {label}
    </button>
  )
  const saved = filled > 0 ? `${filled}일은 채우고 저장했어요. ` : ''
  switch (kind) {
    case 'login':
      return (
        <Box icon={mark('alert')} title="로그인이 필요해요" actions={<>{openErp}{again('로그인했어요. 채우기')}{close}</>}>
          <p className={LEAD}>{saved}의사랑 통계와 ERP 창에 한 번씩 로그인해 주세요. 비밀번호는 저장하지 않아요.</p>
        </Box>
      )
    case 'stopped':
      return (
        <Box icon={mark('stop')} title="채우다가 멈췄어요" chip={filled === 0 ? <span className={ds.chip.warning}>저장 안 함</span> : undefined} actions={<>{again('다시 채우기')}{close}</>}>
          <p className={LEAD}>{filled === 0 ? 'ERP에는 아무것도 저장하지 않았어요. 처음부터 다시 채우면 돼요.' : `${saved}남은 날은 다시 채우면 돼요.`}</p>
        </Box>
      )
    case 'failed':
      return (
        <Box icon={mark('alert')} title="ERP 마감일지를 채우지 못했어요" actions={<>{openErp}{again('다시 채우기')}{close}</>}>
          {why !== null && <p className={LEAD}>{why}</p>}
        </Box>
      )
    case 'done':
      return (
        <Box
          icon={mark('check')}
          title={filled > 0 ? 'ERP 마감일지를 채우고 저장했어요' : '채울 날이 없었어요'}
          chip={<span className={ds.chip.positive}>{spanText(span, fill.today)}</span>}
          actions={<>{openErp}{close}</>}
        >
          <dl className="mt-4 grid grid-cols-4 gap-3">
            <Sum name="채운 날" value={`${filled}일`} tone="text-positive" />
            <Sum name="채운 칸" value={`${cells}개`} />
            <Sum name="건너뛴 날" value={`${skipped}일`} />
            <Sum name="못 채운 날" value={`${failed}일`} tone={failed > 0 ? 'text-negative' : undefined} />
          </dl>
          {why !== null && <p className={LEAD}>{why}</p>}
        </Box>
      )
  }
}

function Sum({ name, value, tone = 'text-ink' }: { name: string; value: string; tone?: string }) {
  return (
    <div className="flex flex-col-reverse rounded-tile border border-line px-4 py-3">
      <dt className="text-small text-ink-2">{name}</dt>
      <dd className={`text-subtitle font-semibold tabular-nums ${tone}`}>{value}</dd>
    </div>
  )
}

function Updating({ from, to }: { from: string | null; to: string | null }) {
  return (
    <Box
      icon={<ReadSpin />}
      title="의사랑 도우미를 새 판으로 바꾸고 있어요"
      chip={from !== null && to !== null && from !== to ? <span className={ds.chip.accent}>{`${from} → ${to}`}</span> : undefined}
      actions={<span className="text-small text-ink-2">누를 것은 없어요</span>}
    >
      <p className={LEAD}>비트 도우미처럼 저절로 받아서 바꿔요. 채우거나 불러오는 중이면 끝난 뒤에 바꿔요. 새 판이 안 켜지면 앞 판으로 저절로 돌아가요.</p>
    </Box>
  )
}

function Gate({ link, onHelper }: { link: UisLink; onHelper(): void }) {
  const waiting = (title: string, text?: string) => (
    <Box icon={<ReadSpin />} title={title}>
      {text !== undefined && <p className={LEAD}>{text}</p>}
    </Box>
  )
  switch (link.state) {
    case 'ready':
    case 'connecting':
      return waiting('의사랑 도우미를 찾는 중이에요')
    case 'asking':
      return waiting('의사랑 도우미를 찾는 중이에요', '크롬이 물으면 [허용]을 눌러 주세요.')
    case 'disconnected':
      return waiting('의사랑 도우미와 잠시 끊겼어요', '저절로 다시 이어요. 도우미가 새 판으로 바뀌는 중일 수 있어요.')
    case 'old-helper':
      return waiting('의사랑 도우미가 옛 판이에요', '저절로 새 판으로 바뀌면 다시 이어요. 10분이 지나도 같으면 의사랑 도우미를 껐다 켜 주세요.')
    case 'busy':
      return waiting('다른 창이 의사랑 도우미를 쓰는 중이에요', '웹앱을 연 다른 창을 닫으면 저절로 이어요.')
    case 'other-clinic':
      return <ErrorCard code="E-UIS-OTHER-CLINIC" />
    case 'not-allowed':
      return (
        <Box
          icon={mark('alert')}
          title="의사랑 도우미와 잇지 못했어요"
          actions={
            <button type="button" className={ds.button.compact} onClick={link.connect}>
              다시 확인
            </button>
          }
        >
          <p className={LEAD}>크롬이 이 PC 도우미와 잇는 것을 막고 있어요. 주소 칸 왼쪽 단추에서 허용으로 바꿔 주세요.</p>
        </Box>
      )
    default:
      return (
        <Box
          icon={mark('monitor')}
          title="의사랑 PC에서 채울 수 있어요"
          actions={
            <button type="button" className={ds.button.compact} onClick={onHelper}>
              의사랑 도우미 받기
            </button>
          }
        >
          <p className={LEAD}>이 PC에는 의사랑 도우미가 없어요. 이 PC가 의사랑 PC라면 한 번만 깔아 주세요.</p>
        </Box>
      )
  }
}
