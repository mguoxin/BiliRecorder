# -*- coding: utf-8 -*-
"""检查独立 Logo 与 lockup PNG 的尺寸、非空包围盒和四角 Alpha。"""
from __future__ import annotations

import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
report = []
for subdir in ("png/marks", "png/lockups"):
    for path in sorted((ROOT / subdir).glob("*.png")):
        image = Image.open(path).convert("RGBA")
        width, height = image.size
        corners = [
            image.getpixel((1, 1))[3],
            image.getpixel((width - 2, 1))[3],
            image.getpixel((1, height - 2))[3],
            image.getpixel((width - 2, height - 2))[3],
        ]
        item = {
            "file": str(path.relative_to(ROOT)).replace("\\", "/"),
            "size": [width, height],
            "corner_alpha": corners,
            "non_empty_bbox": image.getbbox() is not None,
            "pass": max(corners) == 0 and image.getbbox() is not None,
        }
        report.append(item)

failed = [item for item in report if not item["pass"]]
(ROOT / "verification.json").write_text(
    json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
)
print(f"checked={len(report)} failed={len(failed)}")
if failed:
    print(json.dumps(failed, ensure_ascii=False, indent=2))
    raise SystemExit(1)
