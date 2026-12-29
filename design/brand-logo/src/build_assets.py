# -*- coding: utf-8 -*-
"""从 bili_mark.py 生成全部正式资源：SVG/PNG/ICO/展示板/MANIFEST。"""
from __future__ import annotations

import hashlib
import io
import json
import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
import resvg_py

sys.path.insert(0, str(Path(__file__).parent))
import bili_mark as M  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SVG_DIR = ROOT / "svg"
PNG_DIR = ROOT / "png"
ICO_DIR = ROOT / "ico"
BOARD_DIR = ROOT / "boards"
for d in (SVG_DIR, PNG_DIR, ICO_DIR, BOARD_DIR):
    d.mkdir(parents=True, exist_ok=True)

ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]
PNG_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256, 512, 1024]
SMALL_THRESHOLD = 32  # <=32 使用光学简化档


def render_png(svg: str, size: int, supersample: int = 4) -> Image.Image:
    """以超采样渲染并降采样，保证边缘抗锯齿。"""
    ss = supersample if size <= 128 else 2
    raw = resvg_py.svg_to_bytes(svg_string=svg, width=size * ss)
    im = Image.open(io.BytesIO(bytes(raw))).convert("RGBA")
    if im.size != (size * ss, size * ss):
        im = im.resize((size * ss, size * ss), Image.LANCZOS)
    return im.resize((size, size), Image.LANCZOS)


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = [
        r"C:\Windows\Fonts\segoeui" + ("b" if bold else "") + ".ttf",
        r"C:\Windows\Fonts\msyh" + ("bd" if bold else "") + ".ttc",
    ]
    for c in candidates:
        if os.path.exists(c):
            try:
                return ImageFont.truetype(c, size)
            except OSError:
                pass
    return ImageFont.load_default()


def pixel_checks(name: str, im: Image.Image, expect_red: bool) -> dict:
    w, h = im.size
    a = im.getchannel("A")
    bbox = a.getbbox()
    corners = [im.getpixel(p)[3] for p in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]]
    red = 0
    if expect_red:
        small = im.resize((min(w, 128),) * 2) if w > 128 else im
        for r, g, b, al in small.getdata():
            if al > 180 and r > 200 and g < 120 and b < 130:
                red += 1
    result = {
        "size": [w, h], "alpha_bbox": list(bbox) if bbox else None,
        "corner_alpha": corners, "red_pixels": red,
    }
    ok = bbox is not None and max(corners) == 0 and (not expect_red or red > 20)
    result["pass"] = ok
    print(f"[{'PASS' if ok else 'FAIL'}] {name}: {result}")
    return result


def main() -> int:
    manifest: dict[str, dict] = {}
    checks: list[dict] = []

    # ---------- SVG ----------
    svgs = {
        "mark-full.svg": M.mark_svg(variant="color", detail="full"),
        "mark-small.svg": M.mark_svg(variant="color", detail="small"),
        "mark-dark.svg": M.mark_svg(variant="dark", detail="full"),
        "mark-mono-ink.svg": M.mark_svg(mono="#111827"),
        "mark-mono-white.svg": M.mark_svg(mono="#FFFFFF"),
        "lockup-light.svg": M.lockup_svg(theme="light"),
        "lockup-dark.svg": M.lockup_svg(theme="dark"),
    }
    for fn, content in svgs.items():
        p = SVG_DIR / fn
        p.write_text(content, encoding="utf-8")
        manifest[f"svg/{fn}"] = {"bytes": p.stat().st_size, "sha256": sha256_file(p)}

    # ---------- PNG（独立图形，透明底） ----------
    frames_for_ico: list[Image.Image] = []
    for s in PNG_SIZES:
        detail = "small" if s <= SMALL_THRESHOLD else "full"
        svg = M.mark_svg(variant="color", detail=detail)
        im = render_png(svg, s)
        out = PNG_DIR / f"mark-{s}.png"
        im.save(out, "PNG")
        manifest[f"png/{out.name}"] = {"bytes": out.stat().st_size, "sha256": sha256_file(out)}
        if s in (256, 32, 16):
            checks.append(pixel_checks(out.name, im, expect_red=(s >= 48)))

    # 深色/浅色适配展示位图（透明底主标，另存 512）
    for theme, variant in [("dark", "dark"), ("light", "color")]:
        im = render_png(M.mark_svg(variant=variant, detail="full"), 512)
        out = PNG_DIR / f"mark-on-{theme}-512.png"
        im.save(out, "PNG")
        manifest[f"png/{out.name}"] = {"bytes": out.stat().st_size, "sha256": sha256_file(out)}

    # 单色 PNG
    for color, key in [("#111827", "ink"), ("#FFFFFF", "white")]:
        im = render_png(M.mark_svg(mono=color), 512)
        out = PNG_DIR / f"mark-mono-{key}-512.png"
        im.save(out, "PNG")
        manifest[f"png/{out.name}"] = {"bytes": out.stat().st_size, "sha256": sha256_file(out)}

    # 组合标 PNG（2x）
    for theme in ("light", "dark"):
        svg = M.lockup_svg(theme=theme)
        im = render_png(svg, 1200, supersample=2)
        out = PNG_DIR / f"lockup-{theme}.png"
        im.save(out, "PNG")
        manifest[f"png/{out.name}"] = {"bytes": out.stat().st_size, "sha256": sha256_file(out)}

    # ---------- ICO（每帧光学档） ----------
    for s in ICO_SIZES:
        detail = "small" if s <= SMALL_THRESHOLD else "full"
        im = render_png(M.mark_svg(variant="color", detail=detail), s, supersample=4)
        frames_for_ico.append(im)
    ico_path = ICO_DIR / "bili-recorder.ico"
    base = frames_for_ico[-1]  # 256
    base.save(
        ico_path, format="ICO",
        sizes=[(s, s) for s in ICO_SIZES],
        append_images=frames_for_ico[:-1],
    )
    manifest["ico/bili-recorder.ico"] = {"bytes": ico_path.stat().st_size,
                                         "sha256": sha256_file(ico_path),
                                         "frames": ICO_SIZES}
    # 校验 ICO 帧
    with Image.open(ico_path) as chk:
        got = sorted(chk.ico.sizes()) if hasattr(chk, "ico") else [chk.size]
    print(f"[ICO] frames={got}")
    if got != sorted((s, s) for s in ICO_SIZES):
        print("[FAIL] ICO 帧不完整")
        return 2

    # ---------- 展示板 ----------
    build_size_board()
    build_overview_board()

    (ROOT / "MANIFEST.json").write_text(
        json.dumps({"version": "0.7.0-brand", "files": manifest, "checks": checks},
                   ensure_ascii=False, indent=2), encoding="utf-8")
    failed = [c for c in checks if not c["pass"]]
    print(f"\nDONE. {len(manifest)} files. checks={'ALL PASS' if not failed else 'HAS FAILURE'}")
    return 1 if failed else 0


def build_size_board() -> None:
    """小尺寸辨识度板：白/深底，实际尺寸 + 4x 放大。"""
    sizes = [16, 20, 24, 32, 40, 48, 64, 128]
    pad, cell = 28, 150
    W = pad * 2 + cell * len(sizes)
    H = 470
    board = Image.new("RGB", (W, H), "#FFFFFF")
    d = ImageDraw.Draw(board)
    f = font(18)
    for i, s in enumerate(sizes):
        x = pad + i * cell
        # 上半白底
        d.rectangle([x, 20, x + cell - 12, 150], fill="#FFFFFF", outline="#E4E7EC")
        im = render_png(M.mark_svg(variant="color",
                                   detail="small" if s <= 32 else "full"), s)
        board.paste(im, (x + (cell - 12 - s) // 2, 84 - s // 2), im)
        # 下半深底
        d.rectangle([x, 160, x + cell - 12, 290], fill="#161616")
        board.paste(im, (x + (cell - 12 - s) // 2, 224 - s // 2), im)
        d.text((x + 6, 300), f"{s}px", fill="#344054", font=f)
        # 4x 像素放大（仅 <=32）
        if s <= 32:
            big = im.resize((s * 3, s * 3), Image.NEAREST)
            board.paste(big, (x + 6, 322), big)
    out = BOARD_DIR / "size-legibility.png"
    board.save(out)
    print(f"[BOARD] {out.name}")


def build_overview_board() -> None:
    """品牌总览板：浅/深双底 + 主标 + 组合标 + 单色。"""
    W, H = 1680, 1040
    board = Image.new("RGB", (W, H), "#F4F6FA")
    d = ImageDraw.Draw(board)
    # 左右分栏
    d.rectangle([0, 0, W // 2, H], fill="#F7F9FC")
    d.rectangle([W // 2, 0, W, H], fill="#0D0D0D")
    title_f = font(34, True)
    sub_f = font(20)
    d.text((64, 48), "BiliRecorder Brand · Light", fill="#101828", font=title_f)
    d.text((W // 2 + 64, 48), "BiliRecorder Brand · Dark", fill="#F4F8FF", font=title_f)

    big = render_png(M.mark_svg(variant="color"), 360)
    board.paste(big, (120, 150), big)
    board.paste(big, (W // 2 + 120, 150), big)

    lock_l = render_png(M.lockup_svg(theme="light"), 760, supersample=2)
    lock_d = render_png(M.lockup_svg(theme="dark"), 760, supersample=2)
    board.paste(lock_l, (80, 580), lock_l)
    board.paste(lock_d, (W // 2 + 80, 580), lock_d)

    mono_i = render_png(M.mark_svg(mono="#111827"), 120)
    mono_w = render_png(M.mark_svg(mono="#FFFFFF"), 120)
    board.paste(mono_i, (140, 850), mono_i)
    board.paste(mono_w, (W // 2 + 140, 850), mono_w)
    d.text((290, 890), "mono ink", fill="#667085", font=sub_f)
    d.text((W // 2 + 290, 890), "mono white", fill="#9FB0C7", font=sub_f)

    out = BOARD_DIR / "brand-overview.png"
    board.save(out)
    print(f"[BOARD] {out.name}")


if __name__ == "__main__":
    raise SystemExit(main())
