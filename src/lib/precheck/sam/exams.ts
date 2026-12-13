import type { Basis } from '@/types/precheck'

// 검사 · 영상마다 있어야 할 상병(AC-13006.8 · 10 · 11) [환자 자료 구역].
// 고시는 병 이름으로 적혀 있다. 상병 코드로 옮긴 것은 우리 판단이고, 헛경고를 줄이려고 앞자리를 넓게 잡았다.
// 처방 코드 앞자리와 부위는 비트 수가표의 이름에서 확인했다. 척추 · 팔다리 영상과 흉부 초음파는 부위를 봐야 해서 sites.ts에 있다

/** 심평원 '요양급여의 적용기준 및 방법에 관한 세부사항과 심사지침'(2026년 7월판)의 쪽 */
const BOOK = 'https://www.hira.or.kr/ebooksc/2026/08/BZ202608113877543.pdf#page='
const gosi = (doc: string, no: string, effective: string, page: number): Basis => ({ doc, number: `보건복지부 고시 제${no}호`, effective, url: `${BOOK}${page}` })
export const GOSI = {
  ct: gosi('일반 전산화단층영상진단(CT) 급여기준', '2023-242', '2024-01-01', 586),
  mri: gosi('자기공명영상진단(MRI) 급여기준', '2022-51', '2022-03-01', 593),
  mriBrain: gosi('뇌 · 뇌혈관 · 경부혈관 MRI 급여기준', '2024-159', '2024-08-01', 595),
  mriNeck: gosi('두경부 MRI 급여기준', '2019-229', '2019-11-01', 600),
  mriBody: gosi('흉부 · 복부 MRI 급여기준', '2019-229', '2019-11-01', 605),
  mriHeart: gosi('심장 · 심혈관 MRI 급여기준', '2019-229', '2019-11-01', 618),
  mriSpine: gosi('척추 MRI 급여기준', '2023-293', '2024-01-01', 622),
  us: gosi('초음파 검사의 급여기준', '2023-105', '2023-07-01', 396),
  usUpper: gosi('상복부 초음파 급여기준', '2023-293', '2024-01-01', 399),
  usLower: gosi('하복부 · 비뇨기 초음파 급여기준', '2024-22', '2024-03-01', 401),
  usMale: gosi('남성생식기 초음파 급여기준', '2023-293', '2024-01-01', 406),
  usFemale: gosi('여성생식기 초음파 급여기준', '2021-183', '2021-07-01', 409),
  usChild: gosi('소아 복부 초음파 급여기준', '2023-293', '2024-01-01', 412),
  usEye: gosi('눈 초음파 급여기준', '2021-183', '2021-07-01', 415),
  usThyroid: gosi('갑상선 · 부갑상선 초음파 급여기준', '2022-32', '2022-02-15', 417),
  usNeck: gosi('경부 초음파 급여기준', '2023-293', '2024-01-01', 419),
  usBreast: gosi('유방 · 액와부 초음파 급여기준', '2021-183', '2021-07-01', 422),
  usChest: gosi('흉부(흉벽 · 흉막 · 늑골) 초음파 급여기준', '2021-183', '2021-07-01', 424),
  usHeart: gosi('심장 초음파 급여기준', '2023-293', '2024-01-01', 427),
  pct: gosi('프로칼시토닌 검사 급여기준', '2024-18', '2024-02-01', 217),
  ferritin: gosi('철대사검사(페리틴) 급여기준', '2021-266', '2021-11-01', 219),
  ddimer: gosi('D-dimer 검사 급여기준', '2021-102', '2021-04-01', 222),
  microalbumin: gosi('미량알부민 검사 급여기준', '2018-105', '2018-06-01', 228),
  a1c: gosi('헤모글로빈A1c · 프락토자민 검사 급여기준', '2020-279', '2021-01-01', 229),
  glycated: gosi('당화알부민 검사 급여기준', '2020-120', '2020-07-01', 230),
  thyroid: gosi('갑상선기능 검사 급여기준', '2022-283', '2023-01-01', 231),
  bnp: gosi('뇌성나트륨이뇨펩타이드(BNP) 검사 급여기준', '2018-254', '2019-01-01', 236),
  bone: gosi('생화학적 골표지자 검사 급여기준', '2019-131', '2019-08-01', 243),
  pth: gosi('부갑상선호르몬 검사 급여기준', '2019-315', '2020-01-01', 243),
  ccp: gosi('항CCP항체 검사 급여기준', '2020-173', '2020-09-01', 288),
  b27: gosi('HLA-B27 검사 급여기준', '2019-315', '2020-01-01', 290),
} satisfies Record<string, Basis>

/** codes는 처방 코드 앞자리, prefixes는 맞는 상병 앞자리(비면 상병을 보지 않는다), shown은 먼저 보일 상병. gosi가 없으면 이름으로 맞춘 표라 '참고'로 낮춘다 */
export type Exam = { id: string; codes: string[]; name: string; use: string; prefixes: string[]; shown: string[]; gosi?: Basis }

/** 암 · 양성 종양, 뼈와 관절의 결핵, 추적 검사는 어느 영상에도 맞는다 */
export const ANY_IMAGE = 'C D0 D1 D2 D3 D4 A18 Z0 Z8 Z9'
/** MRI는 같은 부위가 촬영 방법(백의 자리 1~5)마다 코드가 있다 */
export const mri = (letters: 'HE' | 'HI', ...parts: string[]) => parts.flatMap((part) => ['1', '2', '3', '4', '5'].map((way) => `${letters}${way}${part}`)).join(' ')

const HEAD = 'S0 T0 T14 T90 G F I6 I7 R2 R4 R5 H4 H5 H8 H9 Q0 Q2 Q7 Q8 A0 A1 A3 A8 B0 B4 B5 B9 E0 E2 E7 E8 O1'
const FACE = 'S0 T0 T14 T90 T95 E05 E2 G5 H J K0 K1 M95 Q1 Q3 R0 R4 R5'
const NECK = 'S1 T0 T14 T17 T27 E0 I7 I8 J K1 L0 Q1 Q3 R0 R1 R2 R4 R5'
/** 가슴 · 골반을 찍으면 함께 보는 뼈와 관절 */
const CHEST_BONE = 'S2 S42 S43 M40 M41 M54 M80 M84 M86 M88 M89 M94 Q6 Q7 D86'
const PELVIS_BONE = 'S3 S7 M16 M24 M25 M43 M45 M46 M48 M53 M54 M60 M62 M70 M76 M80 M84 M86 M87 M88 M89 Q65'
type Row = [id: string, codes: string, name: string, use: string, prefixes: string, shown: string, gosi?: Basis]
const IMAGES: Row[] = [
  ['xr-chest', 'G21 G23', '흉부 엑스레이', '폐 · 심장 질환이나 가슴 손상, 가슴 통증 상병이 있어야 해요', `J I A0 A1 B4 B9 R0 R5 R6 R9 T0 T14 T17 T91 G58 Q2 Q3 E85 U0 O ${CHEST_BONE}`, 'S22 S20 S23 M940 R07 R05 J18 J20 J90 J93 I50'],

  ['ct-head', 'HA441 HA451 HA461 HA511 HA521 HA531 HA551 HA561 HA594 HA851', 'CT — 머리', '뇌혈관질환 · 머리 손상 · 종양 · 감염 · 뇌전증이나 신경 증상 상병이 있어야 해요', HEAD, 'S06 S02 I60 I61 I63 C71 G40 G45 G91 R51 R42', GOSI.ct],
  ['ct-face', 'HA40 HA41 HA50 HA591 HA592 HA593 HA80 HA813', 'CT — 얼굴 · 눈 · 코 · 귀', '얼굴 · 눈 · 코 · 귀의 손상이나 염증 · 종양 상병이 있어야 해요', FACE, 'S02 S05 J32 J34 H05 H66 H71 H91 K11 C31', GOSI.ct],
  ['ct-neck', 'HA443 HA453 HA463 HA513 HA523 HA533 HA853', 'CT — 목(척추 아님)', '목의 종양 · 염증 · 림프절 부음이나 기도가 좁아진 상병이 있어야 해요', NECK, 'R59 J36 J39 J38 K11 E04 C73 C32 S11 T17', GOSI.ct],
  ['ct-chest', 'HA424 HA434 HA444 HA464 HA514 HA524 HA534 HA554 HA834', 'CT — 흉부', '폐 · 흉막 · 심혈관 질환이나 가슴 손상 상병이 있어야 해요', `J I A1 B4 B9 R0 R5 R6 R9 T0 T14 T17 T91 G58 Q2 Q3 E85 M3 U0 ${CHEST_BONE}`, 'R91 J84 J90 J93 J47 R04 A15 C34 I71 I26 S22 S27', GOSI.ct],
  ['ct-abdomen', 'HA425 HA435 HA445 HA465 HA515 HA525 HA535 HA835', 'CT — 복부 · 골반', '간 · 담도 · 췌장 · 콩팥 · 장의 질환이나 배 손상, 복통 · 혈뇨 상병이 있어야 해요', `K N I7 I8 A0 A1 B1 R1 R3 R5 R6 R7 R9 T0 T14 Q4 Q5 Q6 E2 O ${PELVIS_BONE}`, 'K74 K80 K83 K85 K35 K56 N20 N13 R10 R31 C22 S36', GOSI.ct],

  ['mr-brain', mri('HI', '01', '35', '36'), 'MRI — 뇌 · 뇌혈관 · 경부혈관', '뇌종양 · 뇌혈관질환 · 감염 · 퇴행 질환 · 뇌전증 · 머리 손상이나 신경 증상 상병이 있어야 해요', HEAD, 'I63 I61 I67 C71 D32 D35 G20 G30 G35 G40 G50 S06 R51 R42', GOSI.mriBrain],
  ['mr-neck', mri('HI', '03', '04', '05', '06', '07', '08'), 'MRI — 두경부', '얼굴 · 눈 · 코 · 귀 · 목의 종양 · 감염 · 염증 · 혈관 질환 상병이 있어야 해요', `${FACE} ${NECK} Q8`, 'C07 D11 D18 H05 H46 H71 H81 H91 J32 J39', GOSI.mriNeck],
  ['mr-chest', mri('HI', '25', '37'), 'MRI — 흉부 · 흉부혈관', '흉부 종양이나 폐 · 흉벽 질환, 대동맥 질환 상병이 있어야 해요', `A1 I J M3 Q2 Q3 R0 R5 R9 T0 T14 ${CHEST_BONE}`, 'C34 C37 C38 D15 I71 J98', GOSI.mriBody],
  ['mr-body', mri('HI', '27', '28', '29', '30', '31', '32', '33', '34', '38'), 'MRI — 복부 · 골반', '복부 · 골반의 종양, 담도 · 췌장 질환, 크론병, 혈관 질환이나 배 손상 상병이 있어야 해요', `A1 B1 E2 I7 I8 K N O Q4 Q5 Q6 R1 R3 R7 R9 T0 T14 ${PELVIS_BONE}`, 'C22 C25 C61 C56 C20 K80 K83 K86 K50 I71 N80 D25 S36', GOSI.mriBody],
  ['mr-heart', mri('HI', '24', '40'), 'MRI — 심장 · 심혈관', '심장이나 심혈관 질환 상병이 있어야 해요', 'I Q2 R0 R5 R9 E85 M3', 'I42 I25 I40 I51 Q21 D15', GOSI.mriHeart],
  ['mr-breast', mri('HI', '26'), 'MRI — 유방', '유방의 종양이나 질환 상병이 있어야 해요', 'N6 R59 R92 Q8 T85', 'C50 D05 D24 N63'],

  ['us-eye', 'EB411 EB412', '초음파 — 눈', '눈의 질환이나 손상 상병이 있어야 해요', 'H S0 T15 T26 T90 E05 E1 Q1 M35', 'H25 H33 H35 H43 H05 S05', GOSI.usEye],
  ['us-thyroid', 'EB414', '초음파 — 갑상선 · 부갑상선', '갑상선 · 부갑상선 질환이나 목의 덩이 상병이 있어야 해요', 'E0 E2 E89 E83 O90 Q8 R13 R22 R49 R59', 'E04 E05 E06 E03 C73 D34 E21', GOSI.usThyroid],
  ['us-neck', 'EB415', '초음파 — 목(갑상선 아님)', '목의 림프절 · 침샘 · 덩이나 염증 상병이 있어야 해요', 'R13 R22 R49 R59 A1 B2 E0 I8 J K1 L0 L7 M436 Q1 Q6 Q8 S1 T14', 'R59 R22 I88 K11 L04 C77 D11', GOSI.usNeck],
  ['us-breast', 'EB421 EB423 EB424', '초음파 — 유방 · 겨드랑이', '유방이나 겨드랑이의 덩이 · 염증 · 통증 상병이 있어야 해요', 'N6 R22 R59 R92 I8 L0 L7 O9 Q8 S2 T85', 'N63 N60 N64 D24 C50 R59', GOSI.usBreast],
  ['us-heart', 'EB43', '초음파 — 심장', '심장 질환이나 가슴 통증 · 두근거림 · 숨참 상병이 있어야 해요', 'I R0 R5 R6 R9 E Q2 Q8 J M0 M3 N18 N19 G45 G46 O T82', 'I20 I25 I50 I48 I34 I42 R00 R06 R07 Q21', GOSI.usHeart],
  ['us-upper', 'EB441 EB442', '초음파 — 상복부(간 · 담낭 · 췌장)', '간 · 담낭 · 담도 · 비장 · 췌장 질환이나 복통 상병이 있어야 해요', 'K A0 A1 B1 B2 D5 D6 D7 E I8 N1 N2 O2 Q4 R1 R5 R6 R7 R9 S3 T0 T14', 'K76 K74 K80 K81 K82 K85 K86 B18 R10 R94', GOSI.usUpper],
  ['us-lower', 'EB443 EB444 EB445 EB446 EB447', '초음파 — 하복부(충수 · 장 · 서혜부 · 항문)', '장 · 서혜부 · 항문의 질환이나 복통 상병이 있어야 해요', 'K A0 A1 I8 L0 N O P Q4 Q5 Q6 R1 R2 R3 R5 R6 S3 T0 T14', 'K35 K37 K40 K56 K57 K60 K61 R10', GOSI.usLower],
  ['us-child', 'EB458', '초음파 — 소아 복부', '복부 질환이나 복통 상병이 있어야 해요', 'K N A0 A1 B1 D7 E8 I8 P Q R1 R3 R5 R6 S3 T0 T14 T18', 'K35 K56 K59 R10', GOSI.usChild],
  ['us-urinary', 'EB448 EB449 EB450', '초음파 — 콩팥 · 부신 · 방광', '콩팥 · 방광의 질환이나 혈뇨 · 소변 증상 상병이 있어야 해요', 'N R1 R3 R8 R9 E1 E2 E7 I1 M10 O Q6 S3 T0 T14 T19', 'N20 N13 N18 N28 N30 N32 N39 R31 R33', GOSI.usLower],
  ['us-male', 'EB451 EB452 EB453 EB454', '초음파 — 전립선 · 음낭', '전립선 · 음낭 · 음경의 질환이나 소변 증상 상병이 있어야 해요', 'N A5 B2 E2 I8 K4 Q5 R1 R3 R7 R9 S3 T14', 'N40 N41 N43 N44 N45 C61 I86 R33', GOSI.usMale],
  ['us-female', 'EB455 EB456 EB457', '초음파 — 자궁 · 난소', '자궁 · 난소의 질환이나 아랫배 통증 · 생리 이상 상병이 있어야 해요', 'N O A5 E2 K6 Q5 R1 R3 S3 T14 T19 T83 Z3', 'D25 N80 N83 N85 N92 N93 N94 R10', GOSI.usFemale],
  ['us-pregnant', 'EB51', '초음파 — 임산부', '임신 상병이 있어야 해요', 'O N9 P Z3', 'Z34 Z35 Z32 O20', GOSI.us],
  ['us-soft', 'EB469 EB470 EB471', '초음파 — 연부조직 · 여러 관절', '덩이 · 염증이나 근골격 손상 상병이 있어야 해요', 'M S T L I8 G5 Q R2 R5 R6', 'D17 M71 M67 M62 M06 L02 R22'],
  ['us-vessel', 'EB481 EB482 EB483 EB484 EB485 EB486 EB487 EB488 EB489 EB490', '초음파 — 혈관', '혈관 질환이나 다리 부음 · 저림 상병이 있어야 해요', 'I G4 R2 R4 R5 R6 E1 E7 H3 H8 L9 M3 M79 N18 Q2 S T', 'I83 I80 I82 I70 I73 I65 I74'],
]

const LABS: Row[] = [
  ['lab-a1c', 'D306 D3030 D3040', '당화혈색소(HbA1c) · 프락토자민 검사', '당뇨병을 진단하거나 지켜볼 때 쓰는 검사라 당뇨병이나 높은 혈당 상병이 있어야 해요', 'E10 E11 E12 E13 E14 E16 E89 O24 P70 R73 R81 R35 R631 R634 G590 G632 H360 N083 Z131 Z833', 'E11 E10 E14 R73 O24', GOSI.a1c],
  ['lab-glycated', 'D3090', '당화알부민 검사', '당뇨병 환자에게 쓰는 검사라 당뇨병 상병이 있어야 해요', 'E10 E11 E12 E13 E14 O24 P70 G590 G632 H360 N083', 'E11 E10 E14 O24', GOSI.glycated],
  ['lab-microalbumin', 'D3001 D3002 D3003', '미량알부민 검사', '당뇨병이나, 위험인자가 있는 고혈압 상병이 있어야 해요', 'E1 I1 N0 N1 N2 R80 O1 O2', 'E11 E10 E14 I10 I12 N08', GOSI.microalbumin],
  ['lab-ddimer', 'D107', 'D-dimer 검사', '심부정맥혈전증 · 폐색전증 같은 혈전 질환 상병이 있어야 해요', 'D6 I2 I4 I6 I7 I8 I9 M79 O R0 R2 R5 R6 S T8 C U0 Z9', 'I80 I82 I26 I74 D65', GOSI.ddimer],
  ['lab-pct', 'D014', '프로칼시토닌 검사', '패혈증이 의심되거나 폐렴일 때 쓰는 검사라 감염 상병이 있어야 해요', 'A B J K35 K65 K8 N1 N3 L0 M00 M86 I3 O8 P3 R5 R65 T8 U0', 'A41 J18 J15 R65', GOSI.pct],
  ['lab-ferritin', 'D0522 D0523 D0524', '페리틴 검사', '빈혈이나 철이 쌓이는 병 · 성인형 스틸병 상병이 있어야 해요', 'D4 D5 D6 D7 D8 C E61 E83 G25 K25 K26 K27 K28 K50 K51 K90 K92 M06 M08 N18 N19 N92 O R53 R79', 'D50 D64 D63 E83 M061 N18', GOSI.ferritin],
  ['lab-bnp', 'D406', 'BNP(심부전) 검사', '심부전이 의심되는 숨참이나 심장 질환 상병이 있어야 해요', 'I J M303 N18 N19 Q2 R0 R5 R6 R9 T80 T82 T86 Z94', 'I50 I21 I27 R06 M303', GOSI.bnp],
  ['lab-thyroid', 'D321 D322 D323 D324 D325', '갑상선 기능검사', '갑상선 기능장애가 의심되거나 치료 중일 때 쓰는 검사라 갑상선 질환이나 의심할 만한 상병이 있어야 해요', 'E0 E2 E66 E78 E89 C73 C75 D09 D34 D35 D44 F G47 I1 I4 I5 L63 L65 N91 N92 N94 N97 O P7 Q8 R00 R13 R22 R25 R45 R49 R53 R59 R60 R63 Z0 Z8', 'E03 E05 E06 E04 C73 F32 R00 R53', GOSI.thyroid],
  ['lab-bone', 'D500 D501 D503', '골표지자 검사(CTX · P1NP 등)', '골다공증 약을 쓰기 전이나 쓰는 중에 하는 검사라 골다공증 상병이 있어야 해요', 'M80 M81 M82 M83 M84 M85 M88 E21 E28 C79 C90 N18 N25', 'M80 M81 M82', GOSI.bone],
  ['lab-pth', 'D502', '부갑상선호르몬(PTH) 검사', '부갑상선 · 칼슘 이상이나 만성 콩팥병 · 골다공증 상병이 있어야 해요', 'E0 E20 E21 E55 E58 E64 E83 E89 C73 C75 D34 D35 D44 M80 M81 M82 M83 M85 M88 M90 N18 N19 N20 N25 R29 Z94', 'E20 E21 E55 E83 N18 M80 M81 M83', GOSI.pth],
  ['lab-ccp', 'D8130', '항CCP항체 검사', '류마티스관절염이 의심될 때 하는 검사라 관절염이나 관절 통증 상병이 있어야 해요', 'M0 M1 M2 M3 M45 M46 M65 M70 M71 M77 M79', 'M05 M06 M13 M08 M255', GOSI.ccp],
  ['lab-b27', 'D841101 D841201 D841302 D841402', 'HLA-B27 검사', '강직척추염 · 반응관절염 · 건선관절염 같은 척추 관절병증 상병이 있어야 해요', 'M0 M13 M25 M45 M46 M47 M53 M54 M76 M77 L40 K50 K51 H20', 'M45 M46 M02 M07 L40 H20', GOSI.b27],

  ['lab-uric', 'D2310 D2311', '요산 검사', '통풍이나 관절염 · 콩팥병 상병이 있어야 해요', 'M0 M1 M2 M65 M70 M71 M77 M79 E1 E66 E7 E8 I1 I5 L40 C8 C9 D4 N O1 R3 R7 Z0 Z8', 'M10 M13 M25 E79 N18 N20'],
  ['lab-rf', 'D781', '류마티스 인자(RF) 검사', '관절염이나 관절 통증 상병이 있어야 해요', 'M0 M1 M2 M3 M45 M46 M65 M70 M71 M77 M79 L40 B18 I77 Z0', 'M05 M06 M13 M08 M25'],
  ['lab-ana', 'D784 D785 D786', '항핵항체 검사', '루푸스 같은 자가면역 질환이나 관절염 상병이 있어야 해요', 'M0 M1 M2 M3 M45 M46 M60 M79 L D5 D6 D7 D8 G3 G5 G6 G7 H1 H2 I3 I73 I77 J84 J9 K7 N0 N1 N96 O R2 R5 R7 R8 Z0', 'M32 M35 M34 M33 M06 M13 I73'],
  ['lab-lipid', 'D2611 D2612 D2613 D2614 D2615 D2616 D2617 D2618 D2619 D2263 D2265 D2266 D2267', '콜레스테롤 · 중성지방 검사', '이상지질혈증 · 고혈압 · 당뇨병이나 심뇌혈관 질환 상병이 있어야 해요', 'E0 E1 E2 E6 E7 E8 F2 F3 G4 H3 I K7 K8 L40 M10 M3 N0 N1 O R7 R8 R9 Z0 Z1 Z8 Z9', 'E78 I10 E11 I25 I63 E66'],
  ['lab-iron', 'D0521', '철 · 철결합능 검사', '빈혈이나 철이 쌓이는 병 상병이 있어야 해요', 'D4 D5 D6 D7 D8 C E61 E83 G25 K25 K26 K27 K28 K50 K51 K90 K92 M06 M08 N18 N19 N92 O R53 R79 Z0', 'D50 D64 D63 E83 N18'],
  ['lab-fluid', 'D0323 D0324 D0327 D0329', '관절액 · 체액 검사', '관절염 · 물찬 관절이나 감염 · 복수 · 흉수 상병이 있어야 해요', 'A B C G0 I3 I5 J9 K6 K7 M0 M1 M2 M65 M66 M70 M71 M8 R18 R09 S S8 T8', 'M13 M17 M25 M00 M10 M71 J90 R18'],
  // 여러 병에 두루 쓰는 검사: 상병을 보지 않는다
  ...(
    [
      ['lab-cbc', 'D0001 D0002 D0003 D0004 D0005 D0011 D0012 D0013', '일반혈액(CBC) 검사'],
      ['lab-esr', 'D0100', '적혈구침강속도(ESR) 검사'],
      ['lab-crp', 'D011', 'C-반응성단백(CRP) 검사'],
      ['lab-ast', 'D186', 'AST(간 수치) 검사'],
      ['lab-alt', 'D185', 'ALT(간 수치) 검사'],
      ['lab-liver', 'D182 D183 D184 D187 D188 D189', '간 기능 · 단백 검사'],
      ['lab-creatinine', 'D228', '크레아티닌(콩팥) 검사'],
      ['lab-bun', 'D2300', '요소질소(BUN) 검사'],
      ['lab-electrolyte', 'D2800', '전해질 검사'],
      ['lab-glucose', 'D3021 D3022', '혈당 검사'],
      ['lab-urine', 'D224 D225', '요검사'],
    ] as const
  ).map(([id, codes, name]): Row => [id, codes, name, '여러 병에 두루 쓰는 검사라 상병을 보지 않아요(시술 전 확인 · 약 부작용 확인 · 염증 확인 등)', '', '']),
]

const words = (text: string) => [...new Set(text.split(' ').filter(Boolean))]
export const EXAMS: readonly Exam[] = [...IMAGES.map((row) => [row, ANY_IMAGE] as const), ...LABS.map((row) => [row, ''] as const)].map(([[id, codes, name, use, prefixes, shown, basis], extra]) => ({
  id,
  codes: words(codes),
  name,
  use,
  prefixes: words(`${prefixes} ${extra}`),
  shown: words(shown),
  ...(basis ? { gosi: basis } : {}),
}))

/** 급여 고시가 따로 있는 장기 초음파. 규칙 US-01(근골격 초음파는 비급여)에서 뺀다(AC-13006.13) */
export const ownUltrasound = (code: string) => /^EB(?:4[1-5]|5[12])/.test(code) && !code.startsWith('EB416')
