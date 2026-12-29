# -*- coding: utf-8 -*-
"""
BiliRecorder 品牌标识参数化几何源（唯一事实源）。

设计：原创圆角电视机（B 站联想）+ 播放楔（录播内容）+ 录制徽章（REC 语义）。
- 主标识为透明底渐变图形，与 DouyinLiveRecorder / BaiyunNexus 家族语言一致；
- 小尺寸（<=32px）使用光学简化档：隐藏录制徽章、播放楔略微放大、天线加粗；
- 同一份几何输出彩色 / 深色适配 / 单色 / 横版组合（浅/深）SVG。

所有坐标基于 1024x1024 网格，图形关于 x=512 对称（播放楔做常规光学右移）。
"""
from __future__ import annotations

# ---------- 颜色令牌（衔接 UI 2.0 theme.py 与家族图标） ----------
BLUE_TOP = "#57A8FF"
BLUE_MID = "#2F7DF6"
BLUE_BOT = "#1B4FD6"
PLAY_TOP = "#3B8BFF"
PLAY_BOT = "#1D4ED8"
SCREEN_TOP = "#FFFFFF"
SCREEN_BOT = "#E9F2FF"
SCREEN_EDGE = "#D6E6FF"
REC_TOP = "#FF6B78"
REC_BOT = "#EF3D4E"
BADGE_RING = "#FFFFFF"
BADGE_EDGE = "#D8E6FF"

INK_LIGHT = "#101828"
MUTED_LIGHT = "#667085"
INK_DARK = "#F4F8FF"
MUTED_DARK = "#9FB0C7"

FONT_STACK = "'Segoe UI','Microsoft YaHei UI','Microsoft YaHei','PingFang SC',sans-serif"

# ---------- 几何常量（1024 网格） ----------
BODY = dict(x=150, y=300, w=724, h=502, rx=112)
SCREEN = dict(x=236, y=380, w=552, h=320, rx=64)
ANTENNA_L = "M400 322 L356 206"
ANTENNA_R = "M624 322 L668 206"
BADGE = dict(cx=824, cy=300, r_outer=82, r_red=54)
# 播放楔（屏幕中心 512,540；三角形重心略作光学右移）
PLAY = [(472, 478), (472, 602), (596, 540)]
PLAY_CENTER = (512, 540)


def _play_points(scale: float) -> list[tuple[float, float]]:
    cx, cy = PLAY_CENTER
    return [(cx + (x - cx) * scale, cy + (y - cy) * scale) for x, y in PLAY]


def _defs(variant: str) -> str:
    if variant == "dark":
        body_stops = (
            '<stop offset="0" stop-color="#6FB6FF"/>'
            '<stop offset="0.5" stop-color="#3F86F8"/>'
            '<stop offset="1" stop-color="#2A63E0"/>')
        edge = '#8FBEFF'
        edge_op = "0.35"
    else:
        body_stops = (
            f'<stop offset="0" stop-color="{BLUE_TOP}"/>'
            f'<stop offset="0.48" stop-color="{BLUE_MID}"/>'
            f'<stop offset="1" stop-color="{BLUE_BOT}"/>')
        edge = '#BBD8FF'
        edge_op = "0.55"
    return f"""<defs>
  <linearGradient id="body" x1="180" y1="180" x2="844" y2="824" gradientUnits="userSpaceOnUse">
    {body_stops}
  </linearGradient>
  <linearGradient id="play" x1="470" y1="478" x2="600" y2="602" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="{PLAY_TOP}"/>
    <stop offset="1" stop-color="{PLAY_BOT}"/>
  </linearGradient>
  <linearGradient id="screen" x1="236" y1="380" x2="788" y2="700" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="{SCREEN_TOP}"/>
    <stop offset="1" stop-color="{SCREEN_BOT}"/>
  </linearGradient>
  <radialGradient id="rec" cx="0.38" cy="0.32" r="0.85">
    <stop offset="0" stop-color="{REC_TOP}"/>
    <stop offset="1" stop-color="{REC_BOT}"/>
  </radialGradient>
</defs>"""


def mark_groups(*, detail: str = "full", mono: str | None = None, variant: str = "color") -> str:
    """返回电视机图形分组（不含 svg 根）。detail: full | small。"""
    small = detail == "small"
    antenna_w = 66 if small else 58
    play_scale = 1.10 if small else 1.0
    pts = _play_points(play_scale)
    pstr = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)

    if mono:
        # 单色：机身+镂空屏幕用 evenodd 复合路径，播放楔与徽章同色。
        b, s = BODY, SCREEN
        body_path = (
            f"M{b['x']+b['rx']} {b['y']} "
            f"H{b['x']+b['w']-b['rx']} A{b['rx']} {b['rx']} 0 0 1 {b['x']+b['w']} {b['y']+b['rx']} "
            f"V{b['y']+b['h']-b['rx']} A{b['rx']} {b['rx']} 0 0 1 {b['x']+b['w']-b['rx']} {b['y']+b['h']} "
            f"H{b['x']+b['rx']} A{b['rx']} {b['rx']} 0 0 1 {b['x']} {b['y']+b['h']-b['rx']} "
            f"V{b['y']+b['rx']} A{b['rx']} {b['rx']} 0 0 1 {b['x']+b['rx']} {b['y']} Z "
            f"M{s['x']+s['rx']} {s['y']} "
            f"H{s['x']+s['w']-s['rx']} A{s['rx']} {s['rx']} 0 0 1 {s['x']+s['w']} {s['y']+s['rx']} "
            f"V{s['y']+s['h']-s['rx']} A{s['rx']} {s['rx']} 0 0 1 {s['x']+s['w']-s['rx']} {s['y']+s['h']} "
            f"H{s['x']+s['rx']} A{s['rx']} {s['rx']} 0 0 1 {s['x']} {s['y']+s['h']-s['rx']} "
            f"V{s['y']+s['rx']} A{s['rx']} {s['rx']} 0 0 1 {s['x']+s['rx']} {s['y']} Z"
        )
        parts = [
            f'<g fill="none" stroke="{mono}" stroke-width="{antenna_w}" stroke-linecap="round">'
            f'<path d="{ANTENNA_L}"/><path d="{ANTENNA_R}"/></g>',
            f'<path fill="{mono}" fill-rule="evenodd" d="{body_path}"/>',
            f'<polygon points="{pstr}" fill="{mono}" stroke="{mono}" stroke-width="22" '
            'stroke-linejoin="round"/>',
        ]
        if not small:
            g = BADGE
            parts.append(
                f'<circle cx="{g["cx"]}" cy="{g["cy"]}" r="70" fill="none" '
                f'stroke="{mono}" stroke-width="24"/>'
                f'<circle cx="{g["cx"]}" cy="{g["cy"]}" r="28" fill="{mono}"/>')
        return "\n  ".join(parts)

    b, s, g = BODY, SCREEN, BADGE
    edge_color = "#8FBEFF" if variant == "dark" else "#BBD8FF"
    edge_op = "0.35" if variant == "dark" else "0.55"
    parts = [
        f'<g fill="none" stroke="url(#body)" stroke-width="{antenna_w}" stroke-linecap="round">'
        f'<path d="{ANTENNA_L}"/><path d="{ANTENNA_R}"/></g>',
        f'<rect x="{b["x"]}" y="{b["y"]}" width="{b["w"]}" height="{b["h"]}" rx="{b["rx"]}" '
        f'fill="url(#body)"/>',
        f'<rect x="{b["x"]+2}" y="{b["y"]+2}" width="{b["w"]-4}" height="{b["h"]-4}" '
        f'rx="{b["rx"]-2}" fill="none" stroke="{edge_color}" stroke-opacity="{edge_op}" '
        'stroke-width="3"/>',
        f'<rect x="{s["x"]}" y="{s["y"]}" width="{s["w"]}" height="{s["h"]}" rx="{s["rx"]}" '
        f'fill="url(#screen)" stroke="{SCREEN_EDGE}" stroke-width="3"/>',
        f'<polygon points="{pstr}" fill="url(#play)" stroke="url(#play)" stroke-width="22" '
        'stroke-linejoin="round"/>',
    ]
    if not small:
        parts.append(
            f'<circle cx="{g["cx"]}" cy="{g["cy"]}" r="{g["r_outer"]}" fill="{BADGE_RING}" '
            f'stroke="{BADGE_EDGE}" stroke-width="4"/>'
            f'<circle cx="{g["cx"]}" cy="{g["cy"]}" r="{g["r_red"]}" fill="url(#rec)"/>')
    return "\n  ".join(parts)


def mark_svg(*, variant: str = "color", detail: str = "full", mono: str | None = None) -> str:
    """独立图形标 SVG（1024 画布，透明底）。"""
    defs = "" if mono else _defs(variant)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"
 viewBox="0 0 1024 1024" role="img" aria-label="BiliRecorder">
  <title>BiliRecorder mark</title>
  {defs}
  {mark_groups(detail=detail, mono=mono, variant=variant)}
</svg>
"""


def lockup_svg(*, theme: str = "light", tagline: bool = True) -> str:
    """横版组合标（文字可编辑，使用系统字体栈）。"""
    ink = INK_LIGHT if theme == "light" else INK_DARK
    muted = MUTED_LIGHT if theme == "light" else MUTED_DARK
    tag = ""
    if tagline:
        tag = (f'<text x="344" y="246" font-size="33" fill="{muted}" '
               f'font-family="{FONT_STACK}" letter-spacing="0.5">'
               'B 站直播录制 · 自动封装与媒体管理</text>')
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="360"
 viewBox="0 0 1200 360" role="img" aria-label="BiliRecorder">
  <title>BiliRecorder lockup</title>
  {_defs('color' if theme == 'light' else 'dark')}
  <g transform="translate(28,30) scale(0.30)">
    {mark_groups(detail="full")}
  </g>
  <text x="344" y="182" font-size="92" font-weight="700" letter-spacing="-1.5"
        font-family="{FONT_STACK}">
    <tspan fill="url(#play)">Bili</tspan><tspan fill="{ink}">Recorder</tspan>
  </text>
  {tag}
</svg>
"""
