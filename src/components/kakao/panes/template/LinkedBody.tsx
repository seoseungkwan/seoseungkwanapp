import { useId } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { isSlot, SLOTS, type KakaoValues } from '@/lib/kakao/template'
import type { KakaoSlot } from '@/types/kakao'
import { HINT, KEY } from '../settings/ui'
import { blanksIn, slotOf, type Link } from './link'
import { PICK } from './SolapiPick'

// 통과한 솔라피 문구를 골랐을 때 글 칸 자리(spec kakao-alimtalk AC-11324.2 · AC-11324.3, 시안 ?s=kat · ?s=katno):
// 읽기만 되는 솔라피 글 + 빈칸마다 우리 칸 고르기 · 예시. 빈칸이 하나도 없으면 환자용으로 못 쓴다는 글. 글은 글자 노드로만 그린다

const SLOT_NAME: Record<KakaoSlot, string> = { 환자명: '환자 이름', 병원명: '병원 이름', 예약일시: '예약 날짜와 시간', 진료항목: '진료 항목', 병원전화: '병원 전화' }
const CELL = 'h-12 whitespace-nowrap border-b border-line px-3 py-1.5 first:pl-2'

type Props = {
  link: Link
  /** 예시(미리 보기와 같은 값) */
  values: KakaoValues
  /** 솔라피 글을 못 읽어 짝을 바꿀 수 없다 */
  locked: boolean
  onSlot(blank: string, slot: KakaoSlot): void
}

export function LinkedBody({ link, values, locked, onSlot }: Props) {
  const bodyId = useId()
  const tableId = useId()
  const blanks = blanksIn(link)
  return (
    <>
      {blanks.length === 0 && <NoBlank />}
      <div role="group" aria-labelledby={bodyId} className="grid gap-1.5">
        <span id={bodyId} className={KEY}>
          문구 <small className={`${HINT} font-normal`}>심사를 통과한 글이라 여기서는 고칠 수 없어요</small>
        </span>
        <p className="rounded-control border border-line bg-canvas px-3 py-2.5 text-body break-words whitespace-pre-wrap text-ink">
          {link.content.split(/(#\{[^{}]*\})/).map((text, at) =>
            at % 2 === 1 ? (
              <span key={at} className={ds.chip.accent}>
                {text}
              </span>
            ) : (
              text
            ),
          )}
        </p>
      </div>
      {blanks.length > 0 && (
        <div className="grid gap-1.5">
          <span id={tableId} className={KEY}>
            빈칸에 들어갈 것 <small className={`${HINT} font-normal`}>이름이 같으면 저절로 맞춰요</small>
          </span>
          <div className={ds.table.wrap}>
            <table aria-labelledby={tableId} className={ds.table.table}>
              <tbody>
                {blanks.map((blank) => {
                  const slot = slotOf(link, blank)
                  return (
                    <tr key={blank}>
                      <td className={CELL}>
                        <span className={ds.chip.accent}>{`#{${blank}}`}</span>
                      </td>
                      <td className={CELL}>
                        <select
                          aria-label={`${blank}에 넣을 것`}
                          className={`${PICK} min-w-50!`}
                          value={slot ?? ''}
                          disabled={locked}
                          onChange={({ target: { value } }) => isSlot(value) && onSlot(blank, value)}
                        >
                          {slot === null && (
                            <option value="" disabled>
                              고르세요
                            </option>
                          )}
                          {SLOTS.map((one) => (
                            <option key={one} value={one}>
                              {SLOT_NAME[one]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className={`${CELL} text-ink-2`}>{slot !== null && values[slot]}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}

function NoBlank() {
  return (
    <div className="grid gap-2 rounded-control border border-negative/30 bg-negative-soft px-4 py-3 text-small text-ink-2">
      <p className="flex items-center gap-2 text-subtitle font-semibold text-ink">
        <Icon name="alert" className="text-negative" />이 글에는 빈칸이 없어 환자에게 쓸 수 없어요
      </p>
      <p>
        모든 분께 같은 이름 · 같은 날짜로 나가요. 솔라피에서 이름 자리는 <b className="font-semibold">{'#{환자명}'}</b>, 날짜 자리는 <b className="font-semibold">{'#{예약일시}'}</b>로 바꿔 새로
        등록해 주세요. 내 번호로 시험하는 것은 이대로도 돼요.
      </p>
    </div>
  )
}
