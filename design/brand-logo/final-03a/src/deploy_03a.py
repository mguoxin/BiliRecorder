# -*- coding: utf-8 -*-
"""把已确认的 03-A 品牌资源部署到 BiliRecorder 活动工程位置。

安全策略：
- 完整备份将被覆盖/清空的活动品牌文件到 backup-pre-03a/；
- 首次备份保留原始文件，重复执行不覆盖备份；
- 不触碰 .staging、dist、dist-gateway、final-delivery*、上游源码和其他项目。
"""
from __future__ import annotations

import hashlib
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(r"C:\Users\kglpl\Desktop\BiliRecorder")
FINAL = REPO / "design" / "brand-logo" / "final-03a"
BACKUP = REPO / "design" / "brand-logo" / "backup-pre-03a"
BACKUP_FILES = BACKUP / "files"

BRAND_ASSETS = REPO / "project" / "birecorder-brand" / "assets"
SHELL_ASSETS = REPO / "project" / "birecorder-shell" / "assets"
UI_PUBLIC = REPO / "project" / "birecorder-ui" / "public" / "brand"
UI_SRC = REPO / "project" / "birecorder-ui" / "src" / "assets" / "brand"
ROOT_BRAND = REPO / "assets" / "brand"
TOKENS = REPO / "project" / "birecorder-ui" / "src" / "design-system" / "tokens.css"
SETTINGS = REPO / "project" / "birecorder-ui" / "src" / "pages" / "SettingsPage.vue"

manifest = {"started_at": datetime.now(timezone.utc).isoformat(), "backed_up": [], "removed_stale": [], "copied": [], "modified": []}


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest().upper()


def rel(path: Path) -> str:
    return str(path.relative_to(REPO)).replace("\\", "/")


def backup_file(path: Path) -> None:
    if not path.is_file():
        return
    destination = BACKUP_FILES / path.relative_to(REPO)
    if destination.exists():
        before_hash = sha256(destination)
        preserved = "first_backup_already_exists"
    else:
        before_hash = sha256(path)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, destination)
        preserved = "copied_before_replace"
    manifest["backed_up"].append({
        "path": rel(path),
        "sha256_before": before_hash,
        "backup": str(destination.relative_to(BACKUP)).replace("\\", "/"),
        "preservation": preserved,
    })


def clean_dir(path: Path) -> None:
    if not path.exists():
        path.mkdir(parents=True, exist_ok=True)
        return
    for child in sorted(path.rglob("*")):
        if child.is_file():
            backup_file(child)
            child.unlink()
            manifest["removed_stale"].append(rel(child))


def copy_file(src: Path, dst: Path) -> None:
    if not src.is_file():
        raise FileNotFoundError(src)
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists():
        backup_file(dst)
    shutil.copy2(src, dst)
    manifest["copied"].append({"from": str(src.relative_to(FINAL)).replace("\\", "/"), "to": rel(dst), "sha256": sha256(dst)})


def copy_glob(src_dir: Path, pattern: str, dst_dir: Path) -> None:
    for src in sorted(src_dir.glob(pattern)):
        copy_file(src, dst_dir / src.name)


def merge_tokens() -> None:
    backup_file(TOKENS)
    original = TOKENS.read_text(encoding="utf-8")
    marker = "\n:root {\n  font-family"
    if marker not in original:
        raise RuntimeError("tokens.css layout marker not found; refusing blind overwrite")
    layout = original[original.index(marker) + 1:]
    colors = (FINAL / "tokens" / "brand-tokens.css").read_text(encoding="utf-8").rstrip()
    TOKENS.write_text(colors + "\n\n" + layout, encoding="utf-8")
    manifest["modified"].append({"path": rel(TOKENS), "strategy": "replace color blocks, preserve layout tokens"})


def update_settings_swatches() -> None:
    backup_file(SETTINGS)
    text = SETTINGS.read_text(encoding="utf-8")
    replacements = {
        "#3B7BEF": "#D23A66",
        "#3BA55D": "#1F9D55",
        "#0F1115": "#14161A",
        "#D94A43": "#D5433C",
    }
    changed = {}
    for old, new in replacements.items():
        count = text.count(old)
        if count:
            text = text.replace(old, new)
            changed[old] = {"new": new, "occurrences": count}
    SETTINGS.write_text(text, encoding="utf-8")
    manifest["modified"].append({"path": rel(SETTINGS), "replacements": changed})


def main() -> None:
    BACKUP.mkdir(parents=True, exist_ok=True)

    # 1) 清理并备份生成型品牌目录，避免旧蓝色 kit 残留。
    clean_dir(BRAND_ASSETS / "png")
    clean_dir(BRAND_ASSETS / "kit" / "svg")
    clean_dir(BRAND_ASSETS / "kit" / "png")
    clean_dir(UI_PUBLIC)
    clean_dir(UI_SRC)
    clean_dir(ROOT_BRAND)

    # 根文件与 Shell ICO 单独覆盖（先备份）。
    for target in [BRAND_ASSETS / "app.svg", BRAND_ASSETS / "favicon.svg", BRAND_ASSETS / "app.ico", SHELL_ASSETS / "app.ico"]:
        if target.exists():
            backup_file(target)

    # 2) birecorder-brand 主资产。
    copy_file(FINAL / "svg" / "app.svg", BRAND_ASSETS / "app.svg")
    copy_file(FINAL / "svg" / "favicon.svg", BRAND_ASSETS / "favicon.svg")
    copy_file(FINAL / "ico" / "app.ico", BRAND_ASSETS / "app.ico")
    copy_glob(FINAL / "png", "app-*.png", BRAND_ASSETS / "png")
    copy_glob(FINAL / "svg", "*.svg", BRAND_ASSETS / "kit" / "svg")
    copy_glob(FINAL / "png", "*.png", BRAND_ASSETS / "kit" / "png")
    copy_file(FINAL / "lockups" / "lockup-light.svg", BRAND_ASSETS / "kit" / "svg" / "lockup-light.svg")
    copy_file(FINAL / "lockups" / "lockup-dark.svg", BRAND_ASSETS / "kit" / "svg" / "lockup-dark.svg")

    # 3) Shell / Web public / Web source / 根镜像。
    copy_file(FINAL / "ico" / "app.ico", SHELL_ASSETS / "app.ico")

    copy_file(FINAL / "svg" / "app.svg", UI_PUBLIC / "app.svg")
    copy_file(FINAL / "svg" / "favicon.svg", UI_PUBLIC / "favicon.svg")
    copy_file(FINAL / "ico" / "app.ico", UI_PUBLIC / "app.ico")
    for size in [16, 24, 32, 40, 48, 64, 128, 256]:
        copy_file(FINAL / "png" / f"app-{size}.png", UI_PUBLIC / f"app-{size}.png")

    copy_file(FINAL / "svg" / "app.svg", UI_SRC / "app.svg")
    copy_file(FINAL / "svg" / "about-mark.svg", UI_SRC / "about-mark.svg")
    copy_file(FINAL / "lockups" / "lockup-light.svg", UI_SRC / "lockup-light.svg")
    copy_file(FINAL / "lockups" / "lockup-dark.svg", UI_SRC / "lockup-dark.svg")

    copy_file(FINAL / "svg" / "app.svg", ROOT_BRAND / "app.svg")
    copy_file(FINAL / "ico" / "app.ico", ROOT_BRAND / "app.ico")
    copy_file(FINAL / "png" / "app-256.png", ROOT_BRAND / "app-256.png")

    # 4) UI 令牌与少量硬编码展示色。
    merge_tokens()
    update_settings_swatches()

    manifest["finished_at"] = datetime.now(timezone.utc).isoformat()
    (BACKUP / "deploy-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    # 去重后的 before hash 清单。
    unique = {}
    for item in manifest["backed_up"]:
        unique[item["path"]] = item["sha256_before"]
    (BACKUP / "hashes-before.json").write_text(json.dumps(unique, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "backed_up": len(manifest["backed_up"]),
        "removed_stale": len(manifest["removed_stale"]),
        "copied": len(manifest["copied"]),
        "modified": [x["path"] for x in manifest["modified"]],
        "backup": str(BACKUP),
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
