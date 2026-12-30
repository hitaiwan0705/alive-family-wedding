'use strict';
// 互動層：只負責顯示 content.js 與收集長輩意見。內容（日期、金額、文字）一律由 content.js 提供。
const data = window.WEDDING;
// 找不到元素時回傳一個不在頁面上的替身，避免頁面與程式版本不一致（手機快取）時整個功能失效
const $ = id => document.getElementById(id) || (console.warn(`[小冊] 頁面缺少 #${id}`), document.createElement('div'));
const node = (tag, text, className) => { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = text; if (className) n.className = className; return n; };
const phases = (data.phases || []).map(p => ({ candidates: [], schedule: [], prepare: [], budget: [], ...p }));
const STORE_KEY = 'alive-wedding-draft-v2';
const ENDPOINT = (() => { const u = ((window.SITE_CONFIG || {}).sheetEndpoint || '').trim(); return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u) ? u : ''; })();
const OLD_STORE_KEY = 'alive-wedding-draft-v1';
const phaseById = Object.fromEntries(phases.map(p => [p.id, p]));
const baseItems = {};
for (const p of phases) for (const item of p.budget) baseItems[item.id] = { ...item, phase: p.id };

// ---------- 介面用語（看法選項） ----------
// 日期、行程、清單、預算：旁邊是兩顆同位階的按鈕「合理，OK」與「我有意見」。
// choices 第一項 ok 只由「合理，OK」記下（試算表看法欄仍寫原本的字，如「金額剛好」）；「我有意見」視窗只列不同意見。
const OK_TEXT = '合理，OK';
const MORE_TEXT = '我有意見';
const KINDS = {
  date: { label: '日期', title: '對日期的意見', choices: [['ok', '這天可以'], ['no', '這天不方便'], ['other', '想建議別的日子']], placeholder: '例如：想先看農民曆再決定' },
  sched: { label: '當天行程', title: '對當天行程的意見', choices: [['ok', '這樣安排可以'], ['rush', '時間太趕'], ['change', '想加或減某個步驟']], placeholder: '例如：希望先拍長輩合照，大家比較不用久候' },
  prep: { label: '準備清單', title: '對準備清單的意見', choices: [['ok', '清單沒問題'], ['add', '我想補充一項'], ['who', '分工想調整']], placeholder: '例如：要準備讓長輩休息的椅子' },
  bok: { label: '其他花費', button: '其他花費都沒意見', title: '其他花費', choices: [['ok', '都沒意見']] },
  q: { label: '一起商量', button: '回答這題', title: '回答這一題', choices: [], placeholder: '想到什麼都可以說，例如：我覺得簡單一點比較好' },
  budget: { label: '預算', title: '對這筆花費的意見', choices: [['ok', '金額剛好'], ['less', '太多，可以少一點'], ['more', '不太夠，要多一點'], ['drop', '這項可以不用']] }
};
const choiceLabel = (kind, f) => (KINDS[kind].choices.find(c => c[0] === f) || [])[1] || '';
// 字串雜湊：讓「一起商量」的題目不必有 id，Codex 改字也不會弄丟已寫的回答（回答內附原題目）
function hashOf(str) { let h = 5381; for (const ch of str) h = ((h << 5) + h + ch.codePointAt(0)) >>> 0; return h.toString(36); }
// questions 可以是純文字（只能寫回答），或 { q, scope, choices }：scope 標示由誰拍板（both 兩家商量；couple 先擬定、請長輩一起出主意），choices 是一按就記下的選項
const SCOPES = { both: '兩家一起商量', couple: '擬定・請您一起出主意' };
const questionList = () => (data.questions || []).map(x => {
  const o = typeof x === 'string' ? { q: x } : x || {};
  return { key: hashOf(o.q || ''), q: o.q || '', scope: SCOPES[o.scope] ? o.scope : '', choices: Array.isArray(o.choices) ? o.choices.filter(c => typeof c === 'string' && c.trim()) : [] };
}).filter(x => x.q);
const questionByKey = key => questionList().find(x => x.key === key);
// 精簡模式要表態的地方：content.js 可用 ask: true/false 指定；預設為未確認、可表態的項目
function needsAsk(x) {
  if (x.ask === true) return true;
  if (x.ask === false || x.locked || x.private) return false;
  const st = x.status || '';
  return !((st.includes('已確認') || st.includes('已完成')) && !st.includes('待'));
}

// ---------- 格式 ----------
const ntd = n => `NT$${Math.round(n).toLocaleString('zh-TW')}`;
function wan(n) {
  if (!n) return '0 元';
  if (Math.abs(n) < 10000) return `${Math.round(n).toLocaleString('zh-TW')} 元`;
  return `${parseFloat((n / 10000).toFixed(2))} 萬`;
}
const signedWan = n => (n > 0 ? '多 ' : '少 ') + wan(Math.abs(n));
function formatFeedbackTime(value) {
  if (!value) return '尚未填寫';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}（舊紀錄未提供時分）`;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '時間未提供';
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date) + '（台北時間）';
}
const today = new Date();
const isoToday = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

function icon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'icon');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M4 5h16v11H9l-5 4z'); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '2'); path.setAttribute('stroke-linejoin', 'round');
  svg.append(path); return svg;
}

// ---------- 意見草稿（只存在這支手機）與提案連結 ----------
// e：預算項目 {f 看法, a 建議金額, t 文字}（不分男方／新人負擔，是同一筆錢）；ad：新增項目；c：日期／行程／準備清單 {f, t}；o：方案傾向
const emptyDraft = () => ({ e: {}, ad: [], c: {}, o: {}, q: {}, n: '', m: '' });
const cleanStr = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
function cleanAmount(v) { const n = Number(v); return v !== '' && v !== null && Number.isFinite(n) && n >= 0 && n <= 1e8 ? Math.round(n) : undefined; }
const validChoice = (kind, f) => KINDS[kind].choices.some(c => c[0] === f) ? f : undefined;
function sanitize(raw) {
  const d = emptyDraft();
  if (!raw || typeof raw !== 'object') return d;
  for (const [id, e] of Object.entries(raw.e || {})) {
    const base = baseItems[id];
    if (!base || base.locked || !e || typeof e !== 'object') continue;
    const x = {}; const a = cleanAmount(e.a);
    x.f = validChoice('budget', e.f) || (e.r ? 'drop' : a !== undefined ? (a < (base.amount || 0) ? 'less' : 'more') : undefined);
    if (a !== undefined && (x.f === 'less' || x.f === 'more')) x.a = a;
    const t = cleanStr(e.t || e.c, 500).trim(); if (t) x.t = t;
    if (!x.f) delete x.f;
    if (x.f || x.t) d.e[id] = x;
  }
  for (const a of Array.isArray(raw.ad) ? raw.ad.slice(0, 40) : []) {
    if (!a || !phaseById[a.p] || !cleanStr(a.nm, 40).trim()) continue;
    const x = { id: cleanStr(a.id, 20) || `n${d.ad.length}`, p: a.p, nm: cleanStr(a.nm, 40).trim() };
    const amt = cleanAmount(a.a); if (amt !== undefined) x.a = amt;
    const t = cleanStr(a.t || a.c, 500).trim(); if (t) x.t = t;
    d.ad.push(x);
  }
  for (const [key, v] of Object.entries(raw.c || {})) {
    const [kind, pid] = key.split(':');
    if (!KINDS[kind] || kind === 'budget' || !phaseById[pid] || !v || typeof v !== 'object') continue;
    const x = {}; const f = validChoice(kind, v.f); if (f) x.f = f;
    const t = cleanStr(v.t, 500).trim(); if (t) x.t = t;
    if (x.f || x.t) d.c[key] = x;
  }
  // 舊版（v1）資料：建議日期、補充準備
  for (const [p, t] of Object.entries(raw.d || {})) if (phaseById[p] && cleanStr(t, 100).trim()) d.c[`date:${p}`] = { f: 'other', t: cleanStr(t, 100).trim() };
  for (const x of Array.isArray(raw.pr) ? raw.pr : []) if (x && phaseById[x.p] && cleanStr(x.x, 100).trim()) {
    const key = `prep:${x.p}`; const prev = d.c[key] ? `${d.c[key].t}；` : '';
    d.c[key] = { f: 'add', t: (prev + cleanStr(x.x, 100).trim()).slice(0, 500) };
  }
  for (const [p, id] of Object.entries(raw.o || {})) { const c = phaseById[p] && phaseById[p].compare; if (c && c.options.some(o => o.id === id)) d.o[p] = id; }
  for (const [k, v] of Object.entries(raw.q || {})) {
    if (!v || typeof v !== 'object' || !/^[0-9a-z]{1,10}$/.test(k)) continue;
    const t = cleanStr(v.t, 500).trim(); const q = cleanStr(v.q, 200).trim(); const c = cleanStr(v.c, 40).trim();
    if (q && (t || c)) { d.q[k] = { q }; if (c) d.q[k].c = c; if (t) d.q[k].t = t; }
  }
  if (typeof raw.sid === 'string' && /^[a-z0-9]{6,40}$/.test(raw.sid)) d.sid = raw.sid;
  d.n = cleanStr(raw.n, 40); d.m = cleanStr(raw.m, 2000);
  if (typeof raw.t === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(raw.t) && Number.isFinite(Date.parse(raw.t))) d.t = new Date(raw.t).toISOString();
  return d;
}
function encode(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decode(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
}

let proposal = null;
if (location.hash.startsWith('#p=')) { try { proposal = decode(location.hash.slice(3)); } catch (_) { proposal = null; } }
const readOnly = !!proposal;
// 分頁檢視：預設一次只看一頁；看家人意見、按「一次看完整內容」（#all）時全部攤開
let allViews = readOnly || location.hash === '#all';
let draft = emptyDraft();
if (readOnly) draft = sanitize(proposal);
else {
  try { const saved = localStorage.getItem(STORE_KEY) || localStorage.getItem(OLD_STORE_KEY); if (saved) draft = sanitize(JSON.parse(saved)); } catch (_) { /* 無法讀取就從空白開始 */ }
}
// 填寫時間＝意見內容最後一次改動的時間；只改稱呼、或送出後清空，都不會改到它
const contentSig = d => JSON.stringify([d.e, d.ad, d.c, d.o, d.q, (d.m || '').trim()]);
const EMPTY_SIG = contentSig(emptyDraft());
let lastSig = contentSig(draft);
function save() {
  if (readOnly) return;
  const sig = contentSig(draft);
  if (sig === EMPTY_SIG) delete draft.t;
  else if (sig !== lastSig || !draft.t) draft.t = new Date().toISOString();
  lastSig = sig;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(draft)); } catch (_) { /* 私密瀏覽等情況，只在本次瀏覽有效 */ }
}

// ---------- 套用意見後的項目 ----------
function effective(item) {
  const e = draft.e[item.id];
  if (!e) return { ...item };
  return { ...item, amount: e.a ?? item.amount, removed: e.f === 'drop', opinion: e };
}
function itemsOf(pid, useDraft = true) {
  const base = phaseById[pid].budget.map(i => ({ ...i, phase: pid }));
  if (!useDraft) return base;
  const list = base.map(effective);
  for (const a of draft.ad.filter(a => a.p === pid)) {
    list.push({ id: a.id, phase: pid, name: a.nm, amount: a.a, added: a, status: '家人新增' });
  }
  return list;
}
const counts = i => !i.removed && !i.locked && typeof i.amount === 'number';
const phaseTotal = (pid, useDraft = true) => itemsOf(pid, useDraft).filter(counts).reduce((s, i) => s + i.amount, 0);
const tableTotal = data.budgetTable ? data.budgetTable.rows.reduce((t, x) => t + x.amount, 0) : undefined;
const grandTotal = (useDraft = true) => tableTotal ?? (phases.reduce((s, p) => s + phaseTotal(p.id, useDraft), 0));

// ---------- 意見清單（同一份資料給畫面與 LINE 文字） ----------
function opinionText(kind, o, item) {
  const parts = [];
  if (o.f) parts.push(choiceLabel(kind, o.f));
  if (kind === 'budget' && o.a !== undefined) parts.push(`建議 ${wan(o.a)}`);
  let s = parts.join('，');
  if (o.t) s += (s ? '——' : '') + o.t;
  return s || (item ? '' : '');
}
function opinions() {
  // 每則意見：畫面文字（label/text）＋給試算表的欄位（rec）
  const list = [];
  const push = (phase, label, text, rec, open, remove) => list.push({ phase, label, text, rec: { phaseId: phase.id || '', phaseLabel: phase.short || phase.label || '', targetName: label, text: '', ...rec }, open, remove });
  for (const p of phases) {
    for (const kind of ['date', 'sched', 'prep', 'bok']) {
      const o = draft.c[`${kind}:${p.id}`];
      if (o) push(p, KINDS[kind].label, opinionText(kind, o), { kind, targetId: `${kind}:${p.id}`, choice: o.f || '', choiceLabel: choiceLabel(kind, o.f), text: o.t || '' }, () => kind === 'bok' ? go(`budget-${p.id}`) : openSheet({ kind, pid: p.id }), () => { delete draft.c[`${kind}:${p.id}`]; });
    }
    if (draft.o[p.id] && p.compare) {
      const opt = p.compare.options.find(o => o.id === draft.o[p.id]);
      push(p, p.compare.title ? '方案比較' : '方案', `比較傾向 ${opt.name}`, { kind: 'compare', targetId: `compare:${p.id}`, choice: opt.id, choiceLabel: opt.name }, () => go(`compare-${p.id}`), () => { delete draft.o[p.id]; });
    }
    for (const item of p.budget) {
      const o = draft.e[item.id]; if (!o) continue;
      push(p, item.name, opinionText('budget', o), { kind: 'budget', targetId: item.id, choice: o.f || '', choiceLabel: choiceLabel('budget', o.f), amount: o.a ?? '', baseAmount: item.amount ?? '', text: o.t || '' }, () => openSheet({ kind: 'budget', pid: p.id, id: item.id }), () => { delete draft.e[item.id]; });
    }
    for (const a of draft.ad.filter(a => a.p === p.id)) {
      const bits = a.a !== undefined ? `約 ${wan(a.a)}` : '';
      push(p, `想加一項：${a.nm}`, bits + (a.t ? (bits ? '——' : '') + a.t : ''), { kind: 'add', targetId: a.id, targetName: a.nm, choice: 'add', choiceLabel: '想加一項花費', amount: a.a ?? '', text: a.t || '' }, () => openSheet({ kind: 'add', pid: p.id, id: a.id }), () => { draft.ad = draft.ad.filter(x => x !== a); });
    }
  }
  const qPhase = { id: 'questions', short: '一起商量', label: '一起商量' };
  for (const [key, o] of Object.entries(draft.q)) {
    push(qPhase, o.q, [o.c, o.t].filter(Boolean).join('——'), { kind: 'q', targetId: `q:${key}`, choiceLabel: o.c || '回答', text: o.t || '' }, () => openSheet({ kind: 'q', key, q: o.q, choices: (questionByKey(key) || {}).choices || [] }), () => { delete draft.q[key]; });
  }
  return list;
}
function proposalUrl() {
  const payload = { v: 2, ver: data.version, t: draft.t || '', n: draft.n, m: draft.m, e: draft.e, ad: draft.ad, c: draft.c, o: draft.o, q: draft.q };
  return `${location.origin}${location.pathname}#p=${encode(payload)}`;
}
function feedbackText() {
  const list = opinions();
  const before = grandTotal(false), after = grandTotal(true);
  const out = [`婚禮小冊的意見（${data.version}）`, `來自：${draft.n.trim() || '（沒有留名字）'}`, `填寫時間：${formatFeedbackTime(readOnly ? proposal.t : draft.t)}`, ''];
  if (list.length) out.push(`我有 ${list.length} 則意見：`, ...list.map((o, i) => `${i + 1}. 【${o.phase.short}】${o.label}：${o.text}`), '');
  if (before !== after) out.push(`照我的意見，預算合計 ${wan(before)} → ${wan(after)}（${signedWan(after - before)}）`, '');
  if (draft.m.trim()) out.push(`其他想說的話：${draft.m.trim()}`, '');
  if (list.length) out.push('（新人用）點開看完整內容：', proposalUrl(), '');
  out.push('這是我的意見，請新人和兩家討論後再決定。');
  return out.join('\n');
}

// ---------- 首頁資訊 ----------
document.title = data.title || document.title;
$('version').textContent = data.version || '';
$('updated').textContent = data.updated ? `更新日期：${data.updated.replaceAll('-', ' / ')}` : '';
$('notice').textContent = data.notice || '';

// 可收合段落：記住每一段目前開或關，按「合理，OK」重畫頁面後不會跳回去
let foldState = {};
// 重畫前讀實際開關：點標題、跳到段落時瀏覽器自動展開，都算
function keepFolds() { for (const d of $('phases').querySelectorAll('details.fold')) if (d.id in foldState || d.open !== (d.dataset.def === '1')) foldState[d.id] = d.open; }
function resetFolds() { foldState = {}; $('phases').replaceChildren(); }
function fold(id, title, cls, openByDefault = !focusMode) {
  const box = node('details', undefined, cls); box.id = id; box.open = foldState[id] ?? openByDefault;
  box.dataset.def = box.open ? '1' : '';
  const sm = node('summary'); sm.append(node('h3', title, 'block-title')); box.append(sm);
  return box;
}
// 列印時全部展開，印完還原
window.addEventListener('beforeprint', () => { for (const d of document.querySelectorAll('details.fold')) { d.dataset.was = d.open ? '1' : ''; d.open = true; } });
window.addEventListener('afterprint', () => { for (const d of document.querySelectorAll('details.fold')) d.open = d.dataset.was === '1'; });
const isDone = p => (p.status || '').includes('已完成');

function renderNext() {
  const now = new Date(isoToday);
  const next = phases.find(p => p.target && new Date(p.target) >= now);
  const box = $('next-event'); box.replaceChildren();
  if (!next) return;
  const days = Math.round((new Date(next.target) - now) / 86400000);
  const confirmed = (next.status || '').includes('已確認') && !(next.status || '').includes('待');
  box.append(node('span', '下一件事', 'next-label'), node('strong', next.label), node('span', confirmed ? `${next.when}・還有 ${days} 天` : `${next.when}（候選）・約 ${days} 天後`, 'next-when'));
}

function renderRoadmap() {
  const ol = $('roadmap'); ol.replaceChildren();
  phases.forEach((p, i) => {
    const li = node('li'); const a = node('a'); a.href = `#phase-${p.id}`;
    a.append(node('span', String(i + 1), 'step-no'), node('strong', p.short || p.label), node('span', p.when, 'step-when'), node('span', p.status, `pill${isDone(p) ? ' pill-done' : ''}`), ...(data.budgetTable ? [] : [node('span', itemsOf(p.id).length ? `預算 ${wan(phaseTotal(p.id))}` : '不另編預算', 'step-money')]));
    li.append(a); ol.append(li);
  });
  renderNav();
}

// ---------- 分頁導覽 ----------
const VIEWS = [['home', '首頁', 'title'], ['scripts','小抄','cues'], ['events', '四件事', ''], ['plan', '準備', 'handbook'], ['timeline','甘特圖','gantt'], ['budget', '預算', 'budget'], ['say', '留意見', 'howto']];
const nextPhase = () => phases.find(p => p.target && new Date(p.target) >= new Date(isoToday)) || phases[phases.length - 1];
let view = 'home', eventId = nextPhase()?.id;
function renderNav() {
  const nav = $('jump'); nav.replaceChildren();
  for (const [id, text, target] of VIEWS) {
    const a = node('a', text); a.href = `#${target || `phase-${eventId}`}`;
    if (!allViews && (view === id || (view==='orders' && id==='plan'))) a.setAttribute('aria-current', 'page');
    nav.append(a);
  }
  const tabs = $('event-tabs'); tabs.replaceChildren();
  for (const p of phases) {
    const a = node('a'); a.href = `#phase-${p.id}`;
    const d = p.target ? p.target.split('-').slice(1).map(Number).join('/') : '';
    a.append(node('strong', p.short || p.label), node('span', d));
    if (!allViews && p.id === eventId) a.setAttribute('aria-current', 'page');
    tabs.append(a);
  }
}
// 顯示目前這一頁；精簡模式與完整內容模式不隱藏（列印由 CSS 還原成全部）
function applyView() {
  const all = allViews || focusMode;
  document.body.classList.toggle('printing-chart',view==='timeline'&&!all);
  document.body.classList.toggle('all-views', all);
  for (const el of document.querySelectorAll('[data-view]')) el.classList.toggle('off', !all && el.dataset.view !== view);
  for (const p of phases) $(`phase-${p.id}`)?.classList.toggle('off', !all && p.id !== eventId);
  $('all-toggle').textContent = allViews ? '回到分頁瀏覽' : '想一次看完整內容';
  $('all-toggle').hidden = readOnly;
  renderNav();
}
// 依網址 #… 決定要看哪一頁、捲到哪裡；舊連結（#phase-、#budget、#memo- 等）都照樣可用
function route(scroll = true) {
  const id = decodeURIComponent(location.hash.slice(1));
  if (readOnly || id.startsWith('p=')) { applyView(); return; }
  if (id === 'all') { allViews = true; resetFolds(); renderAll(); if (scroll) window.scrollTo({ top: 0, behavior: 'instant' }); return; }
  const el = (id && document.getElementById(id)) || $('title');
  const host = el.closest('[data-view]');
  if (host) view = host.dataset.view;
  const cue=el.closest('.cue-page');
  for(const page of document.querySelectorAll('.cue-page'))page.hidden=page!==cue;
  for(const e of document.querySelectorAll('#cues > :not(#cue-pages)')) e.hidden=!!cue;
  const sec = el.closest('.phase'); if (sec) eventId = sec.id.slice(6);
  for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  applyView();
  if (!scroll) return;
  const top = el === sec || el === $('title') || el === document.querySelector(`[data-view="${view}"]`);
  if (top && !allViews && !focusMode) window.scrollTo({ top: view === 'home' ? 0 : $('jump-start').offsetTop, behavior: 'instant' });
  else el.scrollIntoView({ block: 'start', behavior: 'instant' });
}
function go(id) { if (location.hash === `#${id}`) route(); else location.hash = id; }

function renderStatus() {
  const b = data.statusBoard; $('status').hidden = !b; if (!b) return;
  for (const k of ['done', 'pending']) {
    const ul = $(`status-${k}`); ul.replaceChildren();
    for (const x of b[k] || []) { const li = node('li'); const a = node('a', x.text); a.href = `#${x.to}`; li.append(a); ul.append(li); }
  }
}

// ---------- 「我有意見」按鈕與已記下的意見 ----------
function opinionButton(label, onClick, has, about, hasLabel = '改我的意見') {
  const b = node('button', undefined, `opinion-button${has ? ' has' : ''}`); b.type = 'button';
  b.append(icon(), node('span', has ? hasLabel : label));
  b.setAttribute('aria-label', `${has ? '修改我對' : '我對'}「${about || label}」${has ? '的意見' : '有意見'}`);
  b.addEventListener('click', onClick);
  return b;
}
// 同位階的兩顆按鈕：「合理，OK」一按就記下（再按取消），「我有意見」打開視窗只選不同意見
const isOkOnly = o => !!o && o.f === 'ok' && !o.t && o.a === undefined;
function opinionPair(o, about, onOk, onMore) {
  const wrap = node('div', undefined, 'opinion-pair'); wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', `對「${about}」的看法`);
  const okOn = !!o && o.f === 'ok';
  const ok = node('button', undefined, `pair-ok${okOn ? ' on' : ''}`); ok.type = 'button';
  ok.append(node('span', okOn ? `✓ ${OK_TEXT}` : OK_TEXT));
  ok.setAttribute('aria-pressed', String(okOn));
  ok.setAttribute('aria-label', okOn ? `「${about}」已選合理，OK，再按一下取消` : `「${about}」合理，OK`);
  ok.addEventListener('click', onOk);
  wrap.append(ok, opinionButton(MORE_TEXT, onMore, !!o && !isOkOnly(o), about));
  return wrap;
}
// 按「合理，OK」：沒意見→記下；已是 OK→取消；原本有不同意見→換成 OK（可按復原找回）
function toggleOk(store, key, about, anchor) {
  const before = snapshot(); const o = store[key];
  if (o && o.f === 'ok') { delete store[key]; commit('已取消「合理，OK」', before, anchor); return; }
  store[key] = { f: 'ok' };
  commit(o ? `已改成：${about}合理，OK（原本的意見可按「復原」找回）` : `已記下：${about}合理，OK`, before, anchor);
}
function myNote(text, who = '我的意見') {
  const p = node('p', undefined, 'mine'); p.append(node('strong', `${readOnly ? '這位家人的意見' : who}：`), document.createTextNode(text));
  return p;
}
function sectionOpinion(kind, pid) {
  const key = `${kind}:${pid}`; const o = draft.c[key];
  const wrap = node('div', undefined, 'opinion-slot');
  const about = `${phaseById[pid].short || phaseById[pid].label}的${KINDS[kind].label}`;
  if (o && (readOnly || !isOkOnly(o))) wrap.append(myNote(opinionText(kind, o)));
  if (!readOnly) wrap.append(opinionPair(o, about, () => toggleOk(draft.c, key, about, `${kind}-${pid}`), () => openSheet({ kind, pid })));
  return wrap.children.length ? wrap : null;
}

function rangeBar(item) {
  if (typeof item.low !== 'number' || typeof item.high !== 'number' || item.high <= item.low) return null;
  const wrap = node('div', undefined, 'range');
  const pos = Math.max(0, Math.min(100, (item.amount - item.low) / (item.high - item.low) * 100));
  const track = node('div', undefined, 'range-track'); const dot = node('span', undefined, 'range-dot'); dot.style.left = `${pos}%`; track.append(dot);
  const labels = node('div', undefined, 'range-labels'); labels.append(node('span', `低 ${wan(item.low)}`), node('span', `高 ${wan(item.high)}`));
  wrap.append(track, labels); wrap.setAttribute('aria-hidden', 'true');
  return wrap;
}

function renderBudgetRow(item) {
  const row = node('article', undefined, `budget-row${item.added || item.opinion || needsAsk(item) ? ' ask' : ' no-ask'}`);
  if (item.removed) row.classList.add('is-removed');
  if (item.opinion || item.added) row.classList.add('is-changed');
  const head = node('div', undefined, 'budget-head');
  head.append(node('h4', item.name), node('span', item.added ? '家人新增' : item.status, item.added ? 'pill pill-new' : 'pill'));
  const money = node('p', undefined, 'money');
  if (item.locked) money.textContent = '不列入這份預算';
  else if (typeof item.amount !== 'number') money.textContent = item.added ? '金額未填' : '不列金額';
  else money.append(node('strong', wan(item.amount)), node('span', ntd(item.amount), 'ntd'));
  row.append(head, money);
  const base = baseItems[item.id];
  if (base && item.opinion && typeof base.amount === 'number' && item.amount !== base.amount) row.append(node('p', `原本 ${wan(base.amount)}`, 'was'));
  if (!item.locked && typeof item.amount === 'number' && !item.added) { const bar = rangeBar(item); if (bar) { bar.classList.add('more'); row.append(bar); } }
  if (item.note) row.append(node('p', item.note, 'note'));
  if (item.opinion && (readOnly || !isOkOnly(item.opinion))) row.append(myNote(opinionText('budget', item.opinion)));
  if (item.added && item.added.t) row.append(myNote(item.added.t));
  if (!readOnly && !item.locked) {
    if (item.added) row.append(opinionButton('修改', () => openSheet({ kind: 'add', pid: item.phase, id: item.id }), true, item.name));
    else row.append(opinionPair(item.opinion, item.name, () => toggleOk(draft.e, item.id, item.name, `budget-${item.phase}`), () => openSheet({ kind: 'budget', pid: item.phase, id: item.id })));
  }
  return row;
}

const sum = (costs, k) => costs.reduce((s, c) => s + (c[k] || 0), 0);
function renderCompare(p) {
  const c = p.compare;
  const box = node('div', undefined, 'compare'); box.id = `compare-${p.id}`;
  box.append(node('h3', c.title, 'block-title'));
  if (c.intro) box.append(node('p', c.intro, 'section-intro'));
  const options = c.options || [];
  const base = Math.min(...options.map(o => sum(o.costs || [], 'mid')));
  const grid = node('div', undefined, 'compare-grid');
  for (const o of options) {
    const costs = o.costs || [];
    const picked = draft.o[p.id] === o.id;
    const card = node('article', undefined, `compare-card${picked ? ' picked' : ''}`);
    card.append(node('h4', o.name), node('p', o.sub, 'compare-sub'));
    const mid = sum(costs, 'mid');
    const total = node('p', undefined, 'compare-total');
    total.append(node('span', '多出來約 '), node('strong', wan(mid)), node('span', `（${wan(sum(costs, 'low'))}–${wan(sum(costs, 'high'))}）`, 'ntd'));
    card.append(total);
    if (mid > base) card.append(node('p', `比最省的方案多 ${wan(mid - base)}`, 'compare-delta'));
    if (o.times && o.times.length) {
      const tl = node('ol', undefined, 'compare-times');
      for (const [t, what] of o.times) { const li = node('li'); li.append(node('span', t, 'event-time'), node('span', what)); tl.append(li); }
      card.append(node('p', '時間', 'prep-group'), tl);
    }
    const ul = node('ul', undefined, 'compare-costs');
    for (const it of costs) { const li = node('li'); li.append(node('span', it.item), node('strong', it.mid ? wan(it.mid) : '不增加')); ul.append(li); }
    card.append(node('p', '多出來的費用', 'prep-group'), ul);
    if (o.points) { const pts = node('ul', undefined, 'compare-points'); for (const t of o.points) pts.append(node('li', t)); card.append(pts); }
    if (!readOnly) {
      const btn = node('button', picked ? '✓ 我選這個（再按一下取消）' : '我比較傾向這個', 'button small secondary pick'); btn.type = 'button';
      btn.setAttribute('aria-pressed', String(picked));
      btn.addEventListener('click', () => {
        const before = snapshot();
        if (picked) delete draft.o[p.id]; else draft.o[p.id] = o.id;
        commit(picked ? '已取消選擇' : `已記下：比較傾向「${o.name}」`, before, `compare-${p.id}`);
      });
      card.append(btn);
    } else if (picked) card.append(node('p', '這位家人比較傾向這個', 'pill pill-new'));
    grid.append(card);
  }
  box.append(grid);
  if (c.conclusion) { const concl = node('p', undefined, 'tip'); concl.append(node('strong', '婚顧看法　'), document.createTextNode(c.conclusion)); box.append(concl); }
  if (c.unknown) box.append(node('p', c.unknown, 'planning-note'));
  if (c.sources) { const src = node('ul', undefined, 'fine-print'); for (const t of Object.values(c.sources)) src.append(node('li', `依據：${t}`)); box.append(src); }
  return box;
}

// 選填 talk：{ title, intro, steps: [{ time, topic, points[], say }], reminders[] }，家人當天討論用的小抄
function renderTalk(p) {
  const t = p.talk, box = fold(`talk-${p.id}`, t.title || '討論小抄', 'talk fold', !focusMode && (allViews || !isDone(p)));
  if (t.intro) box.append(node('p', t.intro, 'talk-intro'));
  const ol = node('ol', undefined, 'talk-steps');
  for (const s of t.steps || []) {
    const li = node('li'), body = node('div');
    body.append(node('h4', s.topic));
    if ((s.points || []).length) { const ul = node('ul'); for (const x of s.points) ul.append(node('li', x)); body.append(ul); }
    if (s.say) { const q = node('p', undefined, 'talk-say'); q.append(node('strong', '可以這樣說　'), document.createTextNode(s.say)); body.append(q); }
    li.append(node('span', s.time, 'event-time'), body); ol.append(li);
  }
  box.append(ol);
  if ((t.reminders || []).length) {
    box.append(node('h4', '提醒自己', 'prep-group'));
    const ul = node('ul', undefined, 'checklist'); for (const r of t.reminders) ul.append(node('li', r)); box.append(ul);
  }
  return box;
}

// 複製文字；不支援時改用 prompt 讓長輩長按複製
async function copyText(text, button, done) {
  try { if (!navigator.clipboard) throw new Error('no clipboard'); await navigator.clipboard.writeText(text); button.textContent = done; }
  catch (_) { window.prompt('請長按下方文字、全選後複製', text); }
}

// 選填 guides：[{ id, title, items[], template }]，討論與紀錄原則；template 可一鍵複製
function renderGuides(p) {
  const box = fold(`guides-${p.id}`, '討論與紀錄原則', 'talk guides fold', !focusMode && (allViews || !isDone(p)));
  for (const g of p.guides) {
    const part = node('div', undefined, 'guide'); part.id = `guide-${g.id}`;
    part.append(node('h4', g.title, 'prep-group'));
    const ol = node('ol', undefined, 'guide-list'); for (const x of g.items || []) ol.append(node('li', x)); part.append(ol);
    if (g.template) {
      const pre = node('pre', g.template, 'record-template');
      const b = node('button', '複製紀錄格式', 'button small secondary'); b.type = 'button';
      b.addEventListener('click', () => copyText(g.template, b, '已複製，可以貼到手機記事本'));
      part.append(pre, b);
    }
    box.append(part);
  }
  return box;
}

// 選填 memos：{ title, intro, common[], members: [{ id, role, focus, duties[], notes[] }] }，一人一頁；網址 #memo-<id> 直接打開該頁
let memoTab = location.hash.startsWith('#memo-') ? location.hash.slice(6) : null;
function renderMemos(p) {
  const m = p.memos, members = m.members || [];
  if (!members.some(x => x.id === memoTab)) memoTab = members[0]?.id;
  const box = fold(`memos-${p.id}`, m.title || '每個人的備忘錄', 'talk memos fold', location.hash.startsWith('#memo-') || (!focusMode && (allViews || !isDone(p))));
  if (m.intro) box.append(node('p', m.intro, 'talk-intro'));
  const tabs = node('div', undefined, 'memo-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', '選擇成員');
  const panels = [];
  const select = (id, focus) => {
    memoTab = id;
    for (const b of tabs.children) { const on = b.dataset.id === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); }
    for (const pn of panels) pn.hidden = pn.dataset.id !== id;
  };
  members.forEach((mb, i) => {
    const b = node('button', mb.role, 'memo-tab'); b.type = 'button'; b.id = `memo-tab-${mb.id}`; b.dataset.id = mb.id;
    b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', `memo-${mb.id}`);
    b.addEventListener('click', () => select(mb.id));
    b.addEventListener('keydown', ev => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[ev.key]; if (!step) return;
      ev.preventDefault(); select(members[(i + step + members.length) % members.length].id, true);
    });
    tabs.append(b);
    const pn = node('div', undefined, 'memo-panel'); pn.id = `memo-${mb.id}`; pn.dataset.id = mb.id;
    pn.setAttribute('role', 'tabpanel'); pn.setAttribute('aria-labelledby', b.id); pn.tabIndex = 0;
    pn.append(node('h4', `${mb.role}的備忘`), node('p', mb.focus, 'memo-focus'));
    const list = (title, items, cls) => { if (!(items || []).length) return; pn.append(node('h5', title, 'prep-group')); const ul = node('ul', undefined, cls); for (const x of items) ul.append(node('li', x)); pn.append(ul); };
    list('當天要做的事', mb.duties, 'checklist');
    list('提醒', mb.notes, 'memo-notes');
    list('大家都要記得', m.common, 'memo-notes');
    const link = node('button', '複製我這一頁的連結', 'button small secondary'); link.type = 'button';
    link.addEventListener('click', () => copyText(`${location.origin}${location.pathname}#memo-${mb.id}`, link, '已複製連結'));
    pn.append(link);
    panels.push(pn);
  });
  box.append(tabs, ...panels);
  select(memoTab);
  return box;
}

function renderPhases() {
  keepFolds();
  const host = $('phases'); host.replaceChildren();
  phases.forEach((p, idx) => {
    const sec = node('section', undefined, 'phase'); sec.id = `phase-${p.id}`; sec.setAttribute('aria-labelledby', `h-${p.id}`);
    const head = node('div', undefined, 'section-head');
    const hgroup = node('div'); hgroup.append(node('p', `第 ${idx + 1} 件事`, 'eyebrow'));
    const h2 = node('h2', p.label); h2.id = `h-${p.id}`; hgroup.append(h2);
    head.append(hgroup); if (p.status) head.append(node('span', p.status, `pill${isDone(p) ? ' pill-done' : ''}`));
    sec.append(head);
    // 已完成的事收成一行，要看再展開；檢視家人意見時照樣打開
    const main = isDone(p) ? fold(`done-${p.id}`, data.budgetTable ? '看當天紀錄' : '看當天紀錄與花費', 'done fold', readOnly || !allViews || location.hash.startsWith('#memo-')) : sec;
    if (main !== sec) sec.append(main);

    const card = node('div', undefined, `date-card wide${needsAsk(p) ? ' ask' : ' no-ask'}`); card.id = `date-${p.id}`;
    card.append(node('p', '日期', 'label'), node('h3', p.when, 'when-big'));
    if (p.candidates.length) { const chips = node('div', undefined, 'chips'); for (const c of p.candidates) chips.append(node('span', c, 'chip')); card.append(chips); }
    if (p.place) card.append(node('p', `地點：${p.place}`, 'detail'));
    if (p.why) card.append(node('p', p.why, 'detail more'));
    if (p.avoid) { const tip = node('p', undefined, 'tip more'); tip.append(node('strong', '婚顧提醒　'), document.createTextNode(p.avoid)); card.append(tip); }
    const dateOp = needsAsk(p) || draft.c[`date:${p.id}`] ? sectionOpinion('date', p.id) : null; if (dateOp) card.append(dateOp);
    main.append(card);

    const grid = node('div', undefined, 'phase-grid');
    const left = fold(`sched-${p.id}`, `當天行程（${p.schedule.length} 個步驟）`, 'fold');
    const tl = node('ol', undefined, 'timeline');
    for (const s of p.schedule) {
      const li = node('li'); const body = node('div');
      body.append(node('h4', s.title), node('p', s.detail));
      // 選填 link：{ url, text }，只接受 https（例如餐廳地圖）
      if (s.link && /^https:\/\//.test(s.link.url || '')) { const a = node('a', s.link.text || '開啟地圖', 'map-link'); a.href = s.link.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; body.append(a); }
      if (s.who) body.append(node('span', s.who, 'who'));
      li.append(node('span', s.time, 'event-time'), body); tl.append(li);
    }
    left.append(tl);
    if(p.id==='engagement'){const cue=node('a','看媒人腳本與奉茶小抄');cue.href='#cues';left.append(cue)}
    if (p.scheduleNote) left.append(node('p', p.scheduleNote, 'planning-note'));
    const schedOp = sectionOpinion('sched', p.id); if (schedOp) left.append(schedOp);
    const right = fold(`prep-${p.id}`, `要準備的東西（${p.prepare.reduce((n, g) => n + (g.items || []).length, 0)} 項）`, 'prepare fold', !focusMode && (allViews || (!isDone(p) && matchMedia('(min-width:761px)').matches)));
    for (const g of p.prepare) {
      right.append(node('h4', g.group, 'prep-group'));
      const ul = node('ul', undefined, 'checklist');
      for (const it of g.items || []) { const li = node('li'); li.append(node('span', it.text)); if (it.who) li.append(node('span', it.who, 'who')); ul.append(li); }
      right.append(ul);
    }
    const prepOp = sectionOpinion('prep', p.id); if (prepOp) right.append(prepOp);
    grid.append(left, right); main.append(grid);
    if (p.talk) main.append(renderTalk(p));
    if (p.guides) main.append(renderGuides(p));
    if (p.memos) main.append(renderMemos(p));
    if (p.compare) main.append(renderCompare(p));

    // 有總預算表時，各場不再列逐項金額
    if (data.budgetTable) { host.append(sec); return; }
    const bud = node('div', undefined, 'phase-budget'); bud.id = `budget-${p.id}`;
    const bh = node('div', undefined, 'budget-title');
    bh.append(node('h3', '這一場的預算', 'block-title'));
    const now = phaseTotal(p.id), was = phaseTotal(p.id, false);
    const sub = node('p', undefined, 'subtotal'); sub.append(node('span', '小計 '), node('strong', wan(now)));
    if (now !== was) sub.append(node('span', `（原本 ${wan(was)}）`, 'was'));
    bh.append(sub); bud.append(bh);
    const list = node('div', undefined, 'budget-list');
    for (const item of itemsOf(p.id)) list.append(renderBudgetRow(item));
    if (!list.children.length && p.budgetNote) list.append(node('p', p.budgetNote, 'empty'));
    bud.append(list);
    const pending = p.budget.filter(i => needsAsk(i) && !draft.e[i.id]).length;
    const bok = draft.c[`bok:${p.id}`];
    if (!readOnly && (pending || bok)) {
      const label = p.budget.some(i => draft.e[i.id]) ? `其他 ${pending} 筆都${OK_TEXT}` : `這一場的花費都${OK_TEXT}`;
      const b = node('button', bok ? `✓ ${label}（再按一下取消）` : label, `button small secondary bok${bok ? ' on' : ''}`); b.type = 'button';
      b.setAttribute('aria-pressed', String(!!bok));
      b.addEventListener('click', () => { const before = snapshot(); if (bok) delete draft.c[`bok:${p.id}`]; else draft.c[`bok:${p.id}`] = { f: 'ok' }; commit(bok ? '已取消' : `已記下：${p.short || p.label}其他花費都${OK_TEXT}`, before, `budget-${p.id}`); });
      bud.append(b);
    } else if (readOnly && bok) bud.append(node('p', `這位家人表示：其他花費都${OK_TEXT}`, 'mine'));
    if (!readOnly) { const add = node('button', '＋ 我想加一項花費', 'button secondary add-item'); add.type = 'button'; add.addEventListener('click', () => openSheet({ kind: 'add', pid: p.id })); bud.append(add); }
    main.append(bud);
    host.append(sec);
  });
}

function renderMonths() {
  const ol = $('month-list'); ol.replaceChildren();
  const cur = isoToday.slice(0, 7);
  const past = (data.months || []).filter(m => m.month < cur);
  let pastList;
  if (past.length) {
    const li = node('li', undefined, 'past-months'), box = fold('past-months', `已經過去的 ${past.length} 個月`, 'fold', false);
    pastList = node('ol', undefined, 'months'); box.append(pastList); li.append(box); ol.append(li);
  }
  // 近三個月直接看，更後面的收起來
  const later = (data.months || []).filter(m => m.month >= cur).slice(3);
  let laterItem, laterList;
  if (later.length) {
    laterItem = node('li', undefined, 'past-months'); const box = fold('later-months', `之後的 ${later.length} 個月`, 'fold', false);
    laterList = node('ol', undefined, 'months'); box.append(laterList); laterItem.append(box);
  }
  for (const m of data.months || []) {
    const li = node('li', undefined, 'month');
    if (m.month === cur) { li.classList.add('current'); li.setAttribute('aria-current', 'date'); }
    if (m.month < cur) li.classList.add('past');
    const [y, mo] = m.month.split('-');
    const head = node('div', undefined, 'month-head'); head.append(node('span', `${y} 年`, 'year'), node('strong', `${Number(mo)} 月`));
    if (m.month === cur) head.append(node('span', '這個月', 'pill pill-new'));
    const body = node('div'); body.append(node('h3', m.focus));
    const ul = node('ul');
    for (const t of m.tasks || []) { const it = node('li'); it.append(node('span', t.text)); if (t.who) it.append(node('span', t.who, 'who')); ul.append(it); }
    body.append(ul); li.append(head, body); (m.month < cur ? pastList : later.includes(m) ? laterList : ol).append(li);
  }
  if (laterItem) ol.append(laterItem);
}

function bars(rows, total) {
  const wrap = node('div', undefined, 'bars');
  for (const r of rows) {
    const row = node('div', undefined, 'bar-row');
    const pct = total ? Math.round(r.value / total * 100) : 0;
    const label = node('div', undefined, 'bar-label'); label.append(node('span', r.label), node('strong', `${wan(r.value)}・${pct}%`));
    const track = node('div', undefined, 'bar-track'); const fill = node('span', undefined, 'bar-fill'); fill.style.width = `${pct}%`; track.append(fill);
    row.append(label, track);
    if (r.was !== undefined && Math.round(r.was) !== Math.round(r.value)) row.append(node('p', `原本 ${wan(r.was)}`, 'was'));
    wrap.append(row);
  }
  return wrap;
}

// 選填 budgetTable：{ rows: [{ group, name, amount, note }], notes[] }，group 相同的列會集中並顯示小計，一張大類預算表（外帳），取代各場逐項預算
function renderBudgetTable(host) {
  const rows = data.budgetTable.rows, total = rows.reduce((t, x) => t + x.amount, 0), num = n => n.toLocaleString('zh-TW');
  const table = node('table', undefined, 'budget-table');
  table.append(node('caption', '單位：新台幣元'));
  const line = (cells, tag, scope) => { const tr = node('tr'); cells.forEach((c, i) => { const el = node(i ? tag : 'th', undefined, ['', 'num', 'num share'][i]); if (!i) el.scope = scope; else if (scope === 'col') el.scope = 'col'; el.append(...[].concat(c)); tr.append(el); }); return tr; };
  const head = node('thead'); head.append(line(['大類', '金額', '占比'], 'th', 'col'));
  table.append(head);
  const pct = n => `${(n / total * 100).toFixed(1)}%`;
  for (const g of [...new Set(rows.map(x => x.group || ''))]) {
    const mine = rows.filter(x => (x.group || '') === g), body = node('tbody');
    if (g) { const sum = mine.reduce((t, x) => t + x.amount, 0), tr = line([g, num(sum), pct(sum)], 'th', 'rowgroup'); tr.className = 'group-row'; body.append(tr); }
    for (const x of mine) body.append(line([[node('span', x.name, 'cat'), ...(x.note ? [node('span', x.note, 'cat-note')] : [])], num(x.amount), pct(x.amount)], 'td', 'row'));
    table.append(body);
  }
  const foot = node('tfoot'); foot.append(line(['支出合計', num(total), '100%'], 'td', 'row'));
  table.append(foot); host.append(table);
  if ((data.budgetTable.notes || []).length) { const ul = node('ul', undefined, 'fine-print'); for (const t of data.budgetTable.notes) ul.append(node('li', t)); host.append(ul); }
}

function renderSummary() {
  const host = $('budget-summary'); host.replaceChildren();
  if (data.budgetTable) { $('budget-intro').hidden = true; renderBudgetTable(host); return; }
  const after = grandTotal(true), before = grandTotal(false);
  const tiles = node('div', undefined, 'tiles');
  const t1 = node('div', undefined, 'tile'); t1.append(node('p', after !== before ? (readOnly ? '照這位家人的意見' : '照您的意見') : '目前試算合計'), node('strong', wan(after)), node('span', ntd(after), 'ntd'));
  tiles.append(t1);
  if (after !== before) {
    const t2 = node('div', undefined, 'tile'); t2.append(node('p', '原本試算'), node('strong', wan(before)), node('span', ntd(before), 'ntd'));
    const t3 = node('div', undefined, 'tile accent'); t3.append(node('p', '差別'), node('strong', signedWan(after - before)));
    tiles.append(t2, t3);
  }
  host.append(tiles);
  const grid = node('div', undefined, 'summary-grid');
  const a = node('div'); a.append(node('h3', '依每一件事分', 'block-title'));
  a.append(bars(phases.map(p => ({ label: p.short || p.label, value: phaseTotal(p.id), was: phaseTotal(p.id, false) })), after));
  grid.append(a); host.append(grid);
  if (data.budgetNotes && data.budgetNotes.length) { const notes = node('ul', undefined, 'fine-print'); for (const t of data.budgetNotes) notes.append(node('li', t)); host.append(notes); }
}

// ---------- 傳意見區 ----------
function renderBasket() {
  $('filled-at').value = formatFeedbackTime(readOnly ? proposal.t : draft.t);
  const list = opinions();
  const ul = $('opinion-list'); ul.replaceChildren();
  if (!list.length) {
    const li = node('li', undefined, 'empty-line');
    li.append(document.createTextNode('還沒有意見。每一項旁邊，沒問題按 '), node('span', OK_TEXT, 'inline-chip ok-chip'), document.createTextNode('，有不同想法再按 '), node('span', MORE_TEXT, 'inline-chip'), document.createTextNode('。也可以直接在下面寫。'));
    ul.append(li);
  }
  list.forEach((o, i) => {
    const li = node('li', undefined, 'opinion-item');
    const body = node('div'); body.append(node('span', `${i + 1}. 【${o.phase.short || o.phase.label}】${o.label}`, 'opinion-label'), node('span', o.text, 'opinion-text'));
    li.append(body);
    if (!readOnly) {
      const acts = node('div', undefined, 'opinion-actions');
      const edit = node('button', '修改', 'text-button strong'); edit.type = 'button'; edit.addEventListener('click', o.open);
      const del = node('button', '刪除', 'text-button'); del.type = 'button';
      del.addEventListener('click', () => { const before = snapshot(); o.remove(); commit('已刪除這則意見', before, 'feedback'); });
      acts.append(edit, del); li.append(acts);
    }
    ul.append(li);
  });
  const count = list.length + (draft.m.trim() ? 1 : 0);
  $('opinion-count').textContent = list.length ? `共 ${list.length} 則` : '';
  const dock = $('dock');
  dock.hidden = readOnly || !count;
  $('dock-text').textContent = `已記下 ${count} 則意見，還沒${ENDPOINT ? '送出' : '傳出'}`;
  if (count) $('sent-panel').hidden = true;
  const text = feedbackText();
  $('line-button').href = `https://line.me/R/share?text=${encodeURIComponent(text)}`;
  const mail = data.feedback && /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(data.feedback.email || '') ? data.feedback.email : '';
  $('email-button').hidden = !mail;
  if (mail) $('email-button').href = `mailto:${mail}?subject=${encodeURIComponent(`婚禮小冊的意見${draft.n.trim() ? `：${draft.n.trim()}` : ''}`)}&body=${encodeURIComponent(text)}`;
  $('send-area').classList.toggle('ready', !!count);
}

function renderQuestions() {
  const ol = $('questions'); ol.replaceChildren();
  // 「兩家一起商量」排前面，再來是「擬定」；同一類保留 content.js 的順序
  const list = questionList().map((x, i) => ({ ...x, i })).sort((a, b) => (a.scope === 'couple') - (b.scope === 'couple') || a.i - b.i);
  for (const { key, q, scope, choices } of list) {
    const li = node('li', undefined, 'question'); li.id = `q-${key}`;
    if (scope) li.append(node('span', SCOPES[scope], `pill scope scope-${scope}`));
    li.append(node('span', q, 'question-text'));
    const o = draft.q[key];
    if (choices.length) {
      const row = node('div', undefined, 'q-choices'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', `「${q}」的選項`);
      for (const c of choices) {
        const on = !!o && o.c === c;
        const b = node('button', on ? `✓ ${c}` : c, `q-choice${on ? ' on' : ''}`); b.type = 'button'; b.disabled = readOnly;
        b.setAttribute('aria-pressed', String(on));
        b.addEventListener('click', () => {
          const before = snapshot(); const cur = draft.q[key];
          if (on) { if (cur.t) delete cur.c; else delete draft.q[key]; commit('已取消這個選擇', before, `q-${key}`); return; }
          draft.q[key] = { ...(cur || {}), q: q.slice(0, 200), c };
          commit(`已記下：${c}`, before, `q-${key}`);
        });
        row.append(b);
      }
      li.append(row);
    }
    if (o && (o.t || readOnly)) li.append(myNote([o.c, o.t].filter(Boolean).join('——'), '我的回答'));
    if (!readOnly) li.append(opinionButton(choices.length ? '想多說一點' : KINDS.q.button, () => openSheet({ kind: 'q', key, q, choices }), !!(o && o.t), q, choices.length ? '改我的補充' : '改我的回答'));
    ol.append(li);
  }
  // 已回答、但題目已被改寫或移除的回答，仍保留在「傳意見」清單裡
}

// ---------- 精簡模式：只看要表態的地方 ----------
let focusMode = false;
try { focusMode = !readOnly && localStorage.getItem('alive-wedding-focus') === '1'; } catch (_) { /* 忽略 */ }
// 已送出的表態點記在這支手機，送出後進度不會歸零
let sentKeys = new Set();
try { sentKeys = new Set(JSON.parse(localStorage.getItem('alive-wedding-sent') || '[]')); } catch (_) { /* 忽略 */ }
function askTargets() {
  const t = [];
  const add = (key, done, href) => t.push({ key, done: done || (!readOnly && sentKeys.has(key)), href });
  for (const p of phases) {
    if (needsAsk(p)) add(`date:${p.id}`, !!draft.c[`date:${p.id}`], `#date-${p.id}`);
    if (p.compare) add(`compare:${p.id}`, !!draft.o[p.id], `#compare-${p.id}`);
    // 每一場的預算算一個表態點：每筆都表態過，或按了「其他花費都沒意見」
    const asks = p.budget.filter(needsAsk);
    if (asks.length) add(`budget:${p.id}`, !!draft.c[`bok:${p.id}`] || asks.every(i => draft.e[i.id]), `#budget-${p.id}`);
  }
  for (const { key } of questionList()) add(`q:${key}`, !!draft.q[key], `#q-${key}`);
  return t;
}
function renderFocus() {
  document.body.classList.toggle('focus-mode', focusMode); document.body.classList.toggle('has-budget-table', !!data.budgetTable);
  for (const id of ['focus-toggle', 'focus-start']) { const b = $(id); if (!b) continue; b.setAttribute('aria-pressed', String(focusMode)); }
  $('focus-toggle').textContent = focusMode ? '看完整內容' : '只看要表態的';
  $('focus-start').textContent = focusMode ? '回到完整內容' : '只看需要我表態的地方';
  const t = askTargets(); const done = t.filter(x => x.done).length;
  const bar = $('focus-bar'); bar.hidden = !focusMode;
  $('focus-progress-text').textContent = done === t.length ? `${t.length} 個地方都表態了，謝謝您！到最下面傳給新人吧。` : `共 ${t.length} 個地方等您表態，已完成 ${done} 個`;
  $('focus-progress-fill').style.width = `${t.length ? Math.round(done / t.length * 100) : 0}%`;
  const next = t.find(x => !x.done); $('focus-next').hidden = !next; if (next) $('focus-next').href = next.href;
}
function setFocus(on) {
  focusMode = on; resetFolds();
  try { localStorage.setItem('alive-wedding-focus', on ? '1' : ''); } catch (_) { /* 忽略 */ }
  renderAll();
  if (on) $('focus-bar').scrollIntoView({ block: 'start' }); else if (allViews) $('overview').scrollIntoView({ block: 'start' }); else route();
}

function renderAll() { renderNext(); renderRoadmap(); renderPhases(); renderSummary(); renderQuestions(); renderBasket(); renderStatus(); renderFocus(); applyView(); }

// ---------- 復原與提示 ----------
const snapshot = () => JSON.stringify(draft);
let toastTimer;
function toast(message, before) {
  const t = $('toast'); $('toast-text').textContent = message;
  const undo = $('toast-undo'); undo.hidden = !before;
  undo.onclick = () => { draft = sanitize(JSON.parse(before)); save(); renderAll(); toast('已復原'); };
  t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}
function commit(message, before, focusId) {
  save(); renderAll(); toast(message, before);
  if (focusId) document.getElementById(focusId)?.scrollIntoView({ block: 'nearest' });
}

// ---------- 意見視窗 ----------
const sheet = $('sheet');
let ctx = null; // { kind, pid, id }
function radioGroup(host, name, options, value, onChange) {
  host.replaceChildren();
  for (const [v, label] of options) {
    const lab = node('label', undefined, 'choice');
    const inp = node('input'); inp.type = 'radio'; inp.name = name; inp.value = v; inp.checked = v === value;
    inp.addEventListener('change', () => onChange(v));
    lab.append(inp, node('span', label)); host.append(lab);
  }
}
const parseAmount = v => { const s = String(v).replace(/[^\d]/g, ''); return s ? Math.min(Number(s), 1e8) : undefined; };
const stepOf = n => n >= 100000 ? 10000 : n >= 10000 ? 1000 : 500;
// 金額提示：預算項目同時顯示和原本差多少，長輩一眼看得出是加還是減
function amountHint(n) {
  if (n === undefined) return '不確定可以不填';
  const base = ctx && ctx.kind === 'budget' && baseItems[ctx.id] ? baseItems[ctx.id].amount : undefined;
  return `＝ ${wan(n)}` + (typeof base === 'number' && n !== base ? `（比原本${signedWan(n - base)}）` : '');
}
function setAmount(n) { $('sheet-amount-input').value = n === undefined ? '' : n.toLocaleString('zh-TW'); $('sheet-amount-hint').textContent = amountHint(n); }
function syncSheet() {
  const f = ctx.f;
  const showAmount = ctx.kind === 'add' || (ctx.kind === 'budget' && (f === 'less' || f === 'more'));
  $('sheet-amount').hidden = !showAmount;
  $('sheet-error').textContent = '';
}
function openSheet(target) {
  if (readOnly) return;
  const p = phaseById[target.pid];
  ctx = { ...target };
  let existing = null; let item = null;
  if (target.kind === 'budget') { item = baseItems[target.id]; existing = draft.e[target.id]; }
  else if (target.kind === 'add') existing = target.id ? draft.ad.find(a => a.id === target.id) : null;
  else if (target.kind === 'q') existing = draft.q[target.key] && { ...draft.q[target.key], f: draft.q[target.key].c };
  else existing = draft.c[`${target.kind}:${target.pid}`];
  ctx.f = existing && existing.f !== 'ok' ? existing.f : undefined;

  $('sheet-title').textContent = target.kind === 'add' ? '我想加一項花費' : target.kind === 'q' ? KINDS.q.title : MORE_TEXT;
  const where = [p ? p.label : '一起商量'];
  if (item) where.push(item.name, typeof item.amount === 'number' ? `目前 ${wan(item.amount)}` : '');
  else if (target.kind === 'date') where.push(p.when);
  else if (target.kind === 'q') where.splice(0, 1, target.q);
  $('sheet-context').textContent = where.filter(Boolean).join('・');
  // 「合理，OK」和「我有意見」是二選一：從 OK 進來時先說清楚，記下後會換成這則意見
  const wasOk = target.kind !== 'q' && target.kind !== 'add' && existing && existing.f === 'ok';
  if (wasOk) $('sheet-context').textContent += `（目前選的是「${OK_TEXT}」，記下後會改成這則意見）`;
  $('sheet-name-field').hidden = target.kind !== 'add';
  $('sheet-name').value = target.kind === 'add' && existing ? existing.nm : '';
  const qChoices = target.kind === 'q' ? (target.choices || []).map(c => [c, c]) : [];
  $('sheet-choices').hidden = target.kind === 'add' || (target.kind === 'q' && !qChoices.length);
  if (qChoices.length) radioGroup($('sheet-choice-list'), 'feel', qChoices, ctx.f, v => { ctx.f = v; });
  if (target.kind !== 'add' && target.kind !== 'q') radioGroup($('sheet-choice-list'), 'feel', KINDS[target.kind].choices.filter(c => c[0] !== 'ok'), ctx.f, v => { ctx.f = v; if ((v === 'less' || v === 'more') && item && $('sheet-amount-input').value === '' && typeof item.amount === 'number') setAmount(item.amount); syncSheet(); });
  setAmount(existing && existing.a !== undefined ? existing.a : undefined);
  const presets = $('sheet-presets'); presets.replaceChildren();
  if (item && typeof item.low === 'number' && item.high > item.low) {
    for (const [label, v] of [['低標', item.low], ['原本', item.amount], ['高標', item.high]]) {
      const b = node('button', `${label} ${wan(v)}`, 'chip-button'); b.type = 'button'; b.addEventListener('click', () => setAmount(v)); presets.append(b);
    }
  }
  $('sheet-text').value = existing ? existing.t || '' : '';
  $('sheet-text').placeholder = target.kind === 'add' ? '例如：長輩休息室的下午茶' : KINDS[target.kind].placeholder || '想到什麼都可以寫';
  $('sheet-delete').hidden = !existing;
  syncSheet();
  if (typeof sheet.showModal === 'function') sheet.showModal(); else sheet.setAttribute('open', '');
  (target.kind === 'add' ? $('sheet-name') : target.kind === 'q' ? $('sheet-text') : sheet.querySelector('input[name=feel]')).focus();
}
function closeSheet() { if (typeof sheet.close === 'function') sheet.close(); else sheet.removeAttribute('open'); }
$('sheet-amount-input').addEventListener('input', () => { $('sheet-amount-hint').textContent = amountHint(parseAmount($('sheet-amount-input').value)); });
$('sheet-amount-input').addEventListener('blur', () => setAmount(parseAmount($('sheet-amount-input').value)));
for (const [id, dir] of [['sheet-minus', -1], ['sheet-plus', 1]]) $(id).addEventListener('click', () => {
  const n = parseAmount($('sheet-amount-input').value) || 0;
  setAmount(Math.max(0, n + dir * stepOf(dir < 0 ? Math.max(n - 1, 0) : n)));
});
$('sheet-close').addEventListener('click', closeSheet);
sheet.addEventListener('click', ev => { if (ev.target === sheet) closeSheet(); });
$('sheet-delete').addEventListener('click', () => {
  const before = snapshot();
  if (ctx.kind === 'budget') delete draft.e[ctx.id];
  else if (ctx.kind === 'add') draft.ad = draft.ad.filter(a => a.id !== ctx.id);
  else if (ctx.kind === 'q') delete draft.q[ctx.key];
  else delete draft.c[`${ctx.kind}:${ctx.pid}`];
  closeSheet(); commit('已刪除這則意見', before);
});
$('sheet-form').addEventListener('submit', ev => {
  ev.preventDefault();
  const text = $('sheet-text').value.trim().slice(0, 500);
  const amount = parseAmount($('sheet-amount-input').value);
  const before = snapshot();
  let anchor;
  if (ctx.kind === 'add') {
    const name = $('sheet-name').value.trim().slice(0, 40);
    if (!name) { $('sheet-error').textContent = '請寫一下是什麼花費，例如「長輩下午茶」。'; $('sheet-name').focus(); return; }
    const x = { id: ctx.id || `n${Date.now().toString(36)}`, p: ctx.pid, nm: name };
    if (amount !== undefined) x.a = amount; if (text) x.t = text;
    const i = draft.ad.findIndex(a => a.id === x.id); if (i >= 0) draft.ad[i] = x; else draft.ad.push(x);
    anchor = `budget-${ctx.pid}`;
  } else if (ctx.kind === 'q') {
    if (!text && !ctx.f) { $('sheet-error').textContent = (ctx.choices || []).length ? '請點一個選項，或寫幾個字都可以。' : '請寫幾個字，或按鍵盤上的麥克風用說的。'; $('sheet-text').focus(); return; }
    const x = { q: ctx.q.slice(0, 200) }; if (ctx.f) x.c = ctx.f; if (text) x.t = text;
    draft.q[ctx.key] = x; anchor = `q-${ctx.key}`;
  } else {
    if (!ctx.f && !text) { $('sheet-error').textContent = '請點一個看法，或寫幾個字都可以。'; return; }
    const x = {}; if (ctx.f) x.f = ctx.f; if (text) x.t = text;
    if (ctx.kind === 'budget') {
      const base = baseItems[ctx.id];
      if ((x.f === 'less' || x.f === 'more') && amount !== undefined && amount !== base.amount) {
        x.a = amount;
        // 以填的金額為準：點「太多」卻填了比原本高的數字（或相反），看法跟著金額改，避免試算表出現矛盾
        if (typeof base.amount === 'number') x.f = amount < base.amount ? 'less' : 'more';
      }
      draft.e[ctx.id] = x; anchor = `budget-${ctx.pid}`;
    } else { draft.c[`${ctx.kind}:${ctx.pid}`] = x; anchor = `${ctx.kind}-${ctx.pid}`; }
  }
  closeSheet(); commit('已記下您的意見（還沒傳出）', before, anchor);
});

// ---------- 送出 ----------
$('name').value = draft.n; $('message').value = draft.m;
$('name').addEventListener('input', () => { draft.n = $('name').value.slice(0, 40); save(); renderBasket(); });
$('message').addEventListener('input', () => { draft.m = $('message').value.slice(0, 2000); save(); renderBasket(); });
function nothingToSend(ev) {
  if (opinions().length || draft.m.trim()) return false;
  ev.preventDefault();
  $('feedback-status').textContent = '還沒有任何意見。可以先在上面按「合理，OK」或「我有意見」，或在「其他想說的話」寫下來。';
  return true;
}
$('line-button').addEventListener('click', ev => { if (!nothingToSend(ev)) $('feedback-status').textContent = '正在開啟 LINE：請選新人（或家族群組），再按「傳送」。傳完後，可以按最下面的「清空，重新開始」。'; });
$('email-button').addEventListener('click', ev => { if (!nothingToSend(ev)) $('feedback-status').textContent = '正在開啟郵件程式，請按「寄出」才會送到。沒有開啟的話，請改用 LINE 或複製文字。'; });
$('copy-button').addEventListener('click', async ev => {
  if (nothingToSend(ev)) return;
  const text = feedbackText();
  try {
    if (!navigator.clipboard) throw new Error('no clipboard');
    await navigator.clipboard.writeText(text);
    $('manual-copy').hidden = true;
    $('feedback-status').textContent = '已複製，還沒有傳出。請到 LINE 或訊息裡「貼上」，傳給新人。';
  } catch (_) {
    $('manual-copy').hidden = false; $('copy-text').value = text; $('copy-text').focus(); $('copy-text').select();
    $('feedback-status').textContent = '無法自動複製，請長按下方文字、全選後複製。還沒有傳出。';
  }
});
$('reset-draft').addEventListener('click', () => {
  if (!confirm('確定要清空這支手機上的所有意見嗎？（已經傳出的不受影響）')) return;
  const before = snapshot();
  draft = { ...emptyDraft(), n: draft.n }; save(); $('message').value = '';
  $('feedback-status').textContent = '';
  renderAll(); toast('已清空，可以重新開始', before);
});
$('dock-go').addEventListener('click', () => { go('feedback'); route(); $('feedback-title').focus({ preventScroll: true }); });
$('dock-go').textContent = ENDPOINT ? '去送出' : '傳給新人';

// ---------- 直接送進 Google 試算表 ----------
function newId() { const a = new Uint8Array(10); crypto.getRandomValues(a); return Array.from(a, b => b.toString(36).padStart(2, '0')).join('').slice(0, 20); }
if (ENDPOINT) {
  $('sheet-button').hidden = false; $('sheet-help').hidden = false;
  $('other-actions').prepend($('line-button'));
  $('line-primary').hidden = true;
  $('other-ways-summary').textContent = '送不出去？改用 LINE 或其他方式';
  $('howto-send-title').textContent = '送出給新人';
  $('howto-send-text').textContent = '全部看完，到最下面按「送出給新人」，一按就送到。';
  $('howto-privacy').textContent = '意見會先記在您的手機裡；按「送出給新人」後，才會存進新人的 Google 試算表，只有新人看得到，也不會改到這一頁。';
  $('sheet-help').textContent = '按一下就會存進新人的 Google 試算表（只有新人看得到），不用開 LINE。';
}
async function sendToSheet() {
  const list = opinions();
  if (!list.length && !draft.m.trim()) { $('feedback-status').textContent = '還沒有任何意見。可以先在上面按「合理，OK」或「我有意見」，或在「其他想說的話」寫下來。'; return; }
  if (!draft.sid) { draft.sid = newId(); save(); }
  const payload = {
    v: 1, id: draft.sid, sentAt: new Date().toISOString(), name: draft.n.trim(), version: data.version || '', message: draft.m.trim(),
    before: grandTotal(false), after: grandTotal(true), url: proposalUrl(),
    opinions: list.map(o => o.rec), raw: draft, hp: $('hp').value
  };
  const btn = $('sheet-button'); btn.disabled = true; btn.textContent = '送出中，請稍等…';
  $('feedback-status').textContent = '';
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    // 用 text/plain 避免瀏覽器先送 CORS 預檢；Apps Script 會轉址後回傳 JSON
    const res = await fetch(ENDPOINT, { method: 'POST', body: JSON.stringify(payload), signal: ctrl.signal, redirect: 'follow' });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || 'failed');
    const sentCount = list.length + (draft.m.trim() ? 1 : 0);
    for (const x of askTargets()) if (x.done) sentKeys.add(x.key);
    try { localStorage.setItem('alive-wedding-sent', JSON.stringify([...sentKeys])); } catch (_) { /* 忽略 */ }
    draft = { ...emptyDraft(), n: draft.n }; save(); $('message').value = '';
    renderAll();
    const time = formatFeedbackTime(payload.sentAt);
    $('sent-text').textContent = `${time} 送出 ${sentCount} 則意見。新人會整理後和兩家討論。還有想到的，可以繼續按「我有意見」再送一次。`;
    $('line-notify').href = `https://line.me/R/share?text=${encodeURIComponent(`我在婚禮小冊留了 ${sentCount} 則意見，已經送到意見表了。${draft.n.trim() ? `——${draft.n.trim()}` : ''}`)}`;
    $('sent-panel').hidden = false; $('sent-panel').focus();
  } catch (_) {
    $('feedback-status').textContent = '沒有送出去，可能是網路不穩。請再按一次「送出給新人」；還是不行，請打開下面的「改用 LINE」。';
    $('other-ways').open = true;
  } finally {
    clearTimeout(timer); btn.disabled = false; btn.textContent = '送出給新人';
  }
}
$('sheet-button').addEventListener('click', sendToSheet);
for (const id of ['focus-toggle', 'focus-start']) $(id).addEventListener('click', () => setFocus(!focusMode));
$('focus-exit').addEventListener('click', () => setFocus(false));

// ---------- 新人點開長輩傳來的連結 ----------
if (readOnly) {
  document.body.classList.add('read-only');
  $('focus-toggle').hidden = true;
  $('proposal-banner').hidden = false;
  $('proposal-title').textContent = `${draft.n.trim() || '家人'}的意見（尚未採納）`;
  const when = typeof proposal.t === 'string' ? formatFeedbackTime(proposal.t) : '';
  const ver = typeof proposal.ver === 'string' ? proposal.ver.slice(0, 40) : '';
  $('proposal-meta').textContent = `${when ? `${when} 傳來・` : ''}看的是「${ver || '未知版本'}」。底色標示的地方就是這位家人的意見。${ver && ver !== data.version ? '（正式版本已更新，部分內容可能不同。）' : ''}`;
  $('feedback-title').textContent = '這位家人的意見';
  $('name').disabled = true; $('message').disabled = true;
  $('copy-json').addEventListener('click', async () => {
    const json = JSON.stringify({ from: draft.n, date: when, baseVersion: ver, message: draft.m, budget: draft.e, added: draft.ad, sections: draft.c, prefer: draft.o, readable: opinions().map(o => `【${o.phase.short}】${o.label}：${o.text}`) }, null, 2);
    try { await navigator.clipboard.writeText(json); $('copy-json').textContent = '已複製'; }
    catch (_) { $('manual-copy').hidden = false; $('copy-text').value = json; $('copy-text').select(); $('feedback').scrollIntoView(); }
  });
}

$('font').addEventListener('click', () => {
  const large = document.documentElement.classList.toggle('large-text');
  $('font').setAttribute('aria-pressed', String(large));
  $('font').textContent = large ? '恢復原本字級' : '字再大一點';
  try { localStorage.setItem('alive-wedding-large', large ? '1' : ''); } catch (_) { /* 忽略 */ }
});
try { if (localStorage.getItem('alive-wedding-large')) $('font').click(); } catch (_) { /* 忽略 */ }
$('print').addEventListener('click', () => window.print());


const olderDecisions = (data.decisions || []).slice(4);
const olderBox = olderDecisions.length ? fold('older-decisions', `更早的紀錄（${olderDecisions.length} 則）`, 'fold older', false) : null;
for (const item of data.decisions || []) {
  const row = node('article', undefined, 'decision'); const time = node('time', item.date); time.dateTime = item.date;
  row.append(time, node('h3', item.title), node('p', item.detail)); (olderBox && olderDecisions.includes(item) ? olderBox : $('decisions')).append(row);
}
if (olderBox) $('decisions').append(olderBox);
for (const s of data.sources || []) { const li = node('li'); const a = node('a', s.title); a.href = s.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.append(a); $('sources').append(li); }


// 每個工作與訂單各自記錄，不寫入公開內容或意見草稿。
function switches(label,choices,change){
 const root=node('div',null,'switches');root.setAttribute('role','group');root.setAttribute('aria-label',label);
 const api={root,value:choices[0],set(v){api.value=v;for(const b of root.children)b.setAttribute('aria-pressed',String(b.textContent===v))}};
 for(const v of choices){const b=node('button',v);b.type='button';b.onclick=()=>{api.set(v);change(v)};root.append(b)}
 api.set(api.value);return api;
}
function setupPacking(groups){
 const root=document.getElementById('orders');
 if(!root||readOnly||!data.orders){if(root)root.hidden=true;return null}
 const key='alive-prep-2027-v1',note=node('p','進度只存於這台裝置的瀏覽器。清除網站資料會移除紀錄。','local-note');
 let db={tasks:{},orders:{},extra:[]},writable=true;
 function warn(){writable=false;note.textContent='瀏覽器無法儲存，這次變更只在本頁有效。';note.setAttribute('role','alert')}
 try{const v=JSON.parse(localStorage.getItem(key));if(v){if(!v.tasks||!v.orders||!Array.isArray(v.extra))throw Error();db=v}}catch{warn()}
 function write(){if(writable)try{localStorage.setItem(key,JSON.stringify(db))}catch{warn()}}
 const paths={
  採購:['已詢價','已訂購','已出貨','已到貨','已驗收'],
  預訂:['已詢價','已保留','已預訂','已確認細節','已履約'],
  租借:['已詢價','已預約','已確認取件','已取件','已歸還']
 };
 const names={採購:['詢價','訂購','出貨','到貨','驗收'],預訂:['詢價','保留','預訂','確認','履約'],租借:['詢價','預約','約取件','取件','歸還']};
 const money=['未確認','尚未付款','已付訂金','尾款待付','已付清','免付款'];
 const owes=r=>money.slice(1,4).includes(r.pay),back=r=>r.stage==='已取件',refund=r=>r.deposit==='待退押';
 const all=()=>[...db.extra,...data.orders],active=()=>all().filter(([id])=>!db.orders[id]?.skip);
 const tasks=groups.flatMap(g=>g.tasks.map(t=>g.event+'|'+t[1]));
 const taskStat=document.getElementById('task-stat'),counter=node('p',null,'order-count'),list=node('div'),info=node('p',null,'order-info');
 counter.setAttribute('role','status');
 const event=switches('場次',['全部','文定','迎娶晚宴'],draw);
 const tools=node('div',null,'order-tools'),find=node('input');find.type='search';find.placeholder='找喜餅、飯店、聘金盒…';find.setAttribute('aria-label','搜尋訂單');find.oninput=draw;
 const more=node('details'),mode=switches('按狀態查看',['全部項目','未就緒','已就緒','待付款','尾款待付','待歸還','待退押','不適用'],draw);
 more.append(node('summary','按狀態找'),mode.root);
 const add=node('details'),form=node('form'),name=node('input'),scene=switches('場次',['文定','迎娶晚宴'],()=>{}),kind=switches('類別',['採購','預訂','租借'],()=>{});
 name.required=true;name.maxLength=48;name.placeholder='例如 禮車車彩';name.setAttribute('aria-label','新增品項名稱');
 add.append(node('summary','＋ 新增品項'),form);form.append(name,scene.root,kind.root,node('button','加入清單','button small'));
 tools.append(find,more,add);root.append(event.root,tools,counter,info,list,note);
 const match=r=>mode.value==='不適用'?r.skip:!r.skip&&({'全部項目':true,'未就緒':!r.ready,'已就緒':r.ready,'待付款':owes(r),'尾款待付':r.pay==='尾款待付','待歸還':back(r),'待退押':refund(r)})[mode.value];
 function stats(){
  const pool=active().filter(([,e])=>event.value==='全部'||e===event.value).map(([id])=>db.orders[id]||{});
  const n=fn=>pool.filter(fn).length;
  counter.textContent='準備好 '+n(r=>r.ready)+' / '+pool.length+'　待付款 '+n(owes)+'　待歸還 '+n(back)+'　待退押 '+n(refund);
  taskStat.textContent=tasks.filter(t=>db.tasks[t]).length+' / '+tasks.length+' 已完成';
 }
 function tick(title,v,on){
  const label=node('label',null,'ck-tick'),c=node('input');c.type='checkbox';c.checked=!!v;c.onchange=()=>on(c.checked);label.append(c,node('span',title));return label
 }
 form.onsubmit=e=>{e.preventDefault();if(!name.value.trim())return name.focus();
  db.extra.unshift(['order-'+Date.now(),scene.value,kind.value,name.value.trim()]);write();
  find.value=name.value='';event.set(scene.value);mode.set('全部項目');add.open=false;draw();const first=list.querySelector('details');first.open=true;first.querySelector('summary').focus()};
 function draw(){
  list.replaceChildren();let count=0;
  for(const group of ['文定','迎娶晚宴']){
   if(event.value!=='全部'&&event.value!==group)continue;
   let first=true;
   for(const [id,ev,k,title] of all()){
    const r=db.orders[id]??={};
    if(ev!==group||!match(r)||!(title+k+(r.memo||'')).includes(find.value.trim()))continue;
    if(first){list.append(node('h3',group==='文定'?'4 / 24　文定':'7 / 17　迎娶晚宴'));first=false}
    count++;
    const row=node('details',null,'order-line'),head=node('summary'),status=node('span'),main=node('div',null,'order-main');
    head.append(node('strong',title),status);row.append(head,main);list.append(row);
    const rail=node('div',null,'journey'),next=node('button',null,'next-step'),action=node('div',null,'order-action');
    rail.setAttribute('role','group');rail.setAttribute('aria-label',title+'進度');
    function refresh(){
     const ix=paths[k].indexOf(r.stage);
     const flags=[r.ready?'✓ 就緒':'',ix<0?'未開始':r.stage,r.pay&&r.pay!=='未確認'?r.pay:'',back(r)?'待歸還':'',refund(r)?'待退押':'',r.date?'下次 '+r.date.slice(5).replace('-','/'):''];
     status.textContent=r.skip?'不適用':flags.filter(Boolean).join(' · ');
     status.classList.toggle('needs',!!(owes(r)||back(r)||refund(r)));
     Array.from(rail.children).forEach((b,i)=>{b.dataset.step=i<=ix?'✓':i+1;b.setAttribute('aria-pressed',String(i===ix));b.classList.toggle('reached',i<=ix)});
     next.hidden=ix===4;next.textContent=ix===4?'':'記為'+paths[k][ix+1];
    }
    function set(prop,v){r[prop]=v;write();refresh();if(!match(r)){draw()}else stats()}
    if(!r.skip){
     for(const [i,text] of names[k].entries()){
      const b=node('button',text);b.type='button';b.onclick=()=>set('stage',paths[k][i]);rail.append(b)
     }
     next.onclick=()=>set('stage',paths[k][paths[k].indexOf(r.stage)+1]);
     const clear=node('button','回到未開始','text-button');clear.onclick=()=>set('stage','');
     action.append(next,tick('準備好',r.ready,v=>set('ready',v)));
     main.append(rail,action);
     function choices(label,key,options){
      const picker=switches(label,options,v=>set(key,v));picker.set(r[key]||options[0]);
      main.append(node('h4',label),picker.root)
     }
     choices('付款','pay',money);
     if(k==='租借')choices('押金','deposit',['未確認','免押金','待退押','已退押']);
     const extra=node('details',null,'order-more'),fields=node('div',null,'ck-fields');
     extra.append(node('summary','日期、備註與其他設定'),fields,clear);
     const dates=[['date','下次處理日'],['delivery',k==='採購'?'預計到貨日':k==='租借'?'取件日':'使用日'],['balance','尾款期限']];
     if(k==='租借')dates.push(['dueBack','歸還期限']);
     for(const [prop,label] of [...dates,['memo','備註']]){
      const l=node('label',label),input=node('input');input.type=prop==='memo'?'text':'date';input.value=r[prop]||'';if(prop==='memo')input.maxLength=160;
      input.oninput=()=>set(prop,input.value);l.append(input);fields.append(l)
     }
     extra.append(tick('不適用，移出統計',false,v=>set('skip',v)));main.append(extra)
    }else main.append(tick('不適用，取消勾選即可恢復',true,v=>set('skip',v)));
    if(id.startsWith('order-')){
     const del=node('button','刪除此自訂項目','text-button');del.onclick=()=>{if(confirm('刪除「'+title+'」及其本機紀錄？')){db.extra=db.extra.filter(x=>x[0]!==id);delete db.orders[id];write();draw()}};(main.querySelector('.order-more')||main).append(del)
    }
    refresh();
   }
  }
  info.textContent=!count?'找不到項目，請清除搜尋或切換篩選。':mode.value==='全部項目'?'點品項，選擇已做到哪一步。付款與歸還分開記錄。':mode.value+' · '+count+' 項';
  stats()
 }
 draw();
 return (g,title)=>{const id=g.event+'|'+title;return tick('已完成',db.tasks[id],v=>{db.tasks[id]=v;write();stats()})}
}
function timeline(groups,openGroup){
 const chart=document.getElementById('bars');if(!chart)return;
 const first=Date.UTC(2027,0,1),unit=86400000;
 const day=s=>Math.round((Date.parse(s)-first)/unit);
 const md=s=>Number(s.slice(5,7))+'/'+Number(s.slice(8));
 const ruler=node('div',null,'g-row ruler'),axis=node('div',null,'g-axis');
 for(let i=0;i<7;i++)axis.append(node('span',(i+1)+'月'));
 ruler.append(node('strong','2027 年'),axis);chart.append(ruler);
 const box=$('g-info'),anchor=$('g-open'),calendar=$('g-save');
 let current,url;
 function pick(g,row){
  if(current)current.removeAttribute('aria-current');current=row;row.setAttribute('aria-current','step');
  box.replaceChildren(node('h3',g.event+'　'+g.name),node('p',md(g.start)+' – '+md(g.day)+'　'+g.out));
  anchor.onclick=()=>openGroup(g);
  const duplicate=['2027-01-24','2027-04-24','2027-07-17'].includes(g.day);
  calendar.hidden=duplicate;
  $('g-note').textContent=duplicate?'這一天已有家庭行程，請沿用原邀請。':'僅下載這個截止日的全天行程。匯入前請先查有無相同行程。';
  if(url)URL.revokeObjectURL(url);
  if(!duplicate){
   const stamp=g.day.replaceAll('-',''),end=new Date(Date.parse(g.day)+unit).toISOString().slice(0,10).replaceAll('-','');
   const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Alive//Wedding Planner//ZH-TW','BEGIN:VEVENT','UID:alive-'+stamp+'@hitaiwan0705.github.io','DTSTAMP:20261230T120000Z','DTSTART;VALUE=DATE:'+stamp,'DTEND;VALUE=DATE:'+end,'SUMMARY:'+g.event+'｜'+g.name,'TRANSP:TRANSPARENT','END:VEVENT','END:VCALENDAR',''];
   url=URL.createObjectURL(new Blob([lines.join('\r\n')],{type:'text/calendar;charset=utf-8'}));calendar.href=url;calendar.download=stamp+'-'+g.name+'.ics'
  }
 }
 let firstRow;
 for(const ev of ['文定','迎娶晚宴']){
  chart.append(node('h3',ev==='文定'?'文定　4 月 24 日':'迎娶與晚宴　7 月 17 日'));
  for(const g of groups.filter(x=>x.event===ev)){
   const row=node('button',null,'g-row'),label=node('span',null,'g-label'),line=node('span',null,'g-lane'),bar=node('span',null,'g-bar');
   label.append(node('b',md(g.day)),node('span',g.name));line.append(bar);row.append(label,line);
   bar.style.left=(day(g.start)/212*100)+'%';bar.style.width=((day(g.day)-day(g.start)+1)/212*100)+'%';
   row.setAttribute('aria-label',ev+g.name+'，'+md(g.start)+' 至 '+md(g.day));
   row.onclick=()=>{pick(g,row);$('g-detail').scrollIntoView({block:'nearest'})};chart.append(row);
   if(!firstRow)firstRow=[g,row];
  }
 }
 if(firstRow)pick(...firstRow);
 $('g-print').onclick=()=>window.print()
}
function showHandbook(){
 const root=document.getElementById('hb'), groups=data.handbook;
 if(!root || !groups?.length){document.getElementById('handbook')?.setAttribute('hidden','');return;}
 const taskCheck=setupPacking(groups);
 const controls=node('div',null,'hb-controls'), count=node('p'), list=node('div');
 count.setAttribute('role','status');root.append(controls,count,list);
 const event=switches('場次',['兩場合看','文定','迎娶晚宴'],draw);
 const role=switches('建議分工',['所有角色',...new Set(groups.flatMap(g=>g.tasks.map(t=>t[0])))],draw);
 const roles=node('details');roles.append(node('summary','依角色找工作'),role.root);
 controls.append(event.root,roles);
 const lab=node('label','找工作'),q=node('input');q.type='search';q.placeholder='例如 喜餅、接送';q.oninput=draw;lab.append(q);controls.append(lab);
 const reset=node('button','重設'),expand=node('button','全部展開');controls.append(reset,expand);
 reset.onclick=()=>{event.set('兩場合看');role.set('所有角色');q.value='';draw()};
 expand.onclick=()=>{const b=expand.textContent==='全部展開';for(const d of list.children)d.open=b;expand.textContent=b?'全部收合':'全部展開'};
 const md=g=>Number(g.day.slice(5,7))+'/'+Number(g.day.slice(-2));
 function draw(){
  list.replaceChildren();expand.textContent='全部展開';let total=0,opened=false;
  for(const g of [...groups].sort((a,b)=>a.day.localeCompare(b.day))){
   if(event.value!=='兩場合看'&&event.value!==g.event)continue;
   const rows=g.tasks.filter(t=>(role.value==='所有角色'||t[0]===role.value)&&(g.name+g.out+t.join('')).includes(q.value.trim()));
   if(!rows.length)continue;
   const d=node('details',null,'hb-group'),s=node('summary'),date=node('time',md(g));date.dateTime=g.day;d.id='work-'+g.day;
   s.append(date,node('span',g.event+' · '+g.name),node('small',rows.length+' 項'));d.append(s,node('p',g.out));
   if((!opened&&g.day>=isoToday)||role.value!=='所有角色'||q.value.trim()){d.open=true;opened=true}
   for(const [owner,title,detail] of rows){
    total++;const row=node('div',null,'hb-row'),info=node('div');
    info.append(node('strong',title),node('span',owner,'pill'),node('p',detail));if(taskCheck)info.append(taskCheck(g,title));row.append(info);
    if(!readOnly){
     const btn=node('button','我能幫忙');btn.type='button';btn.setAttribute('aria-label','我能幫忙：'+title);
     btn.onclick=()=>{
      const input=$('message'),line='我能協助 '+md(g)+' '+g.event+'・'+title+'。';
      if(!input.value.includes(line)){
       const next=[input.value,line].filter(Boolean).join('\n');
       if(next.length>input.maxLength){toast('留言已滿，請先整理留言。');return;}
       input.value=next;input.dispatchEvent(new Event('input',{bubbles:true}));
      }
      go('feedback');setTimeout(()=>{input.focus();input.scrollIntoView({block:'center'})},100);
     };row.append(btn);
    }
    d.append(row);
   }
   list.append(d);
  }
  if(!opened&&list.lastChild)list.lastChild.open=true;
  count.textContent=total?list.children.length+' 個階段　'+total+' 項工作　·　點日期看細項':'找不到符合的項目，請重設或改用其他詞。';
 }
 draw();
 resetHandbook=()=>reset.click();
 timeline(groups,g=>{reset.click();go('work-'+g.day)});
 window.addEventListener('beforeprint',()=>{for(const d of list.children){d.dataset.wasOpen=String(d.open);d.open=true}});
 window.addEventListener('afterprint',()=>{for(const d of list.children)d.open=d.dataset.wasOpen==='true'});
}
function setupFamily(){
 const groups=data.handbook;
 for(let i=0;i<7;i++){
  const row=node('tr'),label=node('th',i===0?'人員與預算':groups[i].name);label.scope='row';row.append(label);
  for(const g of [groups[i],groups[i+7]]){
   const td=node('td'),a=node('a',g.day.slice(5).split('-').map(Number).join('/')+(g.day==='2027-03-27'?' 文字':''));
   a.href='#work-'+g.day;a.onclick=()=>resetHandbook();td.append(a);row.append(td)
  }
  $('date-rows').append(row)
 }
 const schedule=data.phases.find(p=>p.id==='engagement').schedule;
 function page(id,title,lines){
  const box=node('article',null,'cue-page');box.id=id;
  const back=node('a','‹ 換角色或座次');back.href=id.startsWith('seat-')?'#tea':'#cues';
  box.append(back,node('h2',title),node('small','4/24 文定・試讀稿，請依現場引導'));
  for(const [n,action,words,after] of lines){
   const part=node('div',null,'cue-step'),s=schedule[n];
   part.append(node('h3',s.time+'　'+s.title),node('p',action));
   if(words)part.append(node('blockquote','「'+words+'」'));
   if(after)part.append(node('p',after,'local-note'));
   box.append(part)
  }
  const copy=node('button','複製這份小抄的連結','button small');
  copy.onclick=async()=>{const url=new URL(location.pathname,location.origin);url.hash=id;
   try{await navigator.clipboard.writeText(url.href);copy.textContent='已複製連結'}catch{copy.replaceWith(node('p',url.href))}};
  box.append(copy);$('cue-pages').append(box)
 }
 page('host','媒人帶場腳本',[
 [0,'先和女方窗口核對是否鳴炮、進門訊號、稱謂、茶席順序與雙方點交人。','大家先在這裡集合，等主人家準備好，我們再一起進門。','確認禮品齊全、門口有人接應再動身。'],
 [1,'等主人家招呼後進門。先介紹兩家父母，再依現場名單介紹親友。','各位長輩好，今天是兩位新人文定的好日子，謝謝大家一起來祝福他們。先讓我為兩家介紹一下。','等長輩入座，再請雙方代表到禮桌旁。'],
 [2,'確認禮桌備妥，示意雙方代表交接。','今天男方帶來一份心意，請女方家長收下。祝兩家結好親，往後親上加親。','等雙方點收人示意，再請好命婆確認茶盤和座位。'],
 [3,'逐位提示稱謂，等接穩再前進。','請新娘來奉甜茶。各位長輩，請喝茶，也請給兩位新人一句祝福。','喝完再說「請各位把紅包放回空茶杯，等新娘來收杯。謝謝大家的祝福。」看見茶盤收妥再往下走。'],
 [4,'確認戒指與金飾到位，分段提示。','請兩位新人為彼此戴上戒指，祝你們同心牽手，幸福久久。','請家長協助戴金飾，再說「請新人向爸爸媽媽問好，兩家一起留下合照。」'],
 [5,'先詢問女方是否照原定方式祭祖。','接下來請女方家人帶領，我們依家裡的習慣進行。','若略過祭祖，直接請雙方核對回禮與帶回物品。'],
 [6,'確認人、車、回禮都到齊。','謝謝大家，請跟著接待人員前往餐廳，路上慢慢走。','交給交通窗口，若有延誤先通知餐廳。'],
 [7,'等招待確認座位後再引導。','請大家入席，今天兩家人一起吃頓飯，謝謝各位來祝福。','交給餐廳窗口，離席方式先和兩家核對。']
 ]);
 page('pair','新人',[ [3,'新娘依引導逐位奉茶，換成對方的稱謂。','阿姨，請喝茶。','收杯時說「謝謝您的祝福。」等茶盤放穩再移動。'],[4,'新郎、新娘互戴戒指，等媒人提示再改口。','爸爸、媽媽，謝謝你們。以後我們會好好照顧彼此。','看向鏡頭，先拍兩家合照。'] ]);
 page('guide','好命婆',[[3,'先核對杯數、座次與稱謂，站在新娘身旁協助端穩茶盤。','慢慢來，先向這位長輩奉茶。','等長輩喝完、紅包放妥，再陪新娘按原順序收杯。'],[4,'茶盤放妥後陪新人就位，讓媒人引導戴戒。']]);
 page('parents','雙方父母',[[1,'女方家長迎賓。','歡迎大家，一路辛苦了，請進來坐。'],[2,'男方代表等媒人介紹完再交禮。','這是我們的一點心意，謝謝你們的照顧。'],[2,'女方代表接禮。','謝謝你們的心意，往後大家就是一家人。'],[4,'等新人改口後，雙方父母均可回應。','好，祝你們互相體諒，把日子過得甜甜蜜蜜。']]);
 const blessings=['祝你們平安健康，幸福美滿。','喝一口甜茶，祝你們的日子愈過愈甜。','祝你們牽手一輩子，日日有笑聲。','祝你們相知相惜，白頭偕老。','祝兩家和和氣氣，新人甜甜蜜蜜。','祝你們出門順利，回家歡喜。','祝你們同心好作伴，年年都平安。','祝你們有話慢慢說，有福一起享。','甜茶香，情意長，祝你們恩愛久長。','祝你們心連心，走到哪裡都開心。','祝你們一桌好飯，一屋歡笑。','祝你們互相疼惜，日日都是好日子。','祝你們春夏秋冬都有好心情。','祝你們一路相伴，事事如意。','祝你們家裡常有笑聲，心裡常有彼此。','祝你們福氣滿滿，好事成雙。','祝你們今天歡喜，往後年年更歡喜。'];
 blessings.forEach((line,i)=>{
  const id='seat-'+i,title=i?'第 '+i+' 位':'通用版',a=node('a',title);a.href='#'+id;$('seats').append(a);
  page(id,'奉茶長輩 · '+title,[[3,'聽到媒人叫您，坐著雙手接茶。接穩後，笑著對新人說一句就好。',line,'喝完甜茶，將紅包放回空杯。等新娘回來收杯，再把杯子放穩到茶盤上。']])
 })
}
let resetHandbook;
showHandbook();
setupFamily();
renderMonths();
renderAll();
// 網址換了就換頁；#memo-<id> 直接打開該成員的備忘錄
function onHash() {
  // 每一筆瀏覽紀錄記住當時是分頁還是完整內容，按「上一頁」才會回到原本的樣子
  const was = history.state && history.state.all;
  if (!readOnly && typeof was === 'boolean' && was !== allViews) { allViews = was; resetFolds(); renderAll(); }
  if (location.hash.startsWith('#memo-')) { memoTab = location.hash.slice(6); resetFolds(); renderAll(); }
  route();
  if (location.hash.startsWith('#memo-')) document.getElementById(`memo-${memoTab}`)?.closest('.memos')?.scrollIntoView();
  markHistory();
}
const markHistory = () => history.replaceState({ all: allViews }, '');
window.addEventListener('hashchange', onHash);
$('all-toggle').addEventListener('click', () => {
  if (!allViews) { go('all'); return; }
  allViews = false; resetFolds(); history.replaceState({ all: false }, '', location.pathname + location.search); renderAll(); route();
});
if (location.hash) { onHash(); window.addEventListener('load', () => route()); } else { route(false); markHistory(); } // 瀏覽器載入後會自己捲到錨點，再校正一次
