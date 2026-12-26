'use client'

import { useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import type { StyleChange } from '@/lib/precheck/memo/learn'
import type { FirstLearnBit, FirstLearnKind, FirstLearnShape } from '@/types/precheck'
import { styleQuestion } from './LearnDialog'

// 처음 학습(claim-learn REQ-9305, design.md 7절, 시안 ?s=first, notes '처음 학습' 글 그대로). 종류·예시 진료는 props로만 받는다.
// 확인 안 한 종류부터 하나씩: [맞아요](위가 종류 열쇠를 저장) · [고치기](위가 그 예시 진료를 고치기 칸으로 연다) · [건너뛰기](이 칸 안에서만 넘김) · [그만].
// 덮은 비율 = 확인한 종류의 진료 수 합 ÷ 불러온 진료 수, 내림 정수 %
// first-learn-bit(REQ-9922, 시안 ?s=shapes·same·none·after·cut): 지금 메모 상자 아래·버튼 줄 위에 '비트에 실제 쓴 메모'(많이 쓴 모양 3개까지 · 건수 · [이걸로]) ·
// 진행 막대 아래에 [이걸로]로 학습한 진료의 결과 띠. 모양·띠도 props로만 받는다(비트 메모 글은 Worker가 준 것, 저장은 위가 한다)
// 2판(AC-9922.7·AC-9923.5, 시안 ?s=cut 2판): 띠에 끈 학습 알림(잇달아 고침·되돌림)·모양 고침 물음([모든 메모에]·[이 학습만]/[이번만])도 메모 칸 학습 띠와 같은 글로 · 입력 중(locked)이면 [이걸로] 막음

const box = 'flex min-w-0 flex-col gap-0.5 rounded-control border border-line bg-surface px-3 py-2 text-small text-ink'
const boxLabel = 'text-caption font-semibold text-muted'
/** 꼬리표(시안 .tag): 파랑 '위 진료의 메모' · 초록 '지금 메모와 같아요' */
const TAG = 'inline-flex rounded-control px-1.5 text-caption leading-4 font-semibold'
/**
 * 결과 띠 줄 모양: 메모 칸 학습 띠(memo/MemoPanel LEARN_SAVED·LEARN_GRAY·LEARN_WARN)와 같은 class 글이다.
 * 환자 줄 구역 파일이 memo 폴더를 가져오지 않게 여기 따로 둔다(design.md 화면)
 */
const USE_SAVED = 'rounded-control bg-positive-soft px-3 py-1.5 text-small text-positive'
const USE_GRAY = 'rounded-control bg-canvas px-3 py-1.5 text-small text-ink-2'
const USE_WARN = 'rounded-control bg-warning-soft px-3 py-1.5 text-small text-warning'
/** 모양 고침 물음 줄: 메모 칸 LEARN_BLUE와 같은 class 글(글 + 오른쪽 단추) */
const USE_BLUE = 'flex flex-wrap items-center gap-2 rounded-control bg-accent-soft px-3 py-1.5 text-small text-ink'

/** 모양 고침 물음 하나(AC-9922.7): 메모 칸 StyleState와 같은 모양이다(memo 폴더를 가져오지 않게 여기 따로 적는다) */
export type FirstStyle = { change: StyleChange; state: 'ask' | 'all' | 'line' | 'failed' | 'skip' }
/** 띠 덧붙임: 값만 고친 줄·개인정보 줄 수 · 끈 학습 이름(잇달아 고침 off·되돌림 reverted) · 모양 고침 물음 */
type FirstUseNote = { personal: number; valueOnly: number; off: string[]; reverted: string[]; styles: FirstStyle[] }
/** [이걸로]로 학습한 진료의 띠(AC-9922.6·AC-9922.7). 위(MemoPanel)가 학습 띠에서 그 진료 것만 이 모양으로 넘긴다 */
export type FirstUseBand = ({ phase: 'saving' | 'learned' | 'note' } & FirstUseNote) | ({ phase: 'failed'; code: 'E-LEARN-SAVE' | 'E-LEARN-PERSONAL' } & FirstUseNote)
/** 물음 단추가 위에 알리는 것: 그 물음의 차례 번호(styles 안의 자리) */
type StyleActions = { onStyleAll(index: number): void; onStyleLine(index: number): void; onStyleSkip(index: number): void }

/** 아직 답하지 않았거나(ask) 저장 못 한(failed) 물음만 보인다 */
const asking = (item: FirstStyle) => item.state === 'ask' || item.state === 'failed'

/** 글을 줄마다 나눈다(빈 줄은 뺀다) */
const linesOf = (text: string) => text.split('\n').filter((line) => line.trim())

/** 상자 아래 줄(AC-9922.3): 0이 아닌 것만 ' · '로 잇는다. 모두 0이면 null */
function footText(bit: FirstLearnBit): string | null {
  const parts = [bit.other > 0 ? `그 밖 모양 ${bit.other}건` : null, bit.none > 0 ? `비트 메모 없음 ${bit.none}건` : null, bit.ours > 0 ? `이 앱이 넣은 메모 ${bit.ours}건` : null].filter((part) => part !== null)
  return parts.length > 0 ? parts.join(' · ') : null
}

/**
 * '비트에 실제 쓴 메모' 상자(AC-9922.1~AC-9922.5, 시안 .bitbox): 머리(제목 · 도움 글) → 모양 줄(꼬리표 · 메모 글 줄마다 · {n}건 · [이걸로]) → 아래 줄.
 * 모양이 없으면 제목과 '없음' 글만이다. 저장 중(busy)에는 [이걸로]가 모두 눌리지 않는다
 */
function BitBox({ bit, busy, onUse }: { bit: FirstLearnBit; busy: boolean; onUse(shape: FirstLearnShape): void }) {
  const foot = footText(bit)
  const has = bit.shapes.length > 0
  return (
    <div role="group" aria-label="비트에 실제 쓴 메모" className="flex min-w-0 flex-col overflow-clip rounded-control border border-line bg-surface">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-line bg-canvas px-3 py-2">
        <span className="text-caption font-semibold text-ink-2">비트에 실제 쓴 메모</span>
        {has && <span className="text-caption text-muted">이 종류 진료에서 많이 쓴 차례예요. 맞는 메모가 있으면 [이걸로]를 눌러 바로 학습해요.</span>}
      </div>
      {has ? (
        <>
          <ul className="flex flex-col">
            {bit.shapes.map((shape, index) => (
              <li
                key={shape.visitKey}
                className={`grid grid-cols-[minmax(0,1fr)_64px_72px] items-center gap-3 px-3 py-2 text-small text-ink ${index < bit.shapes.length - 1 || foot ? 'border-b border-line' : ''}`}
              >
                <div className="flex min-w-0 flex-col">
                  {(shape.here || shape.same) && (
                    <span className="mb-0.5 flex flex-wrap gap-1">
                      {shape.here && <span className={`${TAG} bg-accent-soft text-accent-strong`}>위 진료의 메모</span>}
                      {shape.same && <span className={`${TAG} bg-positive-soft text-positive`}>지금 메모와 같아요</span>}
                    </span>
                  )}
                  {linesOf(shape.text).map((line, lineIndex) => (
                    <span key={lineIndex} className="break-words">
                      {line}
                    </span>
                  ))}
                </div>
                <span className="text-right font-semibold whitespace-nowrap tabular-nums">{`${shape.count}건`}</span>
                <button type="button" className={ds.button.secondarySmall} disabled={busy} onClick={() => onUse(shape)}>
                  이걸로
                </button>
              </li>
            ))}
          </ul>
          {foot && <p className="px-3 py-1.5 text-caption text-muted">{foot}</p>}
        </>
      ) : (
        <p className="px-3 py-1.5 text-caption text-muted">이 종류는 비트에서 읽은 메모가 없어요.</p>
      )}
    </div>
  )
}

/**
 * [이걸로] 결과 띠(AC-9922.6·AC-9922.7, 시안 ?s=after·cut 2판): 학습함 초록 → 값만 고친 줄(회색) → 개인정보 줄(노랑) → 잇달아 고침으로 끈 학습(노랑) →
 * 되돌림으로 끈 학습(노랑) → 모양 고침 물음(아직·저장 못 함만, 파랑 + 단추, 저장 못 함은 아래 오류 카드) → 저장 못 함 오류 카드 + [다시 저장].
 * 글·단추는 메모 칸 학습 띠(LearnBandView)와 같다. 저장 중이거나 학습함이 아니고 보일 것이 없으면 띠가 없다
 */
function UseBand({ used, onRetry, onStyleAll, onStyleLine, onStyleSkip }: { used: FirstUseBand; onRetry(): void } & StyleActions) {
  if (used.phase === 'saving') return null
  const learned = used.phase === 'learned'
  const extra = used.valueOnly > 0 || used.personal > 0 || used.off.length > 0 || used.reverted.length > 0 || used.styles.some(asking)
  if (!learned && used.phase !== 'failed' && !extra) return null
  return (
    <div className="flex flex-col gap-1.5">
      {learned && <p className={USE_SAVED}>학습했어요. 처음 3번은 ‘확인 필요’로 보여 드려요.</p>}
      {used.valueOnly > 0 && <p className={USE_GRAY}>{`이 환자 값(좌우·부위·레벨·약)만 고친 줄 ${used.valueOnly}개는 학습하지 않았어요.`}</p>}
      {used.personal > 0 && <p className={USE_WARN}>{`전화번호·주민번호 같은 글이 있는 줄 ${used.personal}개는 학습하지 않았어요.`}</p>}
      {used.off.map((name, index) => (
        <p key={`off-${index}`} className={USE_WARN}>
          {`‘${name}’ 학습은 두 번 잇달아 고쳐져서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.`}
        </p>
      ))}
      {used.reverted.map((name, index) => (
        <p key={`reverted-${index}`} className={USE_WARN}>
          {`‘${name}’ 학습은 원래 글로 되돌려 고쳐서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.`}
        </p>
      ))}
      {used.styles.map((item, index) =>
        asking(item) ? (
          <div key={`style-${index}`} className="flex flex-col gap-1.5">
            <div className={USE_BLUE}>
              <p>{styleQuestion(item.change)}</p>
              <span className="flex-1" />
              <button type="button" className={ds.button.primarySmall} onClick={() => onStyleAll(index)}>
                모든 메모에
              </button>
              {item.change.field === 'levelTight' ? (
                <button type="button" className={ds.button.secondarySmall} onClick={() => onStyleSkip(index)}>
                  이번만
                </button>
              ) : (
                <button type="button" className={ds.button.secondarySmall} onClick={() => onStyleLine(index)}>
                  이 학습만
                </button>
              )}
            </div>
            {item.state === 'failed' && <ErrorCard code="E-LEARN-SAVE" />}
          </div>
        ) : null,
      )}
      {used.phase === 'failed' && (
        <div className="flex flex-col items-start gap-1.5">
          <ErrorCard code={used.code} />
          <button type="button" className={ds.button.primarySmall} onClick={onRetry}>
            다시 저장
          </button>
        </div>
      )}
    </div>
  )
}

export function FirstLearn({
  total,
  kinds,
  confirmed,
  short,
  onRight,
  onFix,
  onStop,
  onLoadMonth,
  onUse,
  used,
  onRetry,
  onStyleAll,
  onStyleLine,
  onStyleSkip,
  locked,
}: {
  /** 불러온 진료 수 */
  total: number
  /** 진료 수 많은 차례의 종류(Worker가 정했다). done은 전에 확인한 종류 */
  kinds: readonly FirstLearnKind[]
  /** 이 칸을 연 뒤 [맞아요]로 확인한 종류 열쇠 */
  confirmed: ReadonlySet<string>
  /** 불러온 기간이 7일보다 짧거나 진료가 없다('한 달 불러오기' 띠, AC-9305.4) */
  short: boolean
  onRight(kind: FirstLearnKind): void
  onFix(kind: FirstLearnKind): void
  onStop(): void
  onLoadMonth(): void
  /** [이걸로](AC-9922.5): 그 종류와 그 모양 */
  onUse(kind: FirstLearnKind, shape: FirstLearnShape): void
  /** [이걸로]로 학습한 진료의 띠(AC-9922.6). null이면 없음 */
  used: FirstUseBand | null
  /** 결과 띠의 [다시 저장] */
  onRetry(): void
  /** 결과 띠 물음의 [모든 메모에]·[이 학습만]·[이번만](AC-9922.7): 그 물음의 차례 번호 */
  onStyleAll(index: number): void
  onStyleLine(index: number): void
  onStyleSkip(index: number): void
  /** 비트에 입력하는 중이면 참(AC-9923.5): [이걸로]를 막는다 */
  locked: boolean
}) {
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set())
  const isDone = (kind: FirstLearnKind) => kind.done || confirmed.has(kind.key)
  const doneKinds = kinds.filter(isDone)
  const covered = doneKinds.reduce((sum, kind) => sum + kind.count, 0)
  const percent = total > 0 ? Math.floor((covered * 100) / total) : 0
  const current = kinds.find((kind) => !isDone(kind) && !skipped.has(kind.key)) ?? null
  /** [이걸로] 막음: 입력 중이거나 학습 저장 중(AC-9922.5·AC-9923.5) */
  const busy = locked || used?.phase === 'saving'

  return (
    <section aria-label="처음 학습" className={`${ds.panel} flex flex-col gap-3 p-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className={ds.panelTitle}>처음 학습</h2>
        <span className="flex-1" />
        <button type="button" className={ds.button.secondarySmall} onClick={onStop}>
          그만
        </button>
      </div>
      <p className="text-small text-ink-2">자주 나온 진료부터 하나씩 봐요. 맞으면 [맞아요], 다르면 [고치기]로 고쳐 학습해요. 언제든 [그만]하고 나중에 이어서 할 수 있어요.</p>
      {kinds.length > 0 && (
        <div className="flex max-w-160 flex-col gap-1.5">
          <div role="progressbar" aria-label="확인한 종류" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2 overflow-clip rounded-control bg-line">
            <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
          </div>
          <span className="text-small text-ink-2">{`확인한 종류가 불러온 진료의 ${percent}%예요 (${doneKinds.length} / ${kinds.length} 종류)`}</span>
        </div>
      )}
      {used && <UseBand used={used} onRetry={onRetry} onStyleAll={onStyleAll} onStyleLine={onStyleLine} onStyleSkip={onStyleSkip} />}
      {current ? (
        <div className="flex flex-col gap-3 rounded-control border border-line bg-canvas p-4">
          <h3 className="text-subtitle font-semibold text-ink">{`${current.name} · 진료 ${current.count}건`}</h3>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)] not-print:max-md:grid-cols-1 gap-3">
            <div role="group" aria-label="차트" className={box}>
              <span className={boxLabel}>차트</span>
              {current.example.chart.map((line, index) => (
                <span key={index} className="break-words">
                  {line}
                </span>
              ))}
            </div>
            <div role="group" aria-label="처방" className={box}>
              <span className={boxLabel}>처방</span>
              {current.example.rx.map((row, index) => (
                <span key={index} className="break-words">
                  {`${row.code} ${row.name}${row.qty === null ? '' : ` ${row.qty}`}`}
                </span>
              ))}
            </div>
            <div role="group" aria-label="지금 메모" className={box}>
              <span className={boxLabel}>지금 메모</span>
              {current.example.memo
                .split('\n')
                .filter((line) => line.trim())
                .map((line, index) => (
                  <span key={index} className="break-words">
                    {line}
                  </span>
                ))}
            </div>
          </div>
          {current.bit && <BitBox bit={current.bit} busy={busy} onUse={(shape) => onUse(current, shape)} />}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={ds.button.primarySmall} onClick={() => onRight(current)}>
              맞아요
            </button>
            <button type="button" className={ds.button.secondarySmall} onClick={() => onFix(current)}>
              고치기
            </button>
            <button type="button" className={ds.button.secondarySmall} onClick={() => setSkipped((now) => new Set(now).add(current.key))}>
              건너뛰기
            </button>
          </div>
        </div>
      ) : (
        kinds.length > 0 && <p className="text-small text-ink-2">불러온 진료의 종류를 다 봤어요.</p>
      )}
      {short && (
        <div className="flex flex-wrap items-center gap-2 rounded-control bg-accent-soft px-4 py-3">
          <p className="text-small text-ink">처음 학습은 한 달쯤 불러온 진료로 하면 좋아요. 지금 불러온 기간이 짧아요.</p>
          <span className="flex-1" />
          <button type="button" className={ds.button.primarySmall} onClick={onLoadMonth}>
            지난 30일 불러오기
          </button>
        </div>
      )}
    </section>
  )
}
