# Windows 桌面界面检查

在 Windows 11 x64 交互式会话中运行，需 .NET 10 SDK、Python 和主程序的离线构建依赖。下列命令从仓库根目录运行。若使用离线包，给 restore 另加 `--source` 并指定本地 NuGet 目录。

```powershell
dotnet restore tests/windows-ui
dotnet build -m:1 tests/windows-ui -c Release --no-restore
dotnet tests/windows-ui/bin/Release/net10.0-windows/win-x64/Klync.DesktopChecks.dll
```

最后一条命令可额外传入一个独立的本机输出目录，启用四套主题的弹窗与菜单渲染、弹出位置和布局检查。用新的空目录保存图片，避免覆盖以前的同名测试图。测试需要桌面会话，可能短暂改变焦点。

用临时测试配置、示例文件名和虚构密码，检查 WPF 对话框、右键菜单、版本更新选择、危险操作的默认焦点与取消分支。窗口在测试进程内创建，图像从测试控件直接渲染。不访问日常配置、不连接行情、不实际导入或发出安装请求。另运行 `scripts/check-windows.py` 检验文件、工作区与恢复逻辑。

实机仍需复查任务栏通知区域的定位、跨屏缩放、键盘、系统文件选择器及完整导入流程。请在专用测试配置中使用可丢弃的数据。
