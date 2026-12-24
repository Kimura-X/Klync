# Windows 桌面更新

工作台设置、浮窗更多菜单和系统托盘可检查更新。工作台和浮窗用红点提示。自动检查默认启用，间隔 12 小时，只在用户选择安装后下载。手动检查可重新查看跳过的版本。偏好、上次检查时间和跳过的版本存储在当前账户独立的 desktop-updates.json，不从工作区导入签名密钥或下载地址。

## 离线开发验证

```powershell
python -I -B -X utf8 scripts/check-windows.py --no-restore
$bin = 'work/windows/Host/bin/Release/net10.0-windows/win-x64'
dotnet run --project work/windows/SignFeed -- --preview "$bin/TestUpdates"
& "$bin/Klync.exe" --test-profile "中文 更新验收01"
```

每次换新测试名。核对标题「测试」和目录。测试账户只读本机临时签名清单，允许查看、稍后和跳过，禁止实际安装、重启和访问公开更新通道。样本只有元数据。普通开发构建默认关闭公开更新。正式安装验收需要 Windows 11 x64 独立测试环境及另行授权的安装包。

## 正式版本的约定

- 使用固定的 Klync 专用 P-256 签名密钥。私钥保存在仓库外的受控签名机，提前安全备份。运行 `dotnet run --project work/windows/SignFeed -- <pem路径>` 输出 SPKI 公钥。构建正式版时显式指定 `-p:Version=X.Y.Z -p:KlyncUpdatePublicKey=<公钥>`，保持同一公钥。禁止将 TestUpdates 目录或私钥装入正式包。
- 发布包采用每用户 Windows Installer MSI，固定文件名 Klync-Windows-x64.msi，保持升级标识和 Klync.exe 安装路径，支持原地升级与失败回滚。客户端负责安装完成后重启程序，MSI 不重复拉起。首个 MSI 及真实安装验证尚待打包阶段。
- 用 `dotnet run --project work/windows/SignFeed -- <pem路径> X.Y.Z <MSI路径> <纯文本更新说明路径>` 生成 windows-update.json。工具验证签名、长度和 SHA-256，不上传。标签为 vX.Y.Z。客户端从 GitHub 的 Kimura-X/Klync 仓库读取 latest 正式版清单，只从签名指定的版本取固定包名。每次正式发布保留两个平台各自的签名清单。
- 由临时宿主在安装前再次验签并锁定 MSI，等主进程保存、正常退出后才调用 Windows Installer。工作区异常、备份或恢复中、保存超时和下载校验失败时禁止切换。测试时覆盖服务不可用、旧包、签名篡改、重复点击、托盘隐藏、安装器被占用、安装失败、重启和账户数据保留。不要把交叉构建当作真机结果。
