# Klync Windows 第二阶段交接

**当前双平台工作树** 见[共享代码与更新通道](desktop-shared.md)。继续开发时以当次交接的分支与提交为准，先执行 `git status -sb` 和 `git rev-parse HEAD`，保留已有改动。阅读[架构与 v1 备份格式](windows-port.md)后，用同一份代码构建 Windows 并验证原生交互。

历史基线为 Mac v1.3.2（构建 9），原 `feature/windows-desktop` 分支第二阶段从 `8e77037` 开始。2026-12-22 在交接提交 `5e35178` 后，`3c87426` 同步了 Mac 截至 `1bcfc16` 的行情复制和分组滚动。下列资料中的旧分支和提交号用于追溯原测试结果。新分支已包含两端后续变更，请重新验证共享代码和平台差异。

| 接手材料 | 用途 |
| --- | --- |
| [迁移对照表](windows-parity.md) | 50 项功能及核查入口，43 项在 Mac 上覆盖核心或页面行为，7 项以原生交互为主 |
| [自动化结果、修复及风险](windows-validation.md) | 测试范围、故障注入、双向互通和未验证边界 |
| [Windows 11 验收单](windows-acceptance.md) | 可直接使用的 PowerShell、隔离启动、样本、预期和记录方式 |

## 接手顺序

1. 使用独立 Windows 测试账户和新建的 `--test-profile`。核对标题栏「测试」及应用数据目录。切勿直接双击 `Klync.exe`，无参数会选择日常工作区。没有合适的环境时，先记录依赖，继续其他独立项。
2. 在准备好的开发环境运行 `scripts/check-windows.py --no-restore`。优先核对 x64 原生备份管道和实际 WPF 文件、密码与确认窗口。用 `tests/backup-v1/export-samples.py --windows` 新建 5 份合成样本，或直接使用交付目录的「验收样本」。
3. 在两种范围分别验证 Mac → Windows → Mac、Windows → Mac → Windows。测试取消、错误密码、篡改、导入前加密自动备份和撤销。未完成恢复时保留整个测试现场。不要删除 `.restore-pending` 或手工清空数据库日志。
4. 完成看盘、模拟交易、投研、策略、总览、日历、托盘及提醒的真机检查，重点记录缩放、输入法、睡眠和进程退出。真实联网推送、模型调用和交易不属于测试步骤。
5. 对可复现错误先加测试再修复，按功能模块做本地提交。记录失败原因、环境和复测结果。不要把交叉编译成功或 Chromium 页面通过标成 WPF 或 WebView2 真机通过。

## 在当前 Mac 开发机复现

在仓库根目录运行。相邻的 `../windows-dev/env.sh` 是本次 Mac 工作区已有的隔离开发环境，未纳入版本库，也不供 Windows 使用。该机已有 .NET SDK 10.0.405、Node 22.23.5、jsdom 30.0.1、Python 3.9.6、Xcode 命令行工具、已还原依赖和原版 Mac 的 Git 对象 `44f07caf45d10ee9dd1841bcee5603bbbcf738c0`。缺少原版对象时不能将原版互导记作通过。

```bash
git status -sb
git log -3 --oneline
(
  set -eu
  source ../windows-dev/env.sh
  unset KLYNC_WINDOWS_ROOT
  export HOME="$WINDEV/home"
  bash scripts/check-desktop.sh --no-restore
)
```

在上述子 shell 里替换最后一条命令即可单独复测。

- `bash scripts/check-windows.sh --no-restore` 构建 x64 开发程序并在隔离目录运行 Windows 核心、共享页面、后台和样本测试。
- `bash scripts/check-review.sh` 运行 Mac 既有回归与开发构建。完整命令还会执行 `tests/backup-v1/check-mac.py` 的两种模式和 `tests/backup-v1/check-baseline.py`，请保留前面两个构建的开发产物。
- 给 Windows 检查附加 `--browser`，使用单独临时资料目录的本机 Chromium。Mac 默认路径为 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`，可通过 `KLYNC_TEST_BROWSER` 指定已有浏览器。可先执行 `export KLYNC_TEST_SHOTS="$(mktemp -d)"` 保存截图。该测试用受控传输替代 WebView2，使用本地资源、模拟行情和测试对话框。
- `--live` 仅用于额外核对两路公开只读行情。外网不可用时保留失败记录，继续离线检查。

## 约束

保留本地存储、仅模拟交易、Mac 视觉及原有功能。不得读取日常配置、导入私人备份、拷贝真实密钥、接入真实推送或加载模型。今后如需本地模型联调，遵循用户约定，仅由 oMLX 按需管理。未经另行授权，不合并 main、不推送、不修改正式版本和许可证、不安装程序、不制作安装包、不发布。
