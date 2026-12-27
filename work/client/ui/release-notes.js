'use strict';
// Shipped in both installers. Keep the installed version independent of the next update on the feed.
const releaseHighlights = [
  {platform:'windows',icon:'ball',title:'桌面悬浮球',detail:'右键托盘图标，选择「显示悬浮球」。拖动调整位置，单击展开自选行情。'},
  {icon:'guide',title:'回放练习与交易统计',detail:'从一根历史 K 线开始练习，用独立虚拟资金下单。在「交易统计」中回看盈亏、胜率和曲线。'},
  {icon:'news',title:'模拟交易与持仓',detail:'价格旁切换市价或限价，成交后直接看持仓。加密货币支持杠杆和合约，美股支持杠杆，可模拟做空。'},
  {icon:'guide',title:'操作引导',detail:'跟着高亮了解分屏、复制行情和模拟交易。数据源设置中的问号也能带你逐步配置。'},
  {icon:'news',title:'图表与持仓',detail:'自定义 K 线涨跌色，分开查看持仓记录、添加持仓和调整显示设置。'},
  {icon:'news',title:'更新日志',detail:'首次使用可选择跟随引导或跳过。后续升级会显示一次公告，点右上角问号可重看。'}
];
const releaseHistory={
  macos:[
    ['1.3.5','优化自选搜索与分组操作，新增侧边对象树，修复悬浮窗的涨跌统计。'],
    ['1.3.4','完善 Mac 与 Windows 的备份互导，分开两个平台的更新通道。'],
    ['1.3.3','加入应用内更新，改进价格警报、行情复制和画线工具。'],
    ['1.3.2','支持加密导入导出本机数据和设置。']
  ],
  windows:[
    ['1.0.1','优化自选分组、对象树及悬浮窗涨跌统计。'],
    ['1.0.0','首次发布 Windows 桌面版，支持本机模拟交易、跨平台备份和应用内更新。']
  ]
};
