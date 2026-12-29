# -*- coding: utf-8 -*-
"""BiliRecorder 粉色概念方案 v2：五款不同构造语言的参数化 SVG。

所有图形均在 1024x1024 网格内，不绘制任何背景板；输出 SVG 自带透明通道。
主色 Bilibili Pink #FB7299，辅色深玫红 / 墨色 / 蓝灰。
"""
from __future__ import annotations

PINK = "#FB7299"
ROSE = "#E84A74"
INK = "#262A33"
GRAY = "#C9CFDB"
GRAY_D = "#8A93A6"
LINE = "#E2E6EF"
WHITE = "#FFFFFF"

VIEW = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">'


def _play(cx: float, cy: float, size: float, fill: str, sw: float | None = None) -> str:
    """以包围盒中心 (cx,cy) 定位、带轻微右移光学修正的圆角播放三角。"""
    h = size
    w = size * 0.92
    x_left = cx - w * 0.46
    x_right = cx + w * 0.50
    y_top, y_bottom = cy - h / 2, cy + h / 2
    stroke_w = sw if sw is not None else size * 0.16
    return (f'<path d="M{x_left:.1f} {y_top:.1f} L{x_left:.1f} {y_bottom:.1f} '
            f'L{x_right:.1f} {cy:.1f} Z" fill="{fill}" '
            f'stroke="{fill}" stroke-width="{stroke_w:.1f}" stroke-linejoin="round"/>')


def mark_01_tv() -> str:
    """01 品牌电视符号型：天线电视 + 白屏播放楔 + REC 徽章。"""
    return VIEW + f"""
  <g fill="none" stroke="{PINK}" stroke-width="58" stroke-linecap="round">
    <path d="M404 322 L356 214"/>
    <path d="M620 322 L668 214"/>
  </g>
  <rect x="150" y="300" width="724" height="502" rx="118" fill="{PINK}"/>
  <rect x="238" y="384" width="548" height="318" rx="68" fill="{WHITE}"/>
  {_play(516, 545, 132, PINK, 22)}
  <circle cx="824" cy="296" r="80" fill="{WHITE}"/>
  <circle cx="824" cy="296" r="51" fill="{ROSE}"/>
</svg>"""


def mark_02_ring() -> str:
    """02 播放录制融合型：环形录制进度 + 播放楔 + 弧端录制点。"""
    return VIEW + f"""
  <circle cx="512" cy="512" r="292" fill="none" stroke="{GRAY}" stroke-width="58"/>
  <path d="M512 220 A292 292 0 1 1 220 512" fill="none"
        stroke="{PINK}" stroke-width="66" stroke-linecap="round"/>
  <circle cx="220" cy="512" r="66" fill="{WHITE}"/>
  <circle cx="220" cy="512" r="42" fill="{ROSE}"/>
  {_play(528, 512, 178, PINK, 26)}
</svg>"""


def mark_03_frames() -> str:
    """03 视频流帧序列型：三根节奏帧柱，中柱播放负形。"""
    return VIEW + f"""
  <rect x="208" y="352" width="140" height="356" rx="70" fill="{PINK}"/>
  <rect x="676" y="352" width="140" height="356" rx="70" fill="{PINK}"/>
  <rect x="436" y="248" width="152" height="564" rx="76" fill="{ROSE}"/>
  {_play(512, 532, 106, WHITE, 18)}
</svg>"""


def mark_04_monogram() -> str:
    """04 BR 字母融合型：B/R 几何合字，上字谷播放楔、下字谷 REC 点。"""
    return VIEW + f"""
  <defs>
    <mask id="br-shape" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
      <rect x="0" y="0" width="1024" height="1024" fill="black"/>
      <g fill="white" stroke="white" stroke-linecap="round">
        <rect x="232" y="214" width="98" height="596" rx="49" stroke="none"/>
        <rect x="300" y="214" width="330" height="268" rx="120" stroke="none"/>
        <rect x="300" y="512" width="372" height="298" rx="130" stroke="none"/>
        <path d="M586 612 L772 794" fill="none" stroke-width="92"/>
      </g>
      <g fill="black">
        <rect x="360" y="272" width="168" height="152" rx="62"/>
        <rect x="360" y="574" width="190" height="174" rx="72"/>
      </g>
    </mask>
  </defs>
  <rect x="0" y="0" width="1024" height="1024" fill="{PINK}" mask="url(#br-shape)"/>
  {_play(446, 350, 78, PINK, 12)}
  <circle cx="455" cy="661" r="44" fill="{ROSE}"/>
</svg>"""


def mark_05_stack() -> str:
    """05 原创媒体栈型：层叠录制卡片 + REC 核心 + 时间轴（线性构造）。"""
    return VIEW + f"""
  <defs>
    <mask id="stack-back" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
      <rect x="0" y="0" width="1024" height="1024" fill="white"/>
      <rect x="214" y="350" width="470" height="340" rx="80" fill="black"/>
    </mask>
  </defs>
  <g mask="url(#stack-back)">
    <rect x="356" y="190" width="400" height="282" rx="72" fill="none"
          stroke="{GRAY}" stroke-width="48"/>
  </g>
  <rect x="214" y="350" width="470" height="340" rx="80" fill="none"
        stroke="{PINK}" stroke-width="56"/>
  <circle cx="449" cy="486" r="72" fill="{WHITE}"/>
  <circle cx="449" cy="486" r="46" fill="{ROSE}"/>
  <rect x="300" y="606" width="298" height="28" rx="14" fill="{LINE}"/>
  <rect x="300" y="606" width="172" height="28" rx="14" fill="{PINK}"/>
</svg>"""


MARKS = {
    "01": ("tv", "品牌电视符号型", "Geometric TV", mark_01_tv),
    "02": ("ring", "播放录制融合型", "Play · Record Ring", mark_02_ring),
    "03": ("frames", "视频流帧序列型", "Stream Frames", mark_03_frames),
    "04": ("monogram", "BR 字母融合型", "BR Monogram", mark_04_monogram),
    "05": ("stack", "媒体栈归档型", "Media Stack", mark_05_stack),
}

CONCEPTS = {
    "01": ("几何化电视机搭配白屏播放楔，右上角 REC 徽章直接点明录制状态，"
           "是 B 站品类联想与录播功能最直接的组合。"),
    "02": ("播放楔与环形录制进度合为单一徽记，弧端玫红圆点象征录制中的时间码，"
           "构造集中、外轮廓圆润。"),
    "03": ("三根高低错落的视频帧柱形成媒体流节奏，中柱以播放负形突出内容，"
           "用数据化结构表达直播流与录制序列。"),
    "04": ("B 与 R 融合为几何合字，上方字谷放入播放楔、下方字谷放入 REC 圆点，"
           "强化 BiliRecorder 名称专属识别。"),
    "05": ("层叠卡片表达录制文件、自动封装与媒体库管理，前层以 REC 核心和时间轴"
           "说明“正在录制并归档”，是偏产品管理语义的原创符号。"),
}

PROS_CONS = {
    "01": ("品类与功能联想最强，视觉饱满，适合作为正式主图标。",
           "元素相对最多，16px 下 REC 徽章与天线细节会合并，需要小尺寸简化档。"),
    "02": ("符号高度集中，圆形外轮廓在任务栏和小尺寸下稳定，现代感强。",
           "B 站电视机的直接联想弱于 01，更像通用录制/播放工具。"),
    "03": ("构造语言最简洁，帧柱节奏独特，小尺寸剪影清晰，适合媒体管理定位。",
           "“录制中”的语义较含蓄，需要依赖名称或配色补足。"),
    "04": ("品牌名称绑定最深，字母标在关于页、安装器和文字场景中延展性好。",
           "字形与两个内符号在 32px 以下容易糊，对字体几何精度要求高。"),
    "05": ("差异化最强，突出录播文件管理与自动封装，线性风格在深浅界面都轻盈。",
           "B 站联想最弱，层叠线条在极小尺寸下可能显得细或交错。"),
}
