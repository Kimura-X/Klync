# Mac 客户端更新

在「工作台设置 → 软件更新」、Klync 菜单或浮窗更多菜单里检查。默认每 12 小时检查一次，后台只显示红点。点「查看更新」后由 Sparkle 展示说明、跳过、稍后提醒和安装操作。更新检查独立于 AI 插件，不上传工作区和行情数据。导入、备份或工作区写入失败时延后重启。

## 本机验证

日常重装运行 `./scripts/build-dmg.sh --install`。仅构建、验签和安装本机应用，使用固定公钥检查 Mac 正式通道，不需要发布私钥，也不会改动 dist 内的发布文件。引导与公告的已读状态仍按本机预览隔离。普通源码构建与离线回归不启用公开通道。

```bash
python3 -B work/client/build.py --preview-update
python3 -I -B scripts/check-app-updates.py
```

这会构建两份使用同一临时公钥的程序，使用本机回环地址提供签名清单和只包含第二份程序的 ZIP。私钥只在构建进程中使用。测试用服务随预览进程退出，正式构建不包含服务和样本。只在可写位置安装第一份程序，确认「本机测试」标签，检查更新并安装，重启后构建号应多出 .1，再次检查应无更新。测试结束后重新安装正式构建才会使用公开通道。普通源码构建默认不联网检查。

## 正式发布准备

- 将产品版本及构建号改为批准的版本。构建号必须递增，高于已投放版本。首次发布带更新器的版本时，旧版用户需要手动覆盖一次。
- 从官方 SwiftPM 缓存或下载取得 Sparkle 2.10.1，按锁定的 SHA-256 校验。自 v1.3.3 起，正式通道已固定公钥。签名机须沿用原密钥，可从登录钥匙串 `Klync-macOS-stable` 读取，或显式设置 `KLYNC_UPDATE_KEY_FILE`，指向仓库外仅本人可读写的 Sparkle 密钥文件的绝对路径（权限 0600）。请离线安全备份，勿提交、打印或打包私钥。构建会拒绝不匹配的密钥。
- 用 `bash scripts/build-dmg.sh --release notes.txt` 生成 DMG、ZIP 和签过名的 appcast.xml。同时在签名机安装正式构建可用 `./scripts/build-dmg.sh --install --release notes.txt`。脚本不推送也不创建发布。签名保护清单与安装归档，当前应用仅使用 ad-hoc 签名，未做 Apple 公证。公开分发前需验证系统提示、安装权限、用户取消、保存与重启。
- 自 1.5.2 起，`scripts/mac_dmg.py` 调用 AppKit 绘制「夜盘行情」背景，写入 Finder 图标位置，并检查应用签名、背景引用和「应用程序」链接。首次打包 DMG 时会下载并校验 `ds_store` 和 `mac_alias` 两个构建工具。离线打包前保留 `work/client/module-cache/` 下对应的两个 wheel，文件名和 SHA-256 见脚本。日常本机重装无需这两个工具。发布前挂载成品，确认文件名、拖放箭头和底部 K 线没有被遮挡。
- 正式构建从 `https://github.com/Kimura-X/Klync/releases/download/macos-stable/appcast.xml` 读取签名清单。清单里的 ZIP 指向 `releases/download/vX.Y.Z/Klync-macOS-arm64.zip`。此路径与 Windows 无关。
- 仅在获得发布授权后，按[双平台发布顺序](desktop-shared.md#更新与旧版兼容)上传。Mac v1.3.3 仍从 `releases/latest/download/appcast.xml` 检查，须在 Mac 版本标签下保留同一份签名清单、DMG 和 ZIP，并使该版本保持为仓库的 Latest。升级到采用新通道的版本后，客户端会自行切到 Mac 专用地址。
- 发布后在 main 手动运行 `Verify published Mac upgrade`。选择 macOS 15 或 26，填写旧版和目标版的三段式版本号与各自 ZIP 的 SHA-256。工作流只使用临时目录，调用旧包内的 Sparkle 从原通道安装新版，再与公开新版逐文件比对，并检查不会重复提示。此测试不启动工作台或操作个人数据。旧版 Sparkle 框架升级后需同步核对命令行工具源码版本及校验值。
- Apple Silicon 测试机繁忙时，可选择 `macos-15-intel` 验证通用版 Sparkle 的下载、验签、替换和复查流程。工作流先检查更新组件的架构。Klync 主程序仍只支持 Apple Silicon，需在 Apple Silicon 上验证启动。
