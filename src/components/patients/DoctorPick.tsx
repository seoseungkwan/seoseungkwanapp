import type { DoctorChoice } from './doctors'
import { Segment } from './PlanSegment'

// [전체 | OOO 원장님 | …] 단추(spec fu-doctor AC-15703.1). 코드가 빈 글(모름)이어도 [전체]와 섞이지 않게 앞에 =를 붙인다

export function DoctorPick({ options, value, onPick }: DoctorChoice) {
  return (
    <Segment
      label="원장님"
      options={[['all', '전체'], ...options.map(({ code, label }): [string, string] => [`=${code}`, label])]}
      value={value === undefined ? 'all' : `=${value}`}
      onPick={(key) => onPick(key === 'all' ? undefined : key.slice(1))}
    />
  )
}
