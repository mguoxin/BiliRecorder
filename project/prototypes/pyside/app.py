"""阶段 1 方案 C：PySide6 + 官方 CLI 空房间最小原型。

仅用于生命周期/API 可行性验证，不是正式 UI 或录制核心。
所有运行产物均位于本目录；不访问真实房间、账号或 Cookie。
"""
from __future__ import annotations

import argparse
import ctypes
import json
import os
import platform
import signal
import socket
import subprocess
import sys
import threading
import time
import traceback
import urllib.error
import urllib.request
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from PySide6.QtCore import QObject, QTimer, Qt, Signal
from PySide6.QtGui import QAction, QColor, QFont, QIcon, QPainter, QPixmap
from PySide6.QtWidgets import (
    QApplication,
    QFrame,
    QHBoxLayout,
    QLabel,
    QMainWindow,
    QPlainTextEdit,
    QPushButton,
    QSystemTrayIcon,
    QVBoxLayout,
    QWidget,
    QMenu,
)

HERE = Path(__file__).resolve().parent
BILIRECORDER_ROOT = HERE.parents[2]
DEFAULT_CLI = (
    BILIRECORDER_ROOT
    / "project/BililiveRecorder/BililiveRecorder.Cli/bin/Debug/net8.0/BililiveRecorder.Cli.dll"
)
DEFAULT_DOTNET = BILIRECORDER_ROOT / "experiments/tools/dotnet/dotnet.exe"
DEFAULT_LOG_DIR = BILIRECORDER_ROOT / "research/stage-1/logs"
PYSIDE6_PACKAGE_DIR = Path(sys.modules["PySide6"].__file__).resolve().parent


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def directory_size(path: Path) -> dict[str, Any]:
    """只读统计 PySide6 包目录；不跟随目录联接。"""
    files = 0
    total = 0
    errors: list[str] = []
    for root, dirs, names in os.walk(path, followlinks=False):
        for name in names:
            item = Path(root) / name
            try:
                if item.is_file() and not item.is_symlink():
                    files += 1
                    total += item.stat().st_size
            except OSError as exc:
                errors.append(f"{item}: {exc}")
    return {
        "path": str(path),
        "files": files,
        "bytes": total,
        "mib": round(total / 1024 / 1024, 2),
        "method": "os.walk followlinks=False; regular non-symlink files; st_size",
        "errors": errors,
    }


def free_local_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def process_memory(pid: int | None) -> dict[str, Any]:
    """使用 Windows API 读取工作集和私有提交，无需第三方依赖。"""
    if not pid:
        return {"pid": None}
    result: dict[str, Any] = {"pid": pid}
    if platform.system() != "Windows":
        return result
    try:
        class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
            _fields_ = [
                ("cb", ctypes.c_ulong),
                ("PageFaultCount", ctypes.c_ulong),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        psapi = ctypes.WinDLL("psapi", use_last_error=True)
        kernel32.OpenProcess.argtypes = [ctypes.c_ulong, ctypes.c_int, ctypes.c_ulong]
        kernel32.OpenProcess.restype = ctypes.c_void_p
        kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
        psapi.GetProcessMemoryInfo.argtypes = [
            ctypes.c_void_p,
            ctypes.POINTER(PROCESS_MEMORY_COUNTERS),
            ctypes.c_ulong,
        ]
        # PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ
        handle = kernel32.OpenProcess(0x1000 | 0x0010, False, pid)
        if not handle:
            result["error"] = f"OpenProcess failed: {ctypes.get_last_error()}"
            return result
        try:
            counters = PROCESS_MEMORY_COUNTERS()
            counters.cb = ctypes.sizeof(counters)
            if not psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
                result["error"] = f"GetProcessMemoryInfo failed: {ctypes.get_last_error()}"
                return result
            result.update(
                working_set_bytes=int(counters.WorkingSetSize),
                working_set_mib=round(counters.WorkingSetSize / 1024 / 1024, 2),
                private_bytes=int(counters.PagefileUsage),
                private_mib=round(counters.PagefileUsage / 1024 / 1024, 2),
            )
        finally:
            kernel32.CloseHandle(handle)
    except Exception as exc:  # 指标失败不得掩盖生命周期结果
        result["error"] = f"{type(exc).__name__}: {exc}"
    return result


class ApiError(RuntimeError):
    pass


class LocalApiClient:
    """仅访问显式配置的 loopback 地址，并禁用系统代理。"""

    def __init__(self, base_url: str, timeout: float = 1.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def request(self, path: str, method: str = "GET") -> Any:
        request = urllib.request.Request(
            f"{self.base_url}{path}", method=method, data=b"" if method == "POST" else None
        )
        request.add_header("Accept", "application/json")
        try:
            with self.opener.open(request, timeout=self.timeout) as response:
                body = response.read()
                return json.loads(body.decode("utf-8")) if body else None
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")[:500]
            raise ApiError(f"{method} {path}: HTTP {exc.code}: {detail}") from exc
        except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
            raise ApiError(f"{method} {path}: {exc}") from exc

    def version(self) -> dict[str, Any]:
        value = self.request("/api/version")
        if not isinstance(value, dict):
            raise ApiError("/api/version 未返回 JSON 对象")
        return value

    def rooms(self) -> list[dict[str, Any]]:
        value = self.request("/api/room")
        if not isinstance(value, list):
            raise ApiError("/api/room 未返回 JSON 数组")
        return value

    def command(self, action: str, room_id: int) -> dict[str, Any]:
        if action not in {"start", "stop", "split"}:
            raise ValueError(action)
        value = self.request(f"/api/room/{room_id}/{action}", method="POST")
        if not isinstance(value, dict):
            raise ApiError(f"/api/room/{room_id}/{action} 未返回 JSON 对象")
        return value


class CliService(QObject):
    log_line = Signal(str)

    def __init__(self, cli_path: Path, dotnet_path: Path, work_dir: Path) -> None:
        super().__init__()
        self.cli_path = cli_path
        self.dotnet_path = dotnet_path
        self.work_dir = work_dir
        self.process: subprocess.Popen[str] | None = None
        self.port: int | None = None
        self.started_monotonic: float | None = None
        self.ready_seconds: float | None = None
        self.shutdown_method: str | None = None
        self.shutdown_seconds: float | None = None
        self._history: deque[str] = deque(maxlen=300)
        self._reader: threading.Thread | None = None

    @property
    def api(self) -> LocalApiClient | None:
        if self.port is None:
            return None
        return LocalApiClient(f"http://127.0.0.1:{self.port}")

    def start(self) -> None:
        if self.process and self.process.poll() is None:
            self.emit_log("CLI 已在运行，忽略重复启动")
            return
        if not self.cli_path.is_file():
            raise FileNotFoundError(self.cli_path)
        if not self.dotnet_path.is_file():
            raise FileNotFoundError(self.dotnet_path)
        self.work_dir.mkdir(parents=True, exist_ok=True)
        run_log_dir = self.work_dir / "cli-logs"
        run_log_dir.mkdir(parents=True, exist_ok=True)
        self.port = free_local_port()
        env = os.environ.copy()
        env["BILILIVERECORDER_LOG_FILE_PATH"] = str(run_log_dir / "bilirec.txt")
        args = [
            str(self.dotnet_path),
            str(self.cli_path),
            "portable",
            str(self.work_dir / "recordings"),
            "--http-bind",
            f"http://127.0.0.1:{self.port}",
            "--danmaku",
            "None",
            "--enable-file-browser",
            "false",
        ]
        flags = subprocess.CREATE_NEW_PROCESS_GROUP if platform.system() == "Windows" else 0
        self.emit_log(f"启动 CLI：{' '.join(args)}")
        self.process = subprocess.Popen(
            args,
            cwd=str(self.cli_path.parent),
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            creationflags=flags,
        )
        self.started_monotonic = time.monotonic()
        self.ready_seconds = None
        self.shutdown_method = None
        self.shutdown_seconds = None
        self._reader = threading.Thread(target=self._read_stdout, name="cli-stdout", daemon=True)
        self._reader.start()

    def _read_stdout(self) -> None:
        process = self.process
        if process is None or process.stdout is None:
            return
        for line in process.stdout:
            self.emit_log(f"[CLI {process.pid}] {line.rstrip()}")

    def emit_log(self, message: str) -> None:
        self._history.append(message)
        self.log_line.emit(message)
        print(message, flush=True)

    @property
    def pid(self) -> int | None:
        return self.process.pid if self.process else None

    def alive(self) -> bool:
        return bool(self.process and self.process.poll() is None)

    def wait_ready(self, timeout: float = 20.0, process_events: Callable[[], None] | None = None) -> None:
        client = self.api
        if client is None or self.started_monotonic is None:
            raise RuntimeError("CLI 尚未启动")
        deadline = time.monotonic() + timeout
        last_error: Exception | None = None
        while time.monotonic() < deadline:
            if process_events:
                process_events()
            if not self.alive():
                raise RuntimeError(f"CLI 提前退出，返回码 {self.process.poll() if self.process else 'unknown'}")
            try:
                version = client.version()
                rooms = client.rooms()
                self.ready_seconds = round(time.monotonic() - self.started_monotonic, 3)
                self.emit_log(
                    f"API 就绪：版本 {version.get('semVer') or version.get('majorMinorPatch') or 'unknown'}，"
                    f"房间数 {len(rooms)}，耗时 {self.ready_seconds:.3f}s"
                )
                return
            except ApiError as exc:
                last_error = exc
                if process_events:
                    process_events()
                time.sleep(0.1)
        raise TimeoutError(f"等待本地 API 超时；最后错误：{last_error}")

    def stop(self, timeout: float = 12.0) -> bool:
        process = self.process
        if process is None:
            self.shutdown_method = "not_started"
            return True
        if process.poll() is not None:
            self.shutdown_method = f"already_exited_{process.returncode}"
            self.shutdown_seconds = 0.0
            return True
        started = time.monotonic()
        method = "terminate"
        try:
            if platform.system() == "Windows":
                try:
                    process.send_signal(signal.CTRL_BREAK_EVENT)
                    method = "ctrl_break"
                    process.wait(timeout=timeout)
                except (OSError, subprocess.TimeoutExpired):
                    process.terminate()
                    method = "ctrl_break_timeout_terminate"
                    process.wait(timeout=5)
            else:
                process.terminate()
                process.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            method += "_kill"
            process.kill()
            process.wait(timeout=5)
        finally:
            self.shutdown_method = method
            self.shutdown_seconds = round(time.monotonic() - started, 3)
            if self._reader:
                self._reader.join(timeout=1)
        return process.poll() is not None


def make_icon() -> QIcon:
    pixmap = QPixmap(64, 64)
    pixmap.fill(QColor(0, 0, 0, 0))
    painter = QPainter(pixmap)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    painter.setPen(Qt.PenStyle.NoPen)
    painter.setBrush(QColor("#E11D48"))
    painter.drawRoundedRect(6, 6, 52, 52, 15, 15)
    painter.setBrush(QColor("#FFFFFF"))
    painter.drawRoundedRect(27, 17, 10, 22, 5, 5)
    painter.drawEllipse(22, 39, 20, 12)
    painter.end()
    return QIcon(pixmap)


STYLE = """
QWidget { color: #1B1F24; font-family: "Microsoft YaHei UI"; font-size: 10pt; }
QMainWindow { background: #F5F6F8; }
QWidget#Sidebar { background: #FFFFFF; border-right: 1px solid #E3E6EA; }
QWidget#Content { background: #F5F6F8; }
QLabel#Brand { font-size: 15pt; font-weight: 600; }
QLabel#Muted { color: #8A94A3; }
QLabel#Title { font-size: 20pt; font-weight: 600; }
QLabel#Subtitle { color: #5B6573; }
QFrame#Card { background: #FFFFFF; border: 1px solid #E3E6EA; border-radius: 10px; }
QLabel#Status[connected="true"] { color: #17803D; background: #E4F5EA; border: 1px solid #B7E1C4; border-radius: 10px; padding: 4px 10px; font-weight: 600; }
QLabel#Status[connected="false"] { color: #B45309; background: #FDF1DF; border: 1px solid #F2D19C; border-radius: 10px; padding: 4px 10px; font-weight: 600; }
QPushButton { background: #FFFFFF; border: 1px solid #D3D8DE; border-radius: 6px; padding: 7px 15px; min-height: 20px; }
QPushButton:hover { background: #F0F2F5; }
QPushButton:disabled { color: #8A94A3; background: #FAFBFC; border-color: #E3E6EA; }
QPushButton[variant="primary"] { background: #E11D48; border-color: #E11D48; color: white; font-weight: 600; }
QPushButton[variant="primary"]:hover { background: #C9183E; }
QPushButton[nav="true"] { text-align: left; background: transparent; border: none; border-radius: 8px; padding: 9px 12px; color: #5B6573; }
QPushButton[nav="true"]:checked { background: #FCE7EC; color: #C9183E; font-weight: 600; }
QPlainTextEdit { background: #1E2126; color: #D7DCE2; border: none; border-radius: 6px; font-family: "Cascadia Mono"; font-size: 9pt; }
"""


class MainWindow(QMainWindow):
    def __init__(self, service: CliService) -> None:
        super().__init__()
        self.service = service
        self.rooms: list[dict[str, Any]] = []
        self._force_exit = False
        self._refreshing = False
        self._close_count = 0
        self._reopen_count = 0
        self.exit_reason: str | None = None
        self.setWindowTitle("BiliRecorder · PySide6 方案 C 最小原型")
        self.setWindowIcon(make_icon())
        self.resize(1080, 700)
        self.setMinimumSize(860, 560)

        root = QWidget()
        self.setCentralWidget(root)
        layout = QHBoxLayout(root)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)

        sidebar = QWidget()
        sidebar.setObjectName("Sidebar")
        sidebar.setFixedWidth(190)
        side = QVBoxLayout(sidebar)
        side.setContentsMargins(16, 22, 16, 16)
        brand = QLabel("BiliRecorder")
        brand.setObjectName("Brand")
        side.addWidget(brand)
        side.addWidget(QLabel("阶段 1 · 方案 C 原型"))
        side.addSpacing(28)
        self.rooms_nav = QPushButton("房间")
        self.rooms_nav.setProperty("nav", True)
        self.rooms_nav.setCheckable(True)
        self.rooms_nav.setChecked(True)
        side.addWidget(self.rooms_nav)
        side.addStretch(1)
        prototype_label = QLabel("仅空房间验证\n不连接真实直播服务")
        prototype_label.setObjectName("Muted")
        side.addWidget(prototype_label)
        layout.addWidget(sidebar)

        content = QWidget()
        content.setObjectName("Content")
        page = QVBoxLayout(content)
        page.setContentsMargins(28, 24, 28, 20)
        page.setSpacing(14)
        header = QHBoxLayout()
        titles = QVBoxLayout()
        title = QLabel("房间")
        title.setObjectName("Title")
        titles.addWidget(title)
        subtitle = QLabel("官方 CLI 独立进程 · 本地 REST API · GUI 可隐藏")
        subtitle.setObjectName("Subtitle")
        titles.addWidget(subtitle)
        header.addLayout(titles)
        header.addStretch(1)
        self.connection_label = QLabel("连接中")
        self.connection_label.setObjectName("Status")
        self.connection_label.setProperty("connected", False)
        header.addWidget(self.connection_label)
        page.addLayout(header)

        card = QFrame()
        card.setObjectName("Card")
        card_layout = QVBoxLayout(card)
        card_layout.setContentsMargins(20, 18, 20, 18)
        card_layout.setSpacing(12)
        row = QHBoxLayout()
        row.addWidget(QLabel("当前服务"))
        self.state_label = QLabel("正在启动 CLI…")
        self.state_label.setStyleSheet("font-weight: 600;")
        row.addWidget(self.state_label)
        row.addStretch(1)
        row.addWidget(QLabel("API"))
        self.api_label = QLabel("—")
        row.addWidget(self.api_label)
        card_layout.addLayout(row)
        self.version_label = QLabel("版本：—")
        self.version_label.setObjectName("Muted")
        card_layout.addWidget(self.version_label)
        buttons = QHBoxLayout()
        self.start_button = QPushButton("开始录制")
        self.start_button.setProperty("variant", "primary")
        self.stop_button = QPushButton("停止录制")
        self.split_button = QPushButton("分段")
        self.refresh_button = QPushButton("刷新状态")
        buttons.addWidget(self.start_button)
        buttons.addWidget(self.stop_button)
        buttons.addWidget(self.split_button)
        buttons.addStretch(1)
        buttons.addWidget(self.refresh_button)
        card_layout.addLayout(buttons)
        self.room_label = QLabel("无房间：开始/停止/分段按钮已禁用")
        self.room_label.setObjectName("Muted")
        card_layout.addWidget(self.room_label)
        page.addWidget(card)

        log_header = QHBoxLayout()
        log_header.addWidget(QLabel("运行日志"))
        log_header.addStretch(1)
        clear_button = QPushButton("清空显示")
        clear_button.clicked.connect(lambda: self.log_box.clear())
        log_header.addWidget(clear_button)
        page.addLayout(log_header)
        self.log_box = QPlainTextEdit()
        self.log_box.setReadOnly(True)
        self.log_box.setMaximumBlockCount(1000)
        page.addWidget(self.log_box, 1)
        layout.addWidget(content, 1)

        self.tray = QSystemTrayIcon(make_icon(), self)
        self.tray.setToolTip("BiliRecorder 方案 C 原型")
        menu = QMenu()
        show_action = QAction("打开主窗口", menu)
        show_action.triggered.connect(self.reopen_window)
        quit_action = QAction("退出并停止 CLI", menu)
        quit_action.triggered.connect(self.request_exit)
        menu.addAction(show_action)
        menu.addSeparator()
        menu.addAction(quit_action)
        self.tray.setContextMenu(menu)
        self.tray.activated.connect(self._tray_activated)
        self.tray.show()

        self.start_button.clicked.connect(lambda: self.send_room_command("start"))
        self.stop_button.clicked.connect(lambda: self.send_room_command("stop"))
        self.split_button.clicked.connect(lambda: self.send_room_command("split"))
        self.refresh_button.clicked.connect(self.refresh_api)
        self.service.log_line.connect(self.append_log)
        for line in list(self.service._history):
            self.append_log(line)
        self.refresh_timer = QTimer(self)
        self.refresh_timer.setInterval(2000)
        self.refresh_timer.timeout.connect(self.refresh_api)
        self.refresh_timer.start()

    def _tray_activated(self, reason: QSystemTrayIcon.ActivationReason) -> None:
        if reason == QSystemTrayIcon.ActivationReason.Trigger:
            self.reopen_window()

    def append_log(self, message: str) -> None:
        self.log_box.appendPlainText(f"{datetime.now().strftime('%H:%M:%S')}  {message}")

    def set_connected(self, connected: bool) -> None:
        self.connection_label.setProperty("connected", connected)
        self.connection_label.style().unpolish(self.connection_label)
        self.connection_label.style().polish(self.connection_label)
        self.connection_label.setText("已连接" if connected else "未连接")

    def refresh_api(self) -> None:
        if self._refreshing or not self.service.alive():
            if not self.service.alive():
                self.set_connected(False)
                self.state_label.setText("CLI 未运行")
            return
        self._refreshing = True
        try:
            client = self.service.api
            if client is None:
                return
            version = client.version()
            self.rooms = client.rooms()
            self.set_connected(True)
            self.state_label.setText(f"CLI 运行中 · PID {self.service.pid}")
            self.api_label.setText(f"127.0.0.1:{self.service.port}")
            self.version_label.setText(
                f"版本：{version.get('semVer') or version.get('majorMinorPatch') or 'unknown'}"
                f" · 仓库 {version.get('sha') or version.get('shortSha') or 'unknown'}"
            )
            if self.rooms:
                descriptions = [
                    f"{room.get('name') or room.get('title') or room.get('roomId')} "
                    f"({'录制中' if room.get('recording') else '未录制'})"
                    for room in self.rooms
                ]
                self.room_label.setText("房间：" + "；".join(descriptions))
            else:
                self.room_label.setText("无房间：开始/停止/分段按钮已禁用")
            enabled = bool(self.rooms)
            self.start_button.setEnabled(enabled)
            self.stop_button.setEnabled(enabled)
            self.split_button.setEnabled(enabled)
        except ApiError as exc:
            self.set_connected(False)
            self.state_label.setText("API 连接失败")
            self.append_log(str(exc))
            self.start_button.setEnabled(False)
            self.stop_button.setEnabled(False)
            self.split_button.setEnabled(False)
        finally:
            self._refreshing = False

    def send_room_command(self, action: str) -> None:
        if not self.rooms:
            self.append_log(f"忽略 {action}：当前无房间")
            return
        client = self.service.api
        if client is None:
            return
        try:
            room = client.command(action, int(self.rooms[0]["roomId"]))
            self.append_log(f"API 命令 {action} 成功：roomId={room.get('roomId')}")
            self.refresh_api()
        except (ApiError, KeyError, TypeError, ValueError) as exc:
            self.append_log(f"API 命令 {action} 失败：{exc}")

    def closeEvent(self, event) -> None:
        if self._force_exit:
            super().closeEvent(event)
            return
        event.ignore()
        self._close_count += 1
        self.hide()
        self.append_log(f"窗口关闭 #{self._close_count}：已隐藏，CLI 保持运行 PID={self.service.pid}")

    def reopen_window(self) -> None:
        self.showNormal()
        self.raise_()
        self.activateWindow()
        self._reopen_count += 1
        self.append_log(f"窗口重开 #{self._reopen_count}：恢复 API 状态")
        self.refresh_api()

    def showEvent(self, event) -> None:
        super().showEvent(event)
        QTimer.singleShot(0, self.refresh_api)

    def request_exit(self, reason: str = "tray_quit") -> None:
        if self._force_exit:
            return
        self.exit_reason = reason
        self.append_log(f"请求退出：{reason}")
        self._force_exit = True
        QApplication.instance().quit()


def wait_until(predicate: Callable[[], bool], timeout: float, description: str) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        QApplication.processEvents()
        if predicate():
            return True
        QApplication.processEvents()
        time.sleep(0.05)
    raise TimeoutError(description)


def add_check(metrics: dict[str, Any], name: str, passed: bool, detail: Any) -> None:
    metrics["checks"].append({"name": name, "status": "PASS" if passed else "FAIL", "detail": detail})
    print(f"[{'PASS' if passed else 'FAIL'}] {name}: {detail}", flush=True)


def run_self_test(app: QApplication, window: MainWindow, json_path: Path) -> int:
    service = window.service
    metrics: dict[str, Any] = {
        "schema": "bilirecorder-pyside6-prototype-v1",
        "started_at_utc": utc_now(),
        "environment": {
            "python": sys.version,
            "python_version": platform.python_version(),
            "pyside6_version": __import__("PySide6").__version__,
            "qt_version": __import__("PySide6.QtCore", fromlist=["qVersion"]).qVersion(),
            "platform": platform.platform(),
            "cli_path": str(service.cli_path),
            "dotnet_path": str(service.dotnet_path),
            "work_dir": str(service.work_dir),
            "cli_log_path_env": str(service.work_dir / "cli-logs/bilirec.txt"),
        },
        "pyside6_installation": directory_size(PYSIDE6_PACKAGE_DIR),
        "pid": service.pid,
        "gui_pid": os.getpid(),
        "port": service.port,
        "checks": [],
        "exit": {},
    }
    exit_code = 1
    started = time.monotonic()
    print("=== BiliRecorder PySide6 方案 C self-test ===", flush=True)
    print(json.dumps({"python": metrics["environment"]["python_version"], "pyside6": metrics["environment"]["pyside6_version"], "qt": metrics["environment"]["qt_version"], "pyside6_installation": metrics["pyside6_installation"]}, ensure_ascii=False), flush=True)

    def check(name: str, predicate: Callable[[], bool], detail: Callable[[], Any] | Any, timeout: float = 5.0) -> None:
        try:
            ok = wait_until(predicate, timeout, name)
        except Exception as exc:
            print(f"[FAIL] {name}: {type(exc).__name__}: {exc}", flush=True)
            ok = False
        add_check(metrics, name, ok, detail() if callable(detail) else detail)

    try:
        window.showNormal()
        QApplication.processEvents()
        service.wait_ready(timeout=20, process_events=QApplication.processEvents)
        metrics["startup_seconds"] = service.ready_seconds
        metrics["process_memory_after_ready"] = {
            "cli": process_memory(service.pid),
            "gui": process_memory(os.getpid()),
        }
        client = service.api
        assert client is not None
        version = client.version()
        rooms = client.rooms()
        add_check(metrics, "cli_process_started", service.alive(), {"pid": service.pid, "port": service.port})
        add_check(metrics, "api_version", bool(version), {"semVer": version.get("semVer"), "majorMinorPatch": version.get("majorMinorPatch"), "sha": version.get("sha")})
        add_check(metrics, "api_room_empty_list", rooms == [], {"room_count": len(rooms)})
        add_check(metrics, "buttons_disabled_without_room", not window.start_button.isEnabled() and not window.stop_button.isEnabled() and not window.split_button.isEnabled(), {"start": window.start_button.isEnabled(), "stop": window.stop_button.isEnabled(), "split": window.split_button.isEnabled()})
        add_check(metrics, "window_visible", window.isVisible(), {"visible": window.isVisible()})

        window.close()
        QApplication.processEvents()
        close_hid_window = not window.isVisible()
        check("window_close_hides", lambda: not window.isVisible(), lambda: {"visible": window.isVisible(), "close_count": window._close_count})
        check("close_keeps_cli_alive", service.alive, lambda: {"pid": service.pid, "alive": service.alive()})
        check("api_alive_after_close", lambda: bool(client.version() and client.rooms() == []), {"port": service.port, "rooms_after_close": client.rooms()})

        window.reopen_window()
        QApplication.processEvents()
        check("window_reopen_restores_api", lambda: window.isVisible() and window.connection_label.property("connected") and window.connection_label.text() == "已连接", lambda: {"visible": window.isVisible(), "connection": window.connection_label.text(), "reopen_count": window._reopen_count})
        metrics["close_reopen"] = {
            "close_hid_window": close_hid_window,
            "close_count": window._close_count,
            "reopen_count": window._reopen_count,
            "cli_pid_unchanged": service.pid,
            "api_restored": window.connection_label.property("connected"),
        }
        metrics["process_memory_after_reopen"] = {
            "cli": process_memory(service.pid),
            "gui": process_memory(os.getpid()),
        }

        port = service.port
        window.request_exit("self_test_exit")
        add_check(metrics, "exit_reason_recorded", window.exit_reason == "self_test_exit", {"reason": window.exit_reason})
    except Exception as exc:
        metrics["fatal_error"] = f"{type(exc).__name__}: {exc}"
        metrics["traceback"] = traceback.format_exc()
        print(metrics["traceback"], flush=True)
    finally:
        if service.alive():
            service.stop()
        if service.process is not None:
            service.process.wait(timeout=5)
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
                sock.settimeout(0.5)
                port_closed = sock.connect_ex(("127.0.0.1", int(service.port))) != 0 if service.port else True
        except OSError:
            port_closed = True
        metrics["exit"] = {
            "reason": window.exit_reason or "self_test_error",
            "cli_stopped": not service.alive() and service.process is not None and service.process.poll() is not None,
            "cli_return_code": service.process.poll() if service.process else None,
            "shutdown_method": service.shutdown_method,
            "shutdown_seconds": service.shutdown_seconds,
            "port_closed_after_exit": port_closed,
            "port": service.port,
        }
        add_check(metrics, "exit_stops_cli", metrics["exit"]["cli_stopped"], metrics["exit"])
        add_check(metrics, "exit_port_closed", port_closed, {"port": service.port, "closed": port_closed})
        metrics["duration_seconds"] = round(time.monotonic() - started, 3)
        metrics["finished_at_utc"] = utc_now()
        metrics["overall"] = "PASS" if all(item["status"] == "PASS" for item in metrics["checks"]) else "FAIL"
        json_path.parent.mkdir(parents=True, exist_ok=True)
        json_path.write_text(json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"JSON_METRICS={json_path}", flush=True)
        print(f"OVERALL={metrics['overall']}", flush=True)
        exit_code = 0 if metrics["overall"] == "PASS" else 1
        QApplication.instance().exit(exit_code)
    return exit_code


def main() -> int:
    parser = argparse.ArgumentParser(description="BiliRecorder PySide6 方案 C 最小原型")
    parser.add_argument("--cli", type=Path, default=DEFAULT_CLI)
    parser.add_argument("--dotnet", type=Path, default=DEFAULT_DOTNET)
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--self-test-json", type=Path)
    args = parser.parse_args()

    if args.self_test:
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        work_dir = HERE / ".runtime" / f"selftest-{stamp}-{os.getpid()}"
        json_path = args.self_test_json or DEFAULT_LOG_DIR / f"pyside6-selftest-{stamp}.json"
    else:
        work_dir = HERE / ".runtime" / "manual"
        json_path = None

    app = QApplication(sys.argv[:1])
    app.setApplicationName("BiliRecorder PySide6 Prototype")
    app.setQuitOnLastWindowClosed(False)
    app.setStyleSheet(STYLE)
    service = CliService(args.cli.resolve(), args.dotnet.resolve(), work_dir.resolve())
    window = MainWindow(service)

    def stop_on_quit() -> None:
        if service.alive():
            service.emit_log("Qt aboutToQuit：停止 CLI")
            service.stop()

    app.aboutToQuit.connect(stop_on_quit)
    if args.self_test:
        try:
            service.start()
            QTimer.singleShot(0, lambda: run_self_test(app, window, json_path))
        except Exception:
            traceback.print_exc()
            service.stop()
            return 1
    else:
        try:
            service.start()
            window.reopen_window()
            QTimer.singleShot(100, lambda: service.wait_ready(process_events=QApplication.processEvents))
        except Exception:
            traceback.print_exc()
            service.stop()
            return 1
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
