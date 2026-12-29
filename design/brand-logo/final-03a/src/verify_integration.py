# -*- coding: utf-8 -*-
"""03-A 工程集成总验：哈希、Alpha、ICO、令牌、引用、旧色残留与测试证据。"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from PIL import Image

REPO = Path(r"C:\Users\kglpl\Desktop\BiliRecorder")
FINAL = REPO / "design" / "brand-logo" / "final-03a"
VERIFY = FINAL / "verify"
MANIFEST = REPO / "design" / "brand-logo" / "backup-pre-03a" / "deploy-manifest.json"

report = {"checks": [], "errors": []}


def add(name: str, ok: bool, detail):
    report["checks"].append({"name": name, "status": "PASS" if ok else "FAIL", "detail": detail})
    if not ok:
        report["errors"].append(name)


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest().upper()


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8-sig", errors="ignore")


def read_json(path: Path):
    return json.loads(read(path))


# 1) 部署清单中的文件当前哈希必须与 final 源一致。
manifest = read_json(MANIFEST)
mismatches = []
for item in manifest["copied"]:
    src = FINAL / item["from"]
    dst = REPO / item["to"]
    if not dst.exists() or sha(dst) != sha(src):
        mismatches.append(item["to"])
add("deployed-file-hashes-match-final", not mismatches, {"copied": len(manifest["copied"]), "mismatches": mismatches})

# 2) 活动 ICO 帧和 PNG Alpha。
ico_targets = [
    "project/birecorder-brand/assets/app.ico",
    "project/birecorder-shell/assets/app.ico",
    "project/birecorder-ui/public/brand/app.ico",
    "assets/brand/app.ico",
]
ico_detail = {}
for rel in ico_targets:
    path = REPO / rel
    with Image.open(path) as image:
        sizes = sorted(image.ico.sizes())
    ico_detail[rel] = [list(s) for s in sizes]
add("active-ico-frames", all([(s, s) in sizes for s in [16, 24, 32, 48, 64, 128, 256]] for sizes in [
    [tuple(x) for x in v] for v in ico_detail.values()
]), ico_detail)

alpha_bad = []
for directory in [
    REPO / "project/birecorder-brand/assets/png",
    REPO / "project/birecorder-ui/public/brand",
    REPO / "project/birecorder-ui/src/assets/brand",
]:
    for path in directory.glob("*.png"):
        image = Image.open(path).convert("RGBA")
        w, h = image.size
        if max(image.getpixel(p)[3] for p in [(1, 1), (w - 2, 1), (1, h - 2), (w - 2, h - 2)]) != 0:
            alpha_bad.append(str(path.relative_to(REPO)))
add("active-png-alpha-corners", not alpha_bad, {"bad": alpha_bad})

# 3) 令牌与关键引用。
tokens = read(REPO / "project/birecorder-ui/src/design-system/tokens.css")
expected_tokens = ["--brand-pink: #FB7299", "--brand-rose: #E84A74", "--accent: #D23A66",
                   "--bg: #14161A", "--bg: #F6F7FA"]
missing_tokens = [x for x in expected_tokens if x not in tokens]
add("brand-color-tokens", not missing_tokens, {"missing": missing_tokens})

references = {
    "shell-csproj": ("project/birecorder-shell/BiliRecorder.Shell.csproj", "assets/app.ico"),
    "setup-csproj": ("project/birecorder-setup/BiliRecorder.Setup.csproj", "../birecorder-brand/assets/app.ico"),
    "installer-shortcut": ("project/birecorder-installer/common.ps1", "birecorder-shell\\app.ico"),
    "web-favicon": ("project/birecorder-ui/index.html", "./brand/favicon.svg"),
    "app-sidebar": ("project/birecorder-ui/src/App.vue", "./assets/brand/app.svg"),
    "about-page": ("project/birecorder-ui/src/pages/AboutPage.vue", "../assets/brand/about-mark.svg"),
}
ref_bad = []
for name, (rel, needle) in references.items():
    if needle not in read(REPO / rel):
        ref_bad.append(name)
add("icon-and-brand-references", not ref_bad, {"missing": ref_bad})

# 4) 活动源码/构建 CSS 不应残留旧蓝色令牌。
old_patterns = [r"#3B7BEF", r"#2F6FE4", r"#528BF5", r"#1A2A44", r"#E8F0FD", r"#57A8FF", r"#2F7DF6", r"#1B4FD6"]
scan_dirs = [
    REPO / "project/birecorder-ui/src",
    REPO / "project/birecorder-ui/public",
    REPO / "project/birecorder-ui/dist-gateway",
    REPO / "project/birecorder-ui/dist",
    REPO / "project/birecorder-shell",
    REPO / "project/birecorder-setup",
    REPO / "project/birecorder-installer",
]
skip_parts = {"bin", "obj", "node_modules", ".staging"}
residual = []
pattern = re.compile("|".join(old_patterns), re.I)
for base in scan_dirs:
    if not base.exists():
        continue
    for path in base.rglob("*"):
        if not path.is_file() or any(part in skip_parts for part in path.parts):
            continue
        if path.suffix.lower() not in {".css", ".vue", ".ts", ".js", ".mjs", ".html", ".json", ".cs", ".csproj", ".ps1", ".svg"}:
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue
        match = pattern.search(text)
        if match:
            residual.append({"file": str(path.relative_to(REPO)).replace("\\", "/"), "match": match.group(0)})
add("no-old-blue-token-residue", not residual, {"matches": residual[:30], "count": len(residual)})

# 5) 构建/自测/PE/UI 证据。
shell_selftest = read_json(VERIFY / "shell-selftest.json")
passed = sum(1 for c in shell_selftest.get("checks", []) if c.get("Status") == "PASS")
add("shell-selftest", shell_selftest.get("status") == "PASS" and passed == 35,
    {"status": shell_selftest.get("status"), "passed": passed, "total": len(shell_selftest.get("checks", []))})

pe = read_json(VERIFY / "pe-icon-verify.json")
pe_ok = all(x["pinkOrRosePct"] >= 95 and x["oldBluePixels"] == 0 for x in pe["icons"])
add("pe-icon-extraction", pe_ok, pe["icons"])

ui_dom = read_json(VERIFY / "ui-dom-report.json")
about_logo = ui_dom.get("aboutDark", {}).get("logo", {})
ui_ok = about_logo.get("complete") and about_logo.get("natural") == [1024, 1024]
add("about-page-render", ui_ok, about_logo)

for log_name in ["build-ui.log", "build-ui-gateway.log", "build-shell.log", "build-setup.log"]:
    log = (VERIFY / "logs" / log_name).read_text(encoding="utf-8", errors="ignore")
    ok = ("0 个错误" in log or "built in" in log) and "ERROR" not in log.upper().split("VITE")[0]
    add(f"build-log-{log_name}", ok, {"bytes": len(log)})

# 6) 备份与回滚材料。
backup_hash_file = REPO / "design/brand-logo/backup-pre-03a/hashes-before.json"
backup_hashes = read_json(backup_hash_file)
add("backup-hashes", len(backup_hashes) >= 40, {"files": len(backup_hashes), "path": "design/brand-logo/backup-pre-03a"})

report["summary"] = {
    "total": len(report["checks"]),
    "passed": sum(1 for c in report["checks"] if c["status"] == "PASS"),
    "failed": len(report["errors"]),
}
(VERIFY / "integration-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(report["summary"], ensure_ascii=False))
if report["errors"]:
    print(json.dumps(report["errors"], ensure_ascii=False, indent=2))
    raise SystemExit(1)
