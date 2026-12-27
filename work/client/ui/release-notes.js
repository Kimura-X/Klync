'use strict';
// Shipped in both installers. Keep the installed version independent of the next update on the feed.
const releaseHighlights = [
  {platform:'windows',icon:'news',title:'⚠️ Windows 旧版用户请注意',
   detail:'Windows 1.0.0、1.0.1 或 1.1.0 的自动更新组件有缺陷，请手动下载安装 1.1.1 一次。升级前可先导出加密备份。\n1. 保存工作区并完全退出 Klync。\n2. 从官方发布页下载安装包\nhttps://github.com/Kimura-X/Klync/releases/download/windows-v1.1.1/Klync-Windows-x64.msi\n3. 用原 Windows 账户直接安装，无需卸载旧版。\n4. 打开 Klync，确认版本为 1.1.1。\n已升级的用户无需重复安装，后续可继续使用应用内自动更新。'},
  {platform:'windows',icon:'guide',title:'中文安装向导',detail:'可选择是否创建桌面快捷方式。安装成功页默认勾选「立即启动 Klync」。'},
  {platform:'windows',icon:'news',title:'应用内更新',detail:'修复点击「立即更新」后程序退出却未启动安装器的问题。更新成功后由更新助手重启一次，避免重复启动。'},
  {platform:'windows',icon:'news',title:'安装失败提示',detail:'遇到安装错误时，可查看原因、错误码和处理建议。'},
  {icon:'news',title:'升级公告',detail:'升级后自动显示一次。跳过多版时，可以向下滚动，逐版查看变化。点右上角的问号可重看。'},
  {icon:'guide',title:'版本信息',detail:'软件更新页和公告标题只显示 Klync 和版本号，方便核对当前版本。'}
];
// Archive shipped changes here when moving the highlights to the next release.
// The two platforms have independent version sequences.
const practiceChanges=[
  '回放练习使用独立虚拟资金。逐根播放历史 K 线，在交易统计中查看盈亏、胜率和资金曲线。',
  '模拟下单可在价格旁切换市价或限价，成交后展示持仓。加密货币支持模拟杠杆和合约，美股支持模拟杠杆与做空。',
  '新增操作引导、更新日志和数据源配置教程，支持重看公告。',
  '自定义 K 线涨跌颜色，分开查看本地持仓、录入持仓和调整显示设置。'
];
const watchChanges=[
  '跨市场搜索后点星标加入自选，箭头可选多个分组。分组栏支持直接新建和右键管理。',
  '左侧对象树可管理指标和画线。双击画线按钮展开工具，清空后可撤回。',
  '修复部分操作需要点击两次、浮窗涨跌统计和 A 股报价显示问题。'
];
const releaseHistory={
  macos:[
    ['1.4.0',practiceChanges],
    ['1.3.5',watchChanges],
    ['1.3.4',[
      'Mac 与 Windows 可以互导加密备份，可选迁移连接。两个平台分别检查更新。',
      '支持离线查看本地研报，改善财经日历、行情警报、画线、备份和模拟账本的兼容性。'
    ]],
    ['1.3.3',[
      '新增应用内更新，支持单独复制一只标的的行情，创建价格警报时可切换标的。',
      '优化自选分组和菜单栏浮窗，修复图表高度重置，调整指标和警报界面。'
    ]],
    ['1.3.2',[
      '加密导出整个工作台，可选择是否包含连接配置。',
      '恢复前可预览并自动备份，覆盖后可撤销恢复。'
    ]],
    ['1.3.1',[
      '市场和自选涨跌幅榜分开统计，可单独添加自选榜。',
      '财经日历优先展示未来事件，支持查看已发布事件的详情。'
    ]],
    ['1.3.0',[
      '市场总览支持九种卡片、多实例、拖动吸附和独立刷新。',
      '新增本地多币种模拟账本和交易面板，按市场适配交易规则。'
    ]],
    ['1.2.0',[
      '分屏子图可独立显示覆层，完善 A 股中文名、持仓录入和管理。',
      '改进窄窗口搜索、价格警报、回放和策略回测。'
    ]],
    ['1.1.0',[
      '新增跨市场搜索、周期收藏、集合竞价和分时行情。',
      '新增斐波那契回撤，支持跨标的警报和多币种持仓盈亏。'
    ]],
    ['1.0.0',['首次发布 Apple Silicon 版 Klync。','支持多市场看盘、自选、图表指标和画线。']]
  ],
  windows:[
    ['1.1.0',['新增可拖动的桌面悬浮球。右键托盘图标开启，单击查看自选行情。',...practiceChanges]],
    ['1.0.1',watchChanges],
    ['1.0.0',['首次发布 Windows 桌面版，支持多市场看盘、模拟交易和本地投研。','支持跨平台加密备份和应用内更新。']]
  ]
};
