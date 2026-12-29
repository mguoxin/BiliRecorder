# -*- coding: utf-8 -*-
"""BiliRecorder 03-A 正式品牌套件构建器。

设计基线：refine-03-v3 的 A 变体。本脚本只做规范化导出、光学尺寸档、
lockup、ICO、展示图和机器校验，不改变主几何身份。
"""
from __future__ import annotations

import io
import json
import re
import struct
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
import resvg_py

import importlib.util

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
GEOM_PATH = HERE / "03a_geom.py"
spec = importlib.util.spec_from_file_location("geom03a", GEOM_PATH)
geom = importlib.util.module_from_spec(spec)
spec.loader.exec_module(geom)

PINK = geom.PINK
ROSE = geom.ROSE
GRAY = geom.GRAY
TRACK = geom.TRACK
INK = geom.INK
WHITE = geom.WHITE

DIR_SVG = ROOT / "svg"
DIR_PNG = ROOT / "png"
DIR_ICO = ROOT / "ico"
DIR_LOCK = ROOT / "lockups"
DIR_PREVIEW = ROOT / "previews"
DIR_VERIFY = ROOT / "verify"
for d in (DIR_SVG, DIR_PNG, DIR_ICO, DIR_LOCK, DIR_PREVIEW, DIR_VERIFY):
    d.mkdir(parents=True, exist_ok=True)

FONT_CN = "C:/Windows/Fonts/msyh.ttc"
FONT_CN_B = "C:/Windows/Fonts/msyhbd.ttc"
FONT_EN_B = "C:/Windows/Fonts/segoeuib.ttf"
PNG_SIZES = [16, 24, 32, 40, 48, 64, 128, 256]
ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]


def render(svg: str, size: int) -> Image.Image:
    data = resvg_py.svg_to_bytes(svg_string=svg, width=size, height=size, background=None)
    return Image.open(io.BytesIO(data)).convert("RGBA")


def svg_for_px(size: int) -> str:
    if size <= 24:
        return geom.variant_a(tiny=True)
    if size <= 48:
        return geom.variant_a(small=True)
    return geom.variant_a()


def inner_svg(svg: str) -> str:
    match = re.search(r"<svg[^>]*>(.*)</svg>", svg, flags=re.S | re.I)
    if not match:
        raise ValueError("invalid svg")
    return match.group(1).strip()


def lockup_svg(dark: bool = False) -> str:
    text_color = WHITE if dark else INK
    mark = inner_svg(geom.variant_a())
    # 1024 母版映射到 360px，位于 1500x440 画布左侧 (30,40)。
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 440" width="1500" height="440" role="img" aria-label="BiliRecorder">
  <g transform="translate(30 40) scale(0.3515625)">{mark}</g>
  <text x="440" y="226" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="168" font-weight="700" dominant-baseline="middle"><tspan fill="{text_color}">Bili</tspan><tspan fill="{PINK}">Recorder</tspan></text>
</svg>'''


def png_bytes(image: Image.Image) -> bytes:
    buf = io.BytesIO()
    image.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def dib_bytes(image: Image.Image) -> bytes:
    """32bpp BGRA DIB；ICO 高度按规范翻倍以包含 AND mask。"""
    rgba = image.convert("RGBA")
    w, h = rgba.size
    top_down = rgba.tobytes("raw", "BGRA")
    row = w * 4
    xor = b"".join(top_down[y * row:(y + 1) * row] for y in range(h - 1, -1, -1))
    and_row = ((w + 31) // 32) * 4
    and_mask = bytes(and_row * h)
    header = struct.pack(
        "<IIIHHIIIIII",
        40, w, h * 2, 1, 32, 0,
        len(xor) + len(and_mask),
        0, 0, 0, 0,
    )
    return header + xor + and_mask


def write_ico(images: dict[int, Image.Image], path: Path) -> None:
    entries: list[tuple[int, bytes]] = []
    for size in ICO_SIZES:
        image = images[size]
        if size >= 64:
            blob = png_bytes(image)
            image_type = b"\x89PNG"
        else:
            blob = dib_bytes(image)
            image_type = b"DIB"
        entries.append((size, blob))

    count = len(entries)
    header = struct.pack("<HHH", 0, 1, count)
    offset = 6 + 16 * count
    directory = bytearray()
    payload = bytearray()
    for size, blob in entries:
        width_byte = 0 if size == 256 else size
        directory += struct.pack(
            "<BBBBHHII",
            width_byte, width_byte, 0, 0, 1, 32, len(blob), offset,
        )
        payload += blob
        offset += len(blob)
    path.write_bytes(header + bytes(directory) + bytes(payload))


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def rounded(draw, box, radius, fill=None, outline=None, width=1):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def center(base: Image.Image, mark: Image.Image, cx: float, cy: float, target: int):
    scaled = mark.resize((target, target), Image.LANCZOS)
    base.alpha_composite(scaled, (int(cx - target / 2), int(cy - target / 2)))


def make_backgrounds(mark: Image.Image, path: Path):
    width, height = 2360, 700
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    cards = [("白色", WHITE, INK, "#E2E6EF"), ("浅灰", "#F2F4F8", INK, None),
             ("深灰", "#2E323B", "#E8EAF0", None), ("黑色", "#14161A", "#D8DDE7", None)]
    card_w, gap = 540, 40
    x0 = (width - (4 * card_w + 3 * gap)) / 2
    for i, (label, bg, fg, outline) in enumerate(cards):
        x = x0 + i * (card_w + gap)
        rounded(draw, (x, 40, x + card_w, 580), 36, fill=bg, outline=outline, width=2)
        center(image, mark, x + card_w / 2, 292, 330)
        draw.text((x + card_w / 2, 522), label, font=font(FONT_CN, 34), fill=fg, anchor="mm")
    image.save(path)


def make_preview(mark: Image.Image, lockup: Image.Image, dark: bool, path: Path):
    width, height = 1600, 760
    bg = "#20242C" if dark else "#F6F7FA"
    card = "#262A33" if dark else WHITE
    fg = "#F2F4F8" if dark else INK
    muted = "#AEB6C6" if dark else "#747D90"
    image = Image.new("RGBA", (width, height), bg)
    draw = ImageDraw.Draw(image)
    rounded(draw, (54, 54, width - 54, height - 54), 34, fill=card,
            outline=None if dark else "#E2E6EF", width=2)
    draw.text((104, 104), "BiliRecorder 03-A" + (" · 深色适配" if dark else " · 浅色适配"),
              font=font(FONT_CN_B, 34), fill=fg)
    draw.text((106, 154), "Balanced Frames / Bilibili Pink #FB7299",
              font=font(FONT_EN_B, 22), fill=muted)
    lw = 1080
    lh = int(lw * lockup.height / lockup.width)
    scaled = lockup.resize((lw, lh), Image.LANCZOS)
    image.alpha_composite(scaled, (int((width - lw) / 2), int(420 - lh / 2)))
    image.save(path)


def alpha_report(image: Image.Image) -> dict:
    rgba = image.convert("RGBA")
    w, h = rgba.size
    corners = [rgba.getpixel(p)[3] for p in [(1, 1), (w - 2, 1), (1, h - 2), (w - 2, h - 2)]]
    return {"size": [w, h], "corner_alpha": corners, "bbox": list(rgba.getbbox() or [])}


def srgb_luminance(hex_color: str) -> float:
    value = hex_color.lstrip("#")
    channels = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast(a: str, b: str) -> float:
    la, lb = srgb_luminance(a), srgb_luminance(b)
    lighter, darker = max(la, lb), min(la, lb)
    return round((lighter + 0.05) / (darker + 0.05), 2)


def main():
    master_svg = geom.variant_a()
    small_svg = geom.variant_a(small=True)
    tiny_svg = geom.variant_a(tiny=True)
    (DIR_SVG / "app.svg").write_text(master_svg, encoding="utf-8")
    (DIR_SVG / "about-mark.svg").write_text(master_svg, encoding="utf-8")
    (DIR_SVG / "favicon.svg").write_text(small_svg, encoding="utf-8")
    (DIR_SVG / "optical-32-48.svg").write_text(small_svg, encoding="utf-8")
    (DIR_SVG / "optical-16-24.svg").write_text(tiny_svg, encoding="utf-8")

    images: dict[int, Image.Image] = {}
    checks = {"png": {}, "ico": {}, "contrast": {}}
    for size in PNG_SIZES:
        image = render(svg_for_px(size), size)
        images[size] = image
        name = f"app-{size}.png"
        image.save(DIR_PNG / name, optimize=True)
        checks["png"][name] = alpha_report(image)
        assert max(checks["png"][name]["corner_alpha"]) == 0

    render(master_svg, 512).save(DIR_PNG / "app-512.png", optimize=True)

    lock_light_svg = lockup_svg(False)
    lock_dark_svg = lockup_svg(True)
    (DIR_LOCK / "lockup-light.svg").write_text(lock_light_svg, encoding="utf-8")
    (DIR_LOCK / "lockup-dark.svg").write_text(lock_dark_svg, encoding="utf-8")
    lock_light = render(lock_light_svg, 1500)
    lock_dark = render(lock_dark_svg, 1500)
    lock_light.save(DIR_LOCK / "lockup-light.png", optimize=True)
    lock_dark.save(DIR_LOCK / "lockup-dark.png", optimize=True)
    checks["png"]["lockup-light.png"] = alpha_report(lock_light)
    checks["png"]["lockup-dark.png"] = alpha_report(lock_dark)

    ico_path = DIR_ICO / "app.ico"
    ico_images = {s: images[s] for s in ICO_SIZES}
    write_ico(ico_images, ico_path)
    with Image.open(ico_path) as ico:
        reported = sorted(ico.ico.sizes())
        checks["ico"]["reported_sizes"] = reported
        for size in ICO_SIZES:
            ico.size = (size, size)
            frame = ico.copy().convert("RGBA")
            checks["ico"][f"{size}"] = alpha_report(frame)
            assert max(checks["ico"][f"{size}"]["corner_alpha"]) == 0
    assert reported == sorted((s, s) for s in ICO_SIZES)

    master_1024 = render(master_svg, 1024)
    make_backgrounds(master_1024, DIR_PREVIEW / "backgrounds-four.png")
    make_preview(master_1024, lock_light, False, DIR_PREVIEW / "preview-light.png")
    make_preview(master_1024, lock_dark, True, DIR_PREVIEW / "preview-dark.png")

    checks["contrast"] = {
        "white_on_pink": contrast(WHITE, PINK),
        "white_on_rose": contrast(WHITE, ROSE),
        "white_on_light_action_D23A66": contrast(WHITE, "#D23A66"),
        "ink_on_white": contrast(INK, WHITE),
        "pink_on_dark_14161A": contrast(PINK, "#14161A"),
        "white_on_dark_surface_20232B": contrast("#F2F4F8", "#20232B"),
    }
    (DIR_VERIFY / "asset-check.json").write_text(
        json.dumps(checks, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps({
        "png_count": len(list(DIR_PNG.glob("*.png"))),
        "ico_sizes": reported,
        "contrast": checks["contrast"],
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
