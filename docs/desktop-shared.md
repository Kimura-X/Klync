# Klync 桌面端共用代码

两个平台在同一份源码中开发。按功能建立短期分支，涉及共享代码时一起检查两端。两个平台可以独立发版。

## 修改位置

| 功能 | 源码 | 约定 |
| --- | --- | --- |
| 图表、自选、行情复制、警报、总览、模拟交易与浮窗 | `work/client/ui/` | 维护一份脚本。通过原生桥接处理平台操作和快捷键。 |
| 行情、策略、日历、模拟账本与本地备份 | `work/market/feeds.py`、`work/client/` 下的 Python 模块 | 共享数据格式和计算逻辑。两端独立处理数据目录、文件锁和恢复。 |
| 构建资源 | `work/desktop_assets.py` | 统一列出可分发资源。插件只复制清单指定的文件，不打包用户目录。 |
| macOS | `work/client/build.py`、原生 Objective-C 和 Swift 源码、`mac_updates.py` | AppKit、WKWebView、菜单栏、Sparkle 和本机加密工具。 |
| Windows | `work/windows/prepare.py`、`Core/`、`Host/`、`SignFeed/` | WPF、WebView2、托盘、平台文案、安装与更新。 |

应修改源文件，构建时重新生成各自的资源目录。两端的原生桥、内容安全策略、更新密钥、下载地址和安装权限保持独立。

## 验证

- 在已准备好 .NET 依赖和仓库外 jsdom 的 Mac 上，从仓库根目录运行 `bash scripts/check-desktop.sh --no-restore`。其中包括 `bash scripts/check-review.sh`、Windows 核心和构建检查、资源一致性、已有备份样本和当次构建的双向备份测试。新导出覆盖常规与含合成连接两种范围。
- 在 Windows 11 x64 上运行 `python -I -B -X utf8 scripts/check-windows.py --no-restore`，再按[真机验收单](windows-acceptance.md)验证界面、文件占用和安装行为。Mac 上运行 Windows 核心用例无法覆盖这些项目。
- 普通源码构建关闭公开更新。`./scripts/build-dmg.sh --install` 仅供 Mac 本地安装。预览使用临时测试密钥，详见 [Mac 更新](app-updates.md) 和 [Windows 更新](windows-updates.md)。

## 操作引导与版本公告

- 工作台右上角的问号提供新手引导、更新公告和快捷键。点「重播欢迎页」可再次体验开场，不会改写首次使用或公告记录。图表和市场总览有各自的步骤。点击「试试搜索」等入口会打开实际面板。关闭面板后继续，点「结束引导」可保留当前面板。
- 发行时同步修改 `work/client/ui/release-notes.js` 中的公告，核对内容与更新清单和 GitHub 公告一致。省略 `platform` 的项目两端共用，单端项目可用 `windows` 或 `macos`。公告随安装包离线分发，仅展示当前安装版本的内容。
- 首次安装或从旧版首次升级到支持引导的版本时，工作台先展示欢迎页。点「开始引导」进入当前页面的教程，点「直接进入」或按 Esc 直接使用工作台。欢迎页首次可见时记录本次展示，同版本不再弹公告，跳过或关闭后也不会重播。后续升级只显示一次更新公告，唯一的操作是「知道了」。需要重看引导时，点右上角问号。引导标记与公告版本分别保存，正式版与预览版相互独立，关闭自动检查不影响显示。Mac 使用应用偏好，Windows 使用当前账户的更新偏好。备份和恢复不携带这些标记。
- Windows 的「桌面悬浮球」默认关闭。在托盘右键菜单或「工作台设置 → 图表外观」中开启。它复用托盘的行情面板，开关跟随外观设置，位置按当前电脑的显示器及工作区比例单独保存。

## 更新与旧版兼容

以下路径相对于 `https://github.com/Kimura-X/Klync/releases/download/`。配置地址不会创建 GitHub 标签或发布内容。

| 平台 | 通道清单 | 对应版本的安装包 |
| --- | --- | --- |
| Mac | `macos-stable/appcast.xml` | `vX.Y.Z/Klync-macOS-arm64.zip` |
| Windows | `windows-stable/windows-update.json` | `windows-vX.Y.Z/Klync-Windows-x64.msi` |

获得对应平台的发布授权后，按以下顺序操作。

1. 首次启用前确认该平台的通道标签能持续提供可更新的签名清单。若仓库策略锁定发布附件，先确定可用的固定清单托管地址并重新验证正式配置。版本标签下的安装包始终保留原始内容。
2. 先上传平台专属版本的安装包，检查下载、长度、签名和版本。Mac 版本还需包含 DMG 和同一份已签名的 appcast.xml，供旧版检查和手动下载。
3. 只更新本平台通道的签名清单，下载复核后确认对应客户端可升级。通道发布和 Windows 版本都不要设为仓库的 Latest。保留上次有效清单，若校验失败，恢复该平台清单并保留旧包。
4. Mac v1.3.3 和原下载按钮依赖仓库的 Latest。兼容期间让 Latest 指向完整的 Mac 版本，验证旧客户端可以过渡到专用通道。每次单端发布后，复核另一端清单内容与下载入口未变。
