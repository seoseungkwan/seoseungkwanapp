import { bubbleOf, TalkBubble } from '@/components/kakao/TalkBubble'
import { ds } from '@/components/ui/classes'
import type { KakaoValues } from '@/lib/kakao/template'
import { apptLabel } from '@/lib/kakao/when'
import { cellsOf, COLUMNS, phoneText, type SendRow } from '@/lib/patients/kakaoSend'
import type { KakaoSrc, KakaoTemplate } from '@/types/kakao'
import { CheckMark } from './FollowupRows'

// 환자 탭 명단 넷의 [카톡 보내기] 표와 미리 보기(spec kakao-fu-send REQ-15004, 시안 fu · res · gcal · rc). 이름 · 차트번호 · 원장님이 쓴 말은 여기서만 그린다.
// 줄은 props로만 받고 밖으로 내보내지 않는다(고르기는 줄 열쇠만 알린다). 번호는 lib/patients/kakaoSend가 이미 가린 글이다.
// 더한 분(spec kakao-add-easy AC-15402.1)은 명단 줄 위에 옅은 바탕으로 있고, 명단의 구분 · 시각 자리에 '직접 더함'과 [빼기]가 있다

// 몸 칸: rows/KakaoPickRows와 같은 크기 · 여백. 글자색은 줄(tr)이 정한다(보낼 수 없는 줄은 흐리게)
const CELL = 'h-11 whitespace-nowrap border-b border-line px-3 py-1 first:pl-5 last:pr-5'
const LAST_CELL = `${CELL} max-w-60 overflow-clip text-ellipsis`
const REMOVE = `ml-2 cursor-pointer rounded-control text-small font-medium text-accent underline-offset-3 transition not-disabled:hover:underline disabled:cursor-not-allowed disabled:opacity-40 ${ds.focusRing}`

function Box({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange(on: boolean): void }) {
  return (
    <span className={ds.checkboxWrap}>
      <input type="checkbox" className={ds.checkbox} aria-label={label} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <CheckMark />
    </span>
  )
}

export function KakaoSendRows({
  src,
  rows,
  checked,
  locked,
  templateName,
  onCheck,
  onShow,
  onRemove,
}: {
  src: KakaoSrc
  rows: readonly SendRow[]
  /** 고른 줄 열쇠 */
  checked: ReadonlySet<string>
  /** 보내는 중이거나 확인 창이 떠 있음 */
  locked: boolean
  /** 문구 칸 글(' 안내'를 뺀 이름) */
  templateName: string
  onCheck(keys: readonly string[], on: boolean): void
  /** 미리 보기에 보일 줄 */
  onShow(key: string): void
  /** 더한 분 빼기 */
  onRemove(key: string): void
}) {
  const open = rows.filter((row) => row.why === null).map(({ key }) => key)
  return (
    // 정기 주사는 줄이 많을 수 있다: 보내는 단추가 멀리 밀리지 않게 표 안에서 넘긴다
    <div className={`${ds.table.wrap} max-h-150 overflow-y-auto`}>
      <table className={ds.table.table}>
        <thead>
          <tr>
            <th scope="col" className={ds.table.th}>
              <Box label="모두 고르기" checked={open.length > 0 && open.every((key) => checked.has(key))} disabled={locked || open.length === 0} onChange={(on) => onCheck(open, on)} />
            </th>
            {['받는 분', '휴대폰', COLUMNS[src][0], '문구', ...COLUMNS[src].slice(1)].map((head) => (
              <th key={head} scope="col" className={ds.table.th}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const [middle, ownLast] = cellsOf(src, row)
            // 정기 주사 표의 '다음 예정일' 칸에는 더할 때 고른 날이 온다
            const last = row.manual && src === 'recall' ? apptLabel(row.day, null) : ownLast
            return (
              <tr key={row.key} className={`${row.manual ? 'bg-canvas' : ''} ${row.why ? 'text-muted' : 'cursor-pointer text-ink hover:bg-canvas'}`} onClick={row.why ? undefined : () => onShow(row.key)}>
                <td className={CELL}>
                  <Box
                    label={`${row.name} 고르기`}
                    checked={row.why === null && checked.has(row.key)}
                    disabled={locked || row.why !== null}
                    onChange={(on) => onCheck([row.key], on)}
                  />
                </td>
                <td className={CELL}>
                  <b className="font-semibold">{row.name}</b>
                  <span className="block text-caption text-muted">{row.directPhone ? '직접 입력' : row.chart ? `차트 ${row.chart}` : '차트번호 없음'}</span>
                </td>
                <td className={`${CELL} tabular-nums`}>{phoneText(src, row.phone)}</td>
                <td className={CELL}>
                  {row.manual ? (
                    <>
                      <span className={ds.chip.accent}>직접 더함</span>
                      <button
                        type="button"
                        aria-label={`${row.name} 빼기`}
                        disabled={locked}
                        className={REMOVE}
                        onClick={(event) => {
                          event.stopPropagation()
                          onRemove(row.key)
                        }}
                      >
                        빼기
                      </button>
                    </>
                  ) : (
                    middle
                  )}
                </td>
                <td className={CELL}>{row.why ? <span className={ds.chip[row.why.tone]}>{row.why.text}</span> : templateName}</td>
                {last !== undefined && <td className={LAST_CELL}>{last}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** 오른쪽 미리 보기: 솔라피에서 통과한 글에 그분 값을 채운 것 */
export function KakaoSendPreview({ template, values, clinic }: { template: KakaoTemplate; values: KakaoValues; clinic: string }) {
  return <TalkBubble title={`${values.환자명}님께 갈 카톡`} action={<span className={ds.chip.positive}>솔라피에서 통과한 글</span>} clinic={clinic} {...bubbleOf(template, values)} />
}
