# BiliRecorder 0.8.1 真实录播测试报告（授权边界说明）

- 日期：2026-12-29（UTC+8）
- 状态：**BLOCKED — WAITING_FOR_USER_AUTHORIZATION（真实 B 站录制未执行）**
- 合成/隔离链路：**PASS（限定范围：本地合成 FLV → 文件索引 → 完整性校验 → 手动 remux → 派生工件校验）**
- 自动封装由「真实录制完成」触发的路径：**NOT TESTED（需要真实录制或另行授权的模拟完成接口）**

## 1. 授权边界

- 本次**未使用**用户的 B 站账号、Cookie、SESSDATA、bili_jct 或任何登录凭据；未登录 B 站账号；未启动任何真实直播间录制。
- 真实 B 站测试保持 `WAITING_FOR_USER_AUTHORIZATION`，不阻塞其他研发；不将 Core CLI 启动成功等同于真实录播成功。
- 未修改真实生产版本/用户录制目录；所有测试使用隔离目录 `artifacts/ui-ux-lite-0.8.1/` 下独立 runtime。
- 仅访问公开房间信息/封面头像公开接口（无需登录）：通过安装版 Core API 添加 8 个公开房间（`autoRecord=false`），用于界面与状态检测；安装版 CDP 截图中可见 1 个公开直播间处于 `直播中`，其余显示未开播/占位，未触发录制（`正在录制 0`）。

## 2. 已验证部分（真实公开信息 + 隔离环境）

| 项目 | 方式 | 结果 |
| --- | --- | --- |
| 直播间信息获取 | 安装版 Core CLI `/api/room` POST 8 个公开房间号，读取 name/title/streaming | 已验证（真实公开接口返回；8 个房间成功加入） |
| 直播状态检测 | 安装版 Card 显示 `直播中 1`、监控中 8/8；未开播房间已识别 | 已验证（观察时点；直播状态随主播实际开播变化） |
| 公开封面/头像获取与缓存 | 安装版 WebView2 真实加载公开封面/头像，12 个 img；Gateway ETag/缓存路径由 `real-gateway-ui` 12/12 覆盖 | 已验证（部分公开资源返回占位/错误属公开接口现状） |
| 录制任务创建/实际录制/文件保存/录制结束 | 真实录制需用户授权，未执行 | **BLOCKED / NOT TESTED** |
| 断线恢复（真实流） | 需真实录制流，未执行；Core 监督重启与 Gateway 重启路径已由回归覆盖，不等同真实流断线恢复 | **BLOCKED / NOT TESTED** |
| 自动封装（真实录制完成后自动入队） | 需真实录制历史完成触发 `finalizeSession(status='completed')`；未执行 | **NOT TESTED** |

## 3. 合成直播流/媒体链路隔离验收（PASS，限定范围）

脚本：`artifacts/ui-ux-lite-0.8.1/synthetic-remux-081.mjs`
结果：`artifacts/ui-ux-lite-0.8.1/synthetic-remux-081-result.json`（11/11 PASS）
环境：安装版 0.8.1 发布副本 `install-081-release/.../birecorder-gateway` + 内置 FFmpeg（`libopenh264` 编码）+ 隔离 runtime `synthetic-remux-081-runtime`；未启动真实 B 站录制。

步骤与证据：

1. 用内置 FFmpeg 生成 12 秒 H.264 + AAC FLV（3,163,990 bytes，SHA-256 `efc886ba6a1f8782…`）；先写入 45%（1,423,795 bytes）模拟正在写入，再补齐剩余数据（真实本地合成流，不是 B 站直播流）。
2. 等待 32 秒稳定窗口后调用真实 Gateway 文件索引/快照扫描；文件被登记为 `orphan` 媒体工件（format=flv，size=3,163,990 bytes，artifact `2d760d8dd5774cb670ab88b8`）。
3. 通过产品 API 验证源文件 SHA-256：`integrity.state=verified`，哈希一致。
4. 通过运行中的封装队列提交真实 remux 任务（`type=remux`，容器 mp4）；任务从 Pending → Completed，产出 `545068-synthetic-20261229-020000.remux.mp4`（3,157,907 bytes，SHA-256 `076df161ee1c55fd…`）。
5. 使用内置 FFmpeg 对输出做完整解码探测（`-f null -`，exit 0）：容器 `mov,mp4,m4a,3gp,3g2,mj2`，时长 12.03s，1 路 H.264 640×360 视频 + 1 路 AAC 音频；证明不是改扩展名。
6. 源 FLV SHA-256 未变化、字节数仍 3,163,990，原件保留；输出登记为 `remux_output` 派生工件（artifact `a6332255-759a-4bc1-83bb-1cc566a3d1ed`）并通过 SHA-256 `verified` 校验；任务日志可读（398 字符）。
7. 任务完成后未删除合成隔离文件，保留在 `synthetic-remux-081-runtime` 作为证据；未触碰任何真实录制文件。

## 4. 尚未验证的真实链路（禁止标记 PASS）

以下项目必须在获得用户明确授权后执行：

- 使用用户授权测试账号或明确授权的公开测试环境完成：录制任务创建、实际视频流录制、文件落盘、正常停止、文件完整性检查；
- 真实断流/断网恢复；
- 真实录制完成后自动封装入队及产物校验（`enqueueForHistory` 自动触发）；
- 活跃录制期间 CPU/内存指标（分进程树与磁盘写入吞吐）。

建议授权方式：由负责人指定一个可公开测试的直播间或提供独立的临时测试 Cookie（不写入日志/仓库，仅注入隔离 runtime 内存/配置）；验收完成后立即清理临时凭据。在授权前，本报告所有真实录播项均保持 NOT TESTED/BLOCKED。