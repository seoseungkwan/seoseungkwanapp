'use client'

import { useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { useFileDrop } from '@/components/erp/uis/useFileDrop'
import { APP_HEADER_PX } from '@/components/shell/headerSize'
import { ds } from '@/components/ui/classes'
import type { SamResult } from '@/types/sam'
import { SamClaims } from '../rows/SamClaims'
import { SamGroups } from '../rows/SamGroups'
import { DropZone } from './DropZone'
import { SamFinding, SamFolder } from './SamFolder'
import type { Sam } from './useSam'
import { ALL, NO_LIST, shownGroups, summaryOf, type SamFilter } from './view'

// '청구 파일' 칸(AC-13005.2~13005.6): 올리기 전 = 이 컴퓨터의 청구 파일(도우미, AC-13007.6)이나 놓는 자리, 점검 뒤 = 파일 줄 · 숫자 넷 · 거르기 · 까닭 묶음과 명세서

const LABEL = '청구 파일 넣기'
const STEPS = [
  '청구 프로그램에서 건강보험 · 의료급여 · 자동차보험 청구 파일을 만들어요. 아직 보내지 마세요.',
  '만든 파일을 여기에 놓아요. 여러 개를 한 번에 놓아도 되고, 지난달 파일을 같이 놓으면 횟수 · 간격까지 봐요.',
  '걸린 명세서를 청구 프로그램에서 고친 뒤, 파일을 다시 만들어 보내요.',
]
const count = (value: number) => value.toLocaleString('ko-KR')

export function SamFiles({ sam }: { sam: Sam }) {
  const { folder } = sam
  if (sam.result) return <Checked sam={sam} result={sam.result} />
  return (
    <div className="flex flex-col gap-4">
      {sam.code && <ErrorCard code={sam.code} />}
      {folder.state === 'wait' && <SamFinding sam={sam} />}
      {folder.state === 'ready' && <SamFolder sam={sam} view={folder.view} />}
      {folder.state === 'miss' && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-body text-ink-2">{NO_LIST[folder.why]}</p>
          <button type="button" className={ds.button.secondarySmall} disabled={sam.busy !== null} onClick={() => void sam.find()}>
            다시 찾기
          </button>
        </div>
      )}
      {(folder.state === 'miss' || folder.state === 'off') && <Upload sam={sam} />}
    </div>
  )
}

function Upload({ sam }: { sam: Sam }) {
  return (
    <>
      <DropZone
        label={LABEL}
        accept=""
        busy={sam.busy !== null}
        busyText="점검하는 중이에요"
        dropText="청구 파일을 여기에 끌어다 놓거나"
        pickText="청구 파일 고르기"
        onFiles={(files) => void sam.check(files)}
      >
        <ol className="list-none flex flex-col gap-1.5 text-body text-ink">
          {STEPS.map((step, index) => (
            <li key={step} className="flex gap-2">
              <span className="shrink-0 font-semibold text-accent-strong">{index + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </DropZone>
      <p className="text-small text-muted">이미 보낸 달의 파일로 먼저 해 볼 수 있어요. 보낸 파일은 보통 C:\HIRA\DDMD\sam\in\backup 폴더에 남아 있어요.</p>
    </>
  )
}

function Checked({ sam, result }: { sam: Sam; result: SamResult }) {
  const [filter, setFilter] = useState<SamFilter>(ALL)
  const [picked, setPicked] = useState<string | null>(null)
  const right = useRef<HTMLDivElement>(null)
  const groups = shownGroups(result, filter)
  const group = groups.find((item) => item.id === picked) ?? groups[0]
  const pick = (id: string) => {
    setPicked(id)
    // 왼쪽 목록을 한참 내려 누르면 오른쪽 머리가 화면 위로 사라졌거나 붙은 앱 머리 묶음(117px, shell/headerSize) 밑에 가려져 있다:
    // 그때만 끌어올린다(머리 묶음 + 16px = 133px 아래에 선다)
    if ((right.current?.getBoundingClientRect().top ?? APP_HEADER_PX) < APP_HEADER_PX) right.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <div className="flex flex-col gap-4">
      <FileBar sam={sam} result={result} />
      {sam.code && <ErrorCard code={sam.code} />}
      {sam.basic && (
        <p className="rounded-control bg-warning-soft px-4 py-3 text-body text-ink">
          설정을 읽지 못해 기본 규칙으로 점검했어요. 잠시 뒤 파일을 다시 올리면 우리 의원 설정으로 봐요.
        </p>
      )}
      <Numbers result={result} filter={filter} />
      <div className="flex flex-wrap items-center gap-3">
        {result.kinds.length > 1 && (
          <div role="group" aria-label="보험 종류" className={ds.segment.group}>
            {[null, ...result.kinds.map((item) => item.kind)].map((kind) => (
              <button
                key={kind ?? '전체'}
                type="button"
                aria-pressed={filter.kind === kind}
                onClick={() => setFilter({ ...filter, kind })}
                className={`${ds.segment.button} ${filter.kind === kind ? ds.segment.on : ds.segment.off}`}
              >
                {kind ?? '전체'}
              </button>
            ))}
          </div>
        )}
        <div className="w-48">
          <input type="search" aria-label="이름 찾기" placeholder="이름 찾기" value={filter.name} onChange={(event) => setFilter({ ...filter, name: event.target.value })} className={ds.input} />
        </div>
        <p className="text-small text-muted">
          규칙 {result.rules.used}가지로 봤어요. 차트가 있어야 아는 {result.rules.skipped}가지는 뺐어요.
          {result.repeated > 0 && ` 똑같은 명세서 ${count(result.repeated)}건은 한 번만 셌어요.`}
        </p>
      </div>
      {group ? (
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          <div className="min-w-0 lg:col-span-4">
            <SamGroups groups={groups} picked={group.id} done={sam.done} onPick={pick} />
          </div>
          <div ref={right} className="min-w-0 scroll-mt-33.25 lg:col-span-8">
            {/* 묶음이 바뀌면 펼친 줄 · 더 보기를 처음으로 */}
            <SamClaims key={group.id} group={group} claims={result.claims} done={sam.done} onDone={sam.toggleDone} />
          </div>
        </div>
      ) : (
        <p className="border-t border-line pt-6 text-body text-ink-2">
          {result.groups.length ? '고른 조건에 걸린 명세서가 없어요.' : '걸린 곳이 없어요. 차트에 적을 기록은 청구메모에서 봐 주세요.'}
        </p>
      )}
    </div>
  )
}

function FileBar({ sam, result }: { sam: Sam; result: SamResult }) {
  const off = sam.busy !== null
  const { dragging, zone, openPicker } = useFileDrop(off, (files) => void sam.check(files), '')
  return (
    <section aria-label={LABEL} className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control px-4 py-3 ${dragging ? 'bg-accent-soft' : 'bg-canvas'}`} {...zone}>
      <ul className="list-none flex min-w-0 flex-1 flex-col not-print:max-md:basis-full gap-0.5 text-small text-ink-2">
        {result.files.map((file, index) => (
          <li key={index} className="flex items-center gap-1.5">
            <Icon name="check" size={12} className="shrink-0 text-positive" />
            {file.kind} {count(file.claims)}건 · 진료일 {file.from} ~ {file.to}
          </li>
        ))}
        {result.files.map(
          (file, index) =>
            file.said !== undefined && (
              <li key={`said-${index}`} className="text-warning">
                {file.kind} 파일에는 명세서 {count(file.said)}건이라고 적혀 있는데 {count(file.claims)}건만 읽었어요. 파일을 다시 만들어 올려 주세요.
              </li>
            ),
        )}
        {sam.bad.length > 0 && <li className="text-warning">청구 파일이 아니어서 뺐어요: {sam.bad.join(', ')}</li>}
      </ul>
      {sam.busy === 'check' && (
        <p role="status" className="flex items-center gap-2 text-small text-ink-2">
          <ReadSpin />
          점검하는 중이에요
        </p>
      )}
      <div className="flex shrink-0 gap-2 not-print:max-md:shrink not-print:max-md:flex-wrap">
        <button type="button" className={ds.button.primarySmall} disabled={off} onClick={() => void sam.excel()}>
          <Icon name="download" className="shrink-0" />
          엑셀 받기
        </button>
        <button type="button" className={ds.button.secondarySmall} disabled={off} onClick={sam.fromFolder ? () => void sam.backToFolder() : openPicker}>
          다른 파일 고르기
        </button>
        <button type="button" className={ds.button.secondarySmall} disabled={off} onClick={sam.clear}>
          비우기
        </button>
      </div>
    </section>
  )
}

function Numbers({ result, filter }: { result: SamResult; filter: SamFilter }) {
  const { claims, check, note, amt } = summaryOf(result, filter)
  const items = [
    { name: '명세서', value: `${count(claims)}건` },
    { name: '확인 필요', value: `${count(check)}건` },
    { name: '알림', value: `${count(note)}건` },
    { name: '걸린 금액', value: `${count(amt)}원` },
  ]
  return (
    <section aria-label="점검 결과 숫자" className="border-y border-line py-3">
      <dl className="grid grid-cols-4 divide-x divide-line not-print:max-md:grid-cols-2 not-print:max-md:gap-y-3 not-print:max-md:divide-x-0">
        {items.map(({ name, value }) => (
          <div key={name} className="px-5 first:pl-0 not-print:max-md:px-0">
            <dt className="text-small text-muted">{name}</dt>
            <dd className="text-heading-m font-semibold text-ink tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
