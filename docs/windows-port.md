# Klync Windows 开发与备份格式

以 [macOS v1.3.2](https://github.com/Kimura-X/Klync/releases/tag/v1.3.2)（构建 9）为基线，目标为 Windows 11 x64。第二阶段从 `feature/windows-desktop` 的 `8e77037` 继续。Mac 上已完成交叉构建、共享代码回归、隔离界面检查和备份双向互通。Windows 原生桌面尚未验收。

[开发交接](windows-handoff.md) · [功能迁移对照](windows-parity.md) · [测试、修复与风险](windows-validation.md) · [Windows 真机验收](windows-acceptance.md)

## 开发构建

保留 Mac 的 `work/client/Main.m`、`BackupFlow.m` 和 AppKit 入口。Windows 复用 `work/client/ui`、共享 Python 后台和 `work/market/feeds.py`。修改源文件，构建时 `work/windows/prepare.py` 会重新生成 `Resources`。禁止手工把测试配置、用户文件或本地插件覆盖目录放进资源树。

| 位置 | 职责 |
| --- | --- |
| `work/windows/Host` | WPF 窗口、WebView2、文件及密码对话框、剪贴板、托盘、系统通知、单实例和退出 |
| `work/windows/Core` | 消息校验与请求关联、分段存储、备份协议、PNG 校验、托盘消息、进程回收。可在 Mac 上用 .NET 直接运行 |
| `Host/bridge.js`、`Host/tray.js`、`Host/windows.css` | 衔接共享工作台、独立托盘页面与 Windows 快捷键、字体和窄屏样式 |
| `work/client/local_paths.py`、`local_backup.py` | 数据目录、可移植文件名、工作区校验、账本逻辑快照、导入与中断回滚 |
| `work/windows/windows_tool.py` | 在已核验的插件副本里适配依赖 `/usr/bin/curl` 的查询工具，保留原插件文件 |
| `scripts/check-windows.py`、`scripts/check-desktop.sh` | Windows 侧开发构建及测试、Mac 侧双平台全量回归 |

开发环境使用 .NET 10 SDK，运行时需要 .NET 10 Desktop Runtime x64、WebView2 Runtime 和可在隔离模式读取七个时区的 Python 3.9 或更高版本。Windows 的 Python 环境需带 `tzdata`。测试另需 Node.js 22 与 jsdom。宿主项目使用锁定的 WebView2 SDK，保留原许可证、致谢和版本设置。`Klync.exe` 要与依赖 DLL、加载器及 `Resources` 共同运行。

`KLYNC_PYTHON` 必须指向已存在的 `python.exe` 完整路径。未设置时按顺序查找应用目录的 `runtime\python.exe` 和 PATH 中的绝对目录。子进程用 `-I -B -u -X utf8` 启动，移除账户环境变量。检查失败时保留原文件。

## 运行边界与存储

Windows 日常数据根目录为 `%LOCALAPPDATA%\Klync`。验收只用 `Klync.exe --test-profile "中文 验收01"` 这类独立名称，根目录变为 `%LOCALAPPDATA%\Klync-Tests\profile-中文 验收01`。每轮使用新名称，在标题栏确认「测试」。英文按小写归一，名称首字符为中英文或数字，其余还可用空格、下划线和短横线，不能以空格结尾，最长 32 个字符。错误参数直接退出。各测试目录有独立锁、唤回事件和浏览器资料。

宿主只向后台传递本次 `KLYNC_WINDOWS_ROOT`。Mac 默认路径保持不变。

| 内容 | Windows 根目录下 | macOS |
| --- | --- | --- |
| 工作区 | `workspace.json` | `~/Library/Application Support/KLineChart Local/workspace.json` |
| 常规设置、脚本和连接配置 | `config` | `~/.config/klinechart/` |
| 模拟账本 | `Paper\ledger.sqlite3` | 应用数据目录的 `Paper/ledger.sqlite3` |
| 本地研报、导入前自动备份 | `ai-reports`、`Backups` | 应用数据目录的 `ai-reports/`、`Backups/` |
| 行情缓存 | `cache` | `~/Library/Caches/KLineChart Local/` |
| 浏览器资料、单实例锁、未完成恢复 | `WebView2`、`instance.lock`、`.restore-pending` | 由原生 Mac 客户端管理窗口和恢复 |

- 主页面只允许 `https://klync.example/index.html`，托盘使用 `https://tray.klync.example/menubar.html` 的独立来源。两者都映射本地资源，限制导航、下载和权限。托盘无后台操作入口。仅认可主窗口用户操作触发的白名单日历链接。
- 托盘列表请求复制全部自选与持仓。详情和持仓编辑按标的复制，宿主核对请求编号、来源、代码和可用周期，工作台再核对自选与持仓范围。工作台生成文本并经原生剪贴板写入，托盘只接收请求编号和成功标记。复制不唤回主窗。
- 行情进程用每行一条 UTF‑8 JSON 按请求编号匹配答复。普通读取可并行，写操作串行，恢复时等待读取结束。后台退出后不自动重放已发出的命令。Win32 Job Object 回收子进程树，实际回收行为需真机确认。
- 工作区按 512 Ki 个 UTF‑16 码元分段，不拆代理对。校验顺序、长度、唯一字段、数值和嵌套结构。在同目录写临时文件、刷盘并替换。原文件自载入后遭修改或删除时停止保存。退出要等候页面确认保存，失败时默认留在程序中。
- SQLite 仅连接明确的本地账本，转义 URI 中的中文、空格、`%` 和 `#`。长路径优先尝试 [SQLite 的 Windows VFS](https://www.sqlite.org/vfs.html) `win32-longpath`，只有该 VFS 缺失才尝试带锁的默认实现。真机仍须验证长路径策略和实际 SQLite 构建。

## `.klyncbackup` v1 文件协议

沿用 `work/client/local_backup.py` 的逻辑记录与 v1 格式。Mac 通过 `BackupCrypto.swift` 加解密，Windows 用 `Core/BackupCrypto.cs` 的 .NET 标准 API。工作台不接触备份文件路径、备份密码、原始归档或特权标记 `localTransfer`。宿主和 Python 通过重定向管道传递操作，密钥和明文不放在命令行中。

| 字节范围（左闭右开） | 内容 |
| --- | --- |
| [0, 8) | ASCII 字符 `KLYNCB1` 加换行 LF |
| [8, 24) | 16 字节随机盐 |
| [24, 36) | 12 字节随机 nonce |
| [36, 文件长度 − 16) | UTF‑8 JSON 对应的密文 |
| 最后 16 字节 | GCM 认证标签 |

密码去除首尾空白后至少 8 个 Unicode 字符，原文 UTF‑8 至多 1024 字节。派生时保留原始空格和 Unicode 表示。PBKDF2-HMAC-SHA256 迭代 600,000 次，派生 32 字节密钥。AES-256-GCM 以前 24 字节为附加认证数据。每次写入生成新的盐和 nonce。先认证再解析。单份归档上限 128 MiB，配置和研报合计最多 10,000 个文件。

| 范围 | v1 内容与恢复语义 |
| --- | --- |
| 默认工作区 | 自选及分组、标签与分屏、布局、总览卡片、画线、指标与模板、提醒和历史、本地持仓、隐私及外观。Windows 保留原位置未修改的大整数扩展字段 |
| 默认常规配置 | `scripts.json`、`sources.json`。导入清空 `activeScripts`，启用策略前需自行检查代码 |
| 默认研报和模拟账本 | UTF‑8 Markdown 研报，SQLite 的 `accounts`、`positions`、`trades`、`orders` 逻辑记录及委托自增序列。整数 ID 和十进制文本原样保存，按本地表结构重建 |
| 显式勾选连接配置和密钥 | `ai-config.json`、`dingtalk.json`、`alpaca.json`、`custom-sources.json` 和托管的 `paper-*.json`。未勾选则保留目标机现有连接配置 |
| 不迁移 | 行情缓存、浏览器资料、环境变量、外部密钥文件、插件热更新代码、历史备份和进程状态 |

## 导入、撤销与故障保护

1. 在「工作台设置 → 备份与恢复」选择可信文件。密码只在原生窗口输入。预览核对时间、范围及六类计数。取消不创建自动备份。默认按钮为取消或否。
2. 确认后冻结工作区写入，等待后台已有操作完成，再次读取文件并比对预览摘要。AI 投研任务活跃时拒绝替换。不会把多个工作区拼接，所选范围内缺失的记录也会移除。
3. 用同一导入密码把更改前的数据写到 `Backups/Klync-before-import-YYYYMMDD-HHMMSS-xxxxxxxx.klyncbackup`，随后解密回读核对。每次导入前的自动备份范围与该次导入相同。要撤销，选择对应自动备份并输入那次的密码。密码遗失无法找回。
4. 在同一个存储卷准备新文件，校验账本、文件名、路径冲突和外部变动。保留已提交的 WAL 记录。锁定、未知日志或磁盘写入错误时中止，不直接删除数据库日志。
5. Windows 将替换清单、原件摘要和移动中的文件保存在 `.restore-pending`。中断后，后台在接收下一轮请求前尝试回退。若日志异常、原件丢失或文件被其他程序改写，则保留现场并停止。请勿手工删除、移动或混用恢复目录中的文件。
6. 正常提交后刷新工作台。若提交后通信中断或回执不完整，旧页面的查询、撮合与写入都会被拦截，宿主提示重新核对工作区和自动备份。若提示临时目录被占用，目录可能仍含未加密的中间文件，请保护整个数据目录。
7. 含密钥的文件只在预期设备上使用。加密范围是导出的备份文件，客户端的工作区、研报、SQLite 和连接配置仍存放在本机账户目录。测试不得接入真实账户、模型或机器人。

## 实现参考

[WebView2 的本地内容](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/working-with-local-content) · [消息来源校验](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/security) · [WebView2 运行时](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution) · [Python 时区数据](https://docs.python.org/3/library/zoneinfo.html) · [.NET AesGcm](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.aesgcm)
