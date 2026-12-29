# -*- coding: utf-8 -*-
"""03「视频流帧序列型」第二轮精修：A/B/C 三个保留共同基因的变体。

共同基因：三根圆角视频帧柱、中柱强调、播放符号以负空间融合。
不使用 REC 红点、摄像机或电视机图形；不绘制背景板。
"""
from __future__ import annotations

PINK = "#FB7299"
ROSE = "#E84A74"
GRAY = "#C9CFDB"
TRACK = "#E1E6F0"
WHITE = "#FFFFFF"
INK = "#262A33"

VIEW = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" '
        'width="1024" height="1024">')

# 统一横向栅格
X_LEFT, X_CENTER, X_RIGHT = 202, 414, 674
W_SIDE, W_CENTER = 148, 196


def play_d(cx: float, cy: float, size: float) -> str:
    """以包围盒中心定位的圆角播放三角路径（用于负形蒙版）。"""
    w = size * 0.92
    xl = cx - w * 0.46
    xr = cx + w * 0.50
    top, bottom = cy - size / 2, cy + size / 2
    return f"M{xl:.1f} {top:.1f} L{xl:.1f} {bottom:.1f} L{xr:.1f} {cy:.1f} Z"


def open_play_d() -> str:
    """B 变体：右尖端延伸出中柱，与柱间间隙连通的开放播放负形。"""
    return "M440 438 L440 562 L650 500 Z"


def _masked_center(uid: str, cy_top: float, height: float, rx: int,
                   hole_d: str, stroke_w: float) -> str:
    return f"""
  <defs>
    <mask id="{uid}" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
      <rect x="0" y="0" width="1024" height="1024" fill="black"/>
      <rect x="{X_CENTER}" y="{cy_top}" width="{W_CENTER}" height="{height}" rx="{rx}" fill="white"/>
      <path d="{hole_d}" fill="black" stroke="black" stroke-width="{stroke_w}"
            stroke-linejoin="round" stroke-linecap="round"/>
    </mask>
  </defs>
  <rect x="{X_CENTER}" y="{cy_top}" width="{W_CENTER}" height="{height}" rx="{rx}"
        fill="{ROSE}" mask="url(#{uid})"/>"""


def _solid_center(cy_top: float, height: float, rx: int,
                  hole_d: str, stroke_w: float) -> str:
    """极小尺寸光学档：玫红中柱 + 高对比白色播放形（不使用负形镂空）。"""
    return f"""
  <rect x="{X_CENTER}" y="{cy_top}" width="{W_CENTER}" height="{height}" rx="{rx}" fill="{ROSE}"/>
  <path d="{hole_d}" fill="{WHITE}" stroke="{WHITE}" stroke-width="{stroke_w}"
        stroke-linejoin="round" stroke-linecap="round"/>"""


def _side_bars(y: float, h: float, rx: int) -> str:
    return f"""
  <rect x="{X_LEFT}" y="{y}" width="{W_SIDE}" height="{h}" rx="{rx}" fill="{PINK}"/>
  <rect x="{X_RIGHT}" y="{y}" width="{W_SIDE}" height="{h}" rx="{rx}" fill="{PINK}"/>"""


def variant_a(small: bool = False, tiny: bool = False) -> str:
    """03-A 比例精修：更稳的柱宽/间距/重心，播放负形居中放大。"""
    y, h, rx = 326, 348, 74
    cy_top, ch, crx = 236, 528, 98
    size, sw = (154, 28) if tiny else ((146, 26) if small else (128, 20))
    hole = play_d(512, 500, size)
    center = (_solid_center(cy_top, ch, crx, hole, sw) if tiny
              else _masked_center("a-hole-s" if small else "a-hole",
                                  cy_top, ch, crx, hole, sw))
    return VIEW + _side_bars(y, h, rx) + center + "</svg>"


def variant_b(small: bool = False, tiny: bool = False) -> str:
    """03-B 融合强化：播放尖端开放到柱间间隙，形成连续负空间。"""
    y, h, rx = 326, 348, 74
    cy_top, ch, crx = 236, 528, 98
    if tiny:
        hole = play_d(512, 500, 154)
        sw = 28
        center = _solid_center(cy_top, ch, crx, hole, sw)
    else:
        if small:
            hole = "M432 430 L432 570 L656 500 Z"
            sw = 28
        else:
            hole = open_play_d()
            sw = 22
        center = _masked_center("b-hole-s" if small else "b-hole",
                                cy_top, ch, crx, hole, sw)
    return VIEW + _side_bars(y, h, rx) + center + "</svg>"


def variant_c(small: bool = False, tiny: bool = False) -> str:
    """03-C 视频流时间轴：压缩帧柱节奏并增加极简进度轨；小尺寸隐藏轨道。"""
    y, h, rx = 300, 330, 70
    cy_top, ch, crx = 214, 486, 92
    size, sw = (154, 28) if tiny else ((132, 24) if small else (112, 18))
    hole = play_d(512, 457, size)
    parts = [VIEW, _side_bars(y, h, rx)]
    if not small and not tiny:
        parts.append(f"""
  <rect x="250" y="748" width="524" height="34" rx="17" fill="{TRACK}"/>
  <rect x="250" y="748" width="292" height="34" rx="17" fill="{PINK}"/>""")
    if tiny:
        parts.append(_solid_center(cy_top, ch, crx, hole, sw))
    else:
        parts.append(_masked_center("c-hole-s" if small else "c-hole",
                                    cy_top, ch, crx, hole, sw))
    parts.append("</svg>")
    return "".join(parts)


VARIANTS = {
    "A": {
        "key": "proportion",
        "name": "03-A 比例精修",
        "en": "Balanced Frames",
        "svg": variant_a(False),
        "svg_small": variant_a(True),
        "svg_tiny": variant_a(tiny=True),
        "idea": "统一三柱栅格、圆角和视觉重心，放大中柱播放负形，让帧序列更稳重、耐看。",
        "pros": "结构最均衡，跨尺寸一致性最好，适合作为正式主图标基线。",
        "cons": "相比原始方案构造变化较克制，专属性提升主要来自比例与负形精度。",
    },
    "B": {
        "key": "play-fusion",
        "name": "03-B 播放融合",
        "en": "Play Through Gap",
        "svg": variant_b(False),
        "svg_small": variant_b(True),
        "svg_tiny": variant_b(tiny=True),
        "idea": "播放楔右尖端延伸出中柱并与柱间间隙连通，使播放符号和帧柱边界成为同一套负空间。",
        "pros": "原创性和动态感最强，避免“柱子里贴一个三角”的拼接感。",
        "cons": "开放切口在极小尺寸下可能被读成缺口，需要依赖光学档和实际缩放检查。",
    },
    "C": {
        "key": "stream-track",
        "name": "03-C 流带时间轴",
        "en": "Stream Timeline",
        "svg": variant_c(False),
        "svg_small": variant_c(True),
        "svg_tiny": variant_c(tiny=True),
        "idea": "压缩帧柱节奏并加入极简进度轨，用时间轴/缓冲进度表达直播流与录制进程，不使用红点或摄像机。",
        "pros": "视频流、录制进度和媒体管理语义更明确，横向延展感更好。",
        "cons": "元素比 A/B 多，16px 下进度轨需隐藏，小尺寸与大尺寸采用不同光学档。",
    },
}
