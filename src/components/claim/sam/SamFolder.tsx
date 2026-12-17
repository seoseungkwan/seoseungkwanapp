'use client'

import { useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { useFileDrop } from '@/components/erp/uis/useFileDrop'
import { ds } from '@/components/ui/classes'
import type { SamFolderView } from '@/types/sam'
import { MAX_FILES } from '@/workers/samClient'
import { Section } from './parts'
import type { Sam } from './useSam'
import { folderGroups, madeAt, monthName, type FolderGroup } from './view'

// '이 컴퓨터의 청구 파일'(AC-13007.6): 도우미가 찾은 목록에서 골라 점검한다. 시안 docs/mockups/sam-check/folder.png

const HEADS = ['보험', '진료한 달', '명세서', '만든 때', '상태']
/** 보낸 파일 · 보관된 파일은 이만큼만 먼저 보인다 */
const SHOWN = 12

/** 목록 틀. 어느 때나 파일을 끌어다 놓거나 직접 고를 수 있다 */
function Frame({ sam, note, side, foot, children }: { sam: Sam; note: string; side?: ReactNode; foot?: ReactNode; children: ReactNode }) {
  const off = sam.busy !== null
  const { dragging, zone, openPicker } = useFileDrop(off, (files) => void sam.check(files), '')
  return (
    <div className={dragging ? 'rounded-control outline-2 outline-accent' : ''} {...zone}>
      <Section title="이 컴퓨터의 청구 파일" note={note} side={side}>
        {children}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-4">
          <button type="button" className={ds.textButton} disabled={off} onClick={openPicker}>
            {foot ? '목록에 없으면 파일 직접 고르기' : '파일 직접 고르기'}
          </button>
          {foot}
        </div>
      </Section>
    </div>
  )
}

export function SamFinding({ sam }: { sam: Sam }) {
  return (
    <Frame sam={sam} note="심평원 송신 프로그램 폴더를 보고 있어요.">
      <p role="status" className="flex items-center gap-2 border-y border-line px-5 py-6 text-body text-ink-2">
        <ReadSpin />
        {sam.busy ? '점검하는 중이에요' : '청구 파일을 찾는 중이에요'}
      </p>
    </Frame>
  )
}

export function SamFolder({ sam, view }: { sam: Sam; view: SamFolderView }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(view.files.filter((file) => file.place === 'new').slice(0, MAX_FILES).map((file) => file.id)))
  const busy = sam.busy !== null
  const toggle = (id: string) => {
    const next = new Set(picked)
    if (!next.delete(id)) next.add(id)
    setPicked(next)
  }
  return (
    <Frame
      sam={sam}
      note="심평원 송신 프로그램 폴더에서 찾았어요. 점검할 파일을 고르세요."
      side={
        <button type="button" className={ds.button.secondarySmall} disabled={busy} onClick={() => void sam.find()}>
          다시 찾기
        </button>
      }
      foot={
        <div className="flex items-center gap-4">
          <span role="status" className="flex items-center gap-2 text-body text-ink-2">
            {busy && <ReadSpin />}
            {busy ? '점검하는 중이에요' : `${picked.size}개 골랐어요`}
          </span>
          <button type="button" className={ds.button.primary} disabled={busy || picked.size === 0} onClick={() => void sam.checkFound(view.files.filter((file) => picked.has(file.id)))}>
            고른 파일 점검하기
          </button>
        </div>
      }
    >
      <div className={`${ds.table.wrap} border-t border-line`}>
        <table className={ds.table.table}>
          <thead>
            <tr>
              <th className={`${ds.table.th} w-12`}>
                <span className="sr-only">고르기</span>
              </th>
              {HEADS.map((head) => (
                <th key={head} className={ds.table.th}>
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          {folderGroups(view).map((group) => (
            <GroupRows key={group.place} group={group} picked={picked} off={busy} onToggle={toggle} />
          ))}
        </table>
      </div>
    </Frame>
  )
}

// 송신 프로그램은 청구 파일을 받자마자 잠그고 원본을 지운다. 다시 만들어도 또 잠기므로 그 프로그램의 푸는 메뉴를 알린다(AC-13007.6).
// 잠긴 파일은 만든 달 이름의 폴더에 있다. 푼 파일이 그 폴더 바로 아래 놓이면 도우미 목록에 잠긴 줄도 남는다
const lockedText = (at: string) =>
  `잠긴 파일이에요. 심평원 송신 프로그램의 관리 → 청구파일암호화관리에서 ${at.slice(0, 4)}${at.slice(5, 7)} 폴더를 고르고, 검색 → 파일 체크 → 복호화를 누르면 풀려요(인증서 필요). 그다음 [다시 찾기]를 누르면 푼 파일이 새 줄로 나와요. 이 줄은 남아 있을 수 있어요.`

function GroupRows({ group, picked, off, onToggle }: { group: FolderGroup; picked: ReadonlySet<string>; off: boolean; onToggle(id: string): void }) {
  const [all, setAll] = useState(group.place === 'new')
  const rows = all ? group.rows : group.rows.slice(0, SHOWN)
  const rest = group.rows.length - rows.length
  return (
    <tbody>
      <tr>
        <th scope="rowgroup" colSpan={HEADS.length + 1} className="border-b border-line bg-canvas px-5 py-2 text-left text-small font-semibold text-ink-2">
          {group.title}
        </th>
      </tr>
      {rows.map(({ at, file }, index) => {
        const name = file ? file.kind : '종류 모름'
        const month = monthName(file?.month ?? null)
        const claims = file?.claims == null ? '-' : `${file.claims.toLocaleString('ko-KR')}건`
        const made = madeAt(at)
        return (
          <tr key={file?.id ?? `${at}-${index}`} className={file ? '' : 'text-muted'}>
            <td className={ds.table.td}>
              <span className={ds.checkboxWrap}>
                <input
                  type="checkbox"
                  aria-label={`${name} ${month} ${claims} ${made}`}
                  checked={file !== null && picked.has(file.id)}
                  disabled={off || file === null}
                  onChange={() => file && onToggle(file.id)}
                  className={ds.checkbox}
                />
                <Icon name="check" size={12} className={ds.checkboxMark} />
              </span>
            </td>
            <td className={`${ds.table.td} ${file ? 'font-semibold text-ink' : ''}`}>{name}</td>
            <td className={ds.table.td}>{month}</td>
            <td className={ds.table.td}>{claims}</td>
            <td className={ds.table.td}>{made}</td>
            <td className={ds.table.td}>{file ? group.status : <span className="block py-2 whitespace-normal">{lockedText(at)}</span>}</td>
          </tr>
        )
      })}
      {rest > 0 && (
        <tr>
          <td colSpan={HEADS.length + 1} className="border-b border-line px-5 py-3">
            <button type="button" className={ds.button.secondarySmall} onClick={() => setAll(true)}>
              {rest}개 더 보기
            </button>
          </td>
        </tr>
      )}
    </tbody>
  )
}
