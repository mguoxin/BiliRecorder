# `upstream/` 边界

`upstream/` 是公开源码导入后的官方 BililiveRecorder 对应源码边界。当前开发快照中，官方仓库和三个关联工作树仍位于 `project/BililiveRecorder*`；这些目录包含嵌套 Git、子模块和绝对工作树元数据，不能在 soak 运行期间直接移动。

固定基线：

- 标签：`v2.20.0`
- 上游提交：`a27640a33bcc35e09c76111c14e1d3627805e483`
- WebUI 子模块：`08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- test-data 子模块：`28aa6c68ae6abf3242e42db703ef1676ecbb22fd`
- Core 补丁 HEAD：`7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`

公开分发时应使用官方 fork 或干净 subtree 导入精确提交和两个最小补丁，不得把本地工作树、构建产物或 `.git` 元数据直接上传。
