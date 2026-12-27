# Windows x64 安装包

## 手动安装

双击使用新界面的 MSI 后，确认版本，按需勾选「创建桌面快捷方式」，再点「安装」。首次安装默认只添加开始菜单入口。升级时读取当前账户上次安装时选择的桌面快捷方式选项。安装成功页默认勾选「立即启动 Klync」，点击「完成」后才启动。取消勾选后可以从开始菜单搜索 Klync 打开。

如果提示另一个安装任务正在进行（1500），请等它完成后点「重试」，不用反复打开安装包。出现其他错误时，请记下具体提示和编号。需要进一步排查时，在事件查看器的「Windows 日志 → 应用程序」中查看同一时间的 Klync 记录，来源为 MsiInstaller。反馈时请隐去私有路径和设备信息。

Windows 1.0.0、1.0.1 和 1.1.0 的旧安装包没有完成页。进度窗口关闭后，请先从开始菜单打开 Klync，或在「已安装的应用」中查看版本。

## 正式构建

正式版本由 `work/windows/stable-version.txt` 指定。在 main 手动运行 `Build Windows MSI` 工作流，或使用下方同一套离线依赖，执行以下命令。

```powershell
$version = (Get-Content work/windows/stable-version.txt -Raw).Trim()
python -I -B -X utf8 scripts/windows_msi.py --stable --version $version --inputs D:\rc\deps --nuget D:\kit\offline\nuget --out D:\rc\stable
python -I -B -X utf8 tests/windows/check-release.py D:\rc\stable $version
```

构建时写入正式版本和固定更新公钥，检查 MSI、应用版本、WinExe 备份管道及内置解释器。工作流只读仓库，仅输出 MSI。上传前检查实际安装表、结束页的启动条件和快捷方式选项，在一次性托管 Windows 环境静默安装并核对程序文件与快捷方式。此过程不包含 Windows 11 桌面交互验收。核对源提交、文件长度和 SHA-256 后，在签名机上按[更新说明](windows-updates.md)签署清单。清单签名与 Windows Authenticode 代码签名相互独立。

## 本地候选包

只用于同一用户的本机验收。应用项目仍是 0.1.0-dev，开发版不启用公开更新。此入口不签名、不安装、不联网发布。每次制作给 MSI 分配未用过且严格递增的 0.1.N，范围为 1 至 65535。不要把候选包放到公开下载页。

## 离线构建

在 Windows 11 x64 上准备 Python 3.12、.NET SDK 10.0.405 x64 和旧交接包的 offline\nuget。只在当前终端选好 SDK 的 PATH。将下列原始文件放到项目外同一目录，不必全局安装 WiX。

| 文件 | 来源 | 用途 |
| --- | --- | --- |
| dotnet-sdk-10.0.405-win-x64.zip | [Microsoft 的 x64 SDK](https://builds.dotnet.microsoft.com/dotnet/Sdk/10.0.405/dotnet-sdk-10.0.405-win-x64.zip) | 仅复制 hostfxr、.NET 10.0.16 和 Desktop 10.0.16 运行库及许可 |
| python-3.14.11-embed-amd64.zip | [Python 3.14.11](https://www.python.org/downloads/release/python-31411/) | 独立解释器、标准库和 SQLite |
| tzdata-2026.6-py2.py3-none-any.whl | [PyPI 时区数据](https://pypi.org/project/tzdata/2026.6/#files) | 解释器同目录的时区数据及许可 |
| wix.5.0.2.nupkg | [WiX 5.0.2](https://www.nuget.org/packages/wix/5.0.2) | 只用于构建，在输出目录解包，使用 dotnet 运行 |

从仓库根目录运行。以下示例中的三个路径均需指向本机项目外的目录。输入文件须与 scripts/windows_msi.py 中的 SHA-512 或 SHA-256 完全一致。脚本另用 NuGet 核验 WiX 包签名，以锁定模式还原 Host。应用文件来自独立的发布输出与 prepare.py，不采集旧构建目录或用户配置。

~~~
python -I -B -X utf8 tests/windows/check-package.py
python -I -B -X utf8 scripts/windows_msi.py --version 0.1.101 --inputs D:\rc\deps --nuget D:\kit\offline\nuget --out D:\rc\A
.\tests\windows\check-installer-ui.ps1 -Path D:\rc\A\Klync-Windows-x64.msi
Get-FileHash D:\rc\A\Klync-Windows-x64.msi -Algorithm SHA256
Get-AuthenticodeSignature D:\rc\A\Klync-Windows-x64.msi
~~~

输出目录必须为新位置。保留 Klync-Windows-x64.msi 和对应 payload.json，后者包含每个文件的 SHA-256。包的构建时间、包标识和内部压缩结果可能不同，每份产物单独记录哈希。只有 MSI 需要安装，目录里的 WiX、开发中间文件和清单无需复制进程序目录。

## 安装和复查

发布前用 `tests/windows/check-installer-ui.ps1` 检查实际 MSI。脚本只读安装表，并在忽略本机安装状态的受限会话中计算界面条件和组件选择，不会安装软件。获得真机安装授权后，在独立 Windows 11 x64 环境复查以下行为。

- 全新安装时，分别选择和取消桌面快捷方式，核对开始菜单入口始终存在。勾选立即启动时点「完成」只启动一次，取消勾选时不启动。
- 手动升级时确认桌面选项沿用上次选择，修改选择后核对快捷方式指向新版本。应用内更新使用 `/passive`，安装器不显示交互页面，由更新助手负责重新启动。静默安装、修复、卸载和取消操作均不得通过完成页启动程序。
- 分别在缺少 WebView2、另一个安装任务正在进行、用户取消时核对提示。操作失败或取消时不得显示成功页。记录失败提示与 Windows Installer 事件，核对旧版仍可使用。

- 安装根目录固定在当前用户的 %LOCALAPPDATA%\Programs\Klync。每份新包在根目录下使用独立的版本子目录，例如 0.1.109\Klync.exe。开始菜单的 Klync 快捷方式位置不变，没有参数，工作目录和目标均指向新版本。卸载只处理安装器登记的文件、空程序目录、快捷方式及本包的用户注册表值。数据在 %LOCALAPPDATA%\Klync，测试资料在 %LOCALAPPDATA%\Klync-Tests。
- 安装前按 [WebView2 分发说明](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution) 检查用户或机器的 Evergreen 运行时注册值。缺失时由用户安装或修复。安装器不联网拉取依赖。启动时另行检查运行时能否真正初始化。
- 宿主按 [.NET 应用相对目录](https://learn.microsoft.com/en-us/dotnet/core/deploying/#configure-net-install-search-behavior) 从 dotnet 子目录加载运行库。日常启动无需配置 KLYNC_PYTHON。测试解释器显式设置仍优先，普通用户应实际看到子进程来自 runtime\python.exe。
- 固定升级标识为 F0322A1B-49D7-4501-A44F-33BFE01C5051。按 [Windows Installer 的升级顺序](https://learn.microsoft.com/en-us/windows/win32/msi/removeexistingproducts-action)，使用 [MajorUpgrade 的 afterInstallExecute](https://docs.firegiant.com/wix/schema/wxs/majorupgrade/)。先执行新包的文件安装，再在同一事务内移除旧包。文件冲突时，旧包不必依赖回滚来重建安装登记。关闭程序后安装较新版本，核对仅一个安装项、同一路径、数据保留、重启与进程退出。向低版本回退前须确认有可用数据备份、格式兼容并退出应用，卸载新包再装已验证的旧包。不得直接删数据目录。
- 本地包递增宿主和 Core 的文件版本，应用版本仍为 0.1.0-dev。按 [组件标识规则](https://learn.microsoft.com/en-us/windows/win32/msi/changing-the-component-code) 为每版程序目录分配独立组件和用户注册表键。保留开始菜单组件的固定标识。在一台普通权限机器上，同路径覆盖失败后，系统回写旧文件时发生 1310 错误，留下零字节文件。独立子目录可避免文件复制阶段写入旧版。每个安装包必须使用新版本号。仍应单独验证迟于文件复制时发生的失败、卸载被占用、同版本修复和掉电恢复。
- 失败试验必须隔离产品和升级标识、组件、安装路径、快捷方式和用户注册表键。可在独立新版增加只用于试验的子目录，预先在相同位置写入占位文件，让安装在写文件时失败。验证旧包的安装状态、卸载项、启动入口、文件摘要和占位文件。移走同一测试占位文件后复测正常升级和卸载。不要用日常安装目录做此操作。
- 正式发布前确认产品版本高于已分发的本地包。只有 `--stable` 构建启用正式更新通道。临时更新助手携带独立运行时，按已验签的版本号定位新程序，安装失败时尝试启动原版本。实际升级、失败回滚和重启仍需在 Windows 11 上单独验收。见[更新说明](windows-updates.md)。
