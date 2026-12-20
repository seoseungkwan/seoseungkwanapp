'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { Journey } from '@/lib/consulting/journey'
import { Panel } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { days, missing, Note, people, percent, WhyLine } from './parts'

// 치료 흐름과 치료별 재방문 · 회차 간격(AC-13212.3). 의원이 통계 탭에서 만든 처방 묶음으로 센다

const FIRST = 8

export function MovesCard({ moves }: { moves: Journey['moves'] }) {
  const [all, setAll] = useState(false)
  const title = '처음 치료 다음에 무엇을 받았나요'
  if (missing(moves)) return <Panel title={title}><WhyLine>{moves.why}</WhyLine></Panel>
  const rows = all ? moves.rows : moves.rows.slice(0, FIRST)
  return (
    <Panel title={title} desc="첫날 받은 치료에서 다음에 올 때 새로 받은 치료로">
      <ScreenTable
        caption="첫 치료에서 다음 치료로 옮겨 간 신환"
        head={['첫날 받은 치료', '다음에 새로 받은 치료', { name: '옮겨 간 분', num: true }, { name: '첫날 받은 분', num: true }, { name: '비율', num: true }]}
        rows={rows.map((m) => ({ key: `${m.from}>${m.to}`, cells: [m.fromName, m.toName, people(m.n), people(m.base), percent(m.rate)] }))}
        empty="다음에 다른 치료를 새로 받은 신환이 없어요"
      />
      {moves.rows.length > FIRST ? (
        <button type="button" onClick={() => setAll((now) => !now)} className={`${ds.button.ghostSmall} mt-2`}>
          {all ? '접기' : `${moves.rows.length - FIRST}줄 더 보기`}
        </button>
      ) : null}
      <Note>한 분이 여러 치료를 함께 받으면 줄마다 세요. 줄을 더하면 사람 수보다 많아져요.</Note>
    </Panel>
  )
}

export function TreatmentsCard({ rows }: { rows: Journey['treatments'] }) {
  const title = '치료별로 다시 온 신환과 회차 간격'
  if (missing(rows)) return <Panel title={title}><WhyLine>{rows.why}</WhyLine></Panel>
  return (
    <Panel title={title} desc="첫날 그 치료를 받은 신환이 같은 치료를 다시 받은 수예요">
      <ScreenTable
        caption={title}
        head={['치료', ...['첫날 받은 신환', '7일 안', '14일 안', '30일 안', '30일 비율', '더 안 받음', '1→2회', '2→3회', '3→4회', '4→5회'].map((name) => ({ name, num: true }))]}
        rows={rows.map((t) => ({ key: t.key, cells: [t.name, people(t.cohort), people(t.back7), people(t.back14), people(t.back30), percent(t.rate), people(t.once), ...t.steps.map(days)] }))}
      />
      <Note>회차 간격은 가운데값이에요(반은 이보다 짧고 반은 이보다 길어요). ‘더 안 받음’에는 한 번으로 치료가 끝난 분도 들어 있어요.</Note>
    </Panel>
  )
}

export function FatesCard({ fates }: { fates: Journey['fates'] }) {
  const title = '원장님별로 다시 온 신환'
  if (missing(fates)) return <Panel title={title}><WhyLine>{fates.why}</WhyLine></Panel>
  const both = (n: number, rate: number | null) => `${people(n)} (${percent(rate)})`
  return (
    <Panel title={title} desc={fates.text}>
      <ScreenTable
        caption={title}
        head={['처음 본 원장님', ...['30일 지난 신환', '같은 원장님께 다시', '다른 원장님께', '30일 안에 안 옴', '아직 기다리는 중'].map((name) => ({ name, num: true }))]}
        rows={[...fates.rows, fates.total].map((f, i) => ({
          key: i === fates.rows.length ? 'total' : `${f.name}${i}`,
          cells: [f.name, people(f.cohort), both(f.same, f.sameRate), both(f.other, f.otherRate), both(f.none, f.noneRate), people(f.waiting)],
        }))}
      />
      <Note>
        ‘아직 기다리는 중’은 처음 온 지 30일이 안 된 분이라 비율에 넣지 않았어요.
        {fates.unnamed > 0 ? ` 원장님을 알 수 없는 신환 ${people(fates.unnamed)}은 전체에만 들어 있어요.` : ''}
      </Note>
    </Panel>
  )
}
