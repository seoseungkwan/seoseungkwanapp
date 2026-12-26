'use client'

import { ErrorCard } from '@/components/common/ErrorCard'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ds } from '@/components/ui/classes'
import { boxMark, Caution, CloseButton, LEAD, NoticeBox, Progress, Steps, Sum, Updating, type Step } from '@/components/uispull/parts'
import type { UisLink } from '@/components/uispull/UisDoorContext'
import { dayText, spanText, type FillResult } from '@/lib/erp/uisRuns'
import type { DateRange } from '@/types/dates'
import type { UisState } from '@/types/uisDoor'
import type { UisFillHook } from './useUisFill'

// [마감하기] 맨 위 알림 상자(spec uis-helper AC-18114.2 · .6, 승인 시안 erpPanel). 도는 중 · 끝 · 멈춤 · 로그인 · 도우미 없음 · 새 판

const STEPS: readonly Step[] = [
  { name: '의사랑 엑셀 받기', sub: '치료별 건수 · 매출 · 환자' },
  { name: '숫자 세기', sub: '코드 설정대로' },
  { name: 'ERP 창 열기', sub: '따로 연 크롬 창' },
  { name: '칸 채우기', sub: '업무일지 1 · 2' },
  { name: '저장 확인', sub: '저장됐는지 봐요' },
]

export function FillPanel({ fill, link, onHelper }: { fill: UisFillHook; link: UisLink; onHelper(): void }) {
  const { phase, today, error } = fill
  return (
    <>
      {error !== null && <ErrorCard code={error} />}
      {phase.kind === 'update' && <Updating from={link.version} to={link.status?.update.version ?? null} />}
      {phase.kind === 'gate' && <Gate link={link} onHelper={onHelper} />}
      {phase.kind === 'other' && (
        <NoticeBox icon={<ReadSpin />} title={phase.busy === 'pull' ? '자료를 불러오는 중이에요' : '의사랑 코드를 받는 중이에요'}>
          <p className={LEAD}>끝난 뒤에 ERP에 채울 수 있어요.</p>
        </NoticeBox>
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
    <NoticeBox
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
      <Progress label={TITLE_RUN} pct={pct} />
      <div className="mt-3">
        <Caution>끝날 때까지 이 PC의 마우스와 키보드를 쓰지 말아 주세요. 의사랑 도우미가 대신 누르고 있어요.</Caution>
      </div>
      {run !== null && run.from !== run.to && <p className={LEAD}>{`지금 ${dayText(run.day)} 채우는 중이에요.`}</p>}
      <Steps className="grid-cols-5 not-print:max-md:grid-cols-2" steps={STEPS} at={run === null ? 0 : run.step - 1} started={run !== null} />
    </NoticeBox>
  )
}

function Ended({ fill, span, result }: { fill: UisFillHook; span: DateRange; result: FillResult }) {
  const { kind, filled, cells, skipped, failed, why } = result
  const close = <CloseButton onClick={fill.dismiss} />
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
        <NoticeBox icon={boxMark('alert')} title="로그인이 필요해요" actions={<>{openErp}{again('로그인했어요. 채우기')}{close}</>}>
          <p className={LEAD}>{saved}의사랑 통계와 ERP 창에 한 번씩 로그인해 주세요. 비밀번호는 저장하지 않아요.</p>
        </NoticeBox>
      )
    case 'stopped':
      return (
        <NoticeBox icon={boxMark('stop')} title="채우다가 멈췄어요" chip={filled === 0 ? <span className={ds.chip.warning}>저장 안 함</span> : undefined} actions={<>{again('다시 채우기')}{close}</>}>
          <p className={LEAD}>{filled === 0 ? 'ERP에는 아무것도 저장하지 않았어요. 처음부터 다시 채우면 돼요.' : `${saved}남은 날은 다시 채우면 돼요.`}</p>
        </NoticeBox>
      )
    case 'failed':
      return (
        <NoticeBox icon={boxMark('alert')} title="ERP 마감일지를 채우지 못했어요" actions={<>{openErp}{again('다시 채우기')}{close}</>}>
          {why !== null && <p className={LEAD}>{why}</p>}
        </NoticeBox>
      )
    case 'done':
      return (
        <NoticeBox
          icon={boxMark('check')}
          title={filled > 0 ? 'ERP 마감일지를 채우고 저장했어요' : '채울 날이 없었어요'}
          chip={<span className={ds.chip.positive}>{spanText(span, fill.today)}</span>}
          actions={<>{openErp}{close}</>}
        >
          <dl className="mt-4 grid grid-cols-4 not-print:max-md:grid-cols-2 gap-3">
            <Sum name="채운 날" value={`${filled}일`} tone="text-positive" />
            <Sum name="채운 칸" value={`${cells}개`} />
            <Sum name="건너뛴 날" value={`${skipped}일`} />
            <Sum name="못 채운 날" value={`${failed}일`} tone={failed > 0 ? 'text-negative' : undefined} />
          </dl>
          {why !== null && <p className={LEAD}>{why}</p>}
        </NoticeBox>
      )
  }
}

function Gate({ link, onHelper }: { link: UisLink; onHelper(): void }) {
  const waiting = (title: string, text?: string) => (
    <NoticeBox icon={<ReadSpin />} title={title}>
      {text !== undefined && <p className={LEAD}>{text}</p>}
    </NoticeBox>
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
        <NoticeBox
          icon={boxMark('alert')}
          title="의사랑 도우미와 잇지 못했어요"
          actions={
            <button type="button" className={ds.button.compact} onClick={link.connect}>
              다시 확인
            </button>
          }
        >
          <p className={LEAD}>크롬이 이 PC 도우미와 잇는 것을 막고 있어요. 주소 칸 왼쪽 단추에서 허용으로 바꿔 주세요.</p>
        </NoticeBox>
      )
    default:
      return (
        <NoticeBox
          icon={boxMark('monitor')}
          title="의사랑 PC에서 채울 수 있어요"
          actions={
            <button type="button" className={ds.button.compact} onClick={onHelper}>
              의사랑 도우미 받기
            </button>
          }
        >
          <p className={LEAD}>이 PC에는 의사랑 도우미가 없어요. 이 PC가 의사랑 PC라면 한 번만 깔아 주세요.</p>
        </NoticeBox>
      )
  }
}
