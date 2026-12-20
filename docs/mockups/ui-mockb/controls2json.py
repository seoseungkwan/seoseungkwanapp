# 체험판 사진 훑기의 *.controls.txt 묶음 → 화면별 단추 · 링크 · 입력 칸 글 목록 JSON(같은 글이 여럿이면 그 수만큼 남긴다)
# 지어낸 체험 자료라도 사람 이름(○ 가림) · 메일 모양 줄은 빼고, 숫자는 # 로 바꿔 날짜 · 건수 차이를 없앤다
import sys, json, re, pathlib
src, out, base = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3]
screens = {}
for f in sorted(src.glob('*.controls.txt')):
    name = f.name[:-len('.controls.txt')]
    rows = []
    for line in f.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if not line or '○' in line or '@' in line:
            continue
        rows.append(re.sub(r'\d+', '#', re.sub(r'\s+', ' ', line)))
    screens[name] = sorted(rows)
data = {'base': base, 'note': '체험판 1440 사진 훑기에서 모은 화면별 button · a · input 글(숫자는 #, 사람 이름 · 메일 모양 줄은 뺌, 같은 글은 그 수만큼)', 'screens': screens}
out.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
print(len(screens), sum(len(v) for v in screens.values()))
