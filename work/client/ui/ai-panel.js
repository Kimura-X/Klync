'use strict';

/* ============ Klync · AI Berkshire 投研抽屉 & 免 Key 工具箱 ============ */
let aiOpen = false;
let aiWide = false;
let aiTab = 'chat'; // 'chat' | 'reports' | 'tools'
let aiPlugin = null;
let aiContextTarget = null; // { source, symbol, name }
let aiPacked = null;
let aiPacking = false;
let aiPackVersion = 0;
let aiTargetVersion = 0;
let aiSendVersion = 0;
let aiPositionScope = 'none';
let aiSelectedSkill = null;
let aiMessages = []; // [{ role:'user'|'assistant', text, reasoning, skill, model, tools, masters, reportId, status, error }]
let aiActiveTaskId = null;
let aiPollTimer = null;
let aiReports = [];
let aiViewingReport = null;
let aiReportFilterCurrent = false;
let aiShowRawPacked = false;
let aiSkillMenuOpen = false;
let aiAutoFollow = true;
let aiSymPickerOpen = false;
let aiSymFilter = '';
const aiThreadCache = new Map(); // "source:symbol" -> { messages, packed }
const aiExecutedActions = new Set(); // action.id -> ensure each Copilot action runs strictly once

const AI_STOCK_PRESETS = [
  { label: '⚡ 默认快筛', skill: '__default__', prompt: '' },
  { label: '🧠 四大师会诊', skill: 'investment-team', prompt: '请四位大师并行独立分析，最后由 Team Lead 给出综合裁决、估值安全边际与决策清单。' },
  { label: '🏰 护城河与商业模式', skill: 'dyp-ask', prompt: '从商业模式、护城河持续性和竞争格局角度分析这家公司：它赚的是什么钱？10年后还在吗？' },
  { label: '💰 估值与10年IRR', skill: 'investment-research-lite', prompt: '重点评估当前估值贵不贵：请调用 financial_rigor 和 terminal_value 推演保守/中性/乐观三档10年IRR与安全边际。' },
  { label: '📊 近5年财报排雷', skill: 'financial-data', prompt: '拆解近5年营收、净利润、毛利率、ROE与现金流质量，指出最值得警惕的财务隐患。' },
  { label: '⚠️ 最大下行风险', skill: 'investment-checklist', prompt: '用芒格反向思维列出3个最可能导致本金永久损失的风险点，以及对应的证伪指标。' },
  { label: '💼 发送全部持仓并分析', skill: 'portfolio-review', prompt: '结合我的本地持仓成本、浮盈亏和整体仓位，给出客观的风险评估与后续跟踪建议。', includePortfolio: true },
];

const AI_MACRO_PRESETS = [
  { label: '⚡ 综合快诊', skill: '__default__', prompt: '' },
  { label: '📈 趋势与支撑阻力', skill: 'investment-research-lite', prompt: '结合打包的K线数据与均线/RSI/量比，客观分析当前趋势结构、关键支撑阻力位及多空转换条件。' },
  { label: '🌊 宏观与市占率面', skill: 'news-pulse', prompt: '结合当前加密总市值(TOTAL)、BTC.D/ETH.D/稳定币市占率与宏观环境，分析当前资金所处周期位置。' },
  { label: '⚖️ 多空情景与风控', skill: 'investment-research-lite', prompt: '分别给出未来1-3个月看涨情景、看跌情景的触发条件、概率权重与仓位风控边界。' },
  { label: '💼 发送全部持仓并分析', skill: 'portfolio-review', prompt: '结合我的本地持仓与成本线，评估当前盈亏比与仓位风险。', includePortfolio: true },
];

function aiEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function aiRenderMarkdown(src) {
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  let html = '';
  let inCode = false, codeBuf = [];
  let inList = false, listTag = 'ul';
  let inTable = false, tableRows = [];

  const inline = txt => {
    let t = aiEsc(txt);
    t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
    t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    t = t.replace(/(★{1,5})/g, '<span class="ai-stars">$1</span>');
    return t;
  };
  const flushList = () => { if (inList) { html += `</${listTag}>`; inList = false; } };
  const flushTable = () => {
    if (!inTable || !tableRows.length) { inTable = false; tableRows = []; return; }
    const parseRow = r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    const head = parseRow(tableRows[0]);
    const body = tableRows.slice(1).filter(r => !/^[\s|:\-]+$/.test(r)).map(parseRow);
    html += '<div class="ai-table-wrap"><table class="ai-table"><thead><tr>' +
      head.map(c => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' +
      body.map(r => '<tr>' + r.map(c => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') +
      '</tbody></table></div>';
    inTable = false; tableRows = [];
  };

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      flushList(); flushTable();
      if (inCode) {
        html += '<pre class="ai-code"><code>' + aiEsc(codeBuf.join('\n')) + '</code></pre>';
        inCode = false; codeBuf = [];
      } else {
        inCode = true; codeBuf = [];
      }
      continue;
    }
    if (inCode) { codeBuf.push(line); continue; }
    if (line.trim().startsWith('|') && line.includes('|', 1)) {
      flushList(); inTable = true; tableRows.push(line.trim()); continue;
    }
    flushTable();
    const s = line.trim();
    if (!s) { flushList(); continue; }
    if (/^---+$/.test(s)) { flushList(); html += '<hr class="ai-hr">'; continue; }
    const hm = s.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      flushList();
      const lvl = Math.min(4, hm[1].length);
      html += `<h${lvl + 1} class="ai-h${lvl}">${inline(hm[2])}</h${lvl + 1}>`;
      continue;
    }
    if (s.startsWith('>')) {
      flushList();
      html += `<blockquote class="ai-quote">${inline(s.replace(/^>\s?/, ''))}</blockquote>`;
      continue;
    }
    const ulm = s.match(/^[-*•]\s+(.+)$/);
    if (ulm) {
      if (!inList || listTag !== 'ul') { flushList(); inList = true; listTag = 'ul'; html += '<ul class="ai-list">'; }
      html += `<li>${inline(ulm[1])}</li>`;
      continue;
    }
    const olm = s.match(/^\d+\.\s+(.+)$/);
    if (olm) {
      if (!inList || listTag !== 'ol') { flushList(); inList = true; listTag = 'ol'; html += '<ol class="ai-list">'; }
      html += `<li>${inline(olm[1])}</li>`;
      continue;
    }
    flushList();
    html += `<p class="ai-p">${inline(s)}</p>`;
  }
  if (inCode) html += '<pre class="ai-code"><code>' + aiEsc(codeBuf.join('\n')) + '</code></pre>';
  flushList(); flushTable();
  return html;
}

function isAIConfigured(cfg = aiPlugin?.config) {
  if (!cfg) return false;
  const hasModel = Boolean(cfg.fastModel || cfg.deepModel);
  if (cfg.requiresKey === false) return Boolean(cfg.baseUrl && hasModel);
  return Boolean(cfg.hasApiKey && hasModel);
}
window.isAIConfigured = isAIConfigured;

function syncAIReadyState() {
  const ready = isAIConfigured();
  document.documentElement.classList.toggle('ai-configured', ready);
  if (typeof syncMenuBarNow === 'function') syncMenuBarNow();
  return ready;
}

async function ensureAIPlugin(force = false, silent = false) {
  if (aiPlugin && !force) {
    syncAIReadyState();
    return aiPlugin;
  }
  try {
    aiPlugin = await backendCall({ op: 'ai_plugin_status' });
    if (!aiSelectedSkill) aiSelectedSkill = aiPlugin?.config?.defaultSkill || 'investment-research-lite';
    syncAIReadyState();
  } catch (e) {
    if (!silent) notify('加载 AI Berkshire 插件信息失败：' + e.message);
  }
  return aiPlugin;
}

function gatherPortfolioSnapshot() {
  if (!workspace?.positions || workspace.appearance?.privacyMode) return [];
  const out = [];
  const assets = window.watchAndPositionAssets?.() || Object.keys(workspace.positions).map(key => {
    const sep = key.indexOf(':');
    return { source: key.slice(0, sep), symbol: key.slice(sep + 1) };
  });
  for (const asset of assets) {
    const m = typeof calcPositionMetrics === 'function' ? calcPositionMetrics(asset) : null;
    if (!m) continue;
    out.push({
      symbol: asset.symbol,
      source: asset.source,
      name: assetDisplayName(asset),
      currency: m.currency,
      qty: m.qty,
      cost: m.cost,
      price: m.price,
      totalPnl: m.totalPnl !== null ? Number(m.totalPnl.toFixed(2)) : null,
      totalPct: m.totalPct !== null ? Number(m.totalPct.toFixed(2)) : null,
    });
  }
  return out;
}

function buildContextPayload(target, positionScope = 'none') {
  const src = target?.source || view?.source || 'binance';
  const sym = (target?.symbol || view?.symbol || 'ETH/USDT').toUpperCase();
  const name = target?.name || assetDisplayName({ source: src, symbol: sym }) || '';
  const per = (view && view.source === src && view.symbol === sym) ? (view.period || period || '1d') : '1d';
  const key = src + ':' + sym;
  const q = quoteBook.get(key) || {};
  const cached = window.getCachedBars?.(src, sym, per);
  const bars = Array.isArray(cached?.bars) ? cached.bars.slice(-120) : [];
  const shareAll = !workspace?.appearance?.privacyMode && (positionScope === 'all' || positionScope === true);
  const shareCurrent = !workspace?.appearance?.privacyMode && (shareAll || positionScope === 'current');
  const pos = shareCurrent ? workspace?.positions?.[key] : null;
  return {
    source: src,
    symbol: sym,
    name,
    period: per,
    quote: Number.isFinite(q.price) ? { price: q.price, change: q.change, session: q.session || '', regPrice: q.regPrice } : {},
    position: pos && Number(pos.qty) > 0 ? { qty: Number(pos.qty), cost: Number(pos.cost) || 0 } : null,
    portfolio: shareAll ? gatherPortfolioSnapshot() : [],
    watchlist: (workspace?.watch || []).slice(0, 60).map(a => ({ source: a.source, symbol: a.symbol, name: a.name || assetDisplayName(a) || '' })),
    watchGroups: (workspace?.watchGroups || []).map(g => ({ id: g.id, name: g.name, members: (g.members || []).slice(0, 40) })),
    bars,
  };
}

function aiPackIsCurrent(pack, context) {
  const age = Date.now() - pack?.packedAt;
  return age >= 0 && age < 30000 && aiTargetKey(pack) === aiTargetKey(context)
    && pack.period === context.period && (pack.price ?? null) === (context.quote?.price ?? null);
}

function resetAITarget() {
  if (aiActiveTaskId) stopActiveAITask();
  aiTargetVersion++;
  aiPackVersion++;
  aiSendVersion++;
  aiPositionScope = 'none';
  aiPacking = false;
  aiPacked = null;
}

async function packCurrentContext() {
  if (!aiContextTarget || !markets[aiContextTarget.source]) return null;
  const version = ++aiPackVersion;
  // Drawer previews and clipboard exports never include the one-off portfolio permission.
  const payload = buildContextPayload(aiContextTarget);
  aiPacking = true;
  renderAIDrawer();
  try {
    const pack = await backendCall({ op: 'ai_pack_context', ...payload });
    if (version !== aiPackVersion || aiTargetKey(pack) !== aiTargetKey(aiContextTarget)) return null;
    if (payload.period !== buildContextPayload(aiContextTarget).period) return null;
    aiPacked = pack;
  } catch (e) {
    if (version === aiPackVersion) aiPacked = null;
  } finally {
    if (version === aiPackVersion) {
      aiPacking = false;
      if (aiOpen) renderAIDrawer();
    }
  }
  return aiPacked;
}

function aiTargetKey(t) {
  return t && t.source && t.symbol ? (t.source + ':' + String(t.symbol).toUpperCase()) : '';
}

function saveCurrentAIThread() {
  const k = aiTargetKey(aiContextTarget);
  if (k) aiThreadCache.set(k, { messages: aiMessages, packed: aiPacked });
}

async function switchAIContextTarget(nextTarget, options = {}) {
  if (!nextTarget?.symbol) return;
  const resolved = {
    source: nextTarget.source || view?.source || 'binance',
    symbol: String(nextTarget.symbol).toUpperCase(),
    name: nextTarget.name || assetDisplayName(nextTarget) || '',
  };
  const nextKey = aiTargetKey(resolved);
  const curKey = aiTargetKey(aiContextTarget);
  if (nextKey === curKey && aiPackIsCurrent(aiPacked, buildContextPayload(resolved))) {
    if (aiOpen) renderAIDrawer();
    return;
  }
  saveCurrentAIThread();
  if (nextKey !== curKey) resetAITarget();
  aiContextTarget = resolved;
  aiShowRawPacked = false;
  aiSymPickerOpen = false;
  const cached = aiThreadCache.get(nextKey);
  if (cached) {
    aiMessages = cached.messages || [];
    aiPacked = aiPackIsCurrent(cached.packed, buildContextPayload(resolved)) ? cached.packed : null;
  } else {
    aiMessages = [];
    aiPacked = null;
  }
  if (aiOpen) renderAIDrawer();
  if (!aiPacked && aiOpen && !options.skipPack) {
    if (await packCurrentContext()) saveCurrentAIThread();
  }
}

window.syncAIWithActiveAsset = (source, symbol, name) => {
  if (!aiOpen || !aiAutoFollow || !source || !symbol) return;
  // 若当前正在流式生成报告，不中途打断用户当前对话
  if (aiActiveTaskId) return;
  switchAIContextTarget({ source, symbol, name: name || assetDisplayName({ source, symbol }) || '' });
};

function isAIDrawerOpen() { return aiOpen; }
window.isAIDrawerOpen = isAIDrawerOpen;
function isAIFullscreen() { return Boolean(aiOpen && aiWide); }
window.isAIFullscreen = isAIFullscreen;

function closeAIDrawer() {
  saveCurrentAIThread();
  aiPositionScope = 'none';
  aiOpen = false;
  aiSkillMenuOpen = false;
  aiSymPickerOpen = false;
  const el = $('ai-drawer');
  if (el) el.hidden = true;
  document.querySelector('.shell')?.classList.remove('ai-open', 'ai-wide');
  if ($('ai-btn')) $('ai-btn').setAttribute('aria-pressed', 'false');
  if (typeof renderTabBar === 'function') renderTabBar();
  requestAnimationFrame(() => { chart?.resize?.(); resizeMultiGrid?.(); });
}
window.closeAIDrawer = closeAIDrawer;

async function openAIDrawer(target = null, options = {}) {
  const autoRun = Boolean(options.autoRun);
  const presetSkill = options.skill || null;
  const presetQuestion = options.question || '';
  const openTab = options.tab || (autoRun ? 'chat' : null);

  const resolved = target && target.symbol
    ? { source: target.source || view?.source || 'binance', symbol: target.symbol.toUpperCase(), name: target.name || assetDisplayName(target) || '' }
    : { source: view?.source || 'binance', symbol: (view?.symbol || 'ETH/USDT').toUpperCase(), name: view ? assetDisplayName(view) : '' };

  if (aiTargetKey(aiContextTarget) !== aiTargetKey(resolved)) {
    saveCurrentAIThread();
    resetAITarget();
    aiContextTarget = resolved;
    const cached = aiThreadCache.get(aiTargetKey(resolved));
    aiMessages = cached?.messages || [];
    aiPacked = cached?.packed || null;
    aiShowRawPacked = false;
    aiSymPickerOpen = false;
  }

  aiOpen = true;
  if (openTab) aiTab = openTab;
  const el = $('ai-drawer');
  if (el) el.hidden = false;
  const shell = document.querySelector('.shell');
  if (shell) {
    shell.classList.add('ai-open');
    shell.classList.toggle('ai-wide', aiWide);
  }
  if ($('ai-btn')) $('ai-btn').setAttribute('aria-pressed', 'true');
  if (typeof renderTabBar === 'function') renderTabBar();
  requestAnimationFrame(() => { chart?.resize?.(); resizeMultiGrid?.(); });

  const version = aiTargetVersion;
  await ensureAIPlugin();
  if (version !== aiTargetVersion || !aiOpen) return;
  if (presetSkill) aiSelectedSkill = presetSkill;
  renderAIDrawer();

  if (aiTab === 'reports') {
    await refreshAIReports();
    return;
  }
  if (!isAIConfigured() || aiTab === 'tools') return;

  // 预览只含行情与财报。持仓范围在用户发送时单独选择。
  if (!aiPackIsCurrent(aiPacked, buildContextPayload(resolved))) {
    aiPacked = null;
    await packCurrentContext();
    if (version !== aiTargetVersion || !aiOpen) return;
  }

  if (autoRun) {
    const sk = presetSkill || aiPlugin?.config?.defaultSkill || 'investment-research-lite';
    aiPositionScope = 'none';
    await sendAIQuestion(presetQuestion, { skill: sk });
  }
}
window.openAIDrawer = openAIDrawer;

function stopActiveAITask() {
  aiSendVersion++;
  if (!aiActiveTaskId) return;
  const tid = aiActiveTaskId;
  aiActiveTaskId = null;
  clearTimeout(aiPollTimer);
  aiPollTimer = null;
  backendCall({ op: 'ai_cancel_task', taskId: tid }).catch(() => {});
  const last = aiMessages.at(-1);
  if (last && last.role === 'assistant' && last.status === 'running') {
    last.status = 'cancelled';
  }
  renderAIDrawer();
}

async function sendAIQuestion(question, opts = {}) {
  if (aiActiveTaskId) stopActiveAITask();
  const version = ++aiSendVersion;
  await ensureAIPlugin();
  if (version !== aiSendVersion) return;
  if (!aiContextTarget || !markets[aiContextTarget.source]) {
    notify(aiContextTarget ? unavailableSourceMessage(aiContextTarget) : '请先选择标的');
    return;
  }
  const cfg = aiPlugin?.config;
  if (cfg && cfg.requiresKey !== false && !cfg.hasApiKey) {
    openAISettingsModal();
    notify('请先配置你的大模型 API Key');
    return;
  }

  const skillId = opts.skill === '__default__' || !opts.skill
    ? (aiSelectedSkill || cfg?.defaultSkill || 'investment-research-lite')
    : opts.skill;
  const skillMeta = (aiPlugin?.skills || []).find(s => s.id === skillId);
  const displayQ = question || `使用「${skillMeta?.name || skillId}」全面分析 ${aiContextTarget?.name || aiContextTarget?.symbol || ''}`;

  const requestedScope = opts.positionScope || (opts.includePortfolio ? 'all' : aiPositionScope);
  const scope = workspace?.appearance?.privacyMode ? 'none' : requestedScope;
  aiPositionScope = 'none';
  if ((opts.includePortfolio || opts.positionScope) && scope === 'none') {
    notify('隐私模式已开启，未发送任何持仓。');
    return;
  }
  // Don't replay a portfolio response in the history of a later ordinary question.
  const priorHistory = opts.fresh
    ? []
    : aiMessages.filter(m => !m.sharedPosition && m.text && (m.role === 'user' || m.status === 'done')).slice(-6).map(m => ({ role: m.role, content: m.text }));

  aiMessages.push({ role: 'user', text: displayQ, skill: skillId, sharedPosition: scope !== 'none' });
  const assistantMsg = {
    role: 'assistant', text: '', reasoning: '', skill: skillId, model: '',
    tools: [], masters: [], reportId: null, status: 'running', error: null, sharedPosition: scope !== 'none',
  };
  aiMessages.push(assistantMsg);
  renderAIDrawer(true, true);

  try {
    const context = buildContextPayload(aiContextTarget, scope);
    const packedToUse = scope === 'none' && aiPackIsCurrent(aiPacked, context) ? aiPacked : null;
    aiPackVersion++;
    aiPacking = false;
    if (!packedToUse) aiPacked = null;
    const startRes = await backendCall({
      op: 'ai_start_task',
      skill: skillId,
      question: question || '',
      context,
      packed: packedToUse,
      history: priorHistory,
      deep: Boolean(opts.deep),
    });
    if (version !== aiSendVersion) {
      assistantMsg.status = 'cancelled';
      backendCall({ op: 'ai_cancel_task', taskId: startRes.taskId }).catch(() => {});
      return;
    }
    aiActiveTaskId = startRes.taskId;
    assistantMsg.model = startRes.model || '';
    renderAIDrawer(true, true);
    pollAITaskLoop(startRes.taskId, assistantMsg, 0, 0);
  } catch (e) {
    assistantMsg.status = 'error';
    assistantMsg.error = e.message;
    renderAIDrawer(true);
  }
}

function pollAITaskLoop(taskId, msg, offset, rOffset) {
  if (aiActiveTaskId !== taskId) return;
  aiPollTimer = setTimeout(async () => {
    if (aiActiveTaskId !== taskId) return;
    try {
      const res = await backendCall({ op: 'ai_poll_task', taskId, offset, rOffset });
      if (aiActiveTaskId !== taskId) return;
      if (res.delta) msg.text += res.delta;
      if (res.rDelta) msg.reasoning += res.rDelta;
      if (Array.isArray(res.tools)) msg.tools = res.tools;
      if (Array.isArray(res.actions) && res.actions.length) {
        msg.actions = msg.actions || [];
        for (const act of res.actions) {
          if (!act?.id || aiExecutedActions.has(act.id)) continue;
          aiExecutedActions.add(act.id);
          const execRes = window.executeKlyncAIAction?.(act) || { ok: false, error: '工作区未就绪' };
          msg.actions.push({ ...act, ...execRes, undone: false });
        }
      }
      if (Array.isArray(res.masters)) msg.masters = res.masters;
      let packedUpdated = false;
      if (res.packed && !msg.sharedPosition && !aiPacked
          && aiTargetKey(res.packed) === aiTargetKey(aiContextTarget)
          && res.packed.period === buildContextPayload(aiContextTarget).period) {
        aiPacked = res.packed;
        packedUpdated = true;
      }
      if (res.reportId) msg.reportId = res.reportId;

      if (res.status === 'done' || res.status === 'error' || res.status === 'cancelled') {
        msg.status = res.status;
        msg.error = res.error || null;
        aiActiveTaskId = null;
        renderAIDrawer(true);
        return;
      }
      if (packedUpdated) renderAIDrawer(true);
      else renderAIThreadOnly(true);
      pollAITaskLoop(taskId, msg, res.offset || offset, res.rOffset || rOffset);
    } catch (e) {
      if (aiActiveTaskId !== taskId) return;
      msg.status = 'error';
      msg.error = e.message;
      aiActiveTaskId = null;
      renderAIDrawer(true);
    }
  }, 120);
}

async function refreshAIReports() {
  try {
    const sym = aiReportFilterCurrent ? (aiContextTarget?.symbol || '') : '';
    const res = await backendCall({ op: 'ai_list_reports', symbol: sym });
    aiReports = Array.isArray(res?.items) ? res.items : [];
  } catch {
    aiReports = [];
  }
  if (aiOpen) renderAIDrawer();
}

/* ============ 嵌入「工作台设置」的两个独立标签页：AI 配置 / AI 插件 ============ */
function openAISettingsModal(tab = 'ai_config') {
  const validTab = typeof tab === 'string' && ['chart', 'sources', 'dingtalk', 'ai_config', 'ai_plugins'].includes(tab) ? tab : 'ai_config';
  if (typeof settingsPanel === 'function') settingsPanel(validTab);
}
window.openAISettingsModal = openAISettingsModal;

async function renderAIConfigTab(body) {
  body.replaceChildren(element('p', '正在读取本机 AI 配置…', 'hint'));
  await ensureAIPlugin(true);
  if (!body.isConnected) return;
  body.replaceChildren();
  let cfg = aiPlugin?.config || {};
  const presets = cfg.presets || {};

  sectionTitle(body, '大模型 API 配置', '密钥仅存本机 ~/.config/klinechart (0600)');
  if (cfg.invalidService) body.append(element('p', '原有服务地址或协议无效，已停用该连接。请核对地址并重新填写密钥。', 'hint'));
  const providerChoices = Object.fromEntries(Object.entries(presets).map(([k, v]) => [k, v.label]));
  const providerSel = dropdown(providerChoices, cfg.provider || 'deepseek', val => {
    const p = presets[val];
    if (!p) return;
    protoSel.value = p.protocol;
    baseIn.value = p.baseUrl || '';
    resetServiceFields();
    fastIn.reset(p.fastModel || '');
    deepIn.reset(p.deepModel || '');
    fetchStatus.textContent = needsKey() ? '填好 Base URL 与 Key 后点右侧拉取' : '本地模型可直接拉取或测试';
  });
  const protoSel = dropdown({
    openai_compat: 'OpenAI 兼容 (/chat/completions)',
    anthropic: 'Anthropic Claude (/v1/messages)',
    gemini: 'Google Gemini API',
  }, cfg.protocol || 'openai_compat', () => resetServiceFields());
  const baseIn = element('input'); baseIn.value = cfg.baseUrl || ''; baseIn.placeholder = 'https://api.deepseek.com/v1';
  const keyIn = element('input'); keyIn.type = 'password'; keyIn.autocomplete = 'off';
  const normalizeBase = value => String(value || '').trim().replace(/\/+$/, '');
  const hasSavedKeyHere = () => cfg.hasApiKey && cfg.provider === providerSel.value
    && cfg.protocol === protoSel.value && normalizeBase(cfg.baseUrl) === normalizeBase(baseIn.value);
  function needsKey() {
    if (protoSel.value !== 'openai_compat') return true;
    if (presets[providerSel.value]?.requiresKey === false) return false;
    try {
      return !['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseIn.value).hostname);
    } catch { return true; }
  }
  function updateKeyHint() {
    keyIn.placeholder = hasSavedKeyHere() ? ('已保存：' + cfg.apiKeyMask + '（留空保持不变）')
      : needsKey() ? '请填写当前服务的 API Key' : '本地模型无需 API Key';
  }
  updateKeyHint();

  let fetchedModels = [];
  let fetchVersion = 0;
  function resetServiceFields() {
    fetchVersion++;
    keyIn.value = '';
    updateKeyHint();
    fetchedModels = [];
    fastIn.reset(fastIn.value);
    deepIn.reset(deepIn.value);
    fetchBtn.disabled = false;
    fetchBtn.textContent = '拉取可用模型';
    fetchStatus.textContent = '地址或协议已改变，请重新拉取模型';
  }
  baseIn.oninput = resetServiceFields;
  function makeModelControl(initialVal, placeholder) {
    const wrap = element('div', undefined, 'ai-model-ctl');
    const inp = element('input');
    inp.value = initialVal || '';
    inp.placeholder = placeholder;
    const sel = element('select');
    sel.hidden = true;
    sel.onchange = () => { inp.value = sel.value; };
    let manual = false;
    const toggleBtn = button('✎', () => {
      manual = !manual;
      syncView();
      if (manual) inp.focus();
    }, 'ai-mini-btn');
    toggleBtn.title = '切换下拉选择 / 手动输入模型名';
    toggleBtn.hidden = true;

    const syncView = () => {
      if (!fetchedModels.length || manual) {
        inp.hidden = false;
        sel.hidden = true;
        toggleBtn.textContent = fetchedModels.length ? '▾' : '✎';
        toggleBtn.title = fetchedModels.length ? '切换为已拉取的模型下拉列表' : '手动输入';
      } else {
        inp.hidden = true;
        sel.hidden = false;
        toggleBtn.textContent = '✎';
        toggleBtn.title = '切换为手动输入模型名';
      }
      toggleBtn.hidden = !fetchedModels.length;
    };

    const populate = (models, preferDefault = false) => {
      sel.replaceChildren();
      const cur = inp.value.trim();
      const list = cur && !models.includes(cur) ? [cur, ...models] : [...models];
      for (const id of list) {
        const opt = element('option', id);
        opt.value = id;
        sel.append(opt);
      }
      if (cur && list.includes(cur)) {
        sel.value = cur;
      } else if (list.length && preferDefault) {
        sel.value = list[0];
        inp.value = list[0];
      }
      manual = false;
      syncView();
    };

    const reset = val => { inp.value = val || ''; sel.replaceChildren(); manual = false; syncView(); };
    wrap.append(inp, sel, toggleBtn);
    return { wrap, get value() { return (sel.hidden ? inp.value : sel.value).trim(); }, set value(v) { inp.value = v || ''; if (!sel.hidden && fetchedModels.includes(v)) sel.value = v; }, populate, reset };
  }

  const fastIn = makeModelControl(cfg.fastModel || '', '快速模型（日常快筛/追问）');
  const deepIn = makeModelControl(cfg.deepModel || '', '深度模型（四大师会诊/深度研报）');

  const fetchRow = element('div', undefined, 'ai-fetch-row');
  const fetchStatus = element('span', '填好 Base URL 与 Key 后点右侧拉取', 'ai-fetch-status');
  const fetchBtn = button('拉取可用模型', () => doFetchModels(false), 'ai-mini-btn');
  fetchRow.append(fetchStatus, fetchBtn);

  async function doFetchModels(silent = false) {
    const baseVal = baseIn.value.trim();
    const keyVal = keyIn.value.trim();
    if (!baseVal && protoSel.value === 'openai_compat') {
      if (!silent) fetchStatus.textContent = '请先填写 Base URL';
      return;
    }
    if (!keyVal && !hasSavedKeyHere() && needsKey()) {
      if (!silent) fetchStatus.textContent = '请先填写 API Key';
      return;
    }
    const version = ++fetchVersion;
    fetchBtn.disabled = true;
    fetchBtn.textContent = '拉取中…';
    fetchStatus.textContent = '正在请求 /models 列表…';
    try {
      const r = await backendCall({
        op: 'ai_list_models',
        provider: providerSel.value,
        protocol: protoSel.value,
        baseUrl: baseVal,
        apiKey: keyVal,
      });
      if (!body.isConnected || version !== fetchVersion) return;
      fetchedModels = Array.isArray(r.models) ? r.models : [];
      fastIn.populate(fetchedModels, !fastIn.value);
      deepIn.populate(fetchedModels, !deepIn.value);
      fetchStatus.className = 'ai-fetch-status is-ok';
      fetchStatus.textContent = `✓ 已拉取 ${fetchedModels.length} 个模型，可直接下拉选择`;
    } catch (e) {
      if (!body.isConnected || version !== fetchVersion) return;
      if (!silent) { fetchStatus.className = 'ai-fetch-status is-err'; fetchStatus.textContent = '✗ ' + e.message; }
      else { fetchStatus.className = 'ai-fetch-status'; fetchStatus.textContent = '可点击右侧手动拉取模型列表'; }
    } finally {
      if (body.isConnected && version === fetchVersion) {
        fetchBtn.disabled = false;
        fetchBtn.textContent = '刷新模型';
      }
    }
  }

  row(body, '服务商预设', providerSel);
  row(body, '接口协议', protoSel);
  row(body, 'Base URL', baseIn);
  row(body, 'API Key', keyIn);
  body.append(element('p', '更换服务商、协议或地址后，旧密钥不会沿用。保存新服务会替换当前配置。', 'hint'));
  row(body, '可用模型', fetchRow);
  row(body, '快速模型', fastIn.wrap);
  row(body, '深度模型', deepIn.wrap);

  if (cfg.hasApiKey || !needsKey()) {
    doFetchModels(true);
  }

  const feedback = element('p', '', 'hint');
  feedback.setAttribute('role', 'status');
  const setFeedback = (txt, tone = '') => {
    feedback.className = 'hint' + (tone ? ' is-' + tone : '');
    feedback.textContent = txt;
  };
  const testBtn = button('测试连接', async () => {
    testBtn.disabled = true; setFeedback('正在 ping 大模型接口…');
    try {
      const r = await backendCall({
        op: 'ai_test_config',
        provider: providerSel.value, protocol: protoSel.value, baseUrl: baseIn.value.trim(),
        apiKey: keyIn.value.trim(), fastModel: fastIn.value, deepModel: deepIn.value,
      });
      setFeedback(`✓ 连接成功（${r.model} · ${r.ms}ms · 回复: ${r.reply}）`, 'ok');
    } catch (e) {
      setFeedback('✗ ' + e.message, 'err');
    } finally { testBtn.disabled = false; }
  });
  const saveBtn = button('保存 AI 配置', async () => {
    saveBtn.disabled = true;
    try {
      const r = await backendCall({
        op: 'ai_save_config',
        provider: providerSel.value, protocol: protoSel.value, baseUrl: baseIn.value.trim(),
        apiKey: keyIn.value.trim(), fastModel: fastIn.value, deepModel: deepIn.value,
      });
      cfg = aiPlugin.config = r.config;
      syncAIReadyState();
      keyIn.value = '';
      updateKeyHint();
      setFeedback(isAIConfigured() ? '✓ AI 配置已保存到本机' : '已保存配置。请填写当前服务的密钥和模型以启用 AI。', 'ok');
      if (aiOpen) {
        renderAIDrawer();
        if (isAIConfigured() && !aiPacked && aiContextTarget) packCurrentContext();
      }
    } catch (e) {
      setFeedback('✗ ' + e.message, 'err');
    } finally { saveBtn.disabled = false; }
  }, 'primary');
  const clearKeyBtn = button('清除 Key', async () => {
    const r = await backendCall({ op: 'ai_save_config', clearApiKey: true });
    cfg = aiPlugin.config = r.config;
    syncAIReadyState();
    keyIn.value = ''; updateKeyHint();
    setFeedback('已清除本地保存的 API Key');
    if (aiOpen) renderAIDrawer();
  }, 'danger');
  actions(body, saveBtn, testBtn, clearKeyBtn);
  body.append(feedback);
}
window.renderAIConfigTab = renderAIConfigTab;

async function renderAIPluginsTab(body) {
  body.replaceChildren(element('p', '正在加载已安装 AI 插件…', 'hint'));
  await ensureAIPlugin(true);
  if (!body.isConnected) return;
  body.replaceChildren();
  const cfg = aiPlugin?.config || {};

  sectionTitle(body, '已安装 AI 插件', '1 个插件 · 支持独立热更新与后续扩展');

  const card = element('div', undefined, 'ai-plugin-card');
  const top = element('div', undefined, 'ai-plugin-head');
  const titleWrap = element('div', undefined, 'ai-plugin-title-wrap');
  titleWrap.append(
    element('strong', 'AI Berkshire 价值投研包', 'ai-plugin-name'),
    element('span', aiPlugin?.source === 'override' ? '已热更新' : '随包内置', 'ai-plugin-tag'),
  );
  top.append(titleWrap, element('span', 'xbtlin/ai-berkshire · MIT', 'ai-plugin-repo'));
  card.append(top);

  const metaP = element('p',
    `版本 ${aiPlugin?.sha || '—'} · ${aiPlugin?.skillsCount || 0} 个 Skills · ${aiPlugin?.toolsCount || 0} 个 Python 工具` +
    (aiPlugin?.syncedAt ? ` · 同步于 ${aiPlugin.syncedAt.replace('T', ' ').replace('Z', ' UTC')}` : ''),
    'hint');
  card.append(metaP);

  const skillChoices = Object.fromEntries((aiPlugin?.skills || []).map(s => [s.id, `${s.category} · ${s.name} (${s.id})`]));
  const defSkillSel = dropdown(skillChoices, cfg.defaultSkill || 'investment-research-lite', async val => {
    try {
      const r = await backendCall({ op: 'ai_save_config', defaultSkill: val });
      aiPlugin.config = r.config;
      aiSelectedSkill = val;
      notify('已切换默认快捷 Skill');
      if (aiOpen) renderAIDrawer();
    } catch (e) { notify(e.message); }
  });
  row(card, '默认快捷 Skill', defSkillSel);

  const upFeedback = element('p', '只增量拉取上游 skills/ 与 tools/ 变更文件（约几百 KB），绝不下载 250MB 历史报告。', 'hint');
  const updateBtn = button('🔄 拉取 GitHub 最新 Skills & Tools', async () => {
    updateBtn.disabled = true; upFeedback.textContent = '正在连接 GitHub 检查差异并增量下载…';
    try {
      const r = await backendCall({ op: 'ai_plugin_update' });
      aiPlugin = r.status;
      upFeedback.textContent = r.downloadedCount > 0
        ? `✓ 更新成功！拉取 ${r.downloadedCount} 个变更文件（${r.downloadedKB} KB），当前 ${aiPlugin.sha}`
        : `✓ 已是最新版本（${aiPlugin.sha}，无需下载）`;
      renderAIPluginsTab(body);
      if (aiOpen) renderAIDrawer();
    } catch (e) {
      upFeedback.textContent = '✗ 更新失败：' + e.message;
      updateBtn.disabled = false;
    }
  }, 'primary');
  const rollbackBtn = button('恢复随包内置版', async () => {
    rollbackBtn.disabled = true;
    try {
      const r = await backendCall({ op: 'ai_plugin_rollback' });
      aiPlugin = r.status;
      notify(`已恢复内置基线（${aiPlugin.sha}）`);
      renderAIPluginsTab(body);
      if (aiOpen) renderAIDrawer();
    } catch (e) {
      upFeedback.textContent = e.message;
      rollbackBtn.disabled = false;
    }
  });
  rollbackBtn.disabled = aiPlugin?.source !== 'override';
  actions(card, updateBtn, rollbackBtn);
  card.append(upFeedback);

  // 已安装 Skills / Tools 折叠明细
  const det = document.createElement('details');
  det.className = 'ai-plugin-detail';
  const sum = document.createElement('summary');
  sum.textContent = `查看全部已加载能力（${aiPlugin?.skillsCount || 0} Skills / ${aiPlugin?.toolsCount || 0} Tools）`;
  det.append(sum);
  const pills = element('div', undefined, 'ai-plugin-pills');
  for (const s of (aiPlugin?.skills || [])) {
    pills.append(element('span', `${s.category} · ${s.name}`, 'ai-plugin-chip'));
  }
  for (const t of (aiPlugin?.tools || [])) {
    pills.append(element('span', `🔧 ${t}.py`, 'ai-plugin-chip is-tool'));
  }
  det.append(pills);
  card.append(det);
  body.append(card);

  body.append(element('p', '后续新增其他开源投研插件或自定义 Skill 包都将统一在此处安装、开关与热更新，与大模型 API 配置完全解耦。', 'hint'));
}
window.renderAIPluginsTab = renderAIPluginsTab;

/* ============ 免 Key 交互式工具箱渲染 ============ */
function renderAIToolbox(container) {
  container.replaceChildren();
  const sym = aiContextTarget?.symbol || view?.symbol || '';
  const isCN = /^\d{6}$/.test(sym);

  // 1. 10年 IRR 与终值 PE 推演器 (terminal_value.py)
  const tvCard = element('div', undefined, 'ai-tool-card');
  tvCard.append(element('div', '🎯 10 年 IRR 与终值 PE 推演（terminal_value.py）', 'ai-tool-title'));
  const tvForm = element('div', undefined, 'ai-tv-grid');
  const mkNum = (label, val, step = '1') => {
    const w = element('label', undefined, 'ai-tv-field');
    w.append(element('span', label));
    const inp = element('input'); inp.type = 'number'; inp.step = step; inp.value = String(val);
    w.append(inp);
    return { w, inp };
  };
  const fRoic = mkNum('ROIC (%)', 20, '1');
  const fG = mkNum('永续增速 g (%)', 3, '0.5');
  const fR = mkNum('目标回报 r (%)', 9, '0.5');
  const fPe = mkNum('当前 PE', 18, '1');
  tvForm.append(fRoic.w, fG.w, fR.w, fPe.w);
  const tvOut = element('div', undefined, 'ai-tool-out');
  const runTV = async () => {
    tvOut.textContent = '计算中…';
    try {
      const res = await backendCall({
        op: 'ai_run_tool', tool: 'terminal_value',
        roic: Number(fRoic.inp.value) / 100,
        g: Number(fG.inp.value) / 100,
        r: Number(fR.inp.value) / 100,
        curPe: Number(fPe.inp.value) || null,
      });
      const d = res.result;
      let html = `<div class="ai-tv-kpis">
        <div><span>合理退出 PE</span><b>${d.exitPe ? d.exitPe + 'x' : '无解'}</b></div>
        <div><span>派息率</span><b>${d.payout}%</b></div>
        <div><span>10年预期 IRR</span><b>${d.irr10y !== null ? d.irr10y + '%' : '—'}</b></div>
      </div>`;
      if (d.warnings?.length) {
        html += `<div class="ai-tv-warn">⚠️ ${aiEsc(d.warnings.join('；'))}</div>`;
      }
      html += '<table class="ai-table"><thead><tr><th>r \\ g</th>' +
        d.gHeaders.map(g => `<th>${g}%</th>`).join('') + '</tr></thead><tbody>' +
        d.matrix.map(r => `<tr><td><b>${r.r}%</b></td>` +
          r.cells.map(c => `<td class="${c.tight ? 'ai-tight' : ''}">${c.pe ? c.pe + 'x' : '—'}</td>`).join('') + '</tr>').join('') +
        '</tbody></table>';
      tvOut.innerHTML = html;
    } catch (e) {
      tvOut.textContent = '计算错误：' + e.message;
    }
  };
  const tvBtn = button('立即推演终值与矩阵', runTV, 'hub-btn primary');
  tvCard.append(tvForm, tvBtn, tvOut);
  container.append(tvCard);

  // 2. A股 / 台股 5 年财报与估值直查 (ashare_data / twstock_data)
  const finCard = element('div', undefined, 'ai-tool-card');
  finCard.append(element('div', '📊 A 股 / 台股一手财报与估值（ashare_data / twstock_data）', 'ai-tool-title'));
  const finBar = element('div', undefined, 'ai-tool-bar');
  const finIn = element('input'); finIn.value = isCN ? sym : ''; finIn.placeholder = '输入 6 位 A 股或 4 位台股代码';
  const finOut = element('pre', '点下方按钮直接运行 Python 取数脚本（免 AI Key）', 'ai-tool-pre');
  const runFin = async cmd => {
    const code = finIn.value.trim();
    if (!code) return;
    const isTw = /^\d{4}(\.TW)?$/i.test(code);
    finOut.textContent = `正在调用 ${isTw ? 'twstock_data' : 'ashare_data'}.py ${cmd} ${code}…`;
    try {
      const r = await backendCall({ op: 'ai_run_tool', tool: isTw ? 'twstock_data' : 'ashare_data', cmd, symbol: code.replace(/\.TW$/i, '') });
      finOut.textContent = r.output || '无返回数据';
    } catch (e) {
      finOut.textContent = '执行失败：' + e.message;
    }
  };
  finBar.append(finIn);
  const finBtns = element('div', undefined, 'ai-pill-row');
  finBtns.append(
    button('实时行情', () => runFin('quote'), 'hub-pill'),
    button('估值指标', () => runFin('valuation'), 'hub-pill'),
    button('近5年财报', () => runFin('financials'), 'hub-pill'),
    button('主营与公告', async () => {
      const code = finIn.value.trim();
      if (!code) return;
      finOut.textContent = `正在获取 ${code} F10 主营构成与交易所公告…`;
      try {
        const r = await backendCall({ op: 'ai_run_tool', tool: 'ashare_filings', symbol: code });
        finOut.textContent = r.output || '无返回数据';
      } catch (e) { finOut.textContent = '执行失败：' + e.message; }
    }, 'hub-pill'),
  );
  finCard.append(finBar, finBtns, finOut);
  container.append(finCard);

  // 3. 高精度财务验算器 (financial_rigor.py)
  const rigCard = element('div', undefined, 'ai-tool-card');
  rigCard.append(element('div', '🧮 高精度 Decimal 算式验算（financial_rigor.py）', 'ai-tool-title'));
  const rigBar = element('div', undefined, 'ai-tool-bar');
  const rigIn = element('input'); rigIn.value = '47.09 * 77.5'; rigIn.placeholder = '输入算式，如 47.09 * 77.5 / 100';
  const rigOut = element('pre', '28 位高精度 Decimal 运算，杜绝浮点误差', 'ai-tool-pre');
  const rigBtn = button('精确计算', async () => {
    rigOut.textContent = '计算中…';
    try {
      const r = await backendCall({ op: 'ai_run_tool', tool: 'financial_rigor', cmd: 'calc', expr: rigIn.value.trim() });
      rigOut.textContent = r.output;
    } catch (e) { rigOut.textContent = e.message; }
  }, 'hub-btn');
  rigBar.append(rigIn, rigBtn);
  rigCard.append(rigBar, rigOut);
  container.append(rigCard);

  // 4. 60日动量 + 6维价值选股筛 (stock_screener.py)
  const scCard = element('div', undefined, 'ai-tool-card');
  scCard.append(element('div', '🔎 动量 + 6 维价值选股筛（stock_screener.py）', 'ai-tool-title'));
  const scBar = element('div', undefined, 'ai-tool-bar');
  const usWatch = (workspace?.watch || []).filter(w => w.source === 'alpaca').map(w => w.symbol).slice(0, 6);
  const scIn = element('input'); scIn.value = (usWatch.length ? usWatch : ['NVDA', 'AAPL', 'TSLA']).join(' ');
  scIn.placeholder = '美股代码空格分隔，如 NVDA AAPL MU';
  const scOut = element('pre', '扫描 60 日新高动量 + 基本面 6 维评分（免 AI Key）', 'ai-tool-pre');
  const scBtn = button('扫描标的', async () => {
    scOut.textContent = '正在扫描动量与基本面（约 5–15 秒）…';
    try {
      const syms = scIn.value.trim().split(/[\s,，]+/).filter(Boolean);
      const r = await backendCall({ op: 'ai_run_tool', tool: 'stock_screener', symbols: syms });
      scOut.textContent = r.output;
    } catch (e) { scOut.textContent = e.message; }
  }, 'hub-btn');
  scBar.append(scIn, scBtn);
  scCard.append(scBar, scOut);
  container.append(scCard);
}

/* ============ 主抽屉渲染 ============ */
function fillAIThread(thread, privateMode, held) {
  thread.replaceChildren();
  const curTargetKey = aiContextTarget ? (aiContextTarget.source + ':' + aiContextTarget.symbol) : '';
  const hasCurPos = Boolean(curTargetKey && Number(workspace?.positions?.[curTargetKey]?.qty) > 0);
  if (!aiMessages.length) {
    const empty = element('div', undefined, 'ai-welcome');
    empty.append(element('div', '已为你备好实时数据，选一个方向立即开问：', 'ai-welcome-title'));
    const presets = (aiPacked?.marketType === 'crypto' || aiPacked?.marketType === 'macro') ? AI_MACRO_PRESETS : AI_STOCK_PRESETS;
    const grid = element('div', undefined, 'ai-preset-grid');
    for (const p of presets) {
      if (p.includePortfolio && (privateMode || !held)) continue;
      const btn = button(p.label, () => sendAIQuestion(p.prompt, { skill: p.skill, includePortfolio: p.includePortfolio }), 'ai-preset-btn');
      grid.append(btn);
    }
    empty.append(grid);
    thread.append(empty);
  } else {
    for (let i = 0; i < aiMessages.length; i++) {
      const m = aiMessages[i];
      if (m.role === 'user') {
        const u = element('div', undefined, 'ai-msg ai-msg-user');
        u.append(element('div', m.text, 'ai-user-bubble'));
        thread.append(u);
      } else {
        const a = element('div', undefined, 'ai-msg ai-msg-ai');
        const meta = element('div', undefined, 'ai-msg-meta');
        const skMeta = (aiPlugin?.skills || []).find(s => s.id === m.skill);
        meta.append(
          element('span', '✦ ' + (skMeta?.name || m.skill || 'AI Berkshire'), 'ai-msg-skill'),
          element('span', m.model || '', 'ai-msg-model'),
        );
        a.append(meta);

        // 四大师并行进度卡片
        if (m.masters?.length) {
          const mg = element('div', undefined, 'ai-masters-grid');
          for (const ms of m.masters) {
            const det = document.createElement('details');
            det.className = 'ai-master-card is-' + ms.status;
            const sum = document.createElement('summary');
            const ic = ms.status === 'done' ? '✓' : ms.status === 'error' ? '✗' : '⏳';
            sum.innerHTML = `<span>${ic} ${aiEsc(ms.name)}</span><small>${ms.status === 'done' ? '展开观点' : ms.status === 'running' ? '独立研究中…' : '失败'}</small>`;
            det.append(sum);
            if (ms.text) {
              const bodyDiv = element('div', undefined, 'ai-md ai-master-body');
              bodyDiv.innerHTML = aiRenderMarkdown(ms.text);
              det.append(bodyDiv);
            }
            mg.append(det);
          }
          a.append(mg);
        }

        // 已执行的工作台操作回执卡片（支持一键看图与撤销）
        if (m.actions?.length) {
          const al = element('div', undefined, 'ai-action-list');
          for (const ac of m.actions) {
            const row = element('div', undefined, 'ai-action-chip' + (ac.undone ? ' is-undone' : (ac.ok ? ' is-ok' : ' is-err')));
            const txt = element('span', (ac.undone ? '↩ 已撤销：' : (ac.ok ? '⚡ 已执行：' : '✗ 执行失败：')) + (ac.summary || ac.type) + (!ac.ok && ac.error ? `（${ac.error}）` : ''), 'ai-action-txt');
            const ops = element('div', undefined, 'ai-action-ops');
            if (ac.ok && !ac.undone && aiWide) {
              ops.append(button('查看图表', () => {
                aiWide = false;
                document.querySelector('.shell')?.classList.remove('ai-wide');
                if (typeof renderTabBar === 'function') renderTabBar();
                renderAIDrawer();
                requestAnimationFrame(() => { chart?.resize?.(); resizeMultiGrid?.(); });
              }, 'ai-mini-btn'));
            }
            if (ac.ok && ac.canUndo && !ac.undone) {
              ops.append(button('撤销', () => {
                if (window.undoKlyncAIAction?.(ac.id)) {
                  ac.undone = true;
                  renderAIDrawer();
                }
              }, 'ai-mini-btn'));
            }
            row.append(txt, ops);
            al.append(row);
          }
          a.append(al);
        }

        // 工具调用透明卡片
        if (m.tools?.length) {
          const tl = element('div', undefined, 'ai-tool-events');
          for (const tv of m.tools) {
            const det = document.createElement('details');
            det.className = 'ai-tool-ev is-' + tv.status;
            const sum = document.createElement('summary');
            sum.textContent = `🔧 ${tv.tool}(${Object.values(tv.args || {}).slice(0, 2).join(', ')}) ${tv.status === 'done' ? '✓' : tv.status === 'error' ? '✗' : '…'}`;
            det.append(sum);
            if (tv.preview) det.append(element('pre', tv.preview, 'ai-tool-ev-pre'));
            tl.append(det);
          }
          a.append(tl);
        }

        // 推理过程折叠块 (DeepSeek-R1 等)
        if (m.reasoning) {
          const det = document.createElement('details');
          det.className = 'ai-reasoning';
          const sum = document.createElement('summary');
          sum.textContent = '💭 深度思考过程';
          det.append(sum, element('pre', m.reasoning, 'ai-tool-ev-pre'));
          a.append(det);
        }

        // 正文 Markdown
        const mdBox = element('div', undefined, 'ai-md');
        if (m.text) {
          mdBox.innerHTML = aiRenderMarkdown(m.text);
        } else if (m.status === 'running') {
          mdBox.innerHTML = '<span class="ai-typing">正在结合实时数据生成客观分析…</span>';
        }
        a.append(mdBox);

        if (m.error) a.append(element('div', '⚠️ ' + m.error, 'ai-err-box'));

        // 完成后：渐进深挖接力按钮 + 复制/存档状态
        if (m.status === 'done' && i === aiMessages.length - 1) {
          const relay = element('div', undefined, 'ai-relay-bar');
          if (!privateMode && held > 0 && !m.sharedPosition) {
            if (hasCurPos) {
              relay.append(button('💼 结合当前持仓复评', () => sendAIQuestion('结合我当前标的的本地持仓成本与浮盈亏，重新评估仓位风险、盈亏比与后续操作策略。', { skill: 'portfolio-review', positionScope: 'current' }), 'hub-pill'));
            } else {
              relay.append(button('💼 结合全部持仓复评', () => sendAIQuestion('结合我的本地持仓成本与整体仓位结构，评估当前标的的配置与风控建议。', { skill: 'portfolio-review', includePortfolio: true }), 'hub-pill'));
            }
          }
          if (m.skill !== 'investment-team' && aiPacked?.marketType === 'stock') {
            relay.append(button('🧠 升级四大师会诊', () => sendAIQuestion('基于以上初筛，启动四位大师并行深度会诊。', { skill: 'investment-team', fresh: true, deep: true }), 'hub-pill'));
          }
          if (m.skill !== 'earnings-review' && aiPacked?.marketType === 'stock') {
            relay.append(button('📊 拆解最新财报', () => sendAIQuestion('深入拆解最新一期财报与近5年财务质量。', { skill: 'earnings-review' }), 'hub-pill'));
          }
          relay.append(button('🎯 10年 IRR 试算', () => { aiTab = 'tools'; renderAIDrawer(); }, 'hub-pill'));
          relay.append(button('📋 复制', () => { copyText(m.text, '已复制分析报告'); }, 'hub-pill'));
          if (m.reportId) relay.append(element('span', '✓ 已存档', 'ai-saved-tag'));
          a.append(relay);
        }
        thread.append(a);
      }
    }
  }
}

function renderAIThreadOnly(scrollBottom = false, forceBottom = false) {
  if (!aiOpen || aiTab !== 'chat') return;
  const root = $('ai-drawer');
  const thread = root?.querySelector('.ai-thread');
  if (!thread) { renderAIDrawer(scrollBottom, forceBottom); return; }
  const scrollPrev = thread.scrollTop;
  const wasNearBottom = (thread.scrollHeight - thread.scrollTop - thread.clientHeight) < 36;
  const privateMode = Boolean(workspace?.appearance?.privacyMode);
  const held = Object.values(workspace?.positions || {}).filter(pos => Number(pos?.qty) > 0).length;
  fillAIThread(thread, privateMode, held);
  if (forceBottom || (scrollBottom && wasNearBottom)) {
    thread.scrollTop = thread.scrollHeight;
  } else {
    thread.scrollTop = scrollPrev;
  }
}

function renderAIDrawer(scrollBottom = false, forceBottom = false) {
  const root = $('ai-drawer');
  if (!root || !aiOpen) return;
  const oldThread = root.querySelector('.ai-thread');
  const scrollPrev = oldThread ? oldThread.scrollTop : null;
  const wasNearBottom = !oldThread || (oldThread.scrollHeight - oldThread.scrollTop - oldThread.clientHeight) < 48;
  const inputPrev = root.querySelector('.ai-input')?.value ?? '';
  root.replaceChildren();

  /* 1. 顶部栏 */
  const head = element('div', undefined, 'ai-head');
  const hl = element('div', undefined, 'ai-head-l');
  hl.append(element('span', '✦ AI Berkshire', 'ai-brand'));
  const verTxt = aiPlugin ? `${aiPlugin.sha?.slice(0, 7) || '内置'} · ${aiPlugin.skillsCount}技能` : '加载中';
  hl.append(element('span', verTxt, 'ai-ver-pill'));

  const hr = element('div', undefined, 'ai-head-r');
  const wideBtn = button(aiWide ? '⤡ 退出全屏' : '⤢ 全屏', () => {
    aiWide = !aiWide;
    document.querySelector('.shell')?.classList.toggle('ai-wide', aiWide);
    if (typeof renderTabBar === 'function') renderTabBar();
    renderAIDrawer();
    requestAnimationFrame(() => { chart?.resize?.(); resizeMultiGrid?.(); });
  }, 'ai-mini-btn');
  wideBtn.title = aiWide ? '退出全屏，还原右侧抽屉' : '全屏展开 AI 投研阅读模式';
  const cfgBtn = button('⚙ 配置', openAISettingsModal, 'ai-mini-btn');
  cfgBtn.title = '配置大模型 API Key 与插件更新';
  const closeBtn = button('×', closeAIDrawer, 'ai-mini-btn');
  closeBtn.title = '关闭 AI 投研抽屉 (⌘J)';
  if (isAIConfigured() || aiTab !== 'chat') hr.append(wideBtn);
  hr.append(cfgBtn, closeBtn);
  head.append(hl, hr);
  root.append(head);

  /* 2. 三子页签 */
  const tabs = element('div', undefined, 'ai-tabs');
  for (const [id, label] of [['chat', '对话研究'], ['reports', '历史研报'], ['tools', '工具箱 (免Key)']]) {
    const b = button(label, () => {
      aiTab = id;
      aiViewingReport = null;
      if (id === 'reports') refreshAIReports();
      else renderAIDrawer();
    }, 'ai-tab');
    b.setAttribute('aria-pressed', String(aiTab === id));
    tabs.append(b);
  }
  root.append(tabs);

  // Reports restored by a standard backup and the local toolbox do not require a provider.
  if (aiTab === 'chat' && !isAIConfigured()) {
    const gate = element('div', undefined, 'ai-setup-gate');
    gate.append(
      element('div', '✦', 'ai-setup-gate-ic'),
      element('div', 'AI 投研尚未启用', 'ai-setup-gate-title'),
      element('p', '请配置服务地址和模型，云端服务通常需要密钥。本地 OpenAI 兼容模型可免密钥使用。', 'ai-setup-gate-desc'),
      button('前往 AI 配置', openAISettingsModal, 'hub-btn primary'),
    );
    root.append(gate);
    return;
  }

  /* 3A. 工具箱 */
  if (aiTab === 'tools') {
    const box = element('div', undefined, 'ai-body ai-tools-body');
    renderAIToolbox(box);
    root.append(box);
    return;
  }

  /* 3B. 历史研报 */
  if (aiTab === 'reports') {
    const box = element('div', undefined, 'ai-body ai-reports-body');
    if (aiViewingReport) {
      const top = element('div', undefined, 'ai-rep-bar');
      top.append(
        button('← 返回列表', () => { aiViewingReport = null; renderAIDrawer(); }, 'ai-mini-btn'),
        button('🔍 数字抽检', async () => {
          try {
            const r = await backendCall({ op: 'ai_run_tool', tool: 'report_audit', markdown: aiViewingReport.content });
            const p = openPanel('研报财务数字抽检清单 (report_audit.py)');
            const pre = element('pre', r.output, 'ai-tool-pre');
            p.append(pre);
          } catch (e) { notify(e.message); }
        }, 'ai-mini-btn'),
        button('📋 复制', () => { copyText(aiViewingReport.content, '已复制研报 Markdown'); }, 'ai-mini-btn'),
      );
      const md = element('div', undefined, 'ai-md ai-rep-reader');
      md.innerHTML = aiRenderMarkdown(aiViewingReport.content);
      box.append(top, md);
    } else {
      const bar = element('div', undefined, 'ai-rep-bar');
      const allBtn = button('全部研报', () => { aiReportFilterCurrent = false; refreshAIReports(); }, 'hub-pill');
      allBtn.setAttribute('aria-pressed', String(!aiReportFilterCurrent));
      const curBtn = button('仅当前标的', () => { aiReportFilterCurrent = true; refreshAIReports(); }, 'hub-pill');
      curBtn.setAttribute('aria-pressed', String(aiReportFilterCurrent));
      bar.append(allBtn, curBtn);
      box.append(bar);
      if (!aiReports.length) {
        box.append(element('div', '暂无已保存的历史研报。完成一次 AI 研究后会自动归档到这里。', 'hub-empty'));
      } else {
        for (const rep of aiReports) {
          const item = element('div', undefined, 'ai-rep-item');
          item.onclick = async () => {
            try {
              const r = await backendCall({ op: 'ai_read_report', id: rep.id });
              aiViewingReport = { ...rep, content: r.content };
              renderAIDrawer();
            } catch (e) { notify(e.message); }
          };
          const l = element('div', undefined, 'ai-rep-l');
          l.append(
            element('div', `${rep.name} (${rep.symbol}) · ${rep.skill}`, 'ai-rep-name'),
            element('div', `${rep.createdAt} · ${rep.model || 'AI'}`, 'ai-rep-meta'),
          );
          const del = button('删除', async e => {
            e.stopPropagation();
            await backendCall({ op: 'ai_delete_report', id: rep.id });
            refreshAIReports();
          }, 'ai-mini-btn danger');
          item.append(l, del);
          box.append(item);
        }
      }
    }
    root.append(box);
    return;
  }

  /* 3C. 对话研究 */
  // 顶部：可点击切换标的 + 一键打包实时客观数据胶囊
  const ctxCard = element('div', undefined, 'ai-ctx-card');
  const ctxTop = element('div', undefined, 'ai-ctx-top');
  const symTitle = aiContextTarget
    ? ((aiContextTarget.name && aiContextTarget.name.toUpperCase() !== aiContextTarget.symbol)
      ? `${aiContextTarget.name} ${aiContextTarget.symbol}` : aiContextTarget.symbol)
    : '未选定标的';
  const curQ = aiContextTarget ? quoteBook.get(aiContextTarget.source + ':' + aiContextTarget.symbol) : null;
  const ctxLeft = element('div', undefined, 'ai-ctx-sym-wrap');
  const symPickBtn = button('', () => {
    aiSymPickerOpen = !aiSymPickerOpen;
    if (aiSymPickerOpen) aiSkillMenuOpen = false;
    aiSymFilter = '';
    renderAIDrawer();
    if (aiSymPickerOpen) setTimeout(() => root.querySelector('.ai-sym-search')?.focus(), 20);
  }, 'ai-sym-switch');
  symPickBtn.title = '点击从自选列表快速切换分析标的（无需关闭抽屉）';
  symPickBtn.append(element('span', symTitle, 'ai-ctx-sym'), element('span', '▾', 'ai-sym-caret'));
  ctxLeft.append(symPickBtn);
  if (Number.isFinite(curQ?.price)) {
    ctxLeft.append(element('span', formatPrice(curQ.price, aiContextTarget.source, aiContextTarget.symbol), 'ai-ctx-price'));
  }
  const ctxBtns = element('div', undefined, 'ai-ctx-btns');
  const showFollowBtn = !aiWide && typeof isMultiGridActive === 'function' && isMultiGridActive();
  if (showFollowBtn) {
    const followBtn = button(aiAutoFollow ? '🔗 跟随切图' : '📌 锁定标的', () => {
      aiAutoFollow = !aiAutoFollow;
      if (aiAutoFollow && view) {
        switchAIContextTarget({ source: view.source, symbol: view.symbol, name: assetDisplayName(view) });
      } else {
        renderAIDrawer();
      }
      notify(aiAutoFollow ? 'AI 投研已开启跟随切图（切换多屏自动同步标的）' : '已锁定当前标的（切图时保留当前对话）');
    }, 'ai-mini-btn' + (aiAutoFollow ? ' is-follow' : ''));
    followBtn.title = aiAutoFollow ? '当前会跟随多屏切换标的；点击锁定当前标的' : '当前已锁定标的；点击恢复跟随多屏切票';
    ctxBtns.append(followBtn);
  }
  const copyPackBtn = button('📋 复制数据包', async () => {
    const pack = aiPackIsCurrent(aiPacked, buildContextPayload(aiContextTarget)) ? aiPacked : await packCurrentContext();
    if (!pack?.markdown) { notify('数据包尚未就绪'); return; }
    await copyText(pack.markdown, '已复制行情数据包，不含持仓');
  }, 'ai-mini-btn');
  ctxBtns.append(copyPackBtn);
  ctxTop.append(ctxLeft, ctxBtns);
  ctxCard.append(ctxTop);

  // 内联自选标的快切下拉（抽屉挡住右侧自选栏时也能 1 秒切任意票）
  if (aiSymPickerOpen) {
    const pickPop = element('div', undefined, 'ai-sym-popover');
    const searchRow = element('div', undefined, 'ai-sym-search-row');
    const sIn = element('input');
    sIn.className = 'ai-sym-search';
    sIn.placeholder = '筛选自选标的（名称/代码）…';
    sIn.value = aiSymFilter;
    const listBox = element('div', undefined, 'ai-sym-list');

    const paintSymList = qStr => {
      listBox.replaceChildren();
      const kw = (qStr || '').trim().toLowerCase();
      const curK = aiTargetKey(aiContextTarget);
      const watchList = (workspace?.watch || []).filter(a => {
        if (!kw) return true;
        const cn = assetDisplayName(a) || '';
        return (a.symbol + ' ' + cn + ' ' + (venueShort[a.source] || a.source)).toLowerCase().includes(kw);
      });
      if (!watchList.length) {
        listBox.append(element('div', '未匹配到自选标的', 'hub-empty'));
        return;
      }
      for (const a of watchList) {
        const k = assetKey(a);
        const cn = assetDisplayName(a);
        const q = quoteBook.get(k);
        const isCN = nameFirstMarket(a.source) && Boolean(cn);
        const rowBtn = button('', () => {
          if (aiActiveTaskId) stopActiveAITask();
          switchAIContextTarget({ source: a.source, symbol: a.symbol, name: cn });
        }, 'ai-sym-item' + (k === curK ? ' is-active' : ''));
        const l = element('span', undefined, 'ai-sym-item-l');
        l.append(
          element('b', isCN ? cn : a.symbol),
          element('span', (isCN ? a.symbol : cn) || (venueShort[a.source] || a.source), 'ai-sym-item-sub'),
        );
        const r = element('span', undefined, 'ai-sym-item-r');
        if (Number.isFinite(q?.price)) {
          r.append(element('span', formatPrice(q.price, a.source, a.symbol), 'ai-sym-item-px'));
        }
        if (Number.isFinite(q?.change)) {
          const pctCls = (q.change > 0 ? (isRedUp(a.source) ? 'down' : 'up') : q.change < 0 ? (isRedUp(a.source) ? 'up' : 'down') : '');
          r.append(element('span', (q.change > 0 ? '+' : '') + q.change.toFixed(2) + '%', 'ai-sym-item-pct ' + pctCls));
        }
        rowBtn.append(l, r);
        listBox.append(rowBtn);
      }
    };
    sIn.oninput = () => { aiSymFilter = sIn.value; paintSymList(sIn.value); };
    const globalBtn = button('搜全市场 ⌘K', () => { aiSymPickerOpen = false; openSymbolSearch(); }, 'ai-mini-btn');
    searchRow.append(sIn, globalBtn);
    pickPop.append(searchRow, listBox);
    paintSymList(aiSymFilter);
    ctxCard.append(pickPop);
  }

  const badgeRow = element('div', undefined, 'ai-badge-row');
  if (aiPacking) {
    badgeRow.append(element('span', '⏳ 正在打包 K 线与财报…', 'ai-ctx-badge is-loading'));
  } else if (aiPacked?.badges?.length) {
    for (const b of aiPacked.badges) {
      const sp = button((b.ok === false ? '⚠ ' : '✓ ') + b.label, () => { aiShowRawPacked = !aiShowRawPacked; renderAIDrawer(); }, 'ai-ctx-badge');
      sp.title = '点击预览已打包的客观事实数据';
      badgeRow.append(sp);
    }
  } else {
    badgeRow.append(button('点击打包实时数据', () => packCurrentContext(), 'ai-ctx-badge'));
  }
  ctxCard.append(badgeRow);
  if (aiShowRawPacked && aiPacked?.markdown) {
    const pre = element('pre', aiPacked.markdown, 'ai-packed-preview');
    ctxCard.append(pre);
  }
  root.append(ctxCard);

  const privateMode = Boolean(workspace?.appearance?.privacyMode);
  if (privateMode) aiPositionScope = 'none';
  const held = Object.values(workspace?.positions || {}).filter(pos => Number(pos?.qty) > 0).length;
  const share = dropdown({
    none: privateMode ? '隐私模式 · 不发送持仓' : '本次不发送持仓',
    current: '本次发送当前标的持仓',
    all: '本次发送全部持仓（' + held + ' 仓）',
  }, aiPositionScope, value => { aiPositionScope = value; });
  share.disabled = privateMode || held === 0;
  share.title = '所选数量、成本和盈亏仅随本次提问发送给当前模型，下次默认不发送';
  share.setAttribute('aria-label', '本次发送给 AI 的持仓范围');

  // 未配 Key 时的友好引导条（不阻断使用数据包和工具箱）
  const cfg = aiPlugin?.config;
  if (cfg && cfg.requiresKey !== false && !cfg.hasApiKey) {
    const banner = element('div', undefined, 'ai-key-banner');
    banner.append(
      element('span', '配置任意大模型 Key 即可一键对话分析（也可免 Key 用「工具箱」或「复制数据包」）'),
      button('配置 Key', openAISettingsModal, 'hub-btn primary'),
    );
    root.append(banner);
  }

  // 对话消息流
  const thread = element('div', undefined, 'ai-thread');
  fillAIThread(thread, privateMode, held);
  root.append(thread);

  /* 4. 底部输入区 + 23 Skills 胶囊选择器 */
  const foot = element('div', undefined, 'ai-foot');
  const footTop = element('div', undefined, 'ai-foot-top');
  const curSkill = (aiPlugin?.skills || []).find(s => s.id === aiSelectedSkill);
  const skillBtn = button(`⚡ ${curSkill?.name || aiSelectedSkill || '价值快筛'} ▾`, () => {
    aiSkillMenuOpen = !aiSkillMenuOpen;
    if (aiSkillMenuOpen) aiSymPickerOpen = false;
    renderAIDrawer();
  }, 'ai-skill-trigger');
  skillBtn.title = '切换 AI Berkshire 的 23 个投研 Skill（可设为默认）';

  const clearBtn = button('清空对话', () => {
    if (aiActiveTaskId) stopActiveAITask();
    aiMessages = [];
    renderAIDrawer();
  }, 'ai-mini-btn');
  footTop.append(skillBtn, clearBtn);

  if (aiSkillMenuOpen) {
    const pop = element('div', undefined, 'ai-skill-popover');
    const grouped = {};
    for (const sk of (aiPlugin?.skills || [])) {
      (grouped[sk.category] ||= []).push(sk);
    }
    const defId = aiPlugin?.config?.defaultSkill || 'investment-research-lite';
    for (const cat of ['个股', '财报', '组合', '行业', '其他']) {
      const list = grouped[cat];
      if (!list?.length) continue;
      pop.append(element('div', cat, 'ai-sk-cat'));
      for (const sk of list) {
        const r = element('div', undefined, 'ai-sk-row' + (sk.id === aiSelectedSkill ? ' is-active' : ''));
        r.onclick = () => { aiSelectedSkill = sk.id; aiSkillMenuOpen = false; renderAIDrawer(); };
        const l = element('div', undefined, 'ai-sk-l');
        l.append(element('span', sk.name, 'ai-sk-name'), element('span', sk.id, 'ai-sk-id'));
        const star = button(sk.id === defId ? '★ 默认' : '设为默认', async e => {
          e.stopPropagation();
          const res = await backendCall({ op: 'ai_save_config', defaultSkill: sk.id });
          aiPlugin.config = res.config;
          aiSelectedSkill = sk.id;
          notify(`已将「${sk.name}」设为默认快捷 Skill`);
          renderAIDrawer();
        }, 'ai-sk-def' + (sk.id === defId ? ' is-def' : ''));
        r.append(l, star);
        pop.append(r);
      }
    }
    foot.append(pop);
  }

  const comp = element('div', undefined, 'ai-composer');
  const input = document.createElement('textarea');
  input.className = 'ai-input';
  input.rows = 2;
  input.value = inputPrev;
  input.placeholder = '输入研究问题或操作指令（如：给 ETH 设 1500 预警 / 画下跌斐波那契 / 调整 MA 为 5,20,60）…';
  input.onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      if (window.isIMEEvent?.(e) || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      const q = input.value.trim();
      if (!q && aiMessages.length) return;
      input.value = '';
      sendAIQuestion(q);
    }
  };
  const sendBtn = aiActiveTaskId
    ? button('停止', stopActiveAITask, 'hub-btn danger')
    : button('发送', () => {
        const q = input.value.trim();
        input.value = '';
        sendAIQuestion(q);
      }, 'hub-btn primary');
  comp.append(input, sendBtn);
  foot.append(footTop, share, comp);
  root.append(foot);

  if (forceBottom || (scrollBottom && wasNearBottom)) {
    thread.scrollTop = thread.scrollHeight;
  } else if (scrollPrev !== null) {
    thread.scrollTop = scrollPrev;
  }
}
window.renderAIDrawer = renderAIDrawer;

// 点击外部或按 Esc 立即关闭 AI 抽屉内的标的快切 / Skill 选择弹窗
document.addEventListener('pointerdown', e => {
  if (!aiOpen || (!aiSymPickerOpen && !aiSkillMenuOpen)) return;
  const t = e.target;
  let changed = false;
  if (aiSymPickerOpen && !t.closest?.('.ai-sym-popover,.ai-sym-switch')) {
    aiSymPickerOpen = false;
    changed = true;
  }
  if (aiSkillMenuOpen && !t.closest?.('.ai-skill-popover,.ai-skill-trigger')) {
    aiSkillMenuOpen = false;
    changed = true;
  }
  if (changed) renderAIDrawer();
}, true);

document.addEventListener('keydown', e => {
  if (window.isIMEEvent?.(e)) return;
  if (e.key === 'Escape' && aiOpen && (aiSymPickerOpen || aiSkillMenuOpen)) {
    aiSymPickerOpen = false;
    aiSkillMenuOpen = false;
    e.stopPropagation();
    renderAIDrawer();
  }
}, true);

// 启动时静默同步 AI 配置状态，决定是否放开全站 AI 快捷入口
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(() => ensureAIPlugin(false, true), 120), { once: true });
} else {
  setTimeout(() => ensureAIPlugin(false, true), 120);
}
