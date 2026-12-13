'use client'

import { useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import type { NoticeColumn, NoticeCols, NoticeResult } from '@/types/sam'
import { NoticeRows } from '../rows/NoticeRows'
import { DropZone } from './DropZone'
import type { Sam } from './useSam'

// '통보서' 칸(REQ-13003): 심사 결과 엑셀을 읽어 깎인 처방을 정리하고, 이름 없이 다음 점검에 넣는다

type Picking = Extract<NoticeResult, { state: 'pick' }>

export function SamNotice({ sam }: { sam: Sam }) {
  const { notice, noticeCode, noticeBusy } = sam
  return (
    <div className="flex flex-col gap-4">
      {noticeCode && <ErrorCard code={noticeCode} />}
      <DropZone
        label="통보서 넣기"
        accept=".xls,.xlsx,.csv"
        busy={noticeBusy}
        busyText="통보서를 읽는 중이에요"
        dropText="통보서 엑셀을 여기에 끌어다 놓거나"
        pickText="통보서 고르기"
        onFiles={(files) => void sam.readNotice(files[0], null)}
      >
        <p className="text-body text-ink">
          심평원이 보낸 심사 결과(깎인 명세)를 요양기관업무포털에서 엑셀로 받아 놓아요. 깎인 처방을 정리하고, [다음 점검에 넣기]를 누르면 같은 경우를 다음 달 청구 파일에서 미리 알려요.
        </p>
      </DropZone>
      {notice?.state === 'pick' && (
        <PickColumns
          key={`${notice.sheet}|${notice.header}|${notice.heads.join('|')}`}
          notice={notice}
          busy={noticeBusy}
          onRead={(cols) => void sam.readNotice(null, { sheet: notice.sheet, header: notice.header, cols })}
        />
      )}
      {notice?.state === 'ok' && (
        <section aria-label="깎인 처방" className={ds.panel}>
          <div className={ds.panelHead}>
            <h2 className={ds.panelTitle}>
              깎인 줄 {notice.lines.toLocaleString('ko-KR')}개 · {notice.amt.toLocaleString('ko-KR')}원
            </h2>
            {notice.rows.length > 0 && (
              <button type="button" className={ds.button.primarySmall} disabled={sam.saving || sam.kept || sam.own === null} onClick={() => void sam.keepNotice()}>
                다음 점검에 넣기
              </button>
            )}
          </div>
          <div className="flex flex-col gap-3 px-5 pt-1 pb-4">
            {sam.ownCode && <ErrorCard code={sam.ownCode} />}
            <p role="status" className="text-small text-muted">
              {sam.kept ? '넣었어요. 다음 점검부터 같은 처방이 나오면 알려요.' : '이름은 이 화면에만 보여요. 넣을 때는 처방 · 까닭 · 상병 앞 세 자리 · 건수 · 금액만 저장해요.'}
            </p>
          </div>
          {notice.rows.length > 0 ? <NoticeRows rows={notice.rows} /> : <p className="px-5 pb-5 text-body text-ink-2">깎인 줄이 없어요.</p>}
        </section>
      )}
    </div>
  )
}

const COLUMNS: readonly { column: NoticeColumn; label: string; must: boolean }[] = [
  { column: 'code', label: '처방 코드 칸', must: true },
  { column: 'amt', label: '깎인 금액 칸', must: true },
  { column: 'reason', label: '깎인 까닭 칸', must: false },
  { column: 'dx', label: '상병 칸', must: false },
  { column: 'no', label: '명세서 번호 칸', must: false },
  { column: 'name', label: '이름 칸', must: false },
]

/** 머리글을 못 알아보면 사람이 칸을 고른다(AC-13003.2) */
function PickColumns({ notice, busy, onRead }: { notice: Picking; busy: boolean; onRead(cols: NoticeCols): void }) {
  const [cols, setCols] = useState<NoticeCols>(notice.found)
  return (
    <section aria-label="칸 고르기" className="flex flex-col gap-4 border-t border-line pt-4">
      <div>
        <h2 className="text-subtitle font-semibold text-ink">어느 칸인지 골라 주세요</h2>
        <p className="mt-1 text-body text-ink-2">이 통보서는 칸 이름이 달라 저절로 찾지 못했어요. 처방 코드와 깎인 금액은 꼭 골라 주세요.</p>
      </div>
      <div className="grid gap-5 md:grid-cols-3">
        {COLUMNS.map(({ column, label, must }) => (
          <label key={column} className={ds.field}>
            <span className={ds.label}>
              {label}
              {!must && <span className={ds.labelHint}>없으면 비워 둬요</span>}
            </span>
            <select
              aria-label={label}
              className={ds.input}
              value={cols[column] ?? ''}
              onChange={(event) => setCols({ ...cols, [column]: event.target.value === '' ? undefined : Number(event.target.value) })}
            >
              <option value="">고르지 않음</option>
              {notice.heads.map((name, index) => (
                <option key={index} value={index}>
                  {name.trim() || `${index + 1}번째 칸`}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div>
        <button type="button" className={ds.button.primary} disabled={busy || cols.code === undefined || cols.amt === undefined} onClick={() => onRead(cols)}>
          이 칸으로 읽기
        </button>
      </div>
    </section>
  )
}
