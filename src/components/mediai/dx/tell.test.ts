import { beforeAll, describe, expect, it } from 'vitest'
import { EXAMS, ownUltrasound } from '@/lib/precheck/sam/exams'
import { findNeeds } from '@/lib/precheck/sam/needs'
import { SITE_PAIRS } from '@/lib/precheck/sam/sites'
import { loadTables } from '@/workers/precheck/tables'
import type { Tables } from '@/types/precheck'
import type { SamNeed } from '@/types/sam'
import { readDx } from './read'
import { orderCode, pickNeeds, tellDx } from './tell'

// 찾을 말 → 줄 → 답 글(spec mediai-dx REQ-13602 · REQ-13603, design.md 4절). 줄은 지어내지 않고 SAM점검의 진짜 표에서 뽑는다

let tables: Tables
let all: SamNeed[]
/** 표의 모든 줄에 `{이름} 상병`으로 물은 답(AC-13602.4) */
let told: Map<SamNeed, string>
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error('표를 못 불렀다')
  tables = loaded.value
  all = findNeeds(tables, '')
  told = new Map(all.map((need) => [need, answer(`${need.name} 상병`) ?? '']))
}, 60_000)

/** answer.ts가 Worker에 물을 것: 처방 코드면 그 코드, 아니면 빈 글(모든 줄) */
const listFor = (word: string) => {
  const code = orderCode(word)
  return code === null ? all : findNeeds(tables, code)
}
const ids = (word: string) => pickNeeds(word, listFor(word)).map((need) => need.id)
const tell = (word: string) => tellDx(word, listFor(word))
/** 질문 하나의 답 글. null = 이 질문이 아님 */
function answer(question: string): string | null {
  const read = readDx(question)
  return read === null ? null : read.kind === 'say' ? read.text : tell(read.word)
}

const PREFIX = '코드는 앞자리예요. M17이면 M170도 맞아요.'
const OTHERS = '상병이 맞아도 횟수 · 기간 같은 다른 기준은 따로 봐야 해요.'
const REAL_ONLY = '환자에게 실제로 있는 상병일 때만 넣어 주세요.'
const CHOOSE = '어느 처방인지 골라서 다시 물어봐 주세요.'
const DRUG_GROUP = '약은 성분마다 달라요. 성분 이름이나 아홉 자리 코드로 물어봐 주세요. 예: 알렌드론산 상병'
const none = (word: string) => `‘${word}’: 처방별 상병 표에 없어요. 처방 코드나 이름으로 다시 물어봐 주세요. 약은 성분 이름이나 아홉 자리 코드로 물어봐 주세요.`
const text = (...lines: string[]) => lines.join('\n')

describe('AC-13602.1 처방 코드로 찾기', () => {
  it.each([
    ['MM131', ['rule:TP-05']],
    ['mm131', ['rule:TP-05']],
    ['MM131에', ['rule:TP-05']],
    ['LA232', ['rule:LA-26', 'rule:LA-28', 'rule:LA-29']],
    ['M0111', ['kind:wound']],
    ['669502030', ['drug:rabeprazole']],
    ['HE120', ['rule:MR-06', 'site:mr-knee']],
  ])('AC-13602.1: 그 처방에 걸리는 줄이다 — %s', (word, found) => {
    expect(ids(word)).toEqual(found)
  })

  it('AC-13602.1: 글자로 찾아온 줄 가운데 상병 코드에 그 글이 든 줄은 쓰지 않는다', () => {
    expect(findNeeds(tables, 'M4806').length).toBeGreaterThan(0)
    expect(ids('M4806')).toEqual([])
    expect(answer('M4806 상병')).toBe(none('M4806'))
  })

  it('AC-13602.1: 처방 코드인지 이름인지 가른다', () => {
    expect(['MM131', 'la232', 'M0111', '669502030', 'MM131은'].map(orderCode)).toEqual(['MM131', 'LA232', 'M0111', '669502030', 'MM131'])
    expect(['TPI', '도수치료', '관절 MRI', 'HLA-B27', '라베프라졸 20mg', '비타민B12', '12345678'].map(orderCode)).toEqual(Array(7).fill(null))
  })
})

describe('AC-13602.2 이름으로 찾기', () => {
  it('AC-13602.2: 이름이 같은 것 → 그 말로 시작하는 것 → 든 것 차례로 처음 걸린 무리만 쓴다', () => {
    expect(ids('프레가발린')).toEqual(['drug:pregabalin'])
    expect(ids('프레가발린 서방정')).toHaveLength(1)
    expect(ids('아세트아미노펜')).toEqual(['drug:acetaminophen'])
    expect(ids('파모티딘')).toHaveLength(2)
    expect(ids('신경차단술')).toEqual(['rule:LA-28', 'rule:LA-29'])
    expect(ids('TPI')).toEqual(['rule:TP-05'])
    expect(ids('HLA B27')).toEqual(['kind:lab-b27'])
    expect(ids('비타민 B12')).toHaveLength(1)
  })

  it.each([
    ['TPI', '통증유발점 주사(TPI)'],
    ['통증유발점주사', '통증유발점 주사(TPI)'],
    ['도수 치료', '도수치료'],
    ['비타민B12', '히드록소코발라민(비타민B12 주사)'],
    ['비타민 B12', '히드록소코발라민(비타민B12 주사)'],
    ['HLA B27', 'HLA-B27 검사'],
    ['라베프라졸 20mg', '라베프라졸 10·20mg'],
    ['프롤리아', '데노수맙 60mg(프롤리아 계열)'],
    ['나프록센+수마트립탄', '나프록센+수마트립탄'],
  ])('AC-13602.2: 적은 낱말이 모두 이름의 낱말과 통째로 같으면 상병을 바로 보인다 — %s', (word, name) => {
    expect(tell(word).split('\n')[0]).toBe(`${name}에 맞는 상병이에요. 이 가운데 하나는 있어야 해요.`)
  })

  it.each([
    ['이온삼투', '이온삼투요법'],
    ['수압팽창', '수압팽창술(MM410)'],
    ['칼시토닌', '프로칼시토닌 검사'],
    ['B12', '히드록소코발라민(비타민B12 주사)'],
    ['수마트립탄', '나프록센+수마트립탄'],
    ['시메티콘 알베린', '알베린 + 시메티콘'],
  ])('AC-13602.2: 일부만 같거나 섞인 약의 성분 하나면 한 줄이라도 이름만 보여 고르게 한다 — %s', (word, name) => {
    expect(tell(word)).toBe(text(CHOOSE, `· ${name}`))
  })

  it('AC-13602.2: 쓰임 글이나 상병 이름에만 든 줄은 쓰지 않는다', () => {
    expect(ids('물리치료')).toEqual(['kind:pt'])
    expect(findNeeds(tables, '물리치료').length).toBeGreaterThan(1)
    expect(ids('대상포진')).toEqual([])
    expect(answer('타이레놀 상병')).toBe(none('타이레놀'))
  })

  it('AC-13602.2: 한 글자면 찾지 않는다', () => {
    expect(ids('약')).toEqual([])
    expect(ids('목')).toEqual([])
    expect(tell('목')).toBe(none('목'))
  })

  it('AC-13602.2: 적은 그대로 먼저 찾고 없을 때만 끝 토씨를 뗀다', () => {
    expect(ids('TPI에')).toEqual(['rule:TP-05'])
    expect(ids('TPI에는')).toEqual(['rule:TP-05'])
    expect(ids('무릎 MRI는')).toEqual(['site:mr-knee'])
    expect(ids('무릎 엑스레이')).toEqual(['site:xr-knee'])
    expect(tell('위장약은')).toBe(DRUG_GROUP)
  })
})

describe('AC-13602.3 흔히 부르는 말', () => {
  it.each([
    ['도수', ['rule:MN-05']],
    ['충격파', ['rule:ES-02']],
    ['물치', ['kind:pt']],
    ['통증유발점', ['rule:TP-05']],
    ['뼈주사', ['rule:IJ-13']],
    ['무릎 엑스레이', ['site:xr-knee']],
    ['무릎 MRI', ['site:mr-knee']],
    ['어깨 초음파', ['site:us-shoulder']],
    ['허리 엑스레이', ['site:xr-waist']],
    ['목 엑스레이', ['site:xr-neck']],
    ['발목 엑스레이', ['site:xr-ankle']],
    ['손목 엑스레이', ['site:xr-wrist']],
    ['발 엑스레이', ['site:xr-foot']],
    ['요추 MRI', ['site:mr-lumbar']],
    ['무릎MRI', ['site:mr-knee']],
    ['무릎mri', ['site:mr-knee']],
    ['등 엑스레이', ['site:xr-back']],
    ['팔꿈치 엑스레이', ['site:xr-elbow']],
    ['갈비뼈 엑스레이', ['site:xr-rib']],
    ['가슴 엑스레이', ['kind:xr-chest']],
    ['허벅지 엑스레이', ['site:xr-thigh']],
    ['종아리 엑스레이', ['site:xr-shank']],
    ['발목 MRI', ['site:mr-ankle']],
    ['손목 초음파', ['site:us-wrist']],
    ['허리 CT', ['site:ct-spine']],
    ['등 CT', ['site:ct-spine']],
    ['경추 CT', ['site:ct-spine']],
    ['요추CT', ['site:ct-spine']],
    ['흉추 CT', ['site:ct-spine']],
    ['목 CT', ['kind:ct-neck', 'site:ct-spine']],
    ['관절 MRI', ['rule:MR-06']],
    ['무릎 MRI 검사', ['site:mr-knee']],
    ['무릎 MRI촬영', ['site:mr-knee']],
    ['무릎 MRI 검사는', ['site:mr-knee']],
    ['무릎 관절 MRI', ['site:mr-knee']],
    ['발목 관절 MRI', ['site:mr-ankle']],
    ['발목 초음파', ['site:us-ankle']],
    ['어깨 관절 초음파 검사', ['site:us-shoulder']],
    ['체외충격파 치료', ['rule:ES-02']],
    ['충격파치료', ['rule:ES-02']],
    ['허리 도수치료', ['rule:MN-05']],
    ['목 어깨 도수', ['rule:MN-05']],
    ['어깨 충격파', ['rule:ES-02']],
    ['무릎 체외충격파 치료는', ['rule:ES-02']],
    ['무릎 물리치료', ['kind:pt']],
    ['허리 TPI', ['rule:TP-05']],
    ['어깨 뼈주사', ['rule:IJ-13']],
    ['허리 TPI 주사', ['rule:TP-05']],
    ['허리 통증유발점 주사', ['rule:TP-05']],
    ['허리 통증유발점주사', ['rule:TP-05']],
    ['허리 견인', ['site:tr-waist']],
    ['허리 견인치료', ['site:tr-waist']],
    ['허리 견인 치료는', ['site:tr-waist']],
    ['요추 견인', ['site:tr-waist']],
    ['목 견인', ['site:tr-neck']],
    ['목 견인치료', ['site:tr-neck']],
    ['견인치료', ['site:tr-neck', 'site:tr-waist']],
    ['발목 관절 엑스레이', ['site:xr-ankle']],
    ['무릎 관절 엑스레이 촬영', ['site:xr-knee']],
    ['측두하악 관절 엑스레이', ['kind:xr-jaw']],
    ['다리 MRI', ['site:mr-leg']],
    ['TPI주사', ['rule:TP-05']],
    ['허리 TPI주사', ['rule:TP-05']],
    ['무릎관절 MRI', ['site:mr-knee']],
    ['무릎관절MRI', ['site:mr-knee']],
    ['무릎관절 엑스레이', ['site:xr-knee']],
    ['어깨관절 초음파는', ['site:us-shoulder']],
    ['발목관절 엑스레이', ['site:xr-ankle']],
    ['발목관절 MRI', ['site:mr-ankle']],
    ['고관절 MRI', ['site:mr-hip']],
    ['상처 처치', ['kind:wound']],
    ['단순 처치', ['kind:wound']],
    ['류마티스 인자', ['kind:lab-rf']],
    ['류마티스 인자 검사', ['kind:lab-rf']],
    ['파상풍 면역글로불린', ['drug:tetanus-ig']],
  ])('AC-13602.3: 맞는 줄이고, 하나면 상병을 바로 보인다 — %s', (word, found) => {
    expect(ids(word).sort()).toEqual([...found].sort())
    expect(tell(word).startsWith(CHOOSE)).toBe(found.length > 1)
  })

  it.each(['복부 초음파', '복부 초음파 검사', '배 초음파 검사', '배초음파'])('AC-13602.3: 배 초음파는 상복부 · 하복부 · 소아 복부를 함께 고르게 한다 — %s', (word) => {
    expect(answer(`${word} 상병`)).toBe(text(CHOOSE, '· 초음파 — 상복부(간 · 담낭 · 췌장)', '· 초음파 — 하복부(충수 · 장 · 서혜부 · 항문)', '· 초음파 — 소아 복부'))
  })

  it('AC-13602.3: 정해 둔 처방이 아니면 앞의 부위 말을 떼지 않는다', () => {
    expect(answer('무릎 수술 상병')).toBe(none('무릎 수술'))
  })

  it('AC-13602.3: 연골주사는 관절에 놓는 히알루론산 일곱 줄을 고르게 한다', () => {
    const seven = ['rule:HY-01', 'rule:HY-03', 'drug:ha-joint-20', 'drug:ha-joint-25', 'drug:ha-joint-bdde', 'drug:ha-joint-dvs', 'drug:ha-joint-hmda']
    expect(ids('연골주사')).toEqual(seven)
    expect(ids('연골 주사')).toEqual(seven)
    expect(ids('무릎 연골주사')).toEqual(seven)
    expect(ids('PN · 콜라겐 주사')).toEqual(['rule:HY-16'])
    expect(answer('연골주사 상병')).toBe(
      text(
        CHOOSE,
        '· 히알루론산 20 · 25mg 주사',
        '· 1회용 히알루론산 주사',
        '· 히알루론산 관절주사 20mg',
        '· 히알루론산 관절주사 25mg',
        '· 가교 히알루론산 60mg(시노비안 계열, 한 번 맞는 주사)',
        '· 가교 히알루론산 혼합겔 40mg(레시노원 계열)',
        '· 그 밖에 1가지',
      ),
    )
  })

  it('AC-13602.3: 히알루론산 주사는 20 · 25mg와 1회용을 함께 고르게 한다', () => {
    const found = ids('히알루론산 주사')
    expect(found).toEqual(expect.arrayContaining(['rule:HY-01', 'rule:HY-03']))
    expect(found).not.toContain('drug:ha-eye-surgery')
  })

  it.each(['소염진통제', '진통제', '근이완제', '항생제', '위장약', '골다공증약', '골다공증 주사', '골다공증 치료제', '항히스타민제', '기침약', '가래약', '제산제', '변비약', '비염약', '코약'])('AC-13602.3: 약 갈래만 적으면 약 갈래 글이고 다른 약의 줄이 나오지 않는다 — %s', (word) => {
    expect(ids(word)).toEqual([])
    expect(answer(`${word} 상병`)).toBe(DRUG_GROUP)
  })
})

describe('AC-13602.5 · AC-13602.6 이름이 일부만 같은 말', () => {
  it.each(['프롤로', '비타민D', '비타민D 주사', '비타민 D', '비타민D주사', '프롤로 주사'])('AC-13602.5: 표에 없는 이름이면 없을 때의 글이다 — %s', (word) => {
    expect(answer(`${word} 상병`)).toBe(none(word))
  })

  it('AC-13602.5: 비타민D 검사는 표에 있다', () => {
    expect(ids('비타민D 검사')).toEqual(['rule:VD-01'])
  })

  it.each([
    ...['칼시토닌', '등 신경차단술', '하이알', '히드로코르티손', '비타민', '발 MRI', '팔 초음파', '알로에'],
    ...['무릎', '어깨', '허리', '머리', '무릎 발목', '손 발', '아래팔', '피부'],
    ...['좌약', '물약', '눈 주사', '스테로이드 주사', '면역글로불린', '기능검사', '20mg', '1회용 주사', '류마티스'],
    ...['수액', '스프레이', '수술용', '주사액', '외용액', '혼합겔', '구강부착정', '단일', '성분', '인자', '수용성', '투석용', '안과', '운동', '레이저', '온열', '한냉', '늑골골절', '염증성'],
    ...['다리 관절 MRI', '관절 초음파', '관절 초음파 검사'],
  ])('AC-13602.6: 상병이 하나도 나오지 않는다 — %s', (word) => {
    const back = answer(`${word} 상병`)!
    expect(back === none(word) || back.startsWith(`${CHOOSE}\n· `)).toBe(true)
    expect(back).not.toMatch(/^· [A-Z]\d* /m)
    expect(back).not.toContain('맞는 상병이에요')
  })

  it('AC-13602.6: 관절이 아닌 줄은 관절로 물으면 이름만 보여 고르게 한다', () => {
    expect(tell('다리 관절 MRI')).toMatch(new RegExp(`^${CHOOSE}\n· .*관절 외`))
  })

  it('AC-13602.6: 이름의 낱말을 앞뒤로 한 글자만 줄여도 상병을 바로 보이지 않는다', () => {
    const wrong: string[] = []
    for (const need of all) {
      for (const piece of new Set(need.name.split(/[\s·(),—-]+/).filter((one) => /^[가-힣]{3,}$/.test(one)))) {
        for (const cut of [piece.slice(0, -1), piece.slice(1)]) {
          const back = tell(cut)
          if (!back.includes('맞는 상병이에요')) continue
          const [told] = pickNeeds(cut, all)
          // 줄인 말이 다른 이름의 낱말이거나(관절강내주사 → 관절…) 정해 둔 흔한 말이면 괜찮다
          if (!told!.name.toLowerCase().split(/[\s·(),—-]+/).includes(cut) && !['충격파', '도수'].includes(cut)) wrong.push(`${cut} → ${told!.name}`)
        }
      }
    }
    expect([...new Set(wrong)]).toEqual([])
  })
})

describe('AC-13602.4 · AC-13603.1 표의 모든 줄', () => {
  it('AC-13602.4: 이름을 그대로 물으면 모두 그 줄 하나다', () => {
    expect(all.length).toBeGreaterThanOrEqual(430)
    const wrong = all.flatMap((need) => {
      const read = readDx(`${need.name} 상병`)
      const found = read?.kind === 'dx' ? ids(read.word) : [JSON.stringify(read)]
      return found.length === 1 && found[0] === need.id ? [] : [`${need.name} → ${found.join(', ')}`]
    })
    expect(wrong).toEqual([])
  })

  it('AC-13603.1: 상병 코드 · 이름 · 근거가 표와 같고 빈 줄 · undefined · 빈 이름이 없다', () => {
    for (const [need, full] of told) {
      const lines = full.split('\n')
      expect(lines.filter((line) => line.trim() === '' || /undefined|null|NaN|\s$|:$|·$/.test(line)), need.id).toEqual([])
      expect(lines[0], need.id).toContain(need.name)

      const dots = lines.filter((line) => line.startsWith('· '))
      const codes = need.dx.slice(0, 8).map(({ code, name }) => `· ${code} ${name}`)
      const rest = need.dx.length + (need.also?.length ?? 0) - codes.length
      expect(dots, need.id).toEqual(rest > 0 ? [...codes, `· 그 밖에 ${rest}가지(SAM점검 › 처방별 상병)`] : codes)
      expect(need.dx.every(({ code, name }) => code !== '' && name !== ''), need.id).toBe(true)

      const [{ doc, number }] = need.basis as [SamNeed['basis'][number]]
      const basis = lines.filter((line) => line.startsWith('근거: '))
      expect(basis, need.id).toEqual([`근거: ${number === '' || doc.includes(number) ? doc : `${doc} ${number}`}`])
    }
  })

  it('AC-13603.3: 상병을 보이는 답은 모두 실제로 있는 상병일 때만이라는 글로 끝난다', () => {
    for (const [need, full] of told) {
      const looks = need.dx.length > 0 || need.from === '급여기준'
      expect(full.endsWith(`\n${OTHERS}\n${REAL_ONLY}`), need.id).toBe(looks)
    }
    expect(answer('LA232 상병')!.endsWith(`\n${OTHERS}\n${REAL_ONLY}`)).toBe(true)
  })
})

describe('AC-13603.1 · AC-13603.2 줄 하나의 글', () => {
  it('AC-13603.1 · AC-13603.2: 약 — 쓰임 · 참고 · 근거와 못 보인 상병 수', () => {
    expect(answer('라베프라졸 10·20mg 상병')).toBe(
      text(
        '라베프라졸 10·20mg에 맞는 상병이에요. 이 가운데 하나는 있어야 해요.',
        '· K21 위-식도역류병',
        '· K25 위궤양',
        '· K26 십이지장궤양',
        '· K27 상세불명 부위의 소화성 궤양',
        '· 그 밖에 14가지(SAM점검 › 처방별 상병)',
        PREFIX,
        '쓰임: 위·십이지장궤양, 위식도역류질환(치료·유지), 헬리코박터 제균 병용, 졸링거-엘리슨증후군',
        '참고: 위염(K29)만 있으면 허가 밖이에요. 소염진통제 궤양 예방에는 허가가 없어요',
        '근거: 프로톤 펌프 억제 경구제 (심평원 약제 세부사항 책 2026년 7월판 389쪽) 보건복지부 고시 제2022-268호',
        OTHERS,
        REAL_ONLY,
      ),
    )
  })

  it('AC-13603.1: 점검 규칙은 쓰임(점검에 걸렸을 때의 말투)을 보이지 않는다', () => {
    expect(answer('TPI 상병 뭐 있어야 해')).toBe(
      text(
        '통증유발점 주사(TPI)에 맞는 상병이에요. 이 가운데 하나는 있어야 해요.',
        '· M791 근통(근막통증)',
        PREFIX,
        '근거: 사127 근막동통유발점 주사자극치료[1일당]의 급여기준 보건복지부 고시 제2023-56호(구 제2016-204호)',
        OTHERS,
        REAL_ONLY,
      ),
    )
    for (const [{ id }, full] of told) expect(full.includes('쓰임:'), id).toBe(!id.startsWith('rule:'))
  })

  it('AC-13603.2: 규칙마다 한 줄은 쓰임 자리에 있고, 상병이 여덟보다 많으면 나머지를 센다', () => {
    expect(answer('충격파 상병')).toBe(
      text(
        '체외충격파에 맞는 상병이에요. 이 가운데 하나는 있어야 해요.',
        '· M753 어깨의 석회성 힘줄염',
        '· M751 회전근개증후군',
        '· M770 내측상과염',
        '· M771 외측상과염(테니스엘보)',
        '· M706 대퇴골돌기윤활낭염',
        '· M768 발을 제외한 다리의 기타 골부착부병증',
        '· M765 무릎뼈힘줄염',
        '· M766 아킬레스힘줄염',
        '· 그 밖에 2가지(SAM점검 › 처방별 상병)',
        PREFIX,
        '비급여 치료예요. 위 상병은 실손보험 분쟁 기준의 부위 질환이에요.',
        '근거: 체외충격파 실손 분쟁조정기준(7개 부위, 부위당 6회·연 12회·주 1회, 금기) 금감원 보도자료 2026-06-24',
        OTHERS,
        REAL_ONLY,
      ),
    )
  })

  it('AC-13603.2: 관절 MRI는 비급여 한 줄 다음에 참고 줄이 온다', () => {
    const lines = answer('관절 MRI 상병은')!.split('\n')
    expect(lines.slice(9)).toEqual([
      '· 그 밖에 18가지(SAM점검 › 처방별 상병)',
      PREFIX,
      '위 상병이 아니면 비급여예요.',
      '참고: 류마티스 · 강직척추염 · 결합조직 병과 결핵은 산정특례 대상 환자만 따로 인정돼요. 대상인지 확인해 주세요.',
      '근거: 일반 MRI(관절) 급여기준 4개 항목 보건복지부 고시 제2022-51호',
      OTHERS,
      REAL_ONLY,
    ])
  })

  /** 이 글이 한 줄로 든 표의 줄들 */
  const withLine = (line: string) => [...told].filter(([, full]) => full.split('\n').includes(line)).map(([{ id }]) => id)

  it('AC-13603.2: 규칙 넷의 한 줄은 그 규칙에만 붙는다', () => {
    expect(withLine('비급여 치료예요. 위 상병은 실손보험 분쟁 기준의 부위 질환이에요.')).toEqual(['rule:ES-02'])
    expect(withLine('위 상병이 아니면 비급여예요.')).toEqual(['rule:MR-06'])
    expect(withLine('위 상병이 없으면 약값은 환자가 모두 내요.')).toEqual(['rule:HY-01'])
    expect(withLine('위 상병이 아니면 환자가 모두 내요.')).toEqual(['rule:PH-13'])
  })

  it('AC-13603.2: 비급여 초음파 한 줄은 급여 고시가 따로 없는 초음파 열 줄에만, 쓰임 바로 아래에 붙는다', () => {
    const line = '산정특례나 ‘의심 1회’가 아니면 비급여예요.'
    const ultrasounds = [...SITE_PAIRS.map((pair) => ({ id: `site:${pair.id}`, codes: pair.codes })), ...EXAMS.map((exam) => ({ id: `kind:${exam.id}`, codes: exam.codes }))].filter(({ codes }) => codes.some((code) => code.startsWith('EB')))
    const plainOnes = ultrasounds.filter(({ codes }) => !codes.some(ownUltrasound)).map(({ id }) => id)
    expect(plainOnes).toHaveLength(10)
    expect(withLine(line).sort()).toEqual([...plainOnes].sort())
    const lines = answer('무릎 초음파 상병')!.split('\n')
    expect(lines.slice(lines.indexOf(line) - 1, lines.indexOf(line) + 2)).toEqual(['쓰임: 무릎 부위의 상병이 있어야 해요', line, '근거: 초음파 검사의 급여기준 보건복지부 고시 제2023-105호'])
  })

  it('AC-13603.2: 관절 MRI 부위 아홉 줄의 한 줄은 코드가 MR-06에 걸리는 부위 줄에만 붙는다', () => {
    const line = '관절 MRI 급여기준에 맞는 상병이 아니면 비급여예요.'
    const whole = (code: string) => code.padEnd(5, '0')
    const hit = SITE_PAIRS.filter((pair) => pair.codes.some((code) => findNeeds(tables, whole(code)).some(({ id }) => id === 'rule:MR-06'))).map((pair) => `site:${pair.id}`)
    expect(hit).toHaveLength(9)
    expect(withLine(line).sort()).toEqual([...hit].sort())
    const lines = answer('무릎 MRI 상병')!.split('\n')
    expect(lines[lines.indexOf(line) - 1]).toBe('쓰임: 무릎 부위의 상병이 있어야 해요')
  })

  it('AC-13603.2: 부위만 보는 처방', () => {
    expect(answer('신경차단술 — 부위 상병')).toBe(
      text('신경차단술 — 부위: 시술한 부위와 같은 부위의 상병이 있어야 해요.', '근거: 신경차단술의 산정기준(HIRA 자보심사센터 2026-01 안내에 전문 수록) 보건복지부 고시 제2023-242호', OTHERS, REAL_ONLY),
    )
  })

  it('AC-13603.2: 상병을 보지 않는 처방', () => {
    expect(answer('CBC 상병')).toBe(
      text('일반혈액(CBC) 검사: SAM점검에서 상병을 보지 않아요.', '쓰임: 여러 병에 두루 쓰는 검사라 상병을 보지 않아요(시술 전 확인 · 약 부작용 확인 · 염증 확인 등)', '근거: 처방 이름에 맞춘 표(심평원 목록이 아님)'),
    )
  })

  it('AC-13603.1: 근거 번호가 문서 이름에 이미 든 글이면 문서 이름만이다', () => {
    const need = all.find(({ id }) => id === 'drug:allopurinol')!
    expect(tell(need.name)).toContain(`\n근거: ${need.basis[0]!.doc}\n`)
  })
})

describe('AC-13603.4 줄이 둘 이상', () => {
  it('AC-13603.4: 처방 코드로 물으면 기준마다 이어 보인다', () => {
    expect(answer('LA232 상병')).toBe(
      [
        '이 코드에 걸린 기준이 3가지예요. 해당하는 것마다 상병이 있어야 해요.',
        text(
          '뇌신경 차단술(LA232 등)에 맞는 상병이에요. 이 가운데 하나는 있어야 해요.',
          '· G50 삼차신경의 장애',
          '· G51 안면신경장애',
          '· G52 기타 뇌신경의 장애',
          '· G43 편두통',
          '· G44 기타 두통증후군',
          '· K076 턱관절장애',
          '· R51 두통',
          '· B02 대상포진',
          PREFIX,
          '근거: 공개사례 턱관절(치과): 국소마취 목적 신경차단 불인정·KK090 인정·자78 불인정 HIRA 공개사례 2026-01-30',
        ),
        text('신경차단술 — 부위: 시술한 부위와 같은 부위의 상병이 있어야 해요.', '근거: 신경차단술의 산정기준(HIRA 자보심사센터 2026-01 안내에 전문 수록) 보건복지부 고시 제2023-242호'),
        text(
          '신경차단술 — 통증 상병에 맞는 상병이에요. 이 가운데 하나는 있어야 해요.',
          '· M 근골격계 질환 모두',
          '· S 부위가 적힌 손상 모두',
          '· T 여러 부위 손상 · 화상 · 부위 모름 손상',
          '· G5 신경 · 신경뿌리 장애',
          '· G6 다발신경병증',
          '· B02 대상포진',
          '· C 악성 신생물(암)',
          '· R51 두통',
          '· 그 밖에 1가지(SAM점검 › 처방별 상병)',
          PREFIX,
          '근거: 공개심의사례 신경차단술 4항목(XIV~XVII, 37사례) 진료심사평가위원회 2024-07-31 공개',
        ),
        text(OTHERS, REAL_ONLY),
      ].join('\n\n'),
    )
  })

  it('AC-13603.4: 이름으로 물으면 고르게 하고 여섯을 넘으면 나머지를 센다', () => {
    expect(answer('신경차단술 상병')).toBe(text(CHOOSE, '· 신경차단술 — 부위', '· 신경차단술 — 통증 상병'))
    const found = pickNeeds('초음파', all)
    expect(found.length).toBeGreaterThan(6)
    expect(answer('초음파 상병')).toBe(text(CHOOSE, ...found.slice(0, 6).map(({ name }) => `· ${name}`), `· 그 밖에 ${found.length - 6}가지`))
  })
})

describe('AC-13601.4 거꾸로 물은 글', () => {
  it('AC-13601.4: 답에 처방 이름이 하나도 없다(글에 정해 둔 예 하나 빼고)', () => {
    for (const question of ['M751 상병', 'k219 상병', 'M170 상병', 'K219 상병', 'M17 상병 뭐 넣어', 'G560 상병 알려줘', 'S83이면 어떤 처방 넣어', 'M170 상병에 무슨 약 써', '무릎 관절염 상병이면 무슨 약 써']) {
      const back = answer(question)!
      expect(back, question).toBe('상병을 보고 처방을 권해 드리지는 않아요. 처방 이름으로 물으면 있어야 할 상병을 알려 드려요. 예: 도수치료 상병 뭐 있어야 해')
      expect(all.filter(({ name }) => back.replace(/ 예: .*$/, '').includes(name)), question).toEqual([])
    }
  })

  it('AC-13601.4: 처방 코드처럼 다섯 글자로 적은 상병 코드에도 처방 이름이 나오지 않는다', () => {
    const codes = [...new Set(all.flatMap((need) => [...need.dx, ...(need.also ?? [])].map(({ code }) => code)))].filter((code) => code.length === 5)
    for (const code of [...codes, 'M4806', 'M1716', 'S8320']) expect(answer(`${code} 상병`), code).toBe(none(code))
  })
})
