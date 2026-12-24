# Windows x64 安装包

## 正式构建

正式版本由 `work/windows/stable-version.txt` 指定。在 main 手动运行 `Build Windows MSI` 工作流，或使用下方同一套离线依赖，执行以下命令。

```powershell
$version = (Get-Content work/windows/stable-version.txt -Raw).Trim()
python -I -B -X utf8 scripts/windows_msi.py --stable --version $version --inputs D:\rc\deps --nuget D:\kit\offline\nuget --out D:\rc\stable
python -I -B -X utf8 tests/windows/check-release.py D:\rc\stable $version
```

构建时写入正式版本和固定更新公钥，检查 MSI、应用版本、WinExe 备份管道及内置解释器。工作流只读仓库，仅输出 MSI。核对源提交、文件长度和 SHA-256 后，在签名机上按[更新说明](windows-updates.md)签署清单。清单签名与 Windows Authenticode 代码签名相互独立。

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
Get-FileHash D:\rc\A\Klync-Windows-x64.msi -Algorithm SHA256
Get-AuthenticodeSignature D:\rc\A\Klync-Windows-x64.msi
~~~

输出目录必须为新位置。保留 Klync-Windows-x64.msi 和对应 payload.json，后者包含每个文件的 SHA-256。包的构建时间、包标识和内部压缩结果可能不同，每份产物单独记录哈希。只有 MSI 需要安装，目录里的 WiX、开发中间文件和清单无需复制进程序目录。

## 安装和复查

- 安装根目录固定在当前用户的 %LOCALAPPDATA%\Programs\Klync。每份新包在根目录下使用独立的版本子目录，例如 0.1.109\Klync.exe。开始菜单的 Klync 快捷方式位置不变，没有参数，工作目录和目标均指向新版本。卸载只处理安装器登记的文件、空程序目录、快捷方式及本包的用户注册表值。数据在 %LOCALAPPDATA%\Klync，测试资料在 %LOCALAPPDATA%\Klync-Tests。
- 安装前按 [WebView2 分发说明](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution) 检查用户或机器的 Evergreen 运行时注册值。缺失时由用户安装或修复。安装器不联网拉取依赖。启动时另行检查运行时能否真正初始化。
- 宿主按 [.NET 应用相对目录](https://learn.microsoft.com/en-us/dotnet/core/deploying/#configure-net-install-search-behavior) 从 dotnet 子目录加载运行库。日常启动无需配置 KLYNC_PYTHON。测试解释器显式设置仍优先，普通用户应实际看到子进程来自 runtime\python.exe。
- 固定升级标识为 F0322A1B-49D7-4501-A44F-33BFE01C5051。按 [Windows Installer 的升级顺序](https://learn.microsoft.com/en-us/windows/win32/msi/removeexistingproducts-action)，使用 [MajorUpgrade 的 afterInstallExecute](https://docs.firegiant.com/wix/schema/wxs/majorupgrade/)。先执行新包的文件安装，再在同一事务内移除旧包。文件冲突时，旧包不必依赖回滚来重建安装登记。关闭程序后安装较新版本，核对仅一个安装项、同一路径、数据保留、重启与进程退出。向低版本回退前须确认有可用数据备份、格式兼容并退出应用，卸载新包再装已验证的旧包。不得直接删数据目录。
- 本地包递增宿主和 Core 的文件版本，应用版本仍为 0.1.0-dev。按 [组件标识规则](https://learn.microsoft.com/en-us/windows/win32/msi/changing-the-component-code) 为每版程序目录分配独立组件和用户注册表键。保留开始菜单组件的固定标识。在一台普通权限机器上，同路径覆盖失败后，系统回写旧文件时发生 1310 错误，留下零字节文件。独立子目录可避免文件复制阶段写入旧版。每个安装包必须使用新版本号。仍应单独验证迟于文件复制时发生的失败、卸载被占用、同版本修复和掉电恢复。
- 失败试验必须隔离产品和升级标识、组件、安装路径、快捷方式和用户注册表键。可在独立新版增加只用于试验的子目录，预先在相同位置写入占位文件，让安装在写文件时失败。验证旧包的安装状态、卸载项、启动入口、文件摘要和占位文件。移走同一测试占位文件后复测正常升级和卸载。不要用日常安装目录做此操作。
- 正式发布仍需确认产品版本高于已分发的本地包、签名和后续维护运行时的计划。当前脚本仅允许开发版，公开更新禁用。若沿用版本子目录，正式更新宿主须按已验签版本定位新程序，失败时使用旧入口。当前临时宿主沿用旧可执行路径，且需要验证自身运行时，不能直接启用。应对实际更新、失败回滚和重启单独验收。见 [更新说明](windows-updates.md)。
