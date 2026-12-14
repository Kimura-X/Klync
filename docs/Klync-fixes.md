# Klync 功能修复与回归清单

2026-12-14 · 基线 `a4326b6` · 按原检查报告编号编排。

共处理 44 项，其中高优先级 20 项、中优先级 19 项、低优先级 5 项。重点体验项为 #01、#07、#15、#19、#21、#22、#29，已计入总数。

## 使用前请留意

- 现货金银仅开放日、周、月、季线。分屏中需要画线、回放或导出时，先放大子图。
- Pine 的条件内赋值与空头开仓会返回明确错误。策略结果为有时间标记的快照。行情变化后需要重新运行，脚本草稿需在退出前保存。
- 持仓默认不随 AI 问答发送。隐私模式下不能附带持仓。更换服务时需重新填写该服务需要的密钥。
- 预警依赖应用运行和数据源可用。钉钉成功指接口确认，保留的本地记录不代表用户已读。

## 检查方式

在安装 Apple 命令行工具、Python 3、Node 和 jsdom 的 macOS 上，从项目根目录运行 [scripts/check-review.sh](../scripts/check-review.sh)。脚本使用临时用户目录，检查界面脚本，运行离线用例，构建客户端并验证打包资源。打包交付时需另行签名。

本次通过 27 个新增 Python 测试和 6 组新增 JavaScript 检查，另通过原有行情、网页和客户端检查。回归使用合成行情、测试凭据和模拟接口。额外在离屏 WebKit 中复测打包界面。没有连接真实交易账户、调用真实模型或发送钉钉消息。真实上游延迟、限流、外部回执、系统声音和原生窗口焦点仍需在实际环境确认。

## 搜索与行情

### #01 搜索回车只选当前输入 · 高 · 重点体验

输入改变时清除旧候选和高亮，忽略已关闭弹窗或上次查询的迟到结果。

**回归结果**　先搜 002475，再输入 600519 并立即回车，实际打开 600519。

**涉及文件**　[features.js](../work/client/ui/features.js)

**回归脚本**　[check-ux-review.cjs](../work/client/check-ux-review.cjs)

### #02 实时报价与末根 K 线同步 · 高

主图和分屏改用随包图表库的订阅回调。相同时间更新末根，遇到新时间追加，盘外价格继续单独显示。

**回归结果**　主图 100 → 105 同步。缓存补齐后收盘和标题均为 312，180 根变成 181 根，分屏只更新命中标的。

**涉及文件**　[app.js](../work/client/ui/app.js) · [features.js](../work/client/ui/features.js)

**回归脚本**　[check-live-review.cjs](../work/client/check-live-review.cjs)

### #03 A 股周月季线按北京时间归期 · 高

新浪日线按中国交易日确定周一、月初和季初，保留其他市场原有的时间口径。

**回归结果**　跨周样本的前周收盘从 112 改为 101，11 月收盘从 123 改为 112。跨季和向前翻页也通过。

**涉及文件**　[feeds.py](../work/market/feeds.py)

**回归脚本**　[check-feeds-review.py](../work/client/check-feeds-review.py)

### #04 现货金银不再使用期货价格 · 高

现货黄金、白银及别名只提供日、周、月、季线。旧请求选择小时线时，后端明确说明限制，期货 GC、SI 保留独立入口。

**回归结果**　现货小时请求未读取期货，XAGUSD 无小时选项，GC 仍能选小时线。

**涉及文件**　[feeds.py](../work/market/feeds.py) · [app.js](../work/client/ui/app.js) · [features.js](../work/client/ui/features.js)

**回归脚本**　[check-live-review.cjs](../work/client/check-live-review.cjs) · [check-feeds-review.py](../work/client/check-feeds-review.py)

### #05 异常报价不再卡住整批刷新 · 中

过滤非有限数值。后台即使解析或编码异常，也按原请求编号返回结果或错误。

**回归结果**　模拟 NaN、适配器异常和正常请求，三个编号均收到响应，后续刷新继续。

**涉及文件**　[market_request.py](../work/client/market_request.py)

**回归脚本**　[check-settings-review.cjs](../work/client/check-settings-review.cjs) · [check-settings-review.py](../work/client/check-settings-review.py)

### #06 Yahoo 图表可继续向前翻页 · 中

按截取前的有效 K 线数量判断是否还有历史，按时间边界拉取更早记录。

**回归结果**　900 根 5 分钟样本分两页返回 500 和 400 根，合并后时间戳无缺失或重复。上游仍有历史范围限制。

**涉及文件**　[feeds.py](../work/market/feeds.py)

**回归脚本**　[check-feeds-review.py](../work/client/check-feeds-review.py)

### #07 缓存失联时可直接重试 · 低 · 重点体验

同步失败时标出缓存时间和重试入口，保留画面，支持点击、回车和空格。

**回归结果**　模拟断网仍显示 312。恢复后点击重试，标题和 K 线都刷新到 314。

**涉及文件**　[app.js](../work/client/ui/app.js) · [style.css](../work/client/ui/style.css)

**回归脚本**　[check-live-review.cjs](../work/client/check-live-review.cjs)

### #08 上下键按当前自选列表切换 · 低

按筛选、排序和分组折叠后的可见行导航，跳过已停用的来源。

**回归结果**　筛选 BTC 后按向下键仍是 BTC。倒序、折叠和循环导航均通过。

**涉及文件**　[features.js](../work/client/ui/features.js)

**回归脚本**　[check-ux-review.cjs](../work/client/check-ux-review.cjs)

## 价格预警与回放

### #09 预警严格区分交易所 · 高

按行情源和标的代码同时匹配，在预警列表中显示交易所。

**回归结果**　币安 ETH 阈值 120，OKX 报价 121 时币安预警保留。币安随后达到 122 时只触发一次。

**涉及文件**　[features.js](../work/client/ui/features.js)

**回归脚本**　[check-live-review.cjs](../work/client/check-live-review.cjs)

### #10 超过 80 个标的仍能监控 · 高

预警优先加入轮询，后台每 80 个分批合并。Yahoo、Naver、自定义 JSON 等无批量报价的源每 30 秒检查最新 K 线，失败时提示重试。

**回归结果**　161 个模拟标的分为 80、80、1。未自选的警报排在前面，末尾自选、独立持仓和离开主图的指数也验证通过。

**涉及文件**　[market_request.py](../work/client/market_request.py) · [features.js](../work/client/ui/features.js)

**回归脚本**　[check-settings-review.cjs](../work/client/check-settings-review.cjs) · [check-settings-review.py](../work/client/check-settings-review.py) · [check-live-review.cjs](../work/client/check-live-review.cjs)

### #11 回放期间实时预警继续工作 · 高

回放只影响图表进度。实时价格继续判断预警，历史回放不触发，创建窗口标明实时口径。

**回归结果**　回放 ETH 时 AAPL 从 100 越过 105 到 106，触发一次。再到 107 未重复触发。

**涉及文件**　[features.js](../work/client/ui/features.js) · [app.js](../work/client/ui/app.js)

**回归脚本**　[check-live-review.cjs](../work/client/check-live-review.cjs)

### #12 预警触发后能查推送结果 · 中

本机保留最近 50 条触发记录，区分发送中、成功、失败、未开启和未知。失败不会丢掉本地记录。

**回归结果**　离线模拟三种钉钉返回，面板保留触发价 106 和失败状态。成功表示接口确认，未新增系统通知或自动重发。

**涉及文件**　[features.js](../work/client/ui/features.js)

**回归脚本**　[check-live-review.cjs](../work/client/check-live-review.cjs)

### #13 历史回放与实时资产报价隔离 · 中

历史价格只影响回放图表，持仓缺价时不借用回放价格。实时自选、菜单栏及复制出来的行情快照独立取值。

**回归结果**　单步后图上约为 98.86，自选仍为 100。缺报价时持仓盈亏显示为空。

**涉及文件**　[app.js](../work/client/ui/app.js) · [features.js](../work/client/ui/features.js)

**回归脚本**　[check-live-review.cjs](../work/client/check-live-review.cjs) · [check-holdings-review.cjs](../work/client/check-holdings-review.cjs)

## 持仓与隐私

### #14 港股盈亏按港元换算 · 高

主窗与浮窗识别港股适配器和港元代码，先计算原币盈亏，再按汇率换算。

**回归结果**　00700 持有 100 股，成本 300，现价 310。按 1 美元兑 7.20 元和 7.78 港元，1,000 港元折合 ¥925.45，原为 ¥7,200。

**涉及文件**　[features.js](../work/client/ui/features.js) · [menubar.js](../work/client/ui/menubar.js)

**回归脚本**　[check-holdings-review.cjs](../work/client/check-holdings-review.cjs)

### #15 取消自选仍保留持仓 · 高 · 重点体验

持仓单独参与报价、合计、编辑和经授权的组合分析。未自选持仓带标记，缺报价时注明合计覆盖范围。

**回归结果**　移出自选后仍有一笔持仓，重新添加不会重复计算。没有可用报价的合计显示为横线。

**涉及文件**　[features.js](../work/client/ui/features.js) · [menubar.js](../work/client/ui/menubar.js) · [ai-panel.js](../work/client/ui/ai-panel.js)

**回归脚本**　[check-holdings-review.cjs](../work/client/check-holdings-review.cjs) · [check-live-review.cjs](../work/client/check-live-review.cjs) · [check-ai-review.cjs](../work/client/check-ai-review.cjs) · [check-ai-review.py](../work/client/check-ai-review.py)

### #16 空数量不能删除持仓 · 高

两处编辑器和主窗接收端都校验数量。空值、零或负数不能保存，删除改为单独的明确操作。

**回归结果**　原数量 100，清空再保存仍是 100，均价和记录均保留。

**涉及文件**　[features.js](../work/client/ui/features.js) · [menubar.js](../work/client/ui/menubar.js)

**回归脚本**　[check-holdings-review.cjs](../work/client/check-holdings-review.cjs)

### #17 隐私模式统一遮蔽 · 高

主窗和浮窗同步隐藏持仓数量、均价、预览和盈亏。打开隐私模式时清空表单显示值并暂停编辑。

**回归结果**　在已打开的两个编辑器中切换隐私开关，数值输入框均为空，预览和汇总均遮蔽。

**涉及文件**　[features.js](../work/client/ui/features.js) · [menubar.js](../work/client/ui/menubar.js) · [menubar.html](../work/client/ui/menubar.html)

**回归脚本**　[check-holdings-review.cjs](../work/client/check-holdings-review.cjs)

### #18 删除持仓需二次确认 · 中

按下鼠标不执行删除，点击后先确认标的，确认时再次检查记录是否被修改。

**回归结果**　按下未松开和取消确认均保留记录，确认删除才移除。

**涉及文件**　[features.js](../work/client/ui/features.js) · [menubar.js](../work/client/ui/menubar.js) · [menubar.html](../work/client/ui/menubar.html)

**回归脚本**　[check-holdings-review.cjs](../work/client/check-holdings-review.cjs)

## 分屏、菜单栏与窗口

### #19 分屏提示先放大再用单图工具 · 中 · 重点体验

多图时禁用导出、画线、指标编辑、回放等依赖单图的入口，快捷键给出提示。双击子图顶栏或点放大即可使用。

**回归结果**　四屏点击工具无空对象报错，放大后工具恢复可用，切回分屏后重新禁用。

**涉及文件**　[features.js](../work/client/ui/features.js) · [style.css](../work/client/ui/style.css)

**回归脚本**　[check-ux-review.cjs](../work/client/check-ux-review.cjs)

### #20 菜单栏小图跟随最新价格 · 中

小图用订阅回调更新当前蜡烛，刷新后可新增下一根，盘外报价不覆盖常规收盘。周期按所选单位解析。

**回归结果**　小图 100 → 105，新时间追加收盘 108，盘外价独立显示。

**涉及文件**　[menubar.js](../work/client/ui/menubar.js) · [features.js](../work/client/ui/features.js)

**回归脚本**　[check-holdings-review.cjs](../work/client/check-holdings-review.cjs)

### #21 行情刷新不再打断菜单栏轮播 · 中 · 重点体验

把价格刷新与轮播计时分开，轮播配置和候选不变时保留计时进度。

**回归结果**　每秒同步报价，轮播间隔 6 秒，模拟 25 秒完成 4 次切换。

**涉及文件**　[features.js](../work/client/ui/features.js)

**回归脚本**　[check-holdings-review.cjs](../work/client/check-holdings-review.cjs)

### #22 窄窗口仍能选择周期 · 低 · 重点体验

窄屏保留当前周期和下拉入口，支持键盘选择和退出，区分分钟 1m 与月线 1M。

**回归结果**　540 × 390 的 WebKit 视口中，周期栏从 4 像素增至 68 像素，弹出菜单完整可见。

**涉及文件**　[features.js](../work/client/ui/features.js) · [style.css](../work/client/ui/style.css)

**回归脚本**　[check-ux-review.cjs](../work/client/check-ux-review.cjs)

## 策略与回测

### #23 修正布林带买入和止盈信号 · 高

模板逐根读取指标数值，阻止直接把整条序列用作真假条件。只升级与原始模板完全一致的旧副本，保留用户修改。

**回归结果**　恒价 40 根零交易。另一组第 27 根以 100 买入，第 29 根以 130 卖出，模拟净收益 29.9%，已平仓。

**涉及文件**　[strategy_engine.py](../work/client/strategy_engine.py)

**回归脚本**　[check-strategy-review.cjs](../work/client/check-strategy-review.cjs) · [check-strategy-review.py](../work/client/check-strategy-review.py)

### #24 回测结果与图表和脚本版本绑定 · 高

校验行情源、代码、周期、脚本版本和当前图表。切换、失败或旧请求晚到时不再展示上一份结果。

**回归结果**　从 600519 切至 000001 后模拟重算失败，界面显示失败原因，旧收益和旧交易表均消失。

**涉及文件**　[features.js](../work/client/ui/features.js)

**回归脚本**　[check-strategy-review.cjs](../work/client/check-strategy-review.cjs) · [check-strategy-review.py](../work/client/check-strategy-review.py)

### #25 Pine 条件赋值不再无条件执行 · 高

条件块只开放支持的下单和平仓语句。遇到暂不支持的变量赋值时标出行号并停止，嵌套条件和 when 同时生效。

**回归结果**　原先错误开仓的脚本在第 3 行明确报错。另测 if 与 when 同时成立才下单。

**涉及文件**　[strategy_engine.py](../work/client/strategy_engine.py)

**回归脚本**　[check-strategy-review.cjs](../work/client/check-strategy-review.cjs) · [check-strategy-review.py](../work/client/check-strategy-review.py)

### #26 Pine 做空不会被当作平多 · 高

当前引擎仅支持多头开仓和平仓。检测到 strategy.short 时明确拒绝运行并提示位置。

**回归结果**　下跌样本第 2 行提示不支持做空，不再输出具有误导性的零收益报告。

**涉及文件**　[strategy_engine.py](../work/client/strategy_engine.py)

**回归脚本**　[check-strategy-review.cjs](../work/client/check-strategy-review.cjs) · [check-strategy-review.py](../work/client/check-strategy-review.py)

### #27 微小收益按真实净额判定 · 中

先按未舍入结果统计胜负，再格式化百分比。无亏损时说明盈利因子不可按常规计算，回撤为零时去掉负号。

**回归结果**　以 10 万初始资金测试，净赚 4 元算一胜，净亏 4 元算一负。结果为零时回撤显示 0%。

**涉及文件**　[strategy_engine.py](../work/client/strategy_engine.py) · [features.js](../work/client/ui/features.js)

**回归脚本**　[check-strategy-review.cjs](../work/client/check-strategy-review.cjs) · [check-strategy-review.py](../work/client/check-strategy-review.py)

### #28 自定义曲线标出计算时间 · 中

指标栏和工作室显示快照信息、末根时间与重跑提示，避免把上次计算结果误认为实时值。

**回归结果**　检查快照、重跑和卸载状态。行情更新后需手动重新运行才会生成新曲线。

**涉及文件**　[features.js](../work/client/ui/features.js)

**回归脚本**　[check-strategy-review.cjs](../work/client/check-strategy-review.cjs) · [check-strategy-review.py](../work/client/check-strategy-review.py)

### #29 脚本切换保留草稿 · 低 · 重点体验

按脚本独立存放本次运行期间的未保存修改，和已保存、可自动运行的版本分开。

**回归结果**　输入 draft 后切到另一个脚本再返回，内容仍在。退出应用前仍需主动保存。

**涉及文件**　[features.js](../work/client/ui/features.js)

**回归脚本**　[check-strategy-review.cjs](../work/client/check-strategy-review.cjs) · [check-strategy-review.py](../work/client/check-strategy-review.py)

## AI 投研与操作

### #30 AI 密钥绑定服务地址 · 高

仅当服务商、协议、地址均一致时沿用原密钥。变更时清空旧输入，拉模型、测试和保存共用校验。

**回归结果**　用占位凭据切换域名、路径和协议，旧凭据未被带入。设置仍保存一组服务，换址后需为新服务单独填写密钥。

**涉及文件**　[ai_research.py](../work/client/ai_research.py) · [ai-panel.js](../work/client/ui/ai-panel.js)

**回归脚本**　[check-ai-review.cjs](../work/client/check-ai-review.cjs) · [check-ai-review.py](../work/client/check-ai-review.py)

### #31 AI 忽略上一个标的的迟到数据 · 高

切换时让上次打包和提交失效，提交前与后台再次校验目标。已停用的源不能发起新分析。

**回归结果**　先请求 AAPL，再请求 MSFT，让 AAPL 最后返回，最终分析对象仍为 MSFT。

**涉及文件**　[ai-panel.js](../work/client/ui/ai-panel.js) · [ai_research.py](../work/client/ai_research.py)

**回归脚本**　[check-ai-review.cjs](../work/client/check-ai-review.cjs) · [check-ai-review.py](../work/client/check-ai-review.py)

### #32 AI 跟随所选周期与最新输入 · 高

按来源、标的、周期、报价、K 线和持仓范围核验快照，超过 30 秒重新打包。缺数据就请求目标周期，失败时明确提示不足。

**回归结果**　从 1 小时、100 切到 15 分钟、115，发出 15m 和 115。缺 15m 数据时未用日线冒充。

**涉及文件**　[ai-panel.js](../work/client/ui/ai-panel.js) · [ai_research.py](../work/client/ai_research.py)

**回归脚本**　[check-ai-review.cjs](../work/client/check-ai-review.cjs) · [check-ai-review.py](../work/client/check-ai-review.py)

### #33 撤销 AI 操作保留手工改动 · 高

只撤回该次操作改动的项目。用户后来对同一项做过修改时优先保留手工版本。

**回归结果**　撤销 AI 管理自选和清线操作后，后来手加的 MSFT、分组和手绘线仍在。

**涉及文件**　[features.js](../work/client/ui/features.js) · [ai-panel.js](../work/client/ui/ai-panel.js)

**回归脚本**　[check-ai-review.cjs](../work/client/check-ai-review.cjs) · [check-ai-review.py](../work/client/check-ai-review.py)

### #34 组合分析不再截断前 30 笔 · 中

选择全部持仓后，分析正文和数量标签使用同一批持仓，包含已取消自选的仓位。

**回归结果**　31 笔模拟持仓逐笔打包，第 31 笔出现在正文中，标签为 31 仓。

**涉及文件**　[ai_research.py](../work/client/ai_research.py) · [ai-panel.js](../work/client/ui/ai-panel.js)

**回归脚本**　[check-ai-review.cjs](../work/client/check-ai-review.cjs) · [check-ai-review.py](../work/client/check-ai-review.py)

### #35 发送给 AI 的持仓由用户按次选择 · 中

普通问答和快捷快筛默认不带持仓，可单次选当前或全部持仓。隐私模式禁止附带，普通追问不携带先前含持仓的对话。

**回归结果**　普通问答无数量和成本，单次选择发送后恢复默认。隐私模式下组合请求不附带持仓。用户手写内容仍按输入发送。

**涉及文件**　[ai-panel.js](../work/client/ui/ai-panel.js) · [ai_research.py](../work/client/ai_research.py) · [features.js](../work/client/ui/features.js) · [index.html](../work/client/ui/index.html)

**回归脚本**　[check-ai-review.cjs](../work/client/check-ai-review.cjs) · [check-ai-review.py](../work/client/check-ai-review.py)

### #36 本机免密钥模型可以先测试 · 低

按当前表单中的服务和协议判断是否需要密钥，切换到免密钥本地模型时不继承上次服务的要求。

**回归结果**　用模拟 Ollama 响应，在保存前点击测试，无需旧密钥即可得到 OK。

**涉及文件**　[ai-panel.js](../work/client/ui/ai-panel.js) · [ai_research.py](../work/client/ai_research.py)

**回归脚本**　[check-ai-review.cjs](../work/client/check-ai-review.cjs) · [check-ai-review.py](../work/client/check-ai-review.py)

## 市场总览与设置

### #37 指数下钻与 AI 沿用指数本身 · 中

提供内置 Yahoo 来源。标普 500、纳斯达克 100 的摘要、大图及投研入口保持同一代码，旧卡片响应不会替换当前选择。

**回归结果**　模拟卡片分别跳转到 ^GSPC、^NDX，未替换成 SPY 或 QQQ。相关数据源需可用。

**涉及文件**　[market_overview.py](../work/client/market_overview.py) · [overview.js](../work/client/ui/overview.js) · [market_request.py](../work/client/market_request.py)

**回归脚本**　[check-feeds-review.py](../work/client/check-feeds-review.py)

### #38 美股成交额按金额估算排序 · 中

用样本内最新价乘成交量，再按估算结果排序。标题明确说明这是估算值。

**回归结果**　9 万股 × 100 的 900 万排在 10 万股 × 3 的 30 万前。

**涉及文件**　[market_overview.py](../work/client/market_overview.py) · [overview.js](../work/client/ui/overview.js)

**回归脚本**　[check-feeds-review.py](../work/client/check-feeds-review.py)

### #39 振幅榜明确标注样本范围 · 中

合并三类榜单返回的完整样本并去重，显示筛选口径和参与数量，再按振幅选前六。

**回归结果**　A 股第 12 个候选和美股原先未入前六的高振幅样本均可上榜。只代表返回样本。

**涉及文件**　[market_overview.py](../work/client/market_overview.py) · [overview.js](../work/client/ui/overview.js)

**回归脚本**　[check-feeds-review.py](../work/client/check-feeds-review.py)

### #40 停用行情源时保留原标签 · 高

保留来源、代码和周期，显示恢复入口，关闭旧订阅。限制关闭最后可用源，也兼容历史全停用配置。

**回归结果**　沪深 600519 停用后仍保留 600519。重启模拟、分屏和恢复测试通过，没有改成币安代码。

**涉及文件**　[features.js](../work/client/ui/features.js) · [app.js](../work/client/ui/app.js) · [market_request.py](../work/client/market_request.py)

**回归脚本**　[check-settings-review.cjs](../work/client/check-settings-review.cjs) · [check-settings-review.py](../work/client/check-settings-review.py)

### #41 恢复内置源只影响已移除项 · 中

只恢复已移除的内置源，保留其他来源的自定义设置及启停状态。

**回归结果**　恢复 Kraken 后，沪深仍使用东财前复权，OKX 仍停用。

**涉及文件**　[market_request.py](../work/client/market_request.py) · [features.js](../work/client/ui/features.js)

**回归脚本**　[check-settings-review.cjs](../work/client/check-settings-review.cjs) · [check-settings-review.py](../work/client/check-settings-review.py)

### #42 外汇和加密指数可改名保存 · 中

编辑已有来源时保留适配器、分组和可选周期，补齐缺失的类型选项。

**回归结果**　外汇和加密市占率来源分别改名保存，重新读取后类型和周期保持一致。

**涉及文件**　[market_request.py](../work/client/market_request.py) · [features.js](../work/client/ui/features.js)

**回归脚本**　[check-settings-review.cjs](../work/client/check-settings-review.cjs) · [check-settings-review.py](../work/client/check-settings-review.py)

### #43 钉钉测试与保存分离 · 中

用表单参数单独发送测试，只有用户点保存才会修改当前机器人配置。

**回归结果**　模拟测试成功及失败两种情况，前后配置文件逐字节相同。未发送真实消息。

**涉及文件**　[market_request.py](../work/client/market_request.py) · [features.js](../work/client/ui/features.js)

**回归脚本**　[check-settings-review.cjs](../work/client/check-settings-review.cjs) · [check-settings-review.py](../work/client/check-settings-review.py)

### #44 更新 Alpaca 凭据无需重启 · 中

保存或清除自定义账户时重新选择凭据文件，不再沿用进程自动找到的旧路径。保留启动时明确配置的环境变量优先级。

**回归结果**　模拟从 paper 文件切换自定义账户，再清除并回退。下一次读取已使用对应凭据。

**涉及文件**　[market_request.py](../work/client/market_request.py)

**回归脚本**　[check-settings-review.cjs](../work/client/check-settings-review.cjs) · [check-settings-review.py](../work/client/check-settings-review.py)
