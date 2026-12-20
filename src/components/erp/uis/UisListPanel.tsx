'use client'

import { useMemo } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { uisKindName } from '@/components/uisarang/spanText'
import { UIS_CHIP, UIS_UPLOAD_DROP, UIS_UPLOAD_DROPPING, UIS_UPLOAD_PICK, uisReadingText } from '@/components/uisarang/texts'
import { ds } from '@/components/ui/classes'
import { dayHead, shortDay } from '@/lib/erp/text'
import { uisDays } from '@/lib/erp/uisDay'
import { buildUisList } from '@/lib/erp/uisList'
import type { ErpDay, ErpList, UisErpSettings } from '@/types/erp'
import { FILES_PER_DAY } from '../list/ErpTable'
import { ExcelButton } from '../list/ExcelButton'
import { ListView } from '../list/ListView'
import { FirstTimeBand, FootNote } from '../list/parts'
import { useSaveExcel, type SaveExcel } from '../list/saveExcel'
import { useFileDrop } from './useFileDrop'
import type { UisFiles, UisReject } from './useUisFiles'

// 의사랑 의원 [입력 목록](specs/erp-tab REQ-11411, 시안 uis-empty · uis-ready). 넣기 전 = 넣을 엑셀 여섯 개 표와 놓는 칸, 넣은 뒤 = 한 줄로 접히고 목록.
// 목록은 읽은 숫자에 지금 코드 설정을 입혀 그때그때 만든다 — 설정이 바뀌면 바로 새 목록이라 낡지 않는다. PC 화면만

export type UisListPanelProps = {
  /** useUisFiles 결과. 안 메뉴를 오가도 읽은 것이 남게 부모가 부른다 */
  files: UisFiles
  /** 아직 못 읽었으면 null(넣기를 막는다) */
  settings: UisErpSettings | null
  /** 코드 설정을 저장한 적이 없음 */
  firstTime: boolean
  onOpenSettings(): void
  onFill(list: ErpList): void
}

const REGION = '의사랑 엑셀 넣기'

type Report = { menu: string; name: string; table: string; must: boolean; person: boolean }
const REPORTS: readonly Report[] = [
  { menu: '수입통계', name: '일일수입통계', table: '표 하나', must: true, person: false },
  { menu: '진료통계', name: '기간별처방통계', table: '위쪽 표', must: true, person: false },
  { menu: '인원통계', name: '내원일별환자현황', table: '위쪽 표', must: false, person: false },
  { menu: '인원통계', name: '내원일별환자현황', table: '아래쪽 표', must: true, person: true },
  { menu: '인원통계', name: '예약환자통계', table: '위쪽 표', must: false, person: false },
  { menu: '인원통계', name: '예약환자통계', table: '아래쪽 표', must: true, person: true },
]
const TH = 'h-8 border-b border-line bg-field px-3 text-left font-medium whitespace-nowrap text-ink-2'
const TD = 'h-9 border-b border-line px-3 whitespace-nowrap text-ink'

function ReportTable() {
  return (
    <div className="overflow-x-auto">
      <table className="w-full max-w-225 border-separate border-spacing-0 border border-b-0 border-line bg-surface text-small">
        <thead>
          <tr>
            <th scope="col" className={TH} />
            <th scope="col" className={TH}>
              의사랑 통계 메뉴 › 보고서
            </th>
            <th scope="col" className={TH}>
              표
            </th>
            <th scope="col" className={TH}>
              꼭?
            </th>
            <th scope="col" className={TH} />
          </tr>
        </thead>
        <tbody>
          {REPORTS.map(({ menu, name, table, must, person }, i) => (
            <tr key={`${name}|${table}`}>
              <td className="h-9 w-9 border-b border-line px-3 text-muted">{i + 1}</td>
              <td className={TD}>
                {menu} › <b className="font-semibold">{name}</b>
              </td>
              <td className={TD}>{table}</td>
              <td className={TD}>
                <span className={must ? ds.chip.accent : ds.chip.neutral}>{must ? '꼭' : '있으면 좋음'}</span>
              </td>
              <td className={TD}>{person && <span className={ds.chip.warning}>환자 정보 있음</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 읽는 중 · 묶음째 실패 · 받지 않은 파일. 넣기 전과 넣은 뒤 자리가 같다 */
function ReadingResult({ files: { reading, code, rejects } }: { files: UisFiles }) {
  return (
    <>
      {/* 알림 칸은 늘 두고 글만 바꿔야 화면 읽기 프로그램이 읽는다 */}
      <div role="status" aria-label="엑셀 읽기" className={reading === null ? 'sr-only' : 'flex items-center gap-2 text-body text-ink-2'}>
        {reading !== null && (
          <>
            <ReadSpin />
            {uisReadingText(reading)}
          </>
        )}
      </div>
      {code !== null && <ErrorCard code={code} />}
      {rejects.length > 0 && (
        <ul aria-label="받지 않은 파일" className="grid max-w-225 list-none gap-2">
          {rejects.map((reject, i) => (
            <RejectLine key={i} reject={reject} />
          ))}
        </ul>
      )}
    </>
  )
}

function RejectLine({ reject: { name, kind, code } }: { reject: UisReject }) {
  return (
    <li className="grid gap-2 rounded-control border border-line bg-surface px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-small font-semibold break-all text-ink">{name}</p>
          <p className="text-caption text-muted">{uisKindName(kind)}</p>
        </div>
        <span className={code === null ? ds.chip.neutral : ds.chip.negative}>{code === null ? UIS_CHIP.skipped : UIS_CHIP.refused}</span>
      </div>
      {code === null ? <p className="text-small text-ink-2">같은 엑셀이 한 번 더 들어와 하나만 썼어요.</p> : <ErrorCard code={code} />}
    </li>
  )
}

const shortOf = ({ date, files }: ErpDay) => (files !== null && files < FILES_PER_DAY ? [`${shortDay(date)} ${FILES_PER_DAY - files}개 없음`] : [])

function LoadedBar({ count, days, excel, off, onPick }: { count: number; days: readonly ErpDay[]; excel: SaveExcel; off: boolean; onPick(): void }) {
  const short = days.flatMap(shortOf)
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h2 className="text-body font-semibold whitespace-nowrap text-ink">의사랑 엑셀</h2>
      <p className="min-w-0 flex-1 text-small text-ink-2">
        <b className="font-semibold text-ink">{count}개</b>
        {`를 읽었어요 · ${dayHead(days[0].date)} ~ ${dayHead(days[days.length - 1].date)} · ${days.length}일`}
        {short.length > 0 && (
          <>
            {' · '}
            <span className="font-semibold text-warning">{short.join(' · ')}</span>
          </>
        )}
      </p>
      <button type="button" className={ds.button.secondarySmall} disabled={off} onClick={onPick}>
        <Icon name="upload" className="shrink-0" />
        엑셀 더 넣기
      </button>
      <ExcelButton excel={excel} small />
    </div>
  )
}

export function UisListPanel({ files, settings, firstTime, onOpenSettings, onFill }: UisListPanelProps) {
  const { reads, reading, madeAt, take } = files
  const off = reading !== null || settings === null
  const { dragging, zone, openPicker } = useFileDrop(off, take)
  const list = useMemo(() => (settings !== null && reads.length > 0 ? buildUisList(uisDays(reads), settings) : null), [reads, settings])
  const excel = useSaveExcel(list)

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {firstTime && <FirstTimeBand onOpenSettings={onOpenSettings} />}
      {list !== null && madeAt !== null ? (
        <>
          <section aria-label={REGION} className={`grid min-w-0 gap-3 rounded-control px-4 py-3 ${dragging ? 'bg-accent-soft' : 'bg-canvas'}`} {...zone}>
            <LoadedBar count={reads.length} days={list.days} excel={excel} off={off} onPick={openPicker} />
            <ReadingResult files={files} />
          </section>
          <ListView list={list} madeAt={madeAt} stale={false} onFill={onFill} excel={excel} />
        </>
      ) : (
        <>
          <section aria-label={REGION} className="grid min-w-0 gap-3 rounded-control bg-canvas px-5 py-4" {...zone}>
            <h2 className="text-lead font-semibold text-ink">{REGION}</h2>
            <p className="text-body text-ink-2">
              ERP 마감할 날의 의사랑 통계 엑셀을 여기에 끌어다 놓거나 [파일 고르기]를 눌러요. 여러 날을 한 번에 넣어도 돼요(날마다 한 열).
            </p>
            <ReportTable />
            <p className="text-small text-ink-2">
              날마다 위 엑셀을 저장해요. 조회일은 하루, 외/입 구분은 &apos;전체&apos;로 두고 [검색]한 뒤 표 오른쪽 위 초록 엑셀 단추로 저장해 주세요. 아래쪽 표는 그날
              줄을 누른 뒤 저장해요.
            </p>
            <div
              className={`flex min-h-24 flex-wrap items-center justify-center gap-x-4 gap-y-3 rounded-control border-[1.5px] border-dashed p-4 text-body ${
                dragging ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line-strong bg-surface text-ink-2'
              }`}
            >
              <Icon name="doc" size={28} className="shrink-0" />
              <span>{dragging ? UIS_UPLOAD_DROPPING : UIS_UPLOAD_DROP}</span>
              <button type="button" className={ds.button.primary} disabled={off} onClick={openPicker}>
                <Icon name="upload" className="shrink-0" />
                {UIS_UPLOAD_PICK}
              </button>
            </div>
            <ReadingResult files={files} />
            <p className="flex items-center gap-1.5 text-caption text-muted">
              <Icon name="lock" size={12} className="shrink-0" />
              엑셀은 이 PC 브라우저 안에서만 읽고 서버로 보내지 않아요. 4 · 6번에는 환자 정보가 있으니 다 쓴 뒤 직접 지워 주세요.
            </p>
          </section>
          <FootNote />
        </>
      )}
    </div>
  )
}
