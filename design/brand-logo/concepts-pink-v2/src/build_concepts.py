# -*- coding: utf-8 -*-
"""渲染五款粉色概念标：透明 PNG / SVG lockup / 背景与尺寸预览 / 单方案板 / 总对比板。"""
from __future__ import annotations

import base64
import io
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
import resvg_py

from concept_geom import (
    PINK, ROSE, INK, GRAY, GRAY_D, LINE, WHITE, MARKS, CONCEPTS, PROS_CONS,
)

ROOT = Path(__file__).resolve().parents[1]
DIR_SVG_M = ROOT / "svg" / "marks"
DIR_SVG_L = ROOT / "svg" / "lockups"
DIR_PNG_M = ROOT / "png" / "marks"
DIR_PNG_L = ROOT / "png" / "lockups"
DIR_PREV = ROOT / "previews"
DIR_BOARD = ROOT / "boards"
for d in (DIR_SVG_M, DIR_SVG_L, DIR_PNG_M, DIR_PNG_L, DIR_PREV, DIR_BOARD):
    d.mkdir(parents=True, exist_ok=True)

FONT_CN_B = "C:/Windows/Fonts/msyhbd.ttc"
FONT_CN_R = "C:/Windows/Fonts/msyh.ttc"
FONT_EN_B = "C:/Windows/Fonts/segoeuib.ttf"

SIZES = [16, 32, 48, 64, 128, 256]
BG_LIST = [
    ("白色", WHITE, INK),
    ("浅灰", "#F2F4F8", INK),
    ("深灰", "#2E323B", "#E8EAF0"),
    ("黑色", "#14161A", "#D8DDE7"),
]


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def render(svg: str, size: int = 1024) -> Image.Image:
    data = resvg_py.svg_to_bytes(svg_string=svg, width=size, height=size, background=None)
    return Image.open(io.BytesIO(data)).convert("RGBA")


def text_w(draw: ImageDraw.ImageDraw, s: str, f: ImageFont.FreeTypeFont) -> float:
    return draw.textlength(s, font=f)


def wrap_cn(draw, text: str, f, max_w: float) -> list[str]:
    lines: list[str] = []
    cur = ""
    for ch in text:
        if ch == "\n":
            lines.append(cur); cur = ""; continue
        if text_w(draw, cur + ch, f) <= max_w:
            cur += ch
        else:
            lines.append(cur); cur = ch
    if cur:
        lines.append(cur)
    return lines


def rounded(draw, box, r, fill=None, outline=None, width=1):
    draw.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=width)


def paste_center(base: Image.Image, mark: Image.Image, cx: float, cy: float, target: int):
    m = mark.resize((target, target), Image.LANCZOS)
    base.alpha_composite(m, (int(cx - target / 2), int(cy - target / 2)))


def make_lockup_png(mark1024: Image.Image, dark: bool) -> Image.Image:
    """图形 + BiliRecorder 组合；dark=True 用于深色背景（白字），否则深墨字。"""
    W, H = 1500, 440
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    m = mark1024.resize((360, 360), Image.LANCZOS)
    img.alpha_composite(m, (30, 40))
    d = ImageDraw.Draw(img)
    main = WHITE if dark else INK
    f = font(FONT_EN_B, 168)
    x = 440
    y = H / 2 + 6
    d.text((x, y), "Bili", font=f, fill=main, anchor="lm")
    x += text_w(d, "Bili", f)
    d.text((x, y), "Recorder", font=f, fill=PINK, anchor="lm")
    return img


def make_lockup_svg(mark_svg: str, dark: bool, name: str) -> str:
    main = WHITE if dark else INK
    b64 = base64.b64encode(mark_svg.encode("utf-8")).decode("ascii")
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 440" width="1500" height="440">
  <image x="30" y="40" width="360" height="360" href="data:image/svg+xml;base64,{b64}"/>
  <text x="440" y="226" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="168"
        font-weight="700" dominant-baseline="middle">
    <tspan fill="{main}">Bili</tspan><tspan fill="{PINK}">Recorder</tspan>
  </text>
</svg>'''


def make_backgrounds(mark: Image.Image, idx: str, cname: str) -> Image.Image:
    W, H = 2360, 700
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    card = 540
    gap = 40
    x0 = (W - (4 * card + 3 * gap)) / 2
    for i, (label, bg, fg) in enumerate(BG_LIST):
        x = x0 + i * (card + gap)
        rounded(d, (x, 40, x + card, 40 + card), 36, fill=bg,
                outline="#E2E6EF" if bg == WHITE else None, width=2)
        paste_center(img, mark, x + card / 2, 40 + card / 2 - 18, 330)
        d.text((x + card / 2, 40 + card - 58), label, font=font(FONT_CN_R, 34),
               fill=fg, anchor="mm")
    return img


def make_sizes(mark: Image.Image) -> Image.Image:
    W, H = 1500, 360
    img = Image.new("RGBA", (W, H), "#F7F8FB")
    d = ImageDraw.Draw(img)
    d.text((60, 40), "16 / 32 / 48 / 64 / 128 / 256 px（实际像素，底部对齐）",
           font=font(FONT_CN_B, 30), fill=INK)
    base_y = 270
    xs = [150, 330, 540, 780, 1080, 1370]
    for s, x in zip(SIZES, xs):
        m = mark.resize((s, s), Image.LANCZOS)
        img.alpha_composite(m, (int(x - s / 2), base_y - s))
        d.text((x, base_y + 34), str(s), font=font(FONT_EN_B, 28), fill=GRAY_D, anchor="mm")
    return img


def make_showcase(idx: str, cname: str, en: str, concept: str,
                  pros: str, cons: str, mark: Image.Image,
                  lock_light: Image.Image, lock_dark: Image.Image) -> Image.Image:
    W, H = 1800, 1380
    img = Image.new("RGBA", (W, H), WHITE)
    d = ImageDraw.Draw(img)

    # 页眉
    d.rounded_rectangle((70, 64, 158, 152), radius=26, fill=PINK)
    d.text((114, 110), idx, font=font(FONT_EN_B, 46), fill=WHITE, anchor="mm")
    d.text((182, 82), cname, font=font(FONT_CN_B, 52), fill=INK)
    d.text((184, 146), en, font=font(FONT_EN_B, 28), fill=GRAY_D)
    d.text((W - 70, 118), "BiliRecorder Concept · Pink System",
           font=font(FONT_EN_B, 26), fill=GRAY_D, anchor="rm")

    # 左：四背景
    bg = make_backgrounds(mark, idx, cname)
    bg = bg.resize((800, int(800 * bg.height / bg.width)), Image.LANCZOS)
    rounded(d, (60, 210, 860, 210 + int(800 * 700 / 2360) + 10), 28, fill="#F7F8FB")
    img.alpha_composite(bg, (60, 220))

    # 左下：尺寸
    sz = make_sizes(mark)
    sz = sz.resize((800, int(800 * sz.height / sz.width)), Image.LANCZOS)
    img.alpha_composite(sz, (60, 486))

    # 左下：透明母版深浅展示
    rounded(d, (60, 710, 860, 1290), 28, fill=WHITE, outline=LINE, width=2)
    d.rectangle((470, 728, 842, 1272), fill="#262A33")
    rounded(d, (470, 728, 842, 1272), 20, fill="#262A33")
    d.text((96, 748), "透明底母版", font=font(FONT_CN_B, 26), fill=GRAY_D)
    paste_center(img, mark, 265, 1010, 330)
    paste_center(img, mark, 656, 1010, 330)

    # 右：组合标志
    rx = 920
    rounded(d, (rx, 210, 1740, 430), 28, fill="#F7F8FB", outline=LINE, width=2)
    ll = lock_light.resize((760, int(760 * 440 / 1500)), Image.LANCZOS)
    img.alpha_composite(ll, (rx + 40, 320 - ll.height // 2))
    d.text((rx + 36, 232), "浅色背景组合", font=font(FONT_CN_B, 24), fill=GRAY_D)

    rounded(d, (rx, 460, 1740, 680), 28, fill="#262A33")
    ld = lock_dark.resize((760, int(760 * 440 / 1500)), Image.LANCZOS)
    img.alpha_composite(ld, (rx + 40, 570 - ld.height // 2))
    d.text((rx + 36, 482), "深色背景组合", font=font(FONT_CN_B, 24), fill="#AEB6C6")

    # 色板
    y = 720
    d.text((rx, y), "主色 / 辅助色", font=font(FONT_CN_B, 28), fill=INK)
    colors = [(PINK, "Bilibili Pink"), (ROSE, "REC Rose"), (INK, "Ink"),
              (GRAY, "Blue Gray"), (WHITE, "White")]
    cx = rx
    cy = y + 56
    for hexc, label in colors:
        rounded(d, (cx, cy, cx + 72, cy + 72), 20, fill=hexc,
                outline=LINE if hexc == WHITE else None, width=2)
        d.text((cx + 36, cy + 96), label, font=font(FONT_EN_B, 20), fill=GRAY_D, anchor="mm")
        cx += 150

    # 理念 / 优缺点
    y = 900
    d.text((rx, y), "设计理念", font=font(FONT_CN_B, 30), fill=PINK)
    for j, line in enumerate(wrap_cn(d, concept, font(FONT_CN_R, 28), 800)):
        d.text((rx, y + 52 + j * 42), line, font=font(FONT_CN_R, 28), fill=INK)
    y2 = y + 52 + len(wrap_cn(d, concept, font(FONT_CN_R, 28), 800)) * 42 + 28
    d.text((rx, y2), "优势", font=font(FONT_CN_B, 28), fill=PINK)
    for j, line in enumerate(wrap_cn(d, pros, font(FONT_CN_R, 26), 800)):
        d.text((rx, y2 + 46 + j * 38), line, font=font(FONT_CN_R, 26), fill="#3A4050")
    y3 = y2 + 46 + len(wrap_cn(d, pros, font(FONT_CN_R, 26), 800)) * 38 + 24
    d.text((rx, y3), "局限", font=font(FONT_CN_B, 28), fill=GRAY_D)
    for j, line in enumerate(wrap_cn(d, cons, font(FONT_CN_R, 26), 800)):
        d.text((rx, y3 + 46 + j * 38), line, font=font(FONT_CN_R, 26), fill="#5A6172")

    return img


def make_compare_board(entries) -> Image.Image:
    W, H = 3200, 1960
    img = Image.new("RGBA", (W, H), "#F2F4F8")
    d = ImageDraw.Draw(img)
    d.text((80, 64), "BiliRecorder 品牌 Logo · 五款粉色概念对比",
           font=font(FONT_CN_B, 64), fill=INK)
    d.text((84, 156), "统一 Bilibili Pink #FB7299 体系 · 全部源文件为真实透明背景 · 仅设计探索，未集成工程",
           font=font(FONT_CN_R, 32), fill=GRAY_D)

    card_w, gap = 590, 36
    x0 = (W - (5 * card_w + 4 * gap)) / 2
    top, card_h = 230, 1650
    for k, (idx, cname, en, mark, lock_l, concept, pros, cons) in enumerate(entries):
        x = x0 + k * (card_w + gap)
        rounded(d, (x, top, x + card_w, top + card_h), 36, fill=WHITE,
                outline="#E4E8F0", width=2)
        # 编号与名称
        rounded(d, (x + 36, top + 36, x + 116, top + 116), 24, fill=PINK)
        d.text((x + 76, top + 78), idx, font=font(FONT_EN_B, 40), fill=WHITE, anchor="mm")
        d.text((x + 136, top + 44), cname, font=font(FONT_CN_B, 36), fill=INK)
        d.text((x + 138, top + 94), en, font=font(FONT_EN_B, 22), fill=GRAY_D)

        # 深浅双底
        py = top + 150
        rounded(d, (x + 36, py, x + card_w - 36, py + 250), 26, fill=WHITE,
                outline=LINE, width=2)
        d.rectangle((x + card_w / 2, py + 18, x + card_w - 54, py + 232), fill="#262A33")
        rounded(d, (x + card_w / 2, py + 18, x + card_w - 54, py + 232), 18, fill="#262A33")
        paste_center(img, mark, x + card_w * 0.27, py + 125, 178)
        paste_center(img, mark, x + card_w * 0.73, py + 125, 178)

        # lockup
        ly = py + 282
        rounded(d, (x + 36, ly, x + card_w - 36, ly + 132), 22, fill="#F7F8FB")
        lw = card_w - 110
        ll = lock_l.resize((lw, int(lw * 440 / 1500)), Image.LANCZOS)
        img.alpha_composite(ll, (int(x + card_w / 2 - ll.width / 2), ly + 66 - ll.height // 2))

        # 色板
        cy = ly + 168
        for j, hexc in enumerate([PINK, ROSE, INK, GRAY]):
            cx = x + 40 + j * 62
            rounded(d, (cx, cy, cx + 44, cy + 44), 14, fill=hexc,
                    outline=LINE if hexc == WHITE else None, width=2)
        d.text((x + card_w - 40, cy + 24), "#FB7299", font=font(FONT_EN_B, 24),
               fill=GRAY_D, anchor="rm")

        # 理念
        ty = cy + 84
        d.text((x + 40, ty), "设计理念", font=font(FONT_CN_B, 28), fill=PINK)
        body_f = font(FONT_CN_R, 25)
        lines = wrap_cn(d, concept, body_f, card_w - 80)
        for j, line in enumerate(lines[:6]):
            d.text((x + 40, ty + 48 + j * 38), line, font=body_f, fill="#3A4050")

        # 优势
        ay = ty + 48 + min(len(lines), 6) * 38 + 24
        d.text((x + 40, ay), "优势", font=font(FONT_CN_B, 26), fill=PINK)
        pf = font(FONT_CN_R, 23)
        plines = wrap_cn(d, pros, pf, card_w - 80)
        for j, line in enumerate(plines[:3]):
            d.text((x + 40, ay + 42 + j * 34), line, font=pf, fill="#3A4050")

        # 小尺寸（标签在左，大尺寸图标在右，避免重叠）
        divider_y = top + card_h - 220
        d.line((x + 40, divider_y, x + card_w - 40, divider_y), fill=LINE, width=2)
        d.text((x + 40, divider_y + 28), "16 / 32 / 48 / 128 px",
               font=font(FONT_CN_B, 22), fill=GRAY_D)
        bx = x + 110
        by = top + card_h - 58
        for s in [16, 32, 48, 128]:
            m = mark.resize((s, s), Image.LANCZOS)
            img.alpha_composite(m, (int(bx - s / 2), by - s))
            d.text((bx, by + 24), str(s), font=font(FONT_EN_B, 20), fill=GRAY_D, anchor="mm")
            bx += 118 if s < 48 else 150
    return img


def alpha_stats(im: Image.Image) -> dict:
    rgba = im.convert("RGBA")
    w, h = rgba.size
    corners = [rgba.getpixel(p)[3] for p in [(2, 2), (w - 3, 2), (2, h - 3), (w - 3, h - 3)]]
    bbox = rgba.getbbox()
    pink = 0
    for r, g, b, a in rgba.getdata():
        if a > 40 and r > 220 and 80 < g < 150 and 120 < b < 180:
            pink += 1
    return {"corner_alpha": corners, "bbox": list(bbox) if bbox else None, "pink_px_1024": pink}


def main():
    manifest = {"primary": PINK, "schemes": []}
    compare_entries = []
    for idx, (key, cname, en, fn) in MARKS.items():
        svg = fn()
        (DIR_SVG_M / f"{idx}-{key}.svg").write_text(svg, encoding="utf-8")
        mark = render(svg, 1024)
        stats = alpha_stats(mark)
        assert max(stats["corner_alpha"]) == 0, f"{idx} 角落实测不透明，不是真透明"
        assert stats["bbox"], f"{idx} 为空图"

        mark.save(DIR_PNG_M / f"{idx}-{key}-1024.png")
        for s in SIZES:
            mark.resize((s, s), Image.LANCZOS).save(DIR_PNG_M / f"{idx}-{key}-{s}.png")

        ll = make_lockup_png(mark, False)
        ld = make_lockup_png(mark, True)
        ll.save(DIR_PNG_L / f"{idx}-{key}-lockup-light-bg.png")
        ld.save(DIR_PNG_L / f"{idx}-{key}-lockup-dark-bg.png")
        (DIR_SVG_L / f"{idx}-{key}-lockup-light.svg").write_text(
            make_lockup_svg(svg, False, cname), encoding="utf-8")
        (DIR_SVG_L / f"{idx}-{key}-lockup-dark.svg").write_text(
            make_lockup_svg(svg, True, cname), encoding="utf-8")

        bg = make_backgrounds(mark, idx, cname)
        bg.save(DIR_PREV / f"{idx}-{key}-backgrounds.png")
        sz = make_sizes(mark)
        sz.save(DIR_PREV / f"{idx}-{key}-sizes.png")
        board = make_showcase(idx, cname, en, CONCEPTS[idx], PROS_CONS[idx][0],
                              PROS_CONS[idx][1], mark, ll, ld)
        board.save(DIR_PREV / f"{idx}-{key}-showcase.png")

        manifest["schemes"].append({
            "id": idx, "key": key, "name": cname, "en": en,
            "concept": CONCEPTS[idx], "pros": PROS_CONS[idx][0], "cons": PROS_CONS[idx][1],
            "alpha": stats,
        })
        compare_entries.append((idx, cname, en, mark, ll, CONCEPTS[idx],
                                PROS_CONS[idx][0], PROS_CONS[idx][1]))
        print(f"{idx} {cname} OK {stats}")

    cmp_img = make_compare_board(compare_entries)
    cmp_img.save(DIR_BOARD / "bili-recorder-5-concepts-compare.png")
    (ROOT / "MANIFEST.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2),
                                        encoding="utf-8")
    print("compare board saved")


if __name__ == "__main__":
    main()
