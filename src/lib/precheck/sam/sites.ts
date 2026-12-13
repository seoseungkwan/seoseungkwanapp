import type { Basis } from '@/types/precheck'
import type { SamDx } from '@/types/sam'
import { ANY_IMAGE, GOSI, mri } from './exams'

// 처방 이름의 부위 ↔ 상병의 부위(AC-13002.3 · AC-13006.2) [환자 자료 구역]. 심평원 목록이 아니라 이름으로 맞춰 본 표라
// 그 부위 상병이 없으면 '알림', 부위를 알 수 없는 상병(여러 부위 · 상세불명)만 있으면 '참고'로 낸다

export type Site = '목' | '등·가슴' | '허리·골반' | '어깨·위팔' | '팔꿈치' | '아래팔·손목' | '손' | '허벅지' | '무릎' | '종아리' | '발목·발'
/** codes는 처방 코드 앞자리(엑스레이는 장수와 상관없이 앞 세 자리). dx는 보여 줄 상병 예. also는 부위와 상관없이 맞는 상병 앞자리(종양 · 추적 검사 · 척수 병), gosi는 급여 고시 */
export type SitePair = { id: string; codes: string[]; name: string; site: string; fits: Site[]; dx: string[]; also: string[]; gosi?: Basis }

const EXAMPLE: Record<Site, string> = {
  목: 'M50 M542 M531 M47 M480 S12 S13',
  '등·가슴': 'M546 M41 M51 S20 S22 S23',
  '허리·골반': 'M51 M543 M544 M545 M480 M431 M533 S32 S33',
  '어깨·위팔': 'M75 S40 S42 S43 S46',
  팔꿈치: 'M770 M771 M702 M703 S424 S50 S52 S53',
  '아래팔·손목': 'S52 S56 M654 M772 G560',
  손: 'M653 M654 M18 S60 S61 S62 S63 S66',
  허벅지: 'M16 M706 M87 S70 S72 S73 S76',
  무릎: 'M17 M22 M23 M704 M705 M765 S80 S83',
  종아리: 'S80 S81 S82 S86',
  '발목·발': 'M722 M766 M201 M773 M774 S90 S91 S92 S93',
}

type Row = [id: string, codes: string, name: string, site: string, fits: Site[], dx?: string, also?: string, gosi?: Basis]
const LEG: Site[] = ['허벅지', '무릎', '종아리', '발목·발']
const ARM: Site[] = ['어깨·위팔', '팔꿈치', '아래팔·손목', '손']
const TRUNK: Site[] = ['목', '등·가슴', '허리·골반']
/** 척추 영상에는 척수 · 신경 병과 신경 증상도 맞는다 */
const CORD = `${ANY_IMAGE} A1 G0 G1 G3 G54 G55 G8 G95 G96 G97 G99 Q0 Q7 R20 R26 R29 R32 R33`
const SPINE_DX = 'M50 M51 M480 M431 M46 M542 M545 S12 S22 S32'
const ARM_DX = 'S42 S52 S62 M75 M19 M86'
const LEG_DX = 'S72 S82 S92 M16 M17 M87 M86'
const MRI_JOINT = 'M250 M86 M00 C40 C49'
const ROWS: Row[] = [
  ['splint-arm', 'T6151 T6020', '장상지 부목 · 석고붕대', '장상지(위팔~손)', ARM, 'S42 S50 S52 S53 S56 S62 S63'],
  ['splint-forearm', 'T6152 T6030', '단상지 부목 · 석고붕대', '단상지(아래팔~손)', ARM, 'S50 S52 S53 S56 S60 S62 S63 S66 M654 M770 M771 G560'],
  ['splint-finger', 'T6155 T6090', '손가락(수지부) 부목 · 석고붕대', '수지부(손가락)', ['손']],
  ['splint-leg', 'T6153 T6051 T6052', '장하지 부목 · 석고붕대', '장하지(허벅지~발)', LEG, 'S72 S76 S80 S82 S83 S86 M17 M22 M23'],
  ['splint-shank', 'T6154 T6060 T6061 T6063', '단하지 부목 · 석고붕대', '단하지(종아리~발)', ['종아리', '발목·발']],
  ['tape-joint', 'T6163', '반창고부착술(팔꿈치 · 손목 · 무릎 · 발목)', '팔꿈치 · 손목 · 무릎 · 발목', ['팔꿈치', '아래팔·손목', '손', '무릎', '종아리', '발목·발'], 'S53 S63 S83 S93 M770 M771 M23'],
  ['xr-neck', 'G41', '경추 엑스레이', '목', ['목']],
  ['xr-back', 'G43', '흉추 엑스레이', '등', ['등·가슴']],
  ['xr-waist', 'G45', '요추 엑스레이', '허리', ['허리·골반']],
  ['xr-sacrum', 'G47', '천골 · 미골 엑스레이', '엉치 · 꼬리뼈', ['허리·골반']],
  ['xr-spine', 'G49', '전척추 엑스레이', '척추', ['목', '등·가슴', '허리·골반'], 'M41 M50 M51 M480 M542 M545 M546'],
  ['xr-pelvis', 'G51', '골반 엑스레이', '골반 · 고관절', ['허리·골반', '허벅지'], 'M16 M533 M545 M706 M87 S32 S33 S70 S72 S73'],
  ['xr-hip', 'G52', '고관절 엑스레이', '고관절', ['허벅지', '허리·골반'], 'M16 M706 M87 S70 S72 S73 S76'],
  ['xr-shoulder', 'G31 G32 G33', '어깨(쇄골 · 견갑골 · 견관절) 엑스레이', '어깨', ['어깨·위팔']],
  ['xr-rib', 'G34 G35', '늑골 · 흉골 엑스레이', '가슴', ['등·가슴'], 'S20 S22 S23 M940 G580 M546 R073'],
  ['xr-arm', 'G63', '상박골 엑스레이', '위팔', ['어깨·위팔', '팔꿈치'], 'S40 S42 S43 S46 M75'],
  ['xr-elbow', 'G62', '주관절 엑스레이', '팔꿈치', ['팔꿈치']],
  ['xr-forearm', 'G61', '전박골 엑스레이', '아래팔', ['팔꿈치', '아래팔·손목'], 'S50 S51 S52 S53 S56 M770 M771'],
  ['xr-wrist', 'G64 G65 G66', '손목 · 손 엑스레이', '손목 · 손', ['아래팔·손목', '손'], 'S52 S60 S62 S63 M654 M18 M674 G560'],
  ['xr-finger', 'G81', '손가락 엑스레이', '손가락', ['손'], 'S60 S61 S62 S63 M653 M18 M151'],
  ['xr-thigh', 'G71', '대퇴골 엑스레이', '허벅지', ['허벅지', '무릎'], 'S70 S72 S76 M16 M17'],
  ['xr-knee', 'G72 G77', '무릎(슬관절 · 슬개골) 엑스레이', '무릎', ['무릎']],
  ['xr-shank', 'G73', '하퇴골 엑스레이', '종아리', ['무릎', '종아리', '발목·발'], 'S80 S81 S82 S86'],
  ['xr-ankle', 'G74', '족관절 엑스레이', '발목', ['종아리', '발목·발'], 'S82 S86 S90 S92 S93 M766 M773'],
  ['xr-foot', 'G75', '족골 엑스레이', '발', ['발목·발']],
  ['xr-toe', 'G82', '발가락 엑스레이', '발가락', ['발목·발'], 'S90 S91 S92 S93 M201 M204 M774'],
  ['xr-limb', 'G56', '하지 전장 엑스레이', '다리', [...LEG, '허리·골반'], 'M16 M17 M21 M217 S72 S82'],
  ['tr-neck', 'MM051', '경추 견인', '목', ['목']],
  ['tr-waist', 'MM052', '골반 견인', '허리', ['허리·골반']],

  ['ct-spine', 'HA446 HA449 HA456 HA459 HA466 HA469 HA516 HA519 HA526 HA529 HA536 HA539 HA546 HA549 HA856 HA859', 'CT — 척추', '척추', TRUNK, SPINE_DX, CORD, GOSI.ct],
  ['ct-arm', 'HA447 HA457 HA467 HA517 HA527 HA537 HA547 HA557 HA857', 'CT — 팔', '팔(어깨~손)', ARM, ARM_DX, ANY_IMAGE, GOSI.ct],
  ['ct-leg', 'HA448 HA458 HA468 HA518 HA528 HA538 HA548 HA558 HA858', 'CT — 다리', '다리(골반~발)', [...LEG, '허리·골반'], LEG_DX, ANY_IMAGE, GOSI.ct],
  ['mr-cervical', mri('HI', '09'), 'MRI — 경추(목)', '목', ['목'], 'M50 M480 M471 M542 S12 S13 S14 G95', CORD, GOSI.mriSpine],
  ['mr-thoracic', mri('HI', '10'), 'MRI — 흉추(등)', '등', ['등·가슴'], 'M51 M480 M546 S22 S24 G95', CORD, GOSI.mriSpine],
  ['mr-lumbar', mri('HI', '11'), 'MRI — 요천추(허리)', '허리', ['허리·골반'], 'M51 M480 M431 M544 S32 S34 G834', CORD, GOSI.mriSpine],
  ['mr-spine', mri('HI', '12', '13'), 'MRI — 척추 전체 · 척추강', '척추', TRUNK, SPINE_DX, CORD, GOSI.mriSpine],
  // 관절 MRI의 급여 상병은 점검 규칙 MR-06이 보고, 여기서는 찍은 부위가 맞는지만 본다
  ['mr-shoulder', mri('HE', '15'), 'MRI — 어깨(견관절)', '어깨', ['어깨·위팔'], MRI_JOINT, ANY_IMAGE, GOSI.mri],
  ['mr-elbow', mri('HE', '16'), 'MRI — 팔꿈치(주관절)', '팔꿈치', ['팔꿈치'], MRI_JOINT, ANY_IMAGE, GOSI.mri],
  ['mr-wrist', mri('HE', '17'), 'MRI — 손목(수관절)', '손목 · 손', ['아래팔·손목', '손'], MRI_JOINT, ANY_IMAGE, GOSI.mri],
  ['mr-hip', mri('HE', '18'), 'MRI — 고관절', '고관절', ['허벅지', '허리·골반'], MRI_JOINT, ANY_IMAGE, GOSI.mri],
  ['mr-si', mri('HE', '19'), 'MRI — 천장골관절', '엉치', ['허리·골반'], 'M86 C41 C795', ANY_IMAGE, GOSI.mri],
  ['mr-knee', mri('HE', '20'), 'MRI — 무릎(슬관절)', '무릎', ['무릎'], `S83 M234 ${MRI_JOINT}`, ANY_IMAGE, GOSI.mri],
  ['mr-ankle', mri('HE', '21'), 'MRI — 발목관절', '발목', ['종아리', '발목·발'], MRI_JOINT, ANY_IMAGE, GOSI.mri],
  ['mr-arm', mri('HE', '22'), 'MRI — 팔(관절 외)', '팔', ARM, MRI_JOINT, ANY_IMAGE, GOSI.mri],
  ['mr-leg', mri('HE', '23'), 'MRI — 다리(관절 외)', '다리', [...LEG, '허리·골반'], MRI_JOINT, ANY_IMAGE, GOSI.mri],
  // 갈비뼈 초음파에는 흉막 · 폐 질환과 가슴 증상도 맞는다
  ['us-chest', 'EB422', '초음파 — 흉부(갈비뼈 · 흉막)', '가슴(갈비뼈 · 흉벽 · 흉막)', ['등·가슴'], 'S22 S20 S23 M940 R07 J90 J93', `${ANY_IMAGE} A1 G58 I3 I5 J L0 Q6 Q7 R0 R2 R59 R9 S432 T0 T14`, GOSI.usChest],
  ['us-finger', 'EB461', '초음파 — 손가락', '손가락', ['손'], undefined, ANY_IMAGE, GOSI.us],
  ['us-toe', 'EB462', '초음파 — 발가락', '발가락', ['발목·발'], undefined, ANY_IMAGE, GOSI.us],
  ['us-elbow', 'EB463', '초음파 — 팔꿈치(주관절)', '팔꿈치', ['팔꿈치'], undefined, ANY_IMAGE, GOSI.us],
  ['us-knee', 'EB464', '초음파 — 무릎(슬관절)', '무릎', ['무릎', '종아리'], EXAMPLE.무릎, ANY_IMAGE, GOSI.us],
  ['us-hip', 'EB465', '초음파 — 고관절', '고관절', ['허벅지', '허리·골반'], EXAMPLE.허벅지, ANY_IMAGE, GOSI.us],
  ['us-shoulder', 'EB466', '초음파 — 어깨(견관절)', '어깨', ['어깨·위팔'], undefined, ANY_IMAGE, GOSI.us],
  ['us-wrist', 'EB467', '초음파 — 손목관절', '손목 · 손', ['아래팔·손목', '손'], undefined, ANY_IMAGE, GOSI.us],
  ['us-ankle', 'EB468', '초음파 — 발목관절', '발목', ['종아리', '발목·발'], EXAMPLE['발목·발'], ANY_IMAGE, GOSI.us],
]
export const SITE_PAIRS: readonly SitePair[] = ROWS.map(([id, codes, name, site, fits, dx, also, gosi]) => ({
  id,
  codes: codes.split(' '),
  name,
  site,
  fits,
  dx: (dx ?? fits.map((item) => EXAMPLE[item]).join(' ')).split(' '),
  also: also?.split(' ') ?? [],
  ...(gosi ? { gosi } : {}),
}))

/** 상병 앞자리 → 부위. 긴 것부터 본다. 없으면 다섯째 자리(부위 번호)로 본다. 한국표준질병분류의 이름과 대 봤다 */
const DX_SITE: [string, Site[]][] = (
  [
    ['S1 M50 M530 M542 G542 M433 M434 M436 M451 M452 M953 T000 T010 T020 T030 T040', ['목']],
    ['M531 G540', ['목', '어깨·위팔']],
    ['M453', ['목', '등·가슴']],
    ['S2 M546 M940 G543 G580 M454 M954 R071 R072 R073 R074 R078', ['등·가슴']],
    ['M51 M5435 M5445 M5455 M455 T001 T011 T021 T031 T041', ['등·가슴', '허리·골반']],
    ['S3 M533 M543 M544 M545 M461 M961 G541 G544 M456 M457 M458 M955', ['허리·골반']],
    ['M450 M5430 M5440 M5450 T08 T09 T21 T91 Q675', TRUNK],
    ['S4 M75 M920', ['어깨·위팔']],
    ['S424', ['어깨·위팔', '팔꿈치']],
    ['S500 S510 S53 M702 M703 M770 M771', ['팔꿈치']],
    ['S5 G562 G563 M921', ['팔꿈치', '아래팔·손목']],
    ['S630 S633 S635 M931', ['아래팔·손목']],
    ['S6 M654 M700 M772 G560 G561 T23 T922', ['아래팔·손목', '손']],
    ['S600 S601 S610 S611 S622 S623 S624 S625 S626 S627 S631 S632 S634 S636 S637 S643 S644 S652 S653 S654 S655 S670 S680 S681 S682', ['손']],
    ['M18 M151 M152 M200 M653 M701 M720 M922 Q681', ['손']],
    ['T22', ['어깨·위팔', '팔꿈치', '아래팔·손목']],
    ['T002 T012 T022 T024 T032 T042 T10 T11 T92 M923', ARM],
    ['S7 M16 M706 M707 M760 M761 M762 G571 G572', ['허벅지']],
    ['M91 M930 G570 Q65', ['허벅지', '허리·골반']],
    ['S724 M763', ['허벅지', '무릎']],
    ['S83 M17 M22 M23 M660 M704 M705 M712 M764 M765 M794 M924 Q682 Q741', ['무릎']],
    ['S80 S81 S870 S880 M925 G573 G574', ['무릎', '종아리']],
    ['S82', ['무릎', '종아리', '발목·발']],
    ['S8', ['종아리']],
    ['S86 M670 M766', ['종아리', '발목·발']],
    ['S9 M201 M202 M203 M204 M205 M206 M214 M216 M722 M767 M773 M774 M775 M926 M927 G575 G576 T25 Q66', ['발목·발']],
    ['T24', ['허벅지', '무릎', '종아리']],
    ['T003 T013 T023 T025 T033 T043 T12 T13 T93', LEG],
  ] as [string, Site[]][]
)
  .flatMap(([list, sites]) => list.split(' ').map((prefix): [string, Site[]] => [prefix, sites]))
  .sort((a, b) => b[0].length - a[0].length)

/** 한국표준질병분류 부위 번호. 척추 병(M40~M54): 0 여러 곳 · 1 · 2 목 · 3 목과 등 · 4 등 · 5 등과 허리 · 6 · 7 · 8 허리와 엉치 */
const SPINE: Record<string, Site[]> = { 0: TRUNK, 1: ['목'], 2: ['목'], 3: ['목', '등·가슴'], 4: ['등·가슴'], 5: ['등·가슴', '허리·골반'], 6: ['허리·골반'], 7: ['허리·골반'], 8: ['허리·골반'] }
/** 그 밖의 근골격 병: 1 어깨 · 2 위팔(팔꿈치 포함) · 3 아래팔(손목 포함) · 4 손 · 5 골반 · 넓적다리 · 6 아래다리(무릎 포함) · 7 발목 · 발 · 8 머리 · 목 · 갈비 · 몸통 · 척추 */
const LIMB: Record<string, Site[]> = {
  1: ['어깨·위팔'],
  2: ['어깨·위팔', '팔꿈치'],
  3: ['아래팔·손목', '손'],
  4: ['손', '아래팔·손목'],
  5: ['허벅지', '허리·골반'],
  6: ['무릎', '종아리'],
  7: ['발목·발'],
  8: TRUNK,
}
/** 생체역학적 병변(M99)은 부위 번호가 따로 있다: 0 머리 · 1 목 · 2 등 · 3 허리 · 4 엉치 · 5 골반 · 6 다리 · 7 팔 · 8 가슴우리 · 9 배 */
const BIOMECH: Record<string, Site[]> = { 0: [], 1: ['목'], 2: ['등·가슴'], 3: ['허리·골반'], 4: ['허리·골반'], 5: ['허리·골반'], 6: LEG, 7: ARM, 8: ['등·가슴'], 9: [] }
/** 팔다리 관절 병(M00~M25). 부위 번호가 없어도 척추는 아니다(척추는 M40~M54) */
const JOINT = /^M[0-2]/
/** 척추 병. 부위 번호가 없어도 팔다리는 아니다 */
const BACK = /^M(?:4|5[0-4])/
/** 근골격 상병일 수 있지만 글자만으로 부위를 모르는 갈래: 부위 불명 손상 · 연조직염 · 신경 · 당뇨발 · 선천 기형 · 종양 · 통증 · 추적 관찰 */
const MAYBE = /^(?:[MTLQCDZ]|G[5-9]|E1|R2|R52)/

/** 상병 하나의 부위. 근골격과 상관없으면 빈 목록, 알 수 없으면 null */
export function sitesOf(code: string): Site[] | null {
  const found = DX_SITE.find(([prefix]) => code.startsWith(prefix))
  if (found) return found[1]
  if (BACK.test(code)) return SPINE[code[4]] ?? null
  if (code.startsWith('M99')) return BIOMECH[code[4]] ?? null
  if (code[0] === 'M') return LIMB[code[4]] ?? null
  return MAYBE.test(code) ? null : []
}

export const siteOf = (code: string) => SITE_PAIRS.find((pair) => pair.codes.some((item) => code.startsWith(item))) ?? null

/** 이 상병이 그 처방에 맞는가. 부위를 알 수 없으면 null */
export function siteFits(pair: SitePair, code: string): boolean | null {
  if (pair.also.some((prefix) => code.startsWith(prefix))) return true
  return sitesOf(code)?.some((site) => pair.fits.includes(site)) ?? null
}

/** 부위가 분명한 처방인데 그 부위 상병이 하나도 없으면 그 짝. sure = 다른 부위 상병뿐(알림), 아니면 부위를 알 수 없는 상병이 섞여 있음(참고) */
export function siteMiss(code: string, dx: readonly SamDx[]): { pair: SitePair; sure: boolean } | null {
  const pair = siteOf(code)
  const list = dx.filter((item) => item.pos !== '배제')
  if (!pair || !list.length) return null
  const elsewhere = pair.fits.every((site) => TRUNK.includes(site)) ? JOINT : pair.fits.some((site) => TRUNK.includes(site)) ? null : BACK
  let sure = true
  for (const item of list) {
    const fits = siteFits(pair, item.code)
    if (fits) return null
    if (fits === null && !elsewhere?.test(item.code)) sure = false
  }
  return { pair, sure }
}
