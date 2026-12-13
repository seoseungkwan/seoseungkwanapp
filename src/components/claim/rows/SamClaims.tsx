'use client'

import { Fragment, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { Basis } from '@/types/precheck'
import type { SamClaimView, SamGroup, SamHit } from '@/types/sam'
import { DxNames } from '../sam/DxNames'
import { GRADE_LABEL, gradeChip } from './grade'
import { doneKey, leftOf } from './SamGroups'

// SAM점검: 고른 묶음의 고치는 법 · 근거 · 명세서 표(specs/sam-check AC-13005.3 · AC-13005.4). 환자 줄이라 props로만 받는다

const STEP = 100
const POS = { 주: '주상병', 부: '부상병', 배제: '배제된 상병' } as const
const won = (value: number) => value.toLocaleString('ko-KR')
const isWebLink = (url: string | undefined): url is string => url !== undefined && /^https?:\/\//.test(url)
const codesText = (codes: readonly string[]) => (codes.length > 2 ? `${codes.slice(0, 2).join(' · ')} 외 ${codes.length - 2}` : codes.join(' · '))

type Props = { group: SamGroup; claims: Record<string, SamClaimView>; done: ReadonlySet<string>; onDone(key: string): void }

export function SamClaims({ group, claims, done, onDone }: Props) {
  const [limit, setLimit] = useState(STEP)
  const [open, setOpen] = useState<string | null>(null)
  const rest = group.hits.length - limit
  return (
    <section aria-label="걸린 명세서" className={ds.panel}>
      <div className={ds.panelHead}>
        <h2 className={ds.panelTitle}>{group.title}</h2>
        <span className={ds.count}>{leftOf(group, done)}건 남음</span>
      </div>
      <div className="flex flex-col gap-2 px-5 pt-2 pb-4">
        <p className="text-body text-ink-2">{group.message}</p>
        {group.need && group.need.dx.length > 0 && (
          <div className="rounded-control bg-canvas px-4 py-3 text-body text-ink-2">
            <h3 className="font-medium text-ink">있어야 할 상병 (이 가운데 하나)</h3>
            <div className="mt-1">
              <DxNames dx={group.need.dx} also={group.need.also} />
            </div>
            {group.need.tip && <p className="mt-2 text-ink">{group.need.tip}</p>}
            <p className="mt-2 text-small text-muted">환자에게 실제로 있는 상병일 때만 넣어 주세요.</p>
          </div>
        )}
        {group.basis.length > 0 && <BasisLines basis={group.basis} />}
      </div>
      <div className={`${ds.table.wrap} border-t border-line`}>
        <table className={ds.table.table}>
          <thead>
            <tr>
              <th className={ds.table.th}>이름</th>
              <th className={ds.table.th}>진료일</th>
              <th className={ds.table.th}>등급</th>
              <th className={ds.table.th}>걸린 처방</th>
              <th className={`${ds.table.th} w-full`}>살펴볼 것</th>
              <th className={ds.table.th}>금액(원)</th>
              <th className={ds.table.th}>
                <span className="sr-only">확인</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {group.hits.slice(0, limit).map((hit, index) => {
              const claim = claims[hit.claim]
              const key = doneKey(group.id, hit.claim)
              const checked = done.has(key)
              const shown = open === hit.claim
              return (
                // 한 명세서가 같은 까닭으로 두 번 걸릴 수 있어 차례를 함께 쓴다
                <Fragment key={`${hit.claim}|${index}`}>
                  <tr className={`${ds.table.row} ${checked ? 'opacity-60' : ''}`}>
                    <td className={ds.table.td}>
                      <button type="button" aria-expanded={shown} aria-label={`${claim.name} 명세서 ${shown ? '접기' : '펼치기'}`} onClick={() => setOpen(shown ? null : hit.claim)} className={ds.textButton}>
                        <Icon name="chev" size={12} className={`shrink-0 ${shown ? 'rotate-180' : ''}`} />
                        {claim.name}
                      </button>
                    </td>
                    <td className={ds.table.tdSub}>{claim.date}</td>
                    <td className={ds.table.td}>
                      <span className={gradeChip(hit.grade)}>{GRADE_LABEL[hit.grade]}</span>
                    </td>
                    <td className={ds.table.tdSub}>{codesText(hit.codes)}</td>
                    <td className="min-w-48 border-b border-line px-3 py-2 text-ink-2">{hit.detail}</td>
                    <td className={ds.table.tdNum}>{won(hit.amt)}</td>
                    <td className={ds.table.td}>
                      <button type="button" className={ds.button.secondarySmall} onClick={() => onDone(key)}>
                        {checked ? '되돌리기' : '확인함'}
                      </button>
                    </td>
                  </tr>
                  {shown && (
                    <tr>
                      <td colSpan={7} className="border-b border-line bg-canvas px-5 py-4">
                        <ClaimDetail claim={claim} hit={hit} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      {rest > 0 && (
        <div className="border-t border-line px-5 py-3">
          <button type="button" className={ds.button.secondarySmall} onClick={() => setLimit(limit + STEP)}>
            {Math.min(rest, STEP)}건 더 보기
          </button>
        </div>
      )}
    </section>
  )
}

function BasisLines({ basis }: { basis: readonly Basis[] }) {
  return (
    <ul aria-label="근거" className="list-none flex flex-col gap-0.5 text-small text-muted">
      {basis.map((item) => (
        <li key={`${item.doc}|${item.number}`} className="flex flex-wrap items-center gap-x-2">
          <span>
            근거: {[item.doc, item.number].filter(Boolean).join(' · ')}
            {item.effective ? ` (${item.effective})` : ''}
          </span>
          {isWebLink(item.url) && (
            <a href={item.url} target="_blank" rel="noreferrer noopener" className={`rounded-control font-medium text-accent underline-offset-3 hover:underline ${ds.focusRing}`}>
              원문 열기
            </a>
          )}
        </li>
      ))}
    </ul>
  )
}

const cell = 'border-b border-line py-1.5 pr-3 text-left'
const numCell = 'border-b border-line py-1.5 pr-3 text-right whitespace-nowrap tabular-nums'
const head = 'border-b border-line py-1.5 pr-3 text-left font-medium whitespace-nowrap text-muted'

/** 펼친 명세서: 상병 · 처방(걸린 줄은 글자와 바탕으로 표시) · 특정내역 */
function ClaimDetail({ claim, hit }: { claim: SamClaimView; hit: SamHit }) {
  return (
    <section aria-label={`${claim.name} 명세서`} className="flex flex-col gap-3 text-small text-ink">
      <p className="text-ink-2">
        {claim.kind} · 명세서 번호 {claim.no}
      </p>
      <ul aria-label="상병" className="list-none flex flex-wrap gap-x-4 gap-y-1">
        {claim.dx.map((item, index) => (
          <li key={index}>
            <span className="text-muted">{POS[item.pos]}</span> <span className="font-semibold">{item.code}</span> {item.name}
          </li>
        ))}
        {claim.dx.length === 0 && <li className="text-muted">상병이 없어요</li>}
      </ul>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={head}>처방</th>
            <th className={`${head} w-full`}>이름</th>
            <th className={head}>수량</th>
            <th className={head}>금액(원)</th>
            <th className={head}>표시</th>
          </tr>
        </thead>
        <tbody>
          {claim.items.map((item, index) => {
            const on = hit.codes.includes(item.code)
            return (
              <tr key={index} className={on ? 'bg-warning-soft font-medium' : ''}>
                <td className={cell}>{item.code}</td>
                <td className={cell}>{item.name}</td>
                <td className={numCell}>{item.qty}</td>
                <td className={numCell}>{item.out ? '' : won(item.amt)}</td>
                <td className={`${cell} whitespace-nowrap`}>{[on && '걸린 줄', item.out && '원외처방', item.full && '전액 본인부담'].filter(Boolean).join(' · ')}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {claim.memos.length > 0 && (
        <div>
          <p className="text-muted">특정내역</p>
          <ul className="list-none flex flex-col gap-0.5">
            {claim.memos.map((memo, index) => (
              <li key={index}>{memo}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
