# -*- coding: utf-8 -*-
"""03 精修 A/B/C 资源与展示板生成。仅设计目录，不触碰工程资源。"""
from __future__ import annotations

import base64
import io
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
import resvg_py

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT.parent / "concepts-pink-v2" / "src"))

from refine03_geom import PINK, ROSE, GRAY, TRACK, INK, WHITE, VARIANTS  # noqa: E402
import concept_geom  # noqa: E402

DIR_SVG_M = ROOT / "svg" / "master"
DIR_SVG_O = ROOT / "svg" / "optical"
DIR_SVG_L = ROOT / "svg" / "lockups"
DIR_PNG = ROOT / "png" / "marks"
DIR_LOCK = ROOT / "png" / "lockups"
DIR_PREV = ROOT / "previews"
DIR_BOARD = ROOT / "boards"
DIR_ORIG = ROOT / "original"
for d in (DIR_SVG_M, DIR_SVG_O, DIR_SVG_L, DIR_PNG, DIR_LOCK, DIR_PREV, DIR_BOARD, DIR_ORIG):
    d.mkdir(parents=True, exist_ok=True)

FONT_CN_B = "C:/Windows/Fonts/msyhbd.ttc"
FONT_CN_R = "C:/Windows/Fonts/msyh.ttc"
FONT_EN_B = "C:/Windows/Fonts/segoeuib.ttf"
SIZES = [16, 24, 32, 48, 64, 128, 256]
BG_LIST = [("白色", WHITE, INK), ("浅灰", "#F2F4F8", INK),
           ("深灰", "#2E323B", "#E8EAF0"), ("黑色", "#14161A", "#D8DDE7")]


def font(path, size):
    return ImageFont.truetype(path, size)


def render(svg: str, size: int = 1024) -> Image.Image:
    data = resvg_py.svg_to_bytes(svg_string=svg, width=size, height=size, background=None)
    return Image.open(io.BytesIO(data)).convert("RGBA")


def tw(d, s, f):
    return d.textlength(s, font=f)


def wrap(d, text, f, max_w):
    lines, cur = [], ""
    for ch in text:
        if tw(d, cur + ch, f) <= max_w:
            cur += ch
        else:
            if cur:
                lines.append(cur)
            cur = ch
    if cur:
        lines.append(cur)
    return lines


def rr(d, box, r, fill=None, outline=None, width=1):
    d.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=width)


def center_paste(base, mark, cx, cy, target):
    m = mark.resize((target, target), Image.LANCZOS)
    base.alpha_composite(m, (int(cx - target / 2), int(cy - target / 2)))


def svg_for_size(v: dict, s: int) -> str:
    if s <= 24:
        return v["svg_tiny"]
    if s <= 48:
        return v["svg_small"]
    return v["svg"]


def lockup_png(mark: Image.Image, dark: bool) -> Image.Image:
    W, H = 1500, 440
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    img.alpha_composite(mark.resize((360, 360), Image.LANCZOS), (30, 40))
    d = ImageDraw.Draw(img)
    main = WHITE if dark else INK
    f = font(FONT_EN_B, 168)
    x, y = 440, H / 2 + 6
    d.text((x, y), "Bili", font=f, fill=main, anchor="lm")
    x += tw(d, "Bili", f)
    d.text((x, y), "Recorder", font=f, fill=PINK, anchor="lm")
    return img


def lockup_svg(svg: str, dark: bool) -> str:
    main = WHITE if dark else INK
    b64 = base64.b64encode(svg.encode()).decode()
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 440">
<image x="30" y="40" width="360" height="360" href="data:image/svg+xml;base64,{b64}"/>
<text x="440" y="226" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="168" font-weight="700" dominant-baseline="middle">
<tspan fill="{main}">Bili</tspan><tspan fill="{PINK}">Recorder</tspan></text></svg>'''


def backgrounds(mark: Image.Image) -> Image.Image:
    W, H = 2360, 700
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    card, gap = 540, 40
    x0 = (W - (4 * card + 3 * gap)) / 2
    for i, (label, bg, fg) in enumerate(BG_LIST):
        x = x0 + i * (card + gap)
        rr(d, (x, 40, x + card, 580), 36, fill=bg,
           outline="#E2E6EF" if bg == WHITE else None, width=2)
        center_paste(img, mark, x + card / 2, 292, 330)
        d.text((x + card / 2, 522), label, font=font(FONT_CN_R, 34), fill=fg, anchor="mm")
    return img


def size_strip(images: dict[int, Image.Image], dark: bool) -> Image.Image:
    W, H = 1500, 300
    bg = "#20242C" if dark else "#F7F8FB"
    fg = "#D8DDE7" if dark else "#747D90"
    img = Image.new("RGBA", (W, H), bg)
    d = ImageDraw.Draw(img)
    title = "深色底" if dark else "浅色底"
    d.text((50, 34), f"{title} · 16 / 24 / 32 / 48 / 64 / 128 / 256（实际像素）",
           font=font(FONT_CN_B, 28), fill=fg)
    xs = [130, 280, 450, 650, 880, 1140, 1400]
    base = 220
    for s, x in zip(SIZES, xs):
        m = images[s]
        img.alpha_composite(m, (int(x - s / 2), base - s))
        d.text((x, base + 34), str(s), font=font(FONT_EN_B, 24), fill=fg, anchor="mm")
    return img


def alpha_stats(im):
    rgba = im.convert("RGBA")
    w, h = rgba.size
    corners = [rgba.getpixel(p)[3] for p in [(2, 2), (w - 3, 2), (2, h - 3), (w - 3, h - 3)]]
    return {"corner_alpha": corners, "bbox": list(rgba.getbbox() or [])}


def detail_board(vid, meta, mark, lock_l, lock_d, bg_img, strips) -> Image.Image:
    W, H = 1800, 1420
    img = Image.new("RGBA", (W, H), WHITE)
    d = ImageDraw.Draw(img)
    rr(d, (70, 58, 158, 146), 26, fill=PINK)
    d.text((114, 104), vid, font=font(FONT_EN_B, 46), fill=WHITE, anchor="mm")
    d.text((182, 76), meta["name"], font=font(FONT_CN_B, 50), fill=INK)
    d.text((184, 140), meta["en"], font=font(FONT_EN_B, 28), fill="#747D90")

    bg = bg_img.resize((800, int(800 * bg_img.height / bg_img.width)), Image.LANCZOS)
    rr(d, (60, 200, 860, 452), 24, fill="#F7F8FB")
    img.alpha_composite(bg, (60, 208))

    y = 486
    for strip in strips:
        sw = strip.resize((800, int(800 * strip.height / strip.width)), Image.LANCZOS)
        img.alpha_composite(sw, (60, y))
        y += sw.height + 18

    rr(d, (60, 858, 860, 1328), 28, fill=WHITE, outline="#E2E6EF", width=2)
    d.rectangle((470, 876, 842, 1310), fill="#262A33")
    rr(d, (470, 876, 842, 1310), 20, fill="#262A33")
    d.text((96, 892), "透明底母版", font=font(FONT_CN_B, 26), fill="#747D90")
    center_paste(img, mark, 265, 1110, 300)
    center_paste(img, mark, 656, 1110, 300)

    # 右侧 lockup / 色板 / 文案
    rx = 920
    rr(d, (rx, 200, 1740, 408), 26, fill="#F7F8FB", outline="#E2E6EF", width=2)
    ll = lock_l.resize((760, int(760 * 440 / 1500)), Image.LANCZOS)
    img.alpha_composite(ll, (rx + 40, 304 - ll.height // 2))
    d.text((rx + 34, 220), "浅色背景组合", font=font(FONT_CN_B, 23), fill="#747D90")

    rr(d, (rx, 430, 1740, 638), 26, fill="#262A33")
    ld = lock_d.resize((760, int(760 * 440 / 1500)), Image.LANCZOS)
    img.alpha_composite(ld, (rx + 40, 534 - ld.height // 2))
    d.text((rx + 34, 450), "深色背景组合", font=font(FONT_CN_B, 23), fill="#AEB6C6")

    d.text((rx, 688), "主色 / 辅助色", font=font(FONT_CN_B, 28), fill=INK)
    for i, (c, label) in enumerate([(PINK, "Pink"), (ROSE, "Rose"), (GRAY, "Gray"), (TRACK, "Track")]):
        cx = rx + i * 180
        rr(d, (cx, 738, cx + 68, 806), 18, fill=c, outline="#E2E6EF", width=2)
        d.text((cx + 34, 830), label, font=font(FONT_EN_B, 20), fill="#747D90", anchor="mm")

    y = 890
    d.text((rx, y), "设计思路", font=font(FONT_CN_B, 30), fill=PINK)
    for j, line in enumerate(wrap(d, meta["idea"], font(FONT_CN_R, 27), 800)):
        d.text((rx, y + 50 + j * 40), line, font=font(FONT_CN_R, 27), fill="#3A4050")
    y2 = y + 50 + len(wrap(d, meta["idea"], font(FONT_CN_R, 27), 800)) * 40 + 24
    d.text((rx, y2), "优势", font=font(FONT_CN_B, 28), fill=PINK)
    for j, line in enumerate(wrap(d, meta["pros"], font(FONT_CN_R, 25), 800)):
        d.text((rx, y2 + 44 + j * 37), line, font=font(FONT_CN_R, 25), fill="#3A4050")
    y3 = y2 + 44 + len(wrap(d, meta["pros"], font(FONT_CN_R, 25), 800)) * 37 + 22
    d.text((rx, y3), "不足 / 取舍", font=font(FONT_CN_B, 28), fill="#747D90")
    for j, line in enumerate(wrap(d, meta["cons"], font(FONT_CN_R, 25), 800)):
        d.text((rx, y3 + 44 + j * 37), line, font=font(FONT_CN_R, 25), fill="#5A6172")
    return img


def compare_board(orig, orig_sizes, entries) -> Image.Image:
    W, H = 3300, 1500
    img = Image.new("RGBA", (W, H), "#F2F4F8")
    d = ImageDraw.Draw(img)
    d.text((80, 60), "03 视频流帧序列 · 原始版与 A/B/C 精修对比",
           font=font(FONT_CN_B, 62), fill=INK)
    d.text((84, 150), "保留三帧柱基因与 Bilibili Pink #FB7299；全部透明底；16/24px 使用独立高对比光学档",
           font=font(FONT_CN_R, 31), fill="#747D90")

    cols = [("03", "原始版本", "Original", orig, None,
             "三根帧柱 + 白色播放三角，方向成立但播放符号偏贴附、重心略低。",
             "基因清晰；负空间、比例与小尺寸仍有优化空间。", orig_sizes)]
    for vid, meta, mark, ll, images in entries:
        cols.append((vid, meta["name"].replace("03-", ""), meta["en"], mark, ll,
                     meta["idea"], meta["pros"] + " " + meta["cons"], images))

    card_w, gap = 740, 34
    x0 = (W - (4 * card_w + 3 * gap)) / 2
    top, ch = 210, 1230
    for k, (num, name, en, mark, lock, idea, note, _size_imgs) in enumerate(cols):
        x = x0 + k * (card_w + gap)
        rr(d, (x, top, x + card_w, top + ch), 34, fill=WHITE, outline="#E4E8F0", width=2)
        rr(d, (x + 34, top + 34, x + 112, top + 112), 24, fill="#747D90" if k == 0 else PINK)
        d.text((x + 73, top + 75), num, font=font(FONT_EN_B, 38), fill=WHITE, anchor="mm")
        d.text((x + 132, top + 42), name, font=font(FONT_CN_B, 36), fill=INK)
        d.text((x + 134, top + 92), en, font=font(FONT_EN_B, 22), fill="#747D90")

        py = top + 146
        rr(d, (x + 34, py, x + card_w - 34, py + 250), 24, fill=WHITE, outline="#E2E6EF", width=2)
        d.rectangle((x + card_w / 2, py + 16, x + card_w - 50, py + 234), fill="#262A33")
        rr(d, (x + card_w / 2, py + 16, x + card_w - 50, py + 234), 18, fill="#262A33")
        center_paste(img, mark, x + card_w * 0.27, py + 125, 176)
        center_paste(img, mark, x + card_w * 0.73, py + 125, 176)

        ly = py + 282
        rr(d, (x + 34, ly, x + card_w - 34, ly + 126), 22, fill="#F7F8FB")
        if lock is not None:
            lw = card_w - 110
            lim = lock.resize((lw, int(lw * 440 / 1500)), Image.LANCZOS)
            img.alpha_composite(lim, (int(x + card_w / 2 - lim.width / 2), ly + 63 - lim.height // 2))
        else:
            d.text((x + card_w / 2, ly + 63), "仅图形对比", font=font(FONT_CN_R, 28),
                   fill="#747D90", anchor="mm")

        ty = ly + 178
        d.text((x + 38, ty), "设计说明", font=font(FONT_CN_B, 27), fill=PINK)
        bf = font(FONT_CN_R, 24)
        lines = wrap(d, idea, bf, card_w - 76)
        for j, line in enumerate(lines[:5]):
            d.text((x + 38, ty + 46 + j * 36), line, font=bf, fill="#3A4050")
        ny = ty + 46 + min(len(lines), 5) * 36 + 22
        d.text((x + 38, ny), "评价", font=font(FONT_CN_B, 25), fill="#747D90")
        nlines = wrap(d, note, font(FONT_CN_R, 23), card_w - 76)
        for j, line in enumerate(nlines[:5]):
            d.text((x + 38, ny + 42 + j * 34), line, font=font(FONT_CN_R, 23), fill="#5A6172")

        div_y = top + ch - 210
        d.line((x + 38, div_y, x + card_w - 38, div_y), fill="#E2E6EF", width=2)
        d.text((x + 38, div_y + 26), "16 / 24 / 32 / 48 / 128", font=font(FONT_CN_B, 22), fill="#747D90")
        by = top + ch - 58
        size_imgs = cols[k][7]
        if size_imgs:
            for s, dx in zip([16, 24, 32, 48, 128], [0, 92, 190, 310, 470]):
                m = size_imgs[s]
                img.alpha_composite(m, (int(x + 70 + dx - s / 2), by - s))
    return img


def optical_board(entries) -> Image.Image:
    W, H = 2200, 1120
    img = Image.new("RGBA", (W, H), "#F2F4F8")
    d = ImageDraw.Draw(img)
    d.text((70, 52), "小尺寸光学适配检查", font=font(FONT_CN_B, 54), fill=INK)
    d.text((74, 126), "16 / 24px 使用白色实形播放档；32 / 48px 使用加粗负形档；下方为最近邻放大，非平滑效果",
           font=font(FONT_CN_R, 28), fill="#747D90")
    sizes = [16, 24, 32, 48]
    for i, (vid, meta, _mark, _lock, images) in enumerate(entries):
        y = 190 + i * 292
        rr(d, (60, y, W - 60, y + 252), 30, fill=WHITE, outline="#E2E6EF", width=2)
        rr(d, (96, y + 72, 176, y + 152), 22, fill=PINK)
        d.text((136, y + 113), vid, font=font(FONT_EN_B, 40), fill=WHITE, anchor="mm")
        d.text((96, y + 178), meta["name"].replace("03-", ""), font=font(FONT_CN_B, 27), fill=INK)
        for j, s in enumerate(sizes):
            x = 330 + j * 440
            d.text((x + 92, y + 30), f"{s}px", font=font(FONT_EN_B, 28), fill="#747D90", anchor="mm")
            for k, bgc in enumerate([WHITE, "#262A33"]):
                cx = x + 60 + k * 148
                rr(d, (cx - 58, y + 58, cx + 58, y + 174), 18,
                   fill=bgc, outline="#E2E6EF" if k == 0 else None, width=2)
                scale = max(1, 104 // s)
                zoom = images[s].resize((s * scale, s * scale), Image.NEAREST)
                img.alpha_composite(zoom, (int(cx - zoom.width / 2), int(y + 116 - zoom.height / 2)))
            d.text((x + 134, y + 218), "浅底 / 深底", font=font(FONT_CN_R, 22), fill="#747D90", anchor="mm")
    return img


def main():
    manifest = {"primary": PINK, "variants": {}}
    orig_svg = concept_geom.mark_03_frames()
    (DIR_ORIG / "03-original.svg").write_text(orig_svg, encoding="utf-8")
    orig = render(orig_svg, 1024)
    orig.save(DIR_ORIG / "03-original-1024.png")

    entries = []
    for vid, v in VARIANTS.items():
        (DIR_SVG_M / f"{vid}-master.svg").write_text(v["svg"], encoding="utf-8")
        (DIR_SVG_O / f"{vid}-optical-32-48.svg").write_text(v["svg_small"], encoding="utf-8")
        (DIR_SVG_O / f"{vid}-optical-16-24.svg").write_text(v["svg_tiny"], encoding="utf-8")

        master = render(v["svg"], 1024)
        stats = alpha_stats(master)
        assert max(stats["corner_alpha"]) == 0
        master.save(DIR_PNG / f"{vid}-1024.png")
        images = {}
        for s in SIZES:
            im = render(svg_for_size(v, s), s)
            images[s] = im
            im.save(DIR_PNG / f"{vid}-{s}.png")

        ll = lockup_png(master, False)
        ld = lockup_png(master, True)
        ll.save(DIR_LOCK / f"{vid}-lockup-light-bg.png")
        ld.save(DIR_LOCK / f"{vid}-lockup-dark-bg.png")
        (DIR_SVG_L / f"{vid}-lockup-light.svg").write_text(lockup_svg(v["svg"], False), encoding="utf-8")
        (DIR_SVG_L / f"{vid}-lockup-dark.svg").write_text(lockup_svg(v["svg"], True), encoding="utf-8")

        bg = backgrounds(master)
        bg.save(DIR_PREV / f"{vid}-backgrounds.png")
        sl = size_strip(images, False)
        sd = size_strip(images, True)
        sl.save(DIR_PREV / f"{vid}-sizes-light.png")
        sd.save(DIR_PREV / f"{vid}-sizes-dark.png")
        both = Image.new("RGBA", (1500, 618), WHITE)
        both.alpha_composite(sl, (0, 0))
        both.alpha_composite(sd, (0, 309))
        both.save(DIR_PREV / f"{vid}-sizes.png")

        board = detail_board(vid, v, master, ll, ld, bg, [
            sl.resize((800, int(800 * 300 / 1500)), Image.LANCZOS),
            sd.resize((800, int(800 * 300 / 1500)), Image.LANCZOS),
        ])
        board.save(DIR_PREV / f"{vid}-showcase.png")

        manifest["variants"][vid] = {"name": v["name"], "alpha": stats,
                                     "idea": v["idea"], "pros": v["pros"], "cons": v["cons"]}
        entries.append((vid, v, master, ll, images))
        print(vid, "OK", stats)

    orig_sizes = {s: render(orig_svg, s) for s in [16, 24, 32, 48, 128]}
    cmp_img = compare_board(orig, orig_sizes, entries)
    cmp_img.save(DIR_BOARD / "03-refine-A-B-C-compare.png")
    optical_board(entries).save(DIR_BOARD / "03-optical-sizes-16-48.png")
    (ROOT / "MANIFEST.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
