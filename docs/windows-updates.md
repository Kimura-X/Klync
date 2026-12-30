# Windows 桌面更新

自动检查默认启用，应用运行期间每 12 小时检查一次。发现通过签名校验的新版本后，工作台右上角会显示提示卡。首次引导、已安装版本的公告或模态窗口正在显示时，提示卡会等它们关闭后再出现。

- 「立即更新」会重新检查更新并打开原生窗口。查看更新说明并选择「确认安装」后才会下载安装包。
- 「跳过此版本」只对当前发现的版本生效。保存成功后清除红点，下个新版仍会提醒。手动检查可以重新查看跳过的版本。
- 关闭提示卡会保留工作台设置、软件更新页签和浮窗更多菜单的红点。系统托盘菜单会显示可用版本号。同一次检查不会重复弹卡。

偏好、上次检查时间和跳过的版本存储在当前账户独立的 desktop-updates.json，不从工作区导入签名密钥或下载地址。

## 旧版升级提示

Windows 1.0.0、1.0.1 和 1.1.0 的更新助手可能在工作台退出后读不到主进程的退出码，导致安装器没有启动，工作台也没有重新打开。助手由已安装的版本提供，下载新版不会替换本次运行的助手。

升级前可导出加密备份。请保存工作区并完全退出 Klync，从 [Windows 1.2.1 发布页](https://github.com/Kimura-X/Klync/releases/tag/windows-v1.2.1) 下载 [Klync-Windows-x64.msi](https://github.com/Kimura-X/Klync/releases/download/windows-v1.2.1/Klync-Windows-x64.msi)，用原 Windows 账户直接安装，无需卸载旧版。重新打开后在「工作台设置 → 软件更新」确认版本号为 1.2.1。后续版本可继续使用应用内更新。

安装器在当前账户的版本组件中记录上一次安装的产品代码，用于识别未记录版本号的旧安装。应用只匹配已知版本，更新地址和密钥仍由正式程序固定。

## 发布说明与兼容性

向 SignFeed 提供本次变更的纯文本即可。工具会在正式清单的 Notes 开头加入上述三个旧版本的手动安装提示和目标版本的 MSI 地址，然后签名。无需在变更正文、安装后公告或更新日志中重复添加提示。保留兼容段的标题和「本次更新」分隔行，已升级的客户端据此只展示正文。验签和安装沿用原始清单。

已发布的 Windows 1.0.0 至 1.1.1 读取同一份清单，主动查看更新时都会看到完整说明。1.1.1 至 1.2.0 均可直接在应用内升级到 1.2.1。右上角提示卡和旧版安装提示的自动过滤从 1.1.2 开始生效。

## 离线开发验证

```powershell
python -I -B -X utf8 scripts/check-windows.py --no-restore
$bin = 'work/windows/Host/bin/Release/net10.0-windows/win-x64'
dotnet run --project work/windows/SignFeed -- --preview "$bin/TestUpdates"
& "$bin/Klync.exe" --test-profile "中文 更新验收01"
```

每次换新测试名。核对标题「测试」和目录。测试账户只读本机临时签名清单，允许查看、稍后和跳过，禁止实际安装、重启和访问公开更新通道。样本只有元数据。普通开发构建默认关闭公开更新。正式安装验收需要 Windows 11 x64 独立测试环境及另行授权的安装包。

Windows 上的离线检查会按进程 ID 连接测试进程，验证更新助手只在收到安装确认且主进程正常退出后继续。取消或异常退出都必须中止。这项检查不会调用 Windows Installer。

## 正式版本的约定

- 使用固定的 Klync 专用 P-256 签名密钥。私钥保存在仓库外的受控签名机，提前安全备份。运行 `dotnet run --project work/windows/SignFeed -- <pem路径>` 输出 SPKI 公钥。构建正式版时显式指定 `-p:Version=X.Y.Z -p:KlyncUpdatePublicKey=<公钥>`，保持同一公钥。禁止将 TestUpdates 目录或私钥装入正式包。
- [正式安装包](windows-msi.md)采用每用户 Windows Installer MSI，文件名固定为 Klync-Windows-x64.msi，保留升级标识。版本目录为 `%LOCALAPPDATA%\Programs\Klync\X.Y.Z`。应用内更新使用 `/passive /norestart`，跳过手动安装的选项页和完成页。更新助手携带独立运行库，安装成功后从新版本目录启动一次。安装返回失败时显示原因或诊断入口、Windows Installer 返回码，再尝试重新打开旧版。如果 Windows 已开始重启或需要重启，助手不会再启动工作台。
- 用 `dotnet run --project work/windows/SignFeed -- <pem路径> X.Y.Z <MSI路径> <纯文本更新说明路径>` 生成 windows-update.json。工具验证签名、长度和 SHA-256，不上传。客户端从 `https://github.com/Kimura-X/Klync/releases/download/windows-stable/windows-update.json` 读取清单，校验平台、签名和版本后，从 `releases/download/windows-vX.Y.Z/Klync-Windows-x64.msi` 取包。
- 仅在获得发布授权后，按[双平台发布顺序](desktop-shared.md#更新与旧版兼容)上传。Windows 版本及通道清单均不能标为仓库的 Latest，避免改变旧 Mac 客户端和现有下载按钮的目标。
- 由临时宿主在安装前再次验签并锁定 MSI，等主进程保存、正常退出后才调用 Windows Installer。工作区异常、备份或恢复中、保存超时和下载校验失败时禁止切换。测试时覆盖服务不可用、旧包、签名篡改、重复点击、托盘隐藏、安装器被占用、安装失败、重启和账户数据保留。不要把交叉构建当作真机结果。

## 发布后验证

在 main 手动运行 `Verify published Windows upgrade`，填写旧版和新版的三段式版本号以及各自 MSI 的小写 SHA-256。工作流在全新的 GitHub 托管 Windows 环境安装旧版，调用该版本内置的更新组件检查公开清单、验签、下载并准备安装。随后由测试脚本调用 Windows Installer 升级，核对旧版本移除、新程序的启动路径、WinExe 管道和新版复查结果。此验证不打开个人工作台。弹窗交互、保存退出和自动重启仍需在 Windows 11 桌面单独体验。
