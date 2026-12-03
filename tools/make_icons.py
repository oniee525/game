# 앱 아이콘(PNG) 만드는 스크립트: python3 tools/make_icons.py
# Pillow 라이브러리가 필요해 (pip install pillow)
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "icons"
OUT.mkdir(exist_ok=True)

BG = (31, 41, 55)
DOT = (209, 213, 219)
LINE = (96, 165, 250)

# 4x4 칸 위의 고리 (점 좌표 순서대로)
LOOP = [(0, 0), (2, 0), (2, 1), (4, 1), (4, 4), (1, 4), (1, 2), (0, 2), (0, 0)]


def draw(size):
    scale = 4  # 크게 그린 뒤 줄여서 부드럽게
    s = size * scale
    img = Image.new("RGB", (s, s), BG)
    d = ImageDraw.Draw(img)
    margin = s * 0.2  # 마스커블 아이콘의 안전 영역 안에 들어가게
    step = (s - margin * 2) / 4

    def pt(x, y):
        return (margin + x * step, margin + y * step)

    w = int(step * 0.16)
    pts = [pt(x, y) for x, y in LOOP]
    d.line(pts, fill=LINE, width=w, joint="curve")
    for x, y in LOOP:
        cx, cy = pt(x, y)
        d.ellipse([cx - w / 2, cy - w / 2, cx + w / 2, cy + w / 2], fill=LINE)
    r = step * 0.07
    for y in range(5):
        for x in range(5):
            cx, cy = pt(x, y)
            d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=DOT)
    return img.resize((size, size), Image.LANCZOS)


draw(192).save(OUT / "icon-192.png")
draw(512).save(OUT / "icon-512.png")
draw(180).save(OUT / "apple-touch-icon.png")
print("아이콘 생성 완료:", OUT)
