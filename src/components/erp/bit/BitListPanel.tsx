'use client'

import { useId, useMemo, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import { buildBitList } from '@/lib/erp/bitList'
import type { ErpList, HelperGate } from '@/types/erp'
import { ExcelButton } from '../list/ExcelButton'
import { ListView } from '../list/ListView'
import { FirstTimeBand, FootNote, INFO_LINE, InfoCard } from '../list/parts'
import { useSaveExcel } from '../list/saveExcel'
import { GateCard, gateHasRecheck } from './GateCard'
import { periodProblem, QUICK_PERIODS, quickPeriod } from './period'
import { StopCard } from './StopCard'
import type { BitList } from './useBitList'
import { Working } from './Working'

// 비트 의원 [입력 목록](specs/erp-tab REQ-11410, 시안 bit-empty · bit-loading · bit-ready · bit-no-helper · error):
// 처음 한 번 띠 → 기간 줄 → 도우미 안내 · 처음 안내 · 세는 중 · 멈춤 → 목록. 세기는 부모가 부른 useBitList가 하고 여기서는 그리기만 한다.
// 이미 만든 목록은 도우미 연결이 끊겨도 남는다(복사 · 엑셀). PC 화면만

export type BitListPanelProps = {
  /** useBitList 결과. 안 메뉴를 오가도 목록이 남게 부모가 부른다 */
  bit: BitList
  /** 이 PC 도우미 관문(design.md 7절 표). ready가 아니면 세지 않는다 */
  gate: HelperGate
  /** gate가 'error'일 때 인사(hello)의 오류 번호 */
  gateCode: string | null
  /** [다시 확인]: 도우미를 다시 찾는다 */
  onRecheck(): void
  /** 코드 설정을 저장한 적이 없음 */
  firstTime: boolean
  onOpenSettings(): void
  onFill(list: ErpList): void
}

const DATE = `h-9 w-39 rounded-control border border-line-strong bg-surface px-2 text-body font-normal text-ink disabled:bg-canvas disabled:text-muted ${ds.focusRing}`
const HELP = '오늘 뒤 날짜는 고를 수 없어요 · 하루에 2초쯤 걸려요(한 달이면 1분쯤)'

function FirstGuide() {
  return (
    <InfoCard icon="info" title="기간을 고르고 [목록 만들기]를 눌러 주세요.">
      <p className={INFO_LINE}>이 PC의 도우미가 날마다 비트 숫자를 세어 ERP 화면 차례대로 표를 만들어요. 줄은 ERP 칸, 열은 날짜예요.</p>
      <p className={INFO_LINE}>목록이 나오면 [ERP에 채우기]로 한 번에 넣거나, 숫자 칸을 눌러 복사해요.</p>
    </InfoCard>
  )
}

export function BitListPanel({ bit, gate, gateCode, onRecheck, firstTime, onOpenSettings, onFill }: BitListPanelProps) {
  const helpId = useId()
  const today = todayInKorea()
  // 다른 안 메뉴에 갔다 오면 세던(만든) 기간을, 처음이면 오늘을 보인다
  const [period, setPeriod] = useState(() => ({ from: bit.dates[0] ?? today, to: bit.dates.at(-1) ?? today }))
  const { phase, answers, used, madeAt } = bit
  const list = useMemo(() => (phase !== 'loading' && used !== null && answers.length > 0 ? buildBitList(answers, used) : null), [phase, answers, used])
  const excel = useSaveExcel(list)

  const counting = phase === 'loading'
  const problem = periodProblem(period.from, period.to, today)
  // 도우미가 모르는 명령 = 낮은 판: 오류 대신 업데이트 안내(design.md 7절). 업데이트한 뒤 다시 누를 수 있게 [목록 만들기]는 막지 않는다
  const oldHelper = phase === 'error' && bit.code === 'E-HELPER-UNKNOWN-COMMAND'
  const shut = gate !== 'ready' ? gate : oldHelper ? 'old' : null

  const retry =
    gate === 'ready' ? (
      <button type="button" className={ds.button.primary} disabled={!bit.canStart} onClick={bit.resume}>
        다시 만들기
      </button>
    ) : gateHasRecheck(gate) || gate === 'wait' || gate === 'ask' ? null : (
      <button type="button" className={ds.button.secondary} onClick={onRecheck}>
        다시 확인
      </button>
    )

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {firstTime && <FirstTimeBand onOpenSettings={onOpenSettings} />}

      <section aria-label="기간" className={`grid gap-1.5 px-6 pt-4.25 pb-5.5 ${ds.panel}`}>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-small font-semibold text-ink">
            시작일
            <input
              type="date"
              className={DATE}
              value={period.from}
              max={today}
              disabled={counting}
              aria-describedby={helpId}
              onChange={(event) => setPeriod({ ...period, from: event.target.value })}
            />
          </label>
          <span aria-hidden="true" className="pb-2 text-muted">
            ~
          </span>
          <label className="grid gap-1 text-small font-semibold text-ink">
            끝일
            <input
              type="date"
              className={DATE}
              value={period.to}
              max={today}
              disabled={counting}
              aria-describedby={helpId}
              onChange={(event) => setPeriod({ ...period, to: event.target.value })}
            />
          </label>
          <div className="mr-2 mb-0.5 ml-1 flex gap-1">
            {QUICK_PERIODS.map(({ key, label }) => (
              <button key={key} type="button" className={ds.button.secondarySmall} disabled={counting} onClick={() => setPeriod(quickPeriod(key, todayInKorea()))}>
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={list === null ? ds.button.primary : ds.button.secondary}
            disabled={counting || gate !== 'ready' || !bit.canStart || problem !== null}
            aria-describedby={helpId}
            onClick={() => bit.start(period.from, period.to)}
          >
            {list === null ? '목록 만들기' : '목록 다시 만들기'}
          </button>
          <ExcelButton excel={excel} />
        </div>
        <p id={helpId} aria-live="polite" className={problem === null ? 'text-caption text-muted' : 'text-small font-medium text-negative'}>
          {problem ?? HELP}
        </p>
      </section>

      {shut !== null && <GateCard gate={shut} code={gateCode} onRecheck={onRecheck} />}
      {shut === null && phase === 'idle' && <FirstGuide />}
      {counting && <Working dates={bit.dates} done={answers.length} onCancel={bit.cancel} />}
      {phase === 'error' && !oldHelper && bit.code !== null && bit.stoppedAt !== null && (
        <StopCard code={bit.code} stoppedAt={bit.stoppedAt} done={answers.length} action={retry} />
      )}
      {list !== null && madeAt !== null ? (
        <ListView list={list} madeAt={madeAt} stale={bit.stale} onFill={onFill} excel={excel} />
      ) : (
        !counting && shut === null && <FootNote />
      )}
    </div>
  )
}
