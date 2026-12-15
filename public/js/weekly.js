let sites = [];
let current = null;
let regionOptions = [];
let mediaOptions = [];
let draftSaveTimer = null;
let pendingWeekCarry = null;

const ALL_SITES_ID = '__all__';
const TREND_GRAIN_KEY = 'weekly_trend_grain';
const WEEKLY_CTX_KEY = 'weekly_report_ctx';
const WEEKLY_DRAFT_KEY = 'weekly_report_draft';
const REVIEW_CARRY_KEYS = ['reviewNotes', 'competitorNotes', 'memo'];
const AMOUNT_CARRY_KEYS = ['dealsCum', 'signingsCum', 'purchasesCum', 'unreported'];

const DIM_HEADERS = `
  <tr>
    <th>項目</th><th>前期累計</th><th>本週來人</th><th>目前累計</th>
    <th>佔本週來人%</th><th>佔累計來人%</th>
    <th>本週來電</th><th>佔本週來電%</th>
    <th>本週成交</th><th>佔本週成交%</th>
    <th>累計成交</th><th>佔累計成交%</th>
  </tr>`;

const DIM_HEADERS_BASIC = `
  <tr>
    <th>項目</th><th>前期累計</th><th>本週小計</th><th>目前累計</th>
    <th>佔本週來人%</th><th>佔累計來人%</th>
    <th>本週成交</th><th>佔本週成交%</th>
  </tr>`;

function showToast(msg, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className = `toast ${type}`;
  setTimeout(() => toast.classList.add('hidden'), 3000);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function toYmd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseYmd(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
}

function mondayOf(d) {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - day);
  return x;
}

function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function weekNumberFromOrigin(weekStart, origin) {
  if (!weekStart || !origin) return null;
  const start = mondayOf(parseYmd(weekStart));
  const first = mondayOf(parseYmd(origin));
  return Math.round((start - first) / (7 * 24 * 60 * 60 * 1000)) + 1;
}

function currentSite() {
  const id = document.getElementById('weekSite')?.value;
  if (!id || id === ALL_SITES_ID) return null;
  return sites.find((s) => s.id === id) || null;
}

function isAllSitesMode() {
  return document.getElementById('weekSite')?.value === ALL_SITES_ID;
}

function salesPageUrlForCurrentSite() {
  const siteId = document.getElementById('weekSite')?.value || current?.siteId || '';
  if (!siteId || siteId === ALL_SITES_ID) return '/sales.html';
  return `/sales.html?siteId=${encodeURIComponent(siteId)}`;
}

function syncAllSitesChrome() {
  const all = isAllSitesMode();
  const week1Group = document.getElementById('week1Start')?.closest('.form-group');
  const weekNoGroup = document.getElementById('weekNumber')?.closest('.form-group');
  const saveWeek1 = document.getElementById('saveWeek1Btn');
  const loadBtn = document.getElementById('loadWeekBtn');
  const emptyP = document.getElementById('weekEmpty')?.querySelector('p');
  if (week1Group) week1Group.classList.toggle('hidden', all);
  if (weekNoGroup) weekNoGroup.classList.toggle('hidden', all);
  if (saveWeek1) saveWeek1.classList.toggle('hidden', all);
  if (loadBtn) loadBtn.textContent = all ? '載入全部案場' : '載入本週資料';
  if (emptyP) {
    emptyP.textContent = all
      ? '請選擇週次後按「載入全部案場」'
      : '請選擇案場與週次後按「載入本週資料」';
  }
  syncXinrunPack();
}

function isXinrunSite() {
  const id = document.getElementById('weekSite')?.value || '';
  if (id === 'xinrun') return true;
  const site = sites.find((s) => s.id === id);
  return /世界都心/.test(site?.name || '');
}

function syncXinrunPack() {
  document.getElementById('xinrunPackCard')?.classList.toggle('hidden', !isXinrunSite());
}

async function downloadXinrunPptx() {
  const cust = document.getElementById('xinrunCustFile')?.files?.[0];
  const line = document.getElementById('xinrunLineFile')?.files?.[0];
  if (!cust || !line) {
    showToast('請上傳客況與 LINE 文字回條', 'error');
    return;
  }
  const body = new FormData();
  body.append('customer', cust);
  body.append('line', line);
  const siteId = document.getElementById('weekSite')?.value || '';
  if (siteId && siteId !== ALL_SITES_ID) body.append('siteId', siteId);
  const weekNo = document.getElementById('weekNumber')?.value || '';
  const range = document.getElementById('weekRangeLabel')?.textContent || '';
  const label = [weekNo ? `第${weekNo}週` : '', range && range !== '—' ? range : ''].filter(Boolean).join('　');
  if (label) body.append('weekLabel', label);
  const btn = document.getElementById('xinrunPptxBtn');
  if (btn) btn.disabled = true;
  try {
    const res = await fetch('/api/weekly/xinrun-pptx', { method: 'POST', body });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      showToast(json.error || '產生失敗', 'error');
      return;
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '新潤世界都心週報投影片.pptx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    showToast('投影片已下載');
  } catch {
    showToast('產生失敗', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function syncOpenSalesLink() {
  const a = document.getElementById('openSalesFromWeekly');
  if (a) a.href = salesPageUrlForCurrentSite();
}

function syncWeek1StartField() {
  const el = document.getElementById('week1Start');
  if (!el) return;
  el.value = currentSite()?.week1Start || '';
}

function applySuggestedWeekNumber() {
  if (isAllSitesMode()) return;
  const origin = document.getElementById('week1Start')?.value || currentSite()?.week1Start;
  const n = weekNumberFromOrigin(
    document.getElementById('weekStart')?.value,
    origin,
  );
  if (n == null || !Number.isFinite(n)) return;
  document.getElementById('weekNumber').value = n;
}

function updateRangeLabel() {
  const startEl = document.getElementById('weekStart');
  const label = document.getElementById('weekRangeLabel');
  if (!startEl.value) {
    label.textContent = '—';
    return;
  }
  const start = mondayOf(parseYmd(startEl.value));
  const end = addDays(start, 6);
  startEl.value = toYmd(start);
  label.textContent = `${toYmd(start)} ～ ${toYmd(end)}`;
}

function saveWeeklyContext() {
  try {
    sessionStorage.setItem(WEEKLY_CTX_KEY, JSON.stringify({
      siteId: document.getElementById('weekSite')?.value || '',
      weekStart: document.getElementById('weekStart')?.value || '',
      weekNumber: document.getElementById('weekNumber')?.value || '',
    }));
  } catch { /* ignore */ }
}

function restoreWeeklyContext() {
  try {
    const raw = sessionStorage.getItem(WEEKLY_CTX_KEY);
    if (!raw) return false;
    const ctx = JSON.parse(raw);
    if (ctx.siteId) document.getElementById('weekSite').value = ctx.siteId;
    if (ctx.weekStart) document.getElementById('weekStart').value = ctx.weekStart;
    if (ctx.weekNumber) document.getElementById('weekNumber').value = ctx.weekNumber;
    updateRangeLabel();
    return Boolean(ctx.siteId && ctx.weekStart);
  } catch {
    return false;
  }
}

function saveWeeklyDraft() {
  if (!current) return;
  const siteId = current.siteId || document.getElementById('weekSite')?.value;
  const weekStart = current.weekStart || document.getElementById('weekStart')?.value;
  if (!siteId || !weekStart) return;
  const manual = collectManualFromForm(current.manual);
  current.manual = manual;
  try {
    sessionStorage.setItem(WEEKLY_DRAFT_KEY, JSON.stringify({
      siteId,
      weekStart,
      serverUpdatedAt: current.updatedAt || null,
      savedAt: new Date().toISOString(),
      manual,
    }));
    saveWeeklyContext();
  } catch { /* ignore quota */ }
}

function scheduleWeeklyDraftSave() {
  if (draftSaveTimer) clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(saveWeeklyDraft, 300);
}

function loadWeeklyDraft(siteId, weekStart) {
  try {
    const raw = sessionStorage.getItem(WEEKLY_DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (draft.siteId !== siteId || draft.weekStart !== weekStart) return null;
    return draft;
  } catch {
    return null;
  }
}

function clearWeeklyDraft() {
  try {
    sessionStorage.removeItem(WEEKLY_DRAFT_KEY);
  } catch { /* ignore */ }
}

function mergeWeeklyDraft(payload) {
  const draft = loadWeeklyDraft(payload.siteId, payload.weekStart);
  if (!draft?.manual) return { payload, restored: false };
  const mergedManual = { ...(payload.manual || {}), ...draft.manual };
  // 草稿空白不要蓋掉伺服器已帶入的延續欄位
  REVIEW_CARRY_KEYS.forEach((key) => {
    const fromServer = String((payload.manual || {})[key] || '').trim();
    const fromDraft = String(draft.manual[key] || '').trim();
    if (fromServer && !fromDraft) mergedManual[key] = payload.manual[key];
  });
  AMOUNT_CARRY_KEYS.forEach((key) => {
    if (amountBlockEmpty(draft.manual[key]) && !amountBlockEmpty((payload.manual || {})[key])) {
      mergedManual[key] = payload.manual[key];
    }
  });
  if (commissionBlockEmpty(draft.manual.commission) && !commissionBlockEmpty((payload.manual || {}).commission)) {
    mergedManual.commission = payload.manual.commission;
  }
  if (inventoryBlockEmpty(draft.manual.inventory) && !inventoryBlockEmpty((payload.manual || {}).inventory)) {
    mergedManual.inventory = payload.manual.inventory;
  }
  if ((!draft.manual.conversionManual || !Object.keys(draft.manual.conversionManual || {}).length)
    && payload.manual?.conversionManual && Object.keys(payload.manual.conversionManual).length) {
    mergedManual.conversionManual = payload.manual.conversionManual;
  }
  return {
    payload: {
      ...payload,
      manual: mergedManual,
    },
    restored: true,
  };
}

function amountBlockEmpty(block) {
  if (!block || typeof block !== 'object') return true;
  return !(Number(block.units) || Number(block.parking) || Number(block.amount));
}

function inventoryBlockEmpty(inv) {
  if (!inv || typeof inv !== 'object') return true;
  return !(
    Number(inv.soldUnits) || Number(inv.soldParking) || Number(inv.soldAmount)
    || Number(inv.soldBasePrice) || Number(inv.residentialSold) || Number(inv.officeSold)
    || Number(inv.shopSold) || Number(inv.storefrontSold)
  );
}

function commissionBlockEmpty(comm) {
  if (!comm || typeof comm !== 'object') return true;
  return !Object.values(comm).some((v) => Number(v));
}

function captureWeekCarryFromForm() {
  const manual = current
    ? collectManualFromForm(current.manual)
    : {
      reviewNotes: document.getElementById('reviewNotes')?.value || '',
      competitorNotes: document.getElementById('competitorNotes')?.value || '',
      memo: document.getElementById('weekMemo')?.value || '',
    };
  pendingWeekCarry = {
    reviewNotes: manual.reviewNotes || '',
    competitorNotes: manual.competitorNotes || '',
    memo: manual.memo || '',
    dealsCum: { ...(manual.dealsCum || {}) },
    signingsCum: { ...(manual.signingsCum || {}) },
    purchasesCum: { ...(manual.purchasesCum || {}) },
    unreported: { ...(manual.unreported || {}) },
    inventory: { ...(manual.inventory || {}) },
    commission: { ...(manual.commission || {}) },
    conversionManual: manual.conversionManual
      ? JSON.parse(JSON.stringify(manual.conversionManual))
      : undefined,
  };
}

function applyWeekCarry(manual) {
  const src = pendingWeekCarry;
  pendingWeekCarry = null;
  if (!src || !manual) return manual;
  const out = { ...manual };
  REVIEW_CARRY_KEYS.forEach((key) => {
    if (!String(out[key] || '').trim() && String(src[key] || '').trim()) {
      out[key] = src[key];
    }
  });
  AMOUNT_CARRY_KEYS.forEach((key) => {
    if (amountBlockEmpty(out[key]) && !amountBlockEmpty(src[key])) {
      out[key] = { ...src[key] };
    }
  });
  if (inventoryBlockEmpty(out.inventory) && !inventoryBlockEmpty(src.inventory)) {
    out.inventory = { ...src.inventory };
  }
  if (commissionBlockEmpty(out.commission) && !commissionBlockEmpty(src.commission)) {
    out.commission = { ...src.commission };
  }
  if ((!out.conversionManual || !Object.keys(out.conversionManual).length)
    && src.conversionManual && Object.keys(src.conversionManual).length) {
    out.conversionManual = JSON.parse(JSON.stringify(src.conversionManual));
  }
  const dealsCum = out.dealsCum || {};
  const signingsCum = out.signingsCum || {};
  out.unsignedCum = {
    units: Math.max((Number(dealsCum.units) || 0) - (Number(signingsCum.units) || 0), 0),
    parking: Math.max((Number(dealsCum.parking) || 0) - (Number(signingsCum.parking) || 0), 0),
    amount: Math.max((Number(dealsCum.amount) || 0) - (Number(signingsCum.amount) || 0), 0),
  };
  return out;
}

async function loadSites() {
  const res = await fetch('/api/sites');
  sites = await res.json();
  const sel = document.getElementById('weekSite');
  sel.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = '請選擇案場';
  sel.appendChild(placeholder);
  const allOpt = document.createElement('option');
  allOpt.value = ALL_SITES_ID;
  allOpt.textContent = '全部案場';
  sel.appendChild(allOpt);
  sites.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.name;
    sel.appendChild(opt);
  });
  const duoyi = sites.find((s) => s.id === 'libao_duoyi' || s.name.includes('鐸藝'));
  if (duoyi) sel.value = duoyi.id;
  syncWeek1StartField();
  syncAllSitesChrome();
}

async function loadMeta() {
  try {
    const siteId = document.getElementById('weekSite')?.value || '';
    const qs = siteId ? `?siteId=${encodeURIComponent(siteId)}` : '';
    const res = await fetch(`/api/weekly/meta${qs}`);
    if (!res.ok) return;
    const json = await res.json();
    const startEl = document.getElementById('weekStart');
    if (!startEl.value) startEl.value = json.defaultWeekStart;
    document.getElementById('weekNumber').value = json.defaultWeekNumber;
    if (json.week1Start) document.getElementById('week1Start').value = json.week1Start;
    updateRangeLabel();
    applySuggestedWeekNumber();
  } catch { /* ignore */ }
}

async function loadFieldOptions(siteId) {
  if (!siteId || siteId === ALL_SITES_ID) return;
  try {
    const res = await fetch(`/api/fields?siteId=${encodeURIComponent(siteId)}`);
    if (!res.ok) return;
    const json = await res.json();
    const options = {};
    (json.sections || []).forEach((sec) => {
      (sec.fields || []).forEach((field) => {
        if (field.key && Array.isArray(field.options)) options[field.key] = field.options;
      });
    });
    regionOptions = options.region || regionOptions;
    mediaOptions = options.media1 || options.media || mediaOptions;
  } catch { /* ignore */ }
}

function collectManualFromForm(baseManual) {
  const manual = JSON.parse(JSON.stringify(baseManual || {}));
  manual.weekNumber = Number(document.getElementById('weekNumber').value) || manual.weekNumber || null;

  const days = manual.days || [];
  document.querySelectorAll('#dailyTable tbody tr').forEach((tr, idx) => {
    if (!days[idx]) return;
    const phone = tr.querySelector('[data-field="phoneCalls"]');
    const weather = tr.querySelector('[data-field="weather"]');
    if (phone) days[idx].phoneCalls = Number(phone.value) || 0;
    if (weather) days[idx].weather = weather.value.trim();
  });
  manual.days = days;

  const phoneRows = [];
  document.querySelectorAll('#phoneDetailTable tbody tr[data-phone-row]').forEach((tr) => {
    const date = tr.querySelector('[data-field="date"]')?.value || '';
    const region = tr.querySelector('[data-field="region"]')?.value || '';
    const media = tr.querySelector('[data-field="media"]')?.value || '';
    const countRaw = tr.querySelector('[data-field="count"]')?.value;
    const count = countRaw === '' || countRaw == null ? 0 : Number(countRaw) || 0;
    if (!date && !region && !media && !count) return;
    phoneRows.push({ date, region, media, count: count || 1 });
  });
  manual.phoneCallsDetail = phoneRows;
  if (phoneRows.length) {
    const byDay = {};
    phoneRows.forEach((item) => {
      byDay[item.date] = (byDay[item.date] || 0) + Number(item.count || 0);
    });
    (manual.days || []).forEach((day) => {
      day.phoneCalls = byDay[day.date] || 0;
    });
  }

  ['deals', 'dealsCum', 'signings', 'signingsCum', 'unsignedCum', 'purchases', 'purchasesCum', 'unreported'].forEach((key) => {
    manual[key] = manual[key] || { units: 0, parking: 0, amount: 0 };
    ['units', 'parking', 'amount'].forEach((f) => {
      const el = document.querySelector(`[data-block="${key}"][data-field="${f}"]`);
      if (el) manual[key][f] = Number(el.value) || 0;
    });
  });
  const dealsCum = manual.dealsCum || {};
  const signingsCum = manual.signingsCum || {};
  manual.unsignedCum = {
    units: Math.max((Number(dealsCum.units) || 0) - (Number(signingsCum.units) || 0), 0),
    parking: Math.max((Number(dealsCum.parking) || 0) - (Number(signingsCum.parking) || 0), 0),
    amount: Math.max((Number(dealsCum.amount) || 0) - (Number(signingsCum.amount) || 0), 0),
  };

  const conversionManual = {};
  document.querySelectorAll('[data-conv][data-cf]').forEach((el) => {
    const name = el.getAttribute('data-conv');
    const field = el.getAttribute('data-cf');
    if (!name || !field || name === '合計') return;
    conversionManual[name] = conversionManual[name] || {};
    conversionManual[name][field] = Number(el.value) || 0;
  });
  if (Object.keys(conversionManual).length) manual.conversionManual = conversionManual;

  manual.inventory = manual.inventory || {};
  [
    'totalUnits', 'soldUnits', 'totalParking', 'soldParking',
    'totalAmount', 'soldAmount', 'soldBasePrice',
    'residentialTotal', 'residentialSold', 'officeTotal', 'officeSold',
    'shopTotal', 'shopSold', 'storefrontTotal', 'storefrontSold',
  ].forEach((f) => {
    const el = document.querySelector(`[data-block="inventory"][data-field="${f}"]`);
    if (el) manual.inventory[f] = Number(el.value) || 0;
  });

  manual.commission = manual.commission || {};
  [
    'sellableUnits', 'sellableParking', 'sellableAmount',
    'claimableUnits', 'claimableParking', 'claimableSalesAmount',
    'claimableAmount', 'claimableRetentionAmount', 'claimablePayableAmount',
    'claimedUnits', 'claimedParking',
    'claimedAmount', 'claimedRetentionAmount', 'claimedPayableAmount',
    'unclaimedUnits', 'unclaimedParking', 'unclaimedAmount',
    'retentionUnits', 'retentionParking',
    'progressRatePct',
    'nextMonthUnits', 'nextMonthParking', 'nextMonthAmount',
    'bookedAmount',
  ].forEach((f) => {
    const el = document.querySelector(`[data-block="commission"][data-field="${f}"]`);
    if (el) manual.commission[f] = Number(el.value) || 0;
  });

  const hopeBoxes = document.querySelectorAll('#hopeEditor input[data-hope-id]');
  if (hopeBoxes.length) {
    manual.hopeVisitorIds = Array.from(hopeBoxes)
      .filter((cb) => cb.checked)
      .map((cb) => Number(cb.dataset.hopeId));
  } else if (current?.manual && Array.isArray(current.manual.hopeVisitorIds)) {
    manual.hopeVisitorIds = [...current.manual.hopeVisitorIds];
  }

  manual.includedVisitorIds = null;

  manual.reviewNotes = document.getElementById('reviewNotes').value;
  manual.competitorNotes = document.getElementById('competitorNotes').value;
  manual.memo = document.getElementById('weekMemo').value;
  manual.memoPhotos = Array.isArray(current?.manual?.memoPhotos)
    ? current.manual.memoPhotos.map((p) => ({ ...p }))
    : [];
  return manual;
}

function collectSelectedVisitorIds() {
  const boxes = document.querySelectorAll('#visitorSelectTable tbody input[type="checkbox"][data-id]');
  if (!boxes.length) {
    return current?.manual?.includedVisitorIds ?? null;
  }
  return Array.from(boxes)
    .filter((cb) => cb.checked)
    .map((cb) => Number(cb.dataset.id));
}

function calcInventoryDerived(inv) {
  const n = (k) => Number(inv[k]) || 0;
  const rate = (sold, total) => (total ? Math.round((sold / total) * 10000) / 100 : 0);
  return {
    unitRate: rate(n('soldUnits'), n('totalUnits')),
    parkingRate: rate(n('soldParking'), n('totalParking')),
    amountRate: rate(n('soldAmount'), n('totalAmount')),
    basePriceRate: rate(n('soldBasePrice'), n('totalAmount')),
    residentialRate: rate(n('residentialSold'), n('residentialTotal')),
    officeRate: rate(n('officeSold'), n('officeTotal')),
    shopRate: rate(n('shopSold'), n('shopTotal')),
    storefrontRate: rate(n('storefrontSold'), n('storefrontTotal')),
    remainUnits: Math.max(n('totalUnits') - n('soldUnits'), 0),
    remainParking: Math.max(n('totalParking') - n('soldParking'), 0),
    remainAmount: Math.max(n('totalAmount') - n('soldAmount'), 0),
    remainBasePrice: Math.max(n('totalAmount') - n('soldBasePrice'), 0),
  };
}

function roundCommission4(x) {
  return Math.round((Number(x) || 0) * 10000) / 10000;
}

function retentionRatioDefault() {
  const r = Number(current?.commissionDefaults?.retentionRatio);
  return Number.isFinite(r) ? r : 0.03;
}

function siteCommissionRatePct() {
  const d = current?.commissionDefaults || {};
  if (Number.isFinite(Number(d.ratePct))) return Number(d.ratePct);
  const r = Number(d.rate);
  if (!Number.isFinite(r)) return 5;
  return r > 1 ? r : r * 100;
}

function formatCommissionPct(val, fallback) {
  const n = Number(val);
  const v = Number.isFinite(n) ? n : Number(fallback) || 0;
  const pct = v > 1 ? v : (v > 0 && v <= 1 ? v * 100 : v);
  return String(Math.round(pct * 10000) / 10000);
}

/** 表單／警示用：依案場請佣設定顯示保留／可請 % */
function commissionSplitFieldLabels() {
  const labels = current?.commissionDefaults?.labels || {};
  const ret = String(labels.retention || '3%保留').trim();
  const pay = String(labels.payable || '97%可請').trim();
  const retCore = /保留款?$/.test(ret) ? ret.replace(/保留$/, '保留款') : `${ret}保留款`;
  const payCore = /可請$/.test(pay) ? pay : `${pay}可請`;
  const payShort = payCore.replace(/可請$/, '') || payCore;
  return {
    retention: retCore,
    payable: payCore,
    claimableRetention: `${retCore}(萬)`,
    claimablePayable: `${payCore}(萬)`,
    claimedRetention: `已請${retCore}(萬)`,
    claimedPayable: `已請${payShort}(萬)`,
  };
}

function commissionMatrixLabelsFor(c) {
  const defaults = current?.commissionDefaults || {};
  const base = defaults.labels || {
    claimable: `${formatCommissionPct(siteCommissionRatePct(), 5)}%`,
    retention: '3%保留',
    payable: '97%可請',
  };
  const progressRaw = Number(c?.progressRatePct);
  const progressPct = Number.isFinite(progressRaw) && progressRaw > 0
    ? progressRaw
    : siteCommissionRatePct();
  const progressLabel = `${formatCommissionPct(progressPct, siteCommissionRatePct())}%`;
  return {
    claimable: base,
    progress: { ...base, claimable: progressLabel },
  };
}

/** 3% = 100%×比率（四捨五入至小數4位），97% = 100%−3% */
function splitFromTotal100(total100, retentionRatio) {
  const total = Number(total100) || 0;
  const ratio = Number.isFinite(Number(retentionRatio)) ? Number(retentionRatio) : retentionRatioDefault();
  const retention = roundCommission4(total * ratio);
  const payable = roundCommission4(total - retention);
  return { claimable: roundCommission4(total), retention, payable };
}

function hasOwnCommissionVal(c, key) {
  return c && Object.prototype.hasOwnProperty.call(c, key) && c[key] !== '' && c[key] != null;
}

/** 補齊／沿用 3%、97%；舊資料若只有 100% 則用公式帶入 */
function normalizeCommissionSplits(raw) {
  const c = { ...(raw || {}) };
  const ratio = retentionRatioDefault();
  const fillPair = (totalKey, retKey, payKey, legacyRetKey, legacyPayKey) => {
    const total = Number(c[totalKey]) || 0;
    const auto = splitFromTotal100(total, ratio);
    let ret = hasOwnCommissionVal(c, retKey) ? Number(c[retKey]) || 0
      : (legacyRetKey && hasOwnCommissionVal(c, legacyRetKey) ? Number(c[legacyRetKey]) || 0 : null);
    let pay = hasOwnCommissionVal(c, payKey) ? Number(c[payKey]) || 0
      : (legacyPayKey && hasOwnCommissionVal(c, legacyPayKey) ? Number(c[legacyPayKey]) || 0 : null);
    // 100% 有值但 3%/97% 皆為 0（空白預設）→ 用公式帶入
    if (total > 0 && (ret == null || pay == null || (ret === 0 && pay === 0))) {
      ret = auto.retention;
      pay = auto.payable;
    } else {
      if (ret == null) ret = auto.retention;
      if (pay == null) pay = auto.payable;
    }
    c[retKey] = roundCommission4(ret);
    c[payKey] = roundCommission4(pay);
  };
  fillPair(
    'claimableAmount', 'claimableRetentionAmount', 'claimablePayableAmount',
    'retentionAmount', 'payableAmount',
  );
  fillPair(
    'claimedAmount', 'claimedRetentionAmount', 'claimedPayableAmount',
    null, null,
  );
  return c;
}

function commissionSplitOk(total100, retention, payable) {
  const sum = roundCommission4((Number(retention) || 0) + (Number(payable) || 0));
  const total = roundCommission4(total100);
  return Math.abs(sum - total) <= 0.00015;
}

/** 已請＋未請＋保留款 須等於 可請總金額 */
function matrixBalanceOk(c) {
  const n = (k) => Number(c[k]) || 0;
  const sum = roundCommission4(n('claimedAmount') + n('unclaimedAmount') + n('claimableRetentionAmount'));
  const total = roundCommission4(n('claimableAmount'));
  return Math.abs(sum - total) <= 0.00015;
}

/** 補齊色塊用欄位：未請／保留款戶車；缺保留金額時才依案場比例帶入 */
function normalizeCommissionMatrixFields(raw) {
  const c = { ...(raw || {}) };
  const claimable = Number(c.claimableAmount) || 0;
  const claimed = Number(c.claimedAmount) || 0;

  if (!hasOwnCommissionVal(c, 'claimableRetentionAmount')) {
    if (hasOwnCommissionVal(c, 'retentionAmount')) {
      c.claimableRetentionAmount = roundCommission4(Number(c.retentionAmount) || 0);
    } else if (claimable > 0) {
      c.claimableRetentionAmount = splitFromTotal100(claimable, retentionRatioDefault()).retention;
    } else {
      c.claimableRetentionAmount = 0;
    }
  } else {
    c.claimableRetentionAmount = roundCommission4(Number(c.claimableRetentionAmount) || 0);
  }
  const retention = Number(c.claimableRetentionAmount) || 0;
  if (!hasOwnCommissionVal(c, 'claimablePayableAmount')) {
    c.claimablePayableAmount = roundCommission4(Math.max(claimable - retention, 0));
  }

  if (!hasOwnCommissionVal(c, 'unclaimedAmount')) {
    c.unclaimedAmount = roundCommission4(Math.max(claimable - claimed - retention, 0));
  } else {
    c.unclaimedAmount = roundCommission4(Number(c.unclaimedAmount) || 0);
  }
  if (!hasOwnCommissionVal(c, 'unclaimedUnits')) {
    c.unclaimedUnits = Math.max((Number(c.claimableUnits) || 0) - (Number(c.claimedUnits) || 0), 0);
  } else {
    c.unclaimedUnits = Number(c.unclaimedUnits) || 0;
  }
  if (!hasOwnCommissionVal(c, 'unclaimedParking')) {
    c.unclaimedParking = Math.max((Number(c.claimableParking) || 0) - (Number(c.claimedParking) || 0), 0);
  } else {
    c.unclaimedParking = Number(c.unclaimedParking) || 0;
  }
  if (!hasOwnCommissionVal(c, 'retentionUnits')) {
    c.retentionUnits = Number(c.claimableUnits) || 0;
  } else {
    c.retentionUnits = Number(c.retentionUnits) || 0;
  }
  if (!hasOwnCommissionVal(c, 'retentionParking')) {
    c.retentionParking = Number(c.claimableParking) || 0;
  } else {
    c.retentionParking = Number(c.retentionParking) || 0;
  }
  return c;
}

function calcCommissionDerived(c) {
  const n = (k) => Number(c[k]) || 0;
  const claimed = n('claimedAmount');
  const booked = n('bookedAmount');
  const claimablePay = n('claimablePayableAmount') || n('payableAmount');
  const claimableRet = n('claimableRetentionAmount') || n('retentionAmount');
  const unclaimedAmt = hasOwnCommissionVal(c, 'unclaimedAmount')
    ? roundCommission4(n('unclaimedAmount'))
    : roundCommission4(Math.max(n('claimableAmount') - claimed - claimableRet, 0));
  const unclaimedUnits = hasOwnCommissionVal(c, 'unclaimedUnits')
    ? n('unclaimedUnits')
    : Math.max(n('claimableUnits') - n('claimedUnits'), 0);
  const unclaimedParking = hasOwnCommissionVal(c, 'unclaimedParking')
    ? n('unclaimedParking')
    : Math.max(n('claimableParking') - n('claimedParking'), 0);
  return {
    unclaimedAmount: unclaimedAmt,
    unclaimedPayable: roundCommission4(Math.max(claimablePay - n('claimedPayableAmount'), 0)),
    unclaimedRetention: roundCommission4(Math.max(claimableRet - n('claimedRetentionAmount'), 0)),
    unclaimedUnits,
    unclaimedParking,
    payableAmount: roundCommission4(claimablePay),
    retentionAmount: roundCommission4(claimableRet),
    bookedAmount: roundCommission4(booked),
    // 已請佣未入帳 = 已請款金額 − 已入帳金額（不要用 97% 可請去減，否則常會算成 0）
    unbookedAmount: roundCommission4(Math.max(claimed - booked, 0)),
    nextMonthUnits: n('nextMonthUnits'),
    nextMonthParking: n('nextMonthParking'),
    nextMonthAmount: roundCommission4(n('nextMonthAmount')),
    retentionUnits: n('retentionUnits') || n('claimableUnits'),
    retentionParking: n('retentionParking') || n('claimableParking'),
    claimableSplitOk: commissionSplitOk(n('claimableAmount'), n('claimableRetentionAmount'), n('claimablePayableAmount')),
    claimedSplitOk: commissionSplitOk(n('claimedAmount'), n('claimedRetentionAmount'), n('claimedPayableAmount')),
    matrixBalanceOk: matrixBalanceOk(c),
  };
}

function matrixFromManualCommission(manual) {
  const c = normalizeCommissionMatrixFields((manual || {}).commission || {});
  const n = (k) => Number(c[k]) || 0;
  const rateLabel = `${formatCommissionPct(siteCommissionRatePct(), 4.85)}%`;
  return {
    rateLabel,
    balanceOk: matrixBalanceOk(c),
    claimable: {
      units: n('claimableUnits'),
      parking: n('claimableParking'),
      amount: n('claimableAmount'),
    },
    claimed: {
      units: n('claimedUnits'),
      parking: n('claimedParking'),
      amount: n('claimedAmount'),
    },
    unclaimed: {
      units: n('unclaimedUnits'),
      parking: n('unclaimedParking'),
      amount: n('unclaimedAmount'),
    },
    retention: {
      units: n('retentionUnits'),
      parking: n('retentionParking'),
      amount: n('claimableRetentionAmount'),
    },
  };
}

function renderDerivedCards(elId, items) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.innerHTML = items.map((it) => `
    <div class="stat-card">
      <div class="stat-label">${escapeHtml(it.label)}</div>
      <div class="stat-value">${escapeHtml(it.value)}</div>
    </div>
  `).join('');
}

function renderKpi(auto, manual) {
  const t = auto.totals || {};
  const p = auto.period || {};
  const phoneSum = (manual.days || []).reduce((s, d) => s + (Number(d.phoneCalls) || 0), 0);
  const phoneDetailSum = (manual.phoneCallsDetail || []).reduce((s, d) => s + (Number(d.count) || 0), 0);
  const phoneDisplay = phoneDetailSum || phoneSum;
  const deals = manual.deals || {};
  const mw = p.month || {};
  const yw = p.year || {};
  const items = [
    { label: '實際來人', value: `${t.actualTotal ?? t.total ?? 0} 組` },
    { label: '納入週報', value: `${t.reportedTotal ?? t.total ?? 0} 組` },
    { label: '新客／回訪', value: `${t.new || 0} / ${t.return || 0}` },
    { label: '本週來電', value: `${phoneDisplay} 通` },
    { label: '客資成交', value: `${t.deal || 0} 筆` },
    { label: '手填成交', value: `${deals.units || 0} 戶／${deals.parking || 0} 車` },
    { label: '成交金額', value: `${deals.amount || 0} 萬` },
    { label: '本月來人／成交', value: `${mw.visits || 0} / ${mw.deals || 0}` },
    { label: '本年來人／成交', value: `${yw.visits || 0} / ${yw.deals || 0}` },
  ];
  document.getElementById('kpiGrid').innerHTML = items.map((it) => `
    <div class="stat-card">
      <div class="stat-label">${escapeHtml(it.label)}</div>
      <div class="stat-value">${escapeHtml(it.value)}</div>
    </div>
  `).join('');
}

function phoneCountByDay(manual, fallback = {}) {
  const detail = manual?.phoneCallsDetail || [];
  if (!detail.length) return { ...fallback };
  const by = {};
  detail.forEach((item) => {
    if (!item.date) return;
    by[item.date] = (by[item.date] || 0) + (Number(item.count) || 0);
  });
  return by;
}

const WEATHER_OPTIONS = ['晴', '陰', '雨', '多雲', '雷雨'];

function renderDaily(auto, manual) {
  const byDay = auto.byDay || [];
  const days = manual.days || [];
  const phoneByDay = phoneCountByDay(manual, auto.phoneByDay || {});
  const tbody = document.querySelector('#dailyTable tbody');
  const totals = { new: 0, return: 0, total: 0, deal: 0, phones: 0 };
  tbody.innerHTML = byDay.map((d, i) => {
    const m = days[i] || {};
    const phones = phoneByDay[d.date] != null
      ? phoneByDay[d.date]
      : (Number(m.phoneCalls) || 0);
    totals.new += Number(d.new) || 0;
    totals.return += Number(d.return) || 0;
    totals.total += Number(d.total) || 0;
    totals.deal += Number(d.deal) || 0;
    totals.phones += Number(phones) || 0;
    return `<tr>
      <td class="cell-date">${escapeHtml(d.date)}</td>
      <td>${escapeHtml(d.weekday)}</td>
      <td>${d.new}</td>
      <td>${d.return}</td>
      <td><strong>${d.total}</strong></td>
      <td>${d.deal}</td>
      <td><strong>${phones}</strong></td>
      <td><select class="table-input" data-field="weather">${optionHtml(WEATHER_OPTIONS, m.weather || '')}</select></td>
    </tr>`;
  }).join('');
  const tfoot = document.querySelector('#dailyTable tfoot');
  if (tfoot) {
    tfoot.innerHTML = `<tr>
      <td colspan="2"><strong>本週合計（自動加總）</strong></td>
      <td><strong>${totals.new}</strong></td>
      <td><strong>${totals.return}</strong></td>
      <td><strong>${totals.total}</strong></td>
      <td><strong>${totals.deal}</strong></td>
      <td><strong>${totals.phones}</strong></td>
      <td></td>
    </tr>`;
  }
}

function optionHtml(options, selected) {
  const list = [...options];
  if (selected && !list.includes(selected)) list.unshift(selected);
  return ['<option value="">未填</option>']
    .concat(list.map((opt) => `<option value="${escapeHtml(opt)}"${opt === selected ? ' selected' : ''}>${escapeHtml(opt)}</option>`))
    .join('');
}

function renderPhoneDetail(manual) {
  const tbody = document.querySelector('#phoneDetailTable tbody');
  if (!tbody) return;
  const rows = manual.phoneCallsDetail || [];
  const weekDates = (manual.days || []).map((d) => d.date);
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-row">尚無來電明細，請按「新增來電」</td></tr>';
  } else {
    tbody.innerHTML = rows.map((item, idx) => `
      <tr data-phone-row="${idx}">
        <td>
          <select data-field="date">
            ${weekDates.map((d) => `<option value="${d}"${d === item.date ? ' selected' : ''}>${d}</option>`).join('')}
          </select>
        </td>
        <td><select data-field="region">${optionHtml(regionOptions, item.region)}</select></td>
        <td><select data-field="media">${optionHtml(mediaOptions, item.media)}</select></td>
        <td><input type="number" min="1" step="1" data-field="count" value="${Number(item.count) || 1}"></td>
        <td><button type="button" class="btn-xs link-btn" data-del-phone="${idx}">刪除</button></td>
      </tr>
    `).join('');
  }
  const total = rows.reduce((s, r) => s + (Number(r.count) || 0), 0);
  const summary = document.getElementById('phoneDetailSummary');
  if (summary) summary.textContent = total ? `本週來電明細合計 ${total} 通` : '';
  tbody.querySelectorAll('[data-del-phone]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!current) return;
      const manualData = collectManualFromForm(current.manual);
      manualData.phoneCallsDetail.splice(Number(btn.dataset.delPhone), 1);
      current.manual = manualData;
      renderPhoneDetail(manualData);
      renderDaily(current.auto || {}, manualData);
      renderKpi(current.auto || {}, manualData);
      scheduleWeeklyDraftSave();
    });
  });
  tbody.querySelectorAll('select, input').forEach((el) => {
    const sync = () => {
      if (!current) return;
      const manualData = collectManualFromForm(current.manual);
      current.manual = manualData;
      renderDaily(current.auto || {}, manualData);
      renderKpi(current.auto || {}, manualData);
      const total = (manualData.phoneCallsDetail || []).reduce((s, r) => s + (Number(r.count) || 0), 0);
      const summary = document.getElementById('phoneDetailSummary');
      if (summary) summary.textContent = total ? `本週來電明細合計 ${total} 通` : '';
      scheduleWeeklyDraftSave();
    };
    el.addEventListener('change', sync);
    el.addEventListener('input', sync);
  });
}

function addPhoneCallRow() {
  if (!current) {
    showToast('請先載入本週資料', 'error');
    return;
  }
  const manual = collectManualFromForm(current.manual);
  manual.phoneCallsDetail = manual.phoneCallsDetail || [];
  manual.phoneCallsDetail.push({
    date: (manual.days || [])[0]?.date || current.weekStart,
    region: '',
    media: '',
    count: 1,
  });
  current.manual = manual;
  renderPhoneDetail(manual);
  scheduleWeeklyDraftSave();
}

function renderDealInputs(manual) {
  const blocks = [
    { key: 'deals', title: '本週成交', amountHint: '實際房價＋車售' },
    { key: 'dealsCum', title: '累計成交', amountHint: '實際房價＋車售', cum: true },
    { key: 'signings', title: '本週簽約', amountHint: '實際房價＋車售' },
    { key: 'signingsCum', title: '累計簽約', amountHint: '實際房價＋車售', cum: true },
    { key: 'unsignedCum', title: '累計未簽約', amountHint: '累計成交 − 累計簽約', cum: true, computed: true },
    { key: 'purchases', title: '本週買進', amountHint: '實際房價＋車售' },
    { key: 'purchasesCum', title: '累計買進', amountHint: '實際房價＋車售', cum: true },
    { key: 'unreported', title: '未報', amountHint: '合約總價' },
  ];
  document.getElementById('dealInputs').innerHTML = blocks.map((b) => {
    const v = manual[b.key] || {};
    const ro = b.computed ? 'readonly' : '';
    return `
      <div class="deal-input-row${b.cum ? ' is-cum' : ''}">
        <div class="deal-input-label">${escapeHtml(b.title)}</div>
        <div class="form-group"><label>戶</label>
          <input type="number" min="0" ${ro} data-block="${b.key}" data-field="units" value="${Number(v.units) || 0}"></div>
        <div class="form-group"><label>車</label>
          <input type="number" min="0" ${ro} data-block="${b.key}" data-field="parking" value="${Number(v.parking) || 0}"></div>
        <div class="form-group"><label>金額(萬) <span class="field-hint-inline">${escapeHtml(b.amountHint)}</span></label>
          <input type="number" min="0" step="0.01" ${ro} data-block="${b.key}" data-field="amount" value="${Number(v.amount) || 0}"></div>
      </div>
    `;
  }).join('');
  document.querySelectorAll('#dealInputs input').forEach((el) => {
    el.addEventListener('input', syncUnsignedCum);
  });
  syncUnsignedCum();
}

function syncUnsignedCum() {
  const val = (block, field) => Number(document.querySelector(`[data-block="${block}"][data-field="${field}"]`)?.value) || 0;
  ['units', 'parking', 'amount'].forEach((field) => {
    const el = document.querySelector(`[data-block="unsignedCum"][data-field="${field}"]`);
    if (el) el.value = Math.max(val('dealsCum', field) - val('signingsCum', field), 0);
  });
}

function renderInventory(manual, derived) {
  const inv = manual.inventory || {};
  const fields = [
    { key: 'totalUnits', label: '總戶數' },
    { key: 'soldUnits', label: '已售戶數' },
    { key: 'totalParking', label: '總車位' },
    { key: 'soldParking', label: '已售車位' },
    { key: 'totalAmount', label: '總底價金額(萬)' },
        { key: 'soldAmount', label: '已售成交價(萬)（實際房價＋車售）' },
    { key: 'soldBasePrice', label: '已售底價(萬)' },
    { key: 'residentialTotal', label: '住宅總戶' },
    { key: 'residentialSold', label: '住宅已售' },
    { key: 'officeTotal', label: '事務所總戶' },
    { key: 'officeSold', label: '事務所已售' },
    { key: 'shopTotal', label: '店鋪總戶' },
    { key: 'shopSold', label: '店鋪已售' },
    { key: 'storefrontTotal', label: '店面總戶' },
    { key: 'storefrontSold', label: '店面已售' },
  ];
  document.getElementById('inventoryInputs').innerHTML = fields.map((f) => `
    <div class="form-group">
      <label>${f.label}</label>
      <input type="number" min="0" step="0.01" data-block="inventory" data-field="${f.key}" value="${Number(inv[f.key]) || 0}">
    </div>
  `).join('');
  const d = calcInventoryDerived(inv);
  renderDerivedCards('inventoryDerived', [
    { label: '戶數去化率', value: `${d.unitRate}%` },
    { label: '車位去化率', value: `${d.parkingRate}%` },
    { label: '成交價去化率', value: `${d.amountRate}%` },
    { label: '底價去化率', value: `${d.basePriceRate}%` },
    { label: '未售底價(萬)', value: `${d.remainBasePrice}` },
    { label: '剩餘戶／車', value: `${d.remainUnits} / ${d.remainParking}` },
    { label: '住宅去化率', value: `${d.residentialRate}%` },
    { label: '事務所去化率', value: `${d.officeRate}%` },
    { label: '店鋪去化率', value: `${d.shopRate}%` },
    { label: '店面去化率', value: `${d.storefrontRate}%` },
  ]);
  document.querySelectorAll('[data-block="inventory"]').forEach((el) => {
    el.addEventListener('input', refreshDerivedFromForm);
  });
}

function fmtWeekNum(val) {
  const n = Number(val || 0);
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 10000) / 10000);
}

function matrixCardInput(field, value, extraClass = '') {
  const cls = extraClass ? ` class="${extraClass}"` : '';
  return `<input type="number" min="0" step="0.0001"${cls} data-block="commission" data-field="${field}" value="${fmtWeekNum(value)}">`;
}

function renderWeeklyCommissionMatrix(matrix) {
  const el = document.getElementById('weeklyCommissionMatrix');
  if (!el) return;
  const data = matrix || matrixFromManualCommission(current?.manual);
  const rateLabel = data.rateLabel || `${formatCommissionPct(siteCommissionRatePct(), 4.85)}%`;
  const cards = [
    {
      key: 'claimable',
      title: `可請總金額 ${rateLabel}`,
      units: 'claimableUnits',
      parking: 'claimableParking',
      amount: 'claimableAmount',
    },
    {
      key: 'claimed',
      title: '已請款金額',
      units: 'claimedUnits',
      parking: 'claimedParking',
      amount: 'claimedAmount',
    },
    {
      key: 'unclaimed',
      title: '未請款總金額',
      units: 'unclaimedUnits',
      parking: 'unclaimedParking',
      amount: 'unclaimedAmount',
    },
    {
      key: 'retention',
      title: '保留款金額',
      units: 'retentionUnits',
      parking: 'retentionParking',
      amount: 'claimableRetentionAmount',
    },
  ];
  el.innerHTML = cards.map((c) => {
    const b = data[c.key] || {};
    return `<div class="commission-matrix-card" data-tone="${c.key}">
      <h3>${escapeHtml(c.title)}</h3>
      <div class="matrix-line">
        ${matrixCardInput(c.units, b.units)}<span class="matrix-unit">戶</span>
        <span>／</span>
        ${matrixCardInput(c.parking, b.parking)}<span class="matrix-unit">車</span>
        ${matrixCardInput(c.amount, b.amount, 'matrix-amt')}
        <span class="matrix-unit">萬</span>
      </div>
    </div>`;
  }).join('');
  el.querySelectorAll('[data-block="commission"]').forEach((input) => {
    input.addEventListener('input', onCommissionFieldInput);
  });
  renderCommissionMatrixWarnings(
    normalizeCommissionMatrixFields(current?.manual?.commission || {}),
  );
}

function renderCommissionMatrixWarnings(c) {
  const host = document.getElementById('commissionMatrixWarn')
    || document.getElementById('commissionSplitWarn');
  if (!host) return;
  const n = (k) => Number(c[k]) || 0;
  if (matrixBalanceOk(c)) {
    host.className = 'commission-split-warn hidden';
    host.textContent = '';
    return;
  }
  const sum = roundCommission4(n('claimedAmount') + n('unclaimedAmount') + n('claimableRetentionAmount'));
  const total = roundCommission4(n('claimableAmount'));
  host.className = 'commission-split-warn';
  host.innerHTML = `<div>驗算不符：已請款 ${fmtWeekNum(n('claimedAmount'))} ＋未請款 ${fmtWeekNum(n('unclaimedAmount'))} ＋保留款 ${fmtWeekNum(n('claimableRetentionAmount'))} ＝ ${fmtWeekNum(sum)}，應等於可請總金額 ${fmtWeekNum(total)}。</div>`;
}

function commissionFieldHtml(f, c) {
  const step = f.step || '0.01';
  const val = Number(c[f.key]) || 0;
  const warn = f.warnAttr ? ` data-split-role="${f.warnAttr}"` : '';
  return `<div class="form-group">
      <label>${f.label}</label>
      <input type="number" min="0" step="${step}" data-block="commission" data-field="${f.key}"${warn} value="${val}">
    </div>`;
}

function renderCommissionSplitWarnings(c) {
  renderCommissionMatrixWarnings(c);
}

function renderCommission(manual, derived) {
  const c = normalizeCommissionMatrixFields(manual.commission || {});
  const fields = [
    { key: 'sellableUnits', label: '累積銷售戶數' },
    { key: 'sellableParking', label: '累積銷售車位' },
    { key: 'sellableAmount', label: '累積銷售金額(萬)（實際房價＋車售）' },
    { key: 'claimableSalesAmount', label: '可請佣銷售金額(萬)', step: '0.0001' },
    { key: 'bookedAmount', label: '已請佣已入帳金額(萬)', step: '0.0001' },
  ];
  const htmlParts = fields.map((f) => commissionFieldHtml(f, c));
  const d = calcCommissionDerived(c);
  htmlParts.push(`<div class="form-group">
      <label>已請佣未入帳金額(萬) <span class="field-hint-inline">已請款 − 已入帳</span></label>
      <input type="number" step="0.0001" id="commissionUnbooked" value="${d.unbookedAmount}" readonly>
    </div>`);
  document.getElementById('commissionInputs').innerHTML = htmlParts.join('');
  renderDerivedCards('commissionDerived', [
    { label: '可請總金額(萬)', value: `${Number(c.claimableAmount) || 0}` },
    { label: '已請款金額(萬)', value: `${Number(c.claimedAmount) || 0}` },
    { label: '未請款總金額(萬)', value: `${d.unclaimedAmount}` },
    { label: '保留款金額(萬)', value: `${d.retentionAmount}` },
    { label: '已請佣已入帳(萬)', value: `${d.bookedAmount}` },
    { label: '已請佣未入帳(萬)', value: `${d.unbookedAmount}` },
  ]);
  renderWeeklyCommissionMatrix(matrixFromManualCommission({ commission: c }));
  document.querySelectorAll('#commissionInputs [data-block="commission"]').forEach((el) => {
    el.addEventListener('input', onCommissionFieldInput);
  });
}

function onCommissionFieldInput(ev) {
  const el = ev.target;
  const field = el.getAttribute('data-field');
  if (!field) {
    refreshDerivedFromForm();
    return;
  }
  // 改可請總金額時，若保留款仍為 0，依案場比例帶入一次
  if (field === 'claimableAmount') {
    const ratio = retentionRatioDefault();
    const retEl = document.querySelector('[data-block="commission"][data-field="claimableRetentionAmount"]');
    if (retEl && !(Number(retEl.value) > 0)) {
      const auto = splitFromTotal100(el.value, ratio);
      retEl.value = roundCommission4(auto.retention);
    }
  }
  refreshDerivedFromForm();
}

function refreshDerivedFromForm() {
  if (!current) return;
  const manual = collectManualFromForm(current.manual);
  manual.commission = normalizeCommissionMatrixFields(manual.commission || {});
  // 把色塊手填值寫回 current，避免重繪矩陣時被舊值蓋掉
  current.manual = { ...current.manual, commission: manual.commission };
  const inv = calcInventoryDerived(manual.inventory || {});
  renderDerivedCards('inventoryDerived', [
    { label: '戶數去化率', value: `${inv.unitRate}%` },
    { label: '車位去化率', value: `${inv.parkingRate}%` },
    { label: '成交價去化率', value: `${inv.amountRate}%` },
    { label: '底價去化率', value: `${inv.basePriceRate}%` },
    { label: '未售底價(萬)', value: `${inv.remainBasePrice}` },
    { label: '剩餘戶／車', value: `${inv.remainUnits} / ${inv.remainParking}` },
    { label: '住宅去化率', value: `${inv.residentialRate}%` },
    { label: '事務所去化率', value: `${inv.officeRate}%` },
    { label: '店鋪去化率', value: `${inv.shopRate}%` },
    { label: '店面去化率', value: `${inv.storefrontRate}%` },
  ]);
  const com = calcCommissionDerived(manual.commission || {});
  renderDerivedCards('commissionDerived', [
    { label: '可請總金額(萬)', value: `${Number(manual.commission.claimableAmount) || 0}` },
    { label: '已請款金額(萬)', value: `${Number(manual.commission.claimedAmount) || 0}` },
    { label: '未請款總金額(萬)', value: `${com.unclaimedAmount}` },
    { label: '保留款金額(萬)', value: `${com.retentionAmount}` },
    { label: '已請佣已入帳(萬)', value: `${com.bookedAmount}` },
    { label: '已請佣未入帳(萬)', value: `${com.unbookedAmount}` },
  ]);
  const unbookedEl = document.getElementById('commissionUnbooked');
  if (unbookedEl) unbookedEl.value = com.unbookedAmount;
  renderCommissionMatrixWarnings(manual.commission || {});
  // 只更新警示與衍生，避免 input 時整塊重繪造成游標跳動
  const matrix = document.getElementById('weeklyCommissionMatrix');
  if (matrix && !matrix.querySelector('[data-field="claimableAmount"]')) {
    renderWeeklyCommissionMatrix(matrixFromManualCommission(manual));
  }
}

function renderConversion(auto, manual) {
  const tbody = document.querySelector('#conversionTable tbody');
  const rows = auto.conversion || [];
  const overrides = (manual || current?.manual || {}).conversionManual || {};
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="empty-row">尚無銷售資料</td></tr>';
    return;
  }
  const convVal = (r, field) => {
    const ov = overrides[r.name] || {};
    if (ov[field] != null && ov[field] !== '') return Number(ov[field]) || 0;
    return Number(r[field] ?? 0) || 0;
  };
  const dataRows = rows.filter((r) => r.name !== '合計');
  const sums = { visits: 0, deals: 0, amount: 0, refunds: 0, refundAmount: 0 };
  dataRows.forEach((r) => {
    sums.visits += convVal(r, 'visits');
    sums.deals += convVal(r, 'deals');
    sums.amount += convVal(r, 'amount');
    sums.refunds += convVal(r, 'refunds');
    sums.refundAmount += convVal(r, 'refundAmount');
  });
  const convInput = (name, field, value) =>
    `<input type="number" step="0.01" class="table-input" data-conv="${escapeHtml(name)}" data-cf="${field}" value="${Number(value) || 0}">`;
  const rateText = (visits, deals) => Number(deals) ? `${Math.round((Number(visits) / Number(deals)) * 10) / 10}:1` : '—';
  const htmlRows = dataRows.map((r) => {
    const visits = convVal(r, 'visits');
    const deals = convVal(r, 'deals');
    const amount = convVal(r, 'amount');
    const refunds = convVal(r, 'refunds');
    const refundAmount = convVal(r, 'refundAmount');
    const bold = r.name === '前期銷售';
    const name = bold ? `<strong>${escapeHtml(r.name)}</strong>` : escapeHtml(r.name);
    return `<tr>
      <td>${name}</td>
      <td>${convInput(r.name, 'visits', visits)}</td>
      <td>${convInput(r.name, 'deals', deals)}</td>
      <td><strong>${escapeHtml(rateText(visits, deals))}</strong></td>
      <td>${convInput(r.name, 'amount', amount)}</td>
      <td>${convInput(r.name, 'refunds', refunds)}</td>
      <td>${convInput(r.name, 'refundAmount', refundAmount)}</td>
      <td>${r.weekVisits}</td>
      <td>${r.weekDeals}</td>
      <td>${r.weekAmount ?? 0}</td>
    </tr>`;
  });
  const totalAuto = rows.find((r) => r.name === '合計') || {};
  htmlRows.push(`<tr data-total="1">
      <td><strong>合計</strong></td>
      <td><strong>${sums.visits}</strong></td>
      <td><strong>${sums.deals}</strong></td>
      <td><strong>${escapeHtml(rateText(sums.visits, sums.deals))}</strong></td>
      <td><strong>${sums.amount}</strong></td>
      <td><strong>${sums.refunds}</strong></td>
      <td><strong>${sums.refundAmount}</strong></td>
      <td>${totalAuto.weekVisits ?? 0}</td>
      <td>${totalAuto.weekDeals ?? 0}</td>
      <td>${totalAuto.weekAmount ?? 0}</td>
    </tr>`);
  tbody.innerHTML = htmlRows.join('');
  tbody.querySelectorAll('[data-conv][data-cf]').forEach((el) => {
    el.addEventListener('change', () => {
      if (!current) return;
      const manualData = collectManualFromForm(current.manual);
      current.manual = manualData;
      renderConversion(current.auto, manualData);
    });
  });
}

function filterDimRows(rows, mode) {
  if (!rows || !rows.length) return [];
  const dataRows = rows.filter((r) => r.name !== '合計');
  let shown = dataRows;
  if (mode === 'week') {
    shown = dataRows.filter((r) =>
      Number(r.weekVisits || r.count || 0) > 0
      || Number(r.weekPhones || 0) > 0
      || Number(r.weekDeals || 0) > 0);
  } else if (mode === 'cum') {
    shown = dataRows.filter((r) =>
      Number(r.cumVisits || 0) > 0
      || Number(r.weekVisits || 0) > 0
      || Number(r.weekPhones || 0) > 0
      || Number(r.weekDeals || 0) > 0
      || Number(r.cumDeals || 0) > 0);
  }
  const totalRow = rows.find((r) => r.name === '合計');
  return totalRow ? [...shown, totalRow] : shown;
}

function renderDimTable(tableId, rows, withPhones = false) {
  const table = document.getElementById(tableId);
  if (!table) return;
  const thead = table.querySelector('thead');
  if (thead) thead.innerHTML = withPhones ? DIM_HEADERS : DIM_HEADERS_BASIC;
  const tbody = table.querySelector('tbody');
  const mode = document.getElementById('dimFilterMode')?.value || 'week';
  const filtered = filterDimRows(rows, mode);
  const colSpan = withPhones ? 12 : 8;
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="${colSpan}" class="empty-row">尚無資料</td></tr>`;
    return;
  }
  tbody.innerHTML = filtered.map((r) => {
    const name = r.name === '合計' ? `<strong>${escapeHtml(r.name)}</strong>` : escapeHtml(r.name);
    if (withPhones) {
      return `<tr>
        <td>${name}</td>
        <td>${r.priorVisits ?? 0}</td>
        <td>${r.weekVisits ?? r.count ?? 0}</td>
        <td><strong>${r.cumVisits ?? 0}</strong></td>
        <td>${r.weekVisitPct ?? 0}%</td>
        <td>${r.cumVisitPct ?? 0}%</td>
        <td><strong>${r.weekPhones ?? 0}</strong></td>
        <td>${r.weekPhonePct ?? 0}%</td>
        <td>${r.weekDeals ?? 0}</td>
        <td>${r.weekDealPct ?? 0}%</td>
        <td><strong>${r.cumDeals ?? 0}</strong></td>
        <td>${r.cumDealPct ?? 0}%</td>
      </tr>`;
    }
    return `<tr>
    <td>${name}</td>
    <td>${r.priorVisits ?? 0}</td>
    <td>${r.weekVisits ?? r.count ?? 0}</td>
    <td><strong>${r.cumVisits ?? 0}</strong></td>
    <td>${r.weekVisitPct ?? 0}%</td>
    <td>${r.cumVisitPct ?? 0}%</td>
    <td>${r.weekDeals ?? 0}</td>
    <td>${r.weekDealPct ?? 0}%</td>
  </tr>`;
  }).join('');
}

function renderAllDimTables() {
  if (!current?.auto) return;
  const auto = current.auto;
  renderDimTable('regionDimTable', auto.byRegion, true);
  renderDimTable('mediaDimTable', auto.byMedia, true);
  renderDimTable('sourceDimTable', auto.bySource, false);
  renderDimTable('purposeDimTable', auto.byPurpose, false);
  renderDimTable('occupationDimTable', auto.byOccupation, false);
  renderDimTable('ageDimTable', auto.byAge, false);
}

function resolveHopeCustomers(auto, manual) {
  const all = auto?.visitorsAllWeek || auto?.visitors || [];
  if (manual && Array.isArray(manual.hopeVisitorIds)) {
    const set = new Set(manual.hopeVisitorIds.map(Number));
    return all.filter((v) => set.has(Number(v.id)));
  }
  return auto?.hopeCustomers || [];
}

function scrollToVisitorRow(visitorId) {
  const id = Number(visitorId);
  if (!id) return;
  const row = document.querySelector(`tr[data-visitor-id="${id}"]`);
  if (!row) {
    showToast('此客戶不在本週已納入週報的明細中', 'error');
    return;
  }
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.classList.add('visitor-row-highlight');
  setTimeout(() => row.classList.remove('visitor-row-highlight'), 2000);
}

function renderHopeSection(auto, manual) {
  const hint = document.getElementById('hopeHint');
  const editor = document.getElementById('hopeEditor');
  const listEl = document.getElementById('hopeList');
  if (!listEl) return;

  const autoHope = auto?.hopeCustomers || [];
  const usingManual = manual && Array.isArray(manual.hopeVisitorIds);
  if (hint) {
    hint.textContent = usingManual
      ? '目前為工地自訂有望客（勾選後請儲存週報）。'
      : `自動列入誠意度：A、A+、A-、B、B+、有望、高（本週 ${autoHope.length} 組）。可按「自訂有望客」改為自行勾選。`;
  }

  const hopeRows = resolveHopeCustomers(auto, manual);
  if (!hopeRows.length) {
    listEl.innerHTML = '<p class="hint">本週尚無有望客</p>';
  } else {
    listEl.innerHTML = hopeRows.map((v) => `
      <button type="button" class="mini-stat-item hope-link" data-visitor-id="${v.id}">
        <span>${escapeHtml(v.date)}　${escapeHtml(v.customerName || '未填')}　${escapeHtml(v.salesperson1 || '')}${v.sincerity ? `　${escapeHtml(v.sincerity)}` : ''}</span>
        <strong>${escapeHtml(v.visitType || '')}</strong>
      </button>
    `).join('');
    listEl.querySelectorAll('.hope-link').forEach((btn) => {
      btn.addEventListener('click', () => scrollToVisitorRow(btn.dataset.visitorId));
    });
  }

  if (!editor) return;
  const allWeek = auto?.visitorsAllWeek || auto?.visitors || [];
  const selected = new Set(
    (usingManual ? manual.hopeVisitorIds : autoHope.map((v) => v.id)).map(Number),
  );
  editor.innerHTML = allWeek.length
    ? allWeek.map((v) => `
      <label class="hope-pick-row">
        <input type="checkbox" data-hope-id="${v.id}"${selected.has(Number(v.id)) ? ' checked' : ''}>
        <span>${escapeHtml(v.date)} ${escapeHtml(v.customerName || '未填')} ${escapeHtml(v.salesperson1 || '')} ${escapeHtml(v.sincerity || '')}</span>
      </label>
    `).join('')
    : '<p class="hint">本週尚無可選客戶</p>';
  editor.querySelectorAll('input[data-hope-id]').forEach((cb) => {
    cb.addEventListener('change', () => {
      if (!current) return;
      const ids = Array.from(editor.querySelectorAll('input[data-hope-id]:checked'))
        .map((x) => Number(x.dataset.hopeId));
      current.manual = { ...current.manual, hopeVisitorIds: ids };
      renderHopeSection(current.auto, current.manual);
    });
  });
}

function renderVisitorMini(elId, rows, emptyText) {
  const el = document.getElementById(elId);
  if (!rows || !rows.length) {
    el.innerHTML = `<p class="hint">${escapeHtml(emptyText)}</p>`;
    return;
  }
  el.innerHTML = rows.slice(0, 40).map((v) => `
    <div class="mini-stat-item">
      <span>${escapeHtml(v.date)}　${escapeHtml(v.customerName || '未填')}　${escapeHtml(v.salesperson1 || '')}${v.sincerity ? `　${escapeHtml(v.sincerity)}` : ''}</span>
      <strong>${escapeHtml(v.visitType || '')}</strong>
    </div>
  `).join('');
}

function renderVisitorSelect(auto, manual) {
  const tbody = document.querySelector('#visitorSelectTable tbody');
  const all = auto.visitorsAllWeek || auto.visitors || [];
  const saved = manual.includedVisitorIds;
  const selected = saved == null
    ? new Set(all.map((v) => v.id))
    : new Set(saved.map(Number));

  if (!all.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="empty-row">本週尚無客資紀錄</td></tr>';
    document.getElementById('visitorSelectSummary').textContent = '';
    return;
  }
  tbody.innerHTML = all.map((v) => {
    const checked = selected.has(v.id) ? 'checked' : '';
    return `<tr>
      <td><input type="checkbox" data-id="${v.id}" ${checked}></td>
      <td class="cell-date">${escapeHtml(v.date)}</td>
      <td>${escapeHtml(v.visitType)}</td>
      <td>${escapeHtml(v.customerName)}</td>
      <td>${escapeHtml(v.phone)}</td>
      <td>${escapeHtml(v.region)}</td>
      <td>${escapeHtml(v.media)}</td>
      <td>${escapeHtml(v.occupation || '')}</td>
      <td>${escapeHtml(v.age || '')}</td>
      <td>${escapeHtml(v.salesperson1)}${v.isCoManaged ? '＋' + escapeHtml(v.salesperson2 || '') : ''}</td>
    </tr>`;
  }).join('');
  updateVisitorSelectSummary();
  tbody.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.addEventListener('change', updateVisitorSelectSummary);
  });
}

function updateVisitorSelectSummary() {
  const boxes = document.querySelectorAll('#visitorSelectTable tbody input[type="checkbox"][data-id]');
  const total = boxes.length;
  const selected = Array.from(boxes).filter((cb) => cb.checked).length;
  document.getElementById('visitorSelectSummary').textContent =
    total ? `已選 ${selected} / 實際 ${total} 組` : '';
}

function visitorIntroUnitHtml(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  const parts = text.split(/[/／、,，]+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) {
    return `<span class="intro-unit-token">${escapeHtml(text)}</span>`;
  }
  return parts
    .map((p) => `<span class="intro-unit-token">${escapeHtml(p)}</span>`)
    .join('<span class="intro-unit-sep">／</span>');
}

function visitorRowHtml(v) {
  return `<tr data-visitor-id="${v.id}">
    <td class="cell-date">${escapeHtml(v.date)}</td>
    <td>${escapeHtml(v.visitType)}</td>
    <td>${escapeHtml(v.customerName)}</td>
    <td>${escapeHtml(v.region)}</td>
    <td>${escapeHtml(v.media)}</td>
    <td>${escapeHtml(v.occupation || '')}</td>
    <td>${escapeHtml(v.age || '')}</td>
    <td class="cell-intro-unit">${visitorIntroUnitHtml(v.introUnit)}</td>
    <td class="cell-wrap cell-discussion">${escapeHtml(v.discussion || '')}</td>
    <td class="cell-wrap cell-not-purchased">${escapeHtml(v.notPurchasedReason || '')}</td>
    <td>${escapeHtml(v.sincerity)}</td>
    <td>${escapeHtml(v.salesperson1)}${v.isCoManaged ? '＋' + escapeHtml(v.salesperson2 || '') : ''}</td>
  </tr>`;
}

function fillVisitorTable(tableId, rows, emptyText) {
  const tbody = document.querySelector(`#${tableId} tbody`);
  if (!tbody) return;
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="12" class="empty-row">${emptyText}</td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map(visitorRowHtml).join('');
}

function renderVisitors(auto) {
  const rows = auto.visitors || [];
  const isReturn = (v) => (v.visitType || '') === '回訪';
  fillVisitorTable('visitorTableNew', rows.filter((v) => !isReturn(v)), '本週尚無納入週報的新客');
  fillVisitorTable('visitorTableReturn', rows.filter(isReturn), '本週尚無納入週報的回訪');
}

function renderHistory(history) {
  const el = document.getElementById('weekHistory');
  if (!history || !history.length) {
    el.innerHTML = '<p class="hint">尚無已儲存週報</p>';
    return;
  }
  el.innerHTML = history.map((h) => `
    <button type="button" class="mini-stat-item history-btn" data-start="${escapeHtml(h.weekStart)}">
      <span>第 ${h.weekNumber || '?'} 週　${escapeHtml(h.weekStart)} ~ ${escapeHtml(h.weekEnd)}</span>
      <strong>${escapeHtml(h.updatedAt || '')}</strong>
    </button>
  `).join('');
  el.querySelectorAll('.history-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('weekStart').value = btn.dataset.start;
      updateRangeLabel();
      loadWeek();
    });
  });
}

function applySuggestedFromSales() {
  if (!current) {
    showToast('請先載入本週資料', 'error');
    return;
  }
  const s = current.suggested;
  if (!s || !(s.totalRecords > 0)) {
    showToast('銷售總表尚無資料，請先至銷售總表登錄', 'error');
    return;
  }
  const manual = collectManualFromForm(current.manual);
  ['deals', 'dealsCum', 'signings', 'signingsCum', 'unsignedCum', 'purchases', 'purchasesCum', 'unreported'].forEach((key) => {
    if (s[key]) manual[key] = { ...manual[key], ...s[key] };
  });
  if (s.dealsCum && s.signingsCum) {
    manual.unsignedCum = {
      units: Math.max((s.dealsCum.units || 0) - (s.signingsCum.units || 0), 0),
      parking: Math.max((s.dealsCum.parking || 0) - (s.signingsCum.parking || 0), 0),
      amount: Math.max((s.dealsCum.amount || 0) - (s.signingsCum.amount || 0), 0),
    };
  }
  current.manual = manual;
  renderDealInputs(manual);
  renderConversion(current.auto, manual);
  document.getElementById('salesSuggestHint').textContent =
    `已帶入（銷售總表 ${s.totalRecords} 筆；本週成交 ${s.weekDealCount || 0} 筆）`;
  showToast('已從銷售總表帶入成交／簽約數字');
}

let sellthroughData = null;
let stView = 'unit';
let stBuildingId = '';
let stEditCell = null;
let stPlanIndex = 0;

const SITE_FLOORPLANS = [
  {
    match: (id, name) => id === 'xinrun' || /世界都心/.test(name || ''),
    plans: [{ tab: '標準層', title: '新潤世界都心｜全區標準層平面圖', src: '/img/floorplans/xinrun.jpg?v=2' }],
  },
  {
    match: (id, name) => /如嶼|宏樸/.test(name || '') || /ruyu|hongpu/.test(id || ''),
    plans: [{ tab: '3F–12F', title: '宏樸如嶼｜3F–12F 全區平面配置', src: '/img/floorplans/hongpu-ruyu.png?v=2' }],
  },
  {
    match: (id, name) => id === 'libao_duoyi' || /鐸藝/.test(name || ''),
    plans: [
      { tab: '3F 事務所', title: '麗寶鐸藝｜3F 一般事務所', src: '/img/floorplans/libao-duoyi-3f.png?v=2' },
      { tab: '8F 住宅', title: '麗寶鐸藝｜8F 住宅', src: '/img/floorplans/libao-duoyi-8f.png?v=2' },
    ],
  },
  {
    match: (id, name) => /m[eé]tro/i.test(`${id} ${name}`) || /圓山/.test(name || ''),
    plans: [{ tab: '8F–10F 全棟', title: '麗寶Métro｜8F–10F 全棟平面配置', src: '/img/floorplans/libao-metro.jpg?v=2' }],
  },
  {
    match: (id, name) => id === 'shouyu' || /首御/.test(name || ''),
    plans: [{ tab: '3F–5F', title: '首御臨沂｜3F–5F 平面配置', src: '/img/floorplans/shouyu.jpg?v=2' }],
  },
  {
    match: (id, name) => id === 'shouxue' || /首學/.test(name || ''),
    plans: [
      { tab: '8F–9F', title: '首學杭州｜8F–9F 平面配置', src: '/img/floorplans/shouxue-8f9f.jpg?v=2' },
      { tab: '10F', title: '首學杭州｜10F 平面配置', src: '/img/floorplans/shouxue-10f.jpg?v=2' },
      { tab: '14F', title: '首學杭州｜14F 平面配置', src: '/img/floorplans/shouxue-14f.jpg?v=2' },
    ],
  },
];

function floorplansForCurrentSite() {
  const site = currentSite() || sites.find((s) => s.id === current?.siteId) || {};
  const id = site.id || current?.siteId || '';
  const name = site.name || current?.siteName || '';
  const found = SITE_FLOORPLANS.find((item) => item.match(id, name));
  return found ? found.plans : [];
}

function syncStPlanButton() {
  const btn = document.getElementById('stPlanBtn');
  const plans = floorplansForCurrentSite();
  if (btn) btn.classList.toggle('hidden', !plans.length);
  if (!plans.length && stView === 'plan') stView = 'unit';
}

function syncStViewButtons() {
  document.querySelectorAll('#stViewBtns [data-st-view]').forEach((el) => {
    el.classList.toggle('active', el.dataset.stView === stView);
  });
}

function closeFloorplanLightbox() {
  const box = document.getElementById('stFloorplanLightbox');
  const img = document.getElementById('stFloorplanLightboxImg');
  if (box) box.classList.add('hidden');
  if (img) {
    img.classList.remove('is-native');
    img.removeAttribute('src');
  }
}

function openFloorplanLightbox(src, title) {
  const box = document.getElementById('stFloorplanLightbox');
  const img = document.getElementById('stFloorplanLightboxImg');
  if (!box || !img || !src) return;
  img.classList.remove('is-native');
  img.src = src;
  img.alt = title || '平面圖放大';
  box.classList.remove('hidden');
}

function toggleFloorplanLightboxZoom(img) {
  if (!img) return;
  img.classList.toggle('is-native');
  if (img.classList.contains('is-native')) img.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function renderFloorplanView(plans) {
  const wrap = document.getElementById('stGridWrap');
  if (!wrap) return;
  const list = plans || [];
  if (!list.length) {
    wrap.innerHTML = '<p class="hint" style="padding:0.8rem;">此案場尚未設定平面圖</p>';
    return;
  }
  if (stPlanIndex < 0 || stPlanIndex >= list.length) stPlanIndex = 0;
  const tabs = list.length > 1 ? `
    <div class="st-floorplan-tabs">
      ${list.map((p, i) => `
        <button type="button" class="tab-btn${i === stPlanIndex ? ' active' : ''}" data-st-plan-idx="${i}">${escapeHtml(p.tab || p.title || `圖 ${i + 1}`)}</button>
      `).join('')}
    </div>
  ` : '';
  const p = list[stPlanIndex];
  wrap.innerHTML = `
    ${tabs}
    <div class="st-floorplan">
      <p class="st-floorplan-caption">${escapeHtml(p.title || '平面圖')}（點圖放大，再點一次看原尺寸）</p>
      <img src="${escapeHtml(p.src)}" alt="${escapeHtml(p.title || '平面圖')}" data-st-floorplan="${escapeHtml(p.src)}" data-st-floorplan-title="${escapeHtml(p.title || '平面圖')}">
    </div>
  `;
}

function stFmt(n, digits = 2) {
  const v = Number(n);
  if (!Number.isFinite(v) || v === 0) return '';
  return Number.isInteger(v) ? String(v) : v.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
}

function currentRocYear() {
  return new Date().getFullYear() - 1911;
}

function renderSellthrough(data, opts = {}) {
  const refreshLayout = opts.refreshLayout !== false;
  sellthroughData = data;
  const wrap = document.getElementById('stGridWrap');
  const statsEl = document.getElementById('stStats');
  const unparsedEl = document.getElementById('stUnparsed');
  const bbtns = document.getElementById('stBuildingBtns');
  if (!wrap) return;
  syncStPlanButton();
  syncStViewButtons();
  const plans = floorplansForCurrentSite();
  if (stView === 'plan') {
    if (bbtns) bbtns.innerHTML = '';
    const s = (data && data.stats) || {};
    if (statsEl) {
      statsEl.innerHTML = data ? `
        <span>總戶 <b>${s.total || 0}</b></span>
        <span>已售 <b>${s.sold || 0}</b></span>
        <span>去化率 <b>${s.rate || 0}%</b></span>
        <span class="hint">平面圖僅供對照戶別位置，成交狀況仍看單價／總價圖</span>
      ` : '';
    }
    renderFloorplanView(plans);
    renderSellthroughMissing(data);
    if (unparsedEl) unparsedEl.textContent = '';
    if (refreshLayout) renderSellthroughLayout(data);
    return;
  }
  if (!data || !(data.buildings || []).length) {
    wrap.innerHTML = '<p class="hint" style="padding:0.8rem;">銷售總表尚無可用戶別（請用 A1-10F 這類格式登錄），或先設定戶別格局。也可點下方「戶別格局」先建格子後再點空格補登。</p>';
    if (statsEl) statsEl.innerHTML = '';
    if (bbtns) bbtns.innerHTML = '';
    renderSellthroughMissing(data);
    if (unparsedEl) unparsedEl.textContent = '';
    if (refreshLayout) renderSellthroughLayout(data);
    return;
  }
  const buildings = data.buildings;
  if (!stBuildingId || !buildings.some((b) => b.id === stBuildingId)) {
    stBuildingId = buildings[0].id;
  }
  if (bbtns) {
    bbtns.innerHTML = buildings.map((b) => `
      <button type="button" class="tab-btn${b.id === stBuildingId ? ' active' : ''}" data-st-building="${escapeHtml(b.id)}">${escapeHtml(b.name)}</button>
    `).join('');
  }
  const s = data.stats || {};
  if (statsEl) {
    statsEl.innerHTML = `
      <span>總戶 <b>${s.total || 0}</b></span>
      <span>已售 <b>${s.sold || 0}</b></span>
      <span>訂足 <b>${s.reserved || 0}</b></span>
      <span>簽約 <b>${s.signed || 0}</b></span>
      <span>業主戶 <b>${s.owner || 0}</b></span>
      <span>未售 <b>${s.available || 0}</b></span>
      <span>去化率 <b>${s.rate || 0}%</b></span>
      ${s.ledgerUnits ? `<span>銷售總表戶數 <b>${s.ledgerUnits}</b></span>` : ''}
      ${data.inferred ? '<span class="hint">尚未儲存格局：先顯示 2F～已售最高樓空格；其他戶別／更高樓請在下方「戶別格局」補上後儲存</span>' : ''}
      ${data.expanded ? '<span class="hint">已自動補上格局外成交戶</span>' : ''}
      ${data.asOf ? `<span class="hint">截至 ${escapeHtml(data.asOf)}</span>` : '<span class="hint">顯示全部成交</span>'}
    `;
  }
  renderSellthroughMissing(data);
  if (unparsedEl) unparsedEl.textContent = '';
  if (stView === 'status') stView = 'unit';
  const building = buildings.find((b) => b.id === stBuildingId) || buildings[0];
  const cells = data.cells || {};
  const rocNow = currentRocYear();
  const unitLabel = stView === 'total' ? '萬' : '萬/坪';
  const head = (building.columns || []).map((col) => {
    const ping = col.ping ? `<small>${escapeHtml(stFmt(col.ping, 2))}坪</small>` : '';
    return `<th><span class="st-col-head">${escapeHtml(col.id)}${ping}</span></th>`;
  }).join('');
  const body = (building.floors || []).map((floor) => {
    const tds = (building.columns || []).map((col) => {
      const cell = cells[`${building.id}|${col.id}|${floor}`];
      const hit = `data-st-col="${escapeHtml(col.id)}" data-st-floor="${floor}"`;
      if (!cell || cell.status === 'available') {
        return `<td class="st-cell"><div class="st-empty" ${hit} title="點此手動補登 ${escapeHtml(col.id)}-${floor}F"></div></td>`;
      }
      const tone = cell.status === 'signed' ? 'signed' : cell.status === 'owner' ? 'owner' : 'reserved';
      const label = tone === 'signed' ? '簽約' : tone === 'owner' ? '業主戶' : '訂足';
      const val = stView === 'total' ? cell.totalWan || cell.houseWan : cell.unitPriceWan;
      const shown = stFmt(val, 2);
      const date = cell.rocYm || '';
      const y = Number(String(date).split('/')[0] || 0);
      const oldCls = y && y < rocNow ? ' is-old' : '';
      const src = cell.source === 'manual' ? '手動補登' : '';
      return `<td class="st-cell"><div class="st-card st-tone-${tone}" ${hit} title="${escapeHtml(cell.unitNo || '')} ${escapeHtml(cell.customerName || '')} ${label} ${src}">
        ${date ? `<span class="st-date${oldCls}">${escapeHtml(date)}</span>` : ''}
        <strong>${escapeHtml(shown || (tone === 'owner' ? '業主' : '—'))}</strong>
        <em>${unitLabel}</em>
      </div></td>`;
    }).join('');
    return `<tr><th><span class="st-row-head">${floor}F</span></th>${tds}</tr>`;
  }).join('');
  wrap.innerHTML = `<table class="st-grid"><thead><tr><th class="st-corner"></th>${head}</tr></thead><tbody>${body}</tbody></table>`;
  if (refreshLayout) renderSellthroughLayout(data);
  const layoutPanel = document.getElementById('stLayoutPanel');
  if (layoutPanel && data.inferred) layoutPanel.open = true;
}

function layoutBuildingHtml(b, idx, inferred = false) {
  const cols = (b.columns || []).map((c) => c.id).join(', ');
  const pings = (b.columns || [])
    .filter((c) => Number(c.ping) > 0)
    .map((c) => `${c.id}:${c.ping}`)
    .join(', ');
  const floors = b.floors || [];
  const soldMax = floors.length ? Number(floors[0]) : 12;
  const soldMin = floors.length ? Number(floors[floors.length - 1]) : 2;
  const floorMax = soldMax || '';
  const floorMin = inferred ? Math.min(soldMin || 2, 2) : (soldMin || '');
  const owners = (b.ownerUnits || []).map((k) => {
    const p = String(k).split('|');
    return p.length === 3 ? `${p[1]}-${p[2]}F` : k;
  }).join(', ');
  return `
    <div class="st-layout-item" data-st-layout="${idx}">
      <div class="form-group"><label>棟別名稱</label>
        <input type="text" data-st-f="name" value="${escapeHtml(b.name || '')}" placeholder="A棟"></div>
      <div class="form-group"><label>棟別代碼</label>
        <input type="text" data-st-f="id" value="${escapeHtml(b.id || '')}" placeholder="A"></div>
      <div class="form-group"><label>最高樓</label>
        <input type="number" min="1" max="80" data-st-f="floorMax" value="${escapeHtml(floorMax)}"></div>
      <div class="form-group"><label>最低樓</label>
        <input type="number" min="1" max="80" data-st-f="floorMin" value="${escapeHtml(floorMin)}"></div>
      <div class="form-group full"><label>戶別欄</label>
        <input type="text" data-st-f="columns" value="${escapeHtml(cols)}" placeholder="A1, A2, A3, A5"></div>
      <div class="form-group full"><label>坪數（選填）</label>
        <input type="text" data-st-f="pings" value="${escapeHtml(pings)}" placeholder="A1:46.6, A2:23.61"></div>
      <div class="form-group full"><label>業主戶（選填）</label>
        <input type="text" data-st-f="ownerUnits" value="${escapeHtml(owners)}" placeholder="A1-29F, A15-17F"></div>
    </div>`;
}

function renderSellthroughLayout(data) {
  const el = document.getElementById('stLayoutEditors');
  if (!el) return;
  const inferred = Boolean(data && data.inferred && !(data.unitMap?.buildings || []).length);
  const buildings = (data && (data.unitMap?.buildings?.length ? data.unitMap.buildings : data.buildings)) || [];
  const rows = buildings.length ? buildings : [{ id: 'A', name: 'A棟', columns: [], floors: [15, 2], ownerUnits: [] }];
  el.innerHTML = rows.map((b, i) => layoutBuildingHtml(b, i, inferred)).join('');
}

function missingReasonLabel(reason) {
  return {
    unparsed: '戶號無法對應',
    noFloor: '缺樓層',
    afterAsOf: '晚於本週日',
    outOfLayout: '超出格局',
  }[reason] || reason;
}

function renderSellthroughMissing(data) {
  const el = document.getElementById('stMissing');
  if (!el) return;
  const rows = (data && data.missing) || [];
  const dups = (data && data.duplicates) || [];
  const sold = Number(data?.stats?.sold) || 0;
  const signed = Number(data?.stats?.signed) || 0;
  const ledger = Number(data?.stats?.ledgerUnits) || 0;
  const signingRows = Number(data?.stats?.signingRows) || 0;
  const weeklySign = Number(current?.manual?.signingsCum?.units) || 0;
  const needExplain = rows.length || dups.length
    || (weeklySign && weeklySign !== signed)
    || (signingRows && signingRows !== signed)
    || (ledger && ledger !== sold);
  if (!needExplain) {
    el.innerHTML = '';
    return;
  }
  const items = rows.map((m) => {
    const who = [m.unitNo || '（無戶號）', m.customerName].filter(Boolean).join('／');
    return `<li><strong>${escapeHtml(missingReasonLabel(m.reason))}</strong>：${escapeHtml(who)}${m.hint ? ` — ${escapeHtml(m.hint)}` : ''}</li>`;
  }).join('');
  const dupItems = dups.map((d) => {
    const who = [d.unitNo, d.names].filter(Boolean).join('／');
    return `<li><strong>同一戶重複 ${d.count} 筆</strong>：${escapeHtml(who)} — ${escapeHtml(d.hint || '圖上只算 1 戶，不必手動補登')}</li>`;
  }).join('');
  const countBits = [];
  if (weeklySign) countBits.push(`上方累計簽約 <b>${weeklySign}</b> 戶`);
  if (signingRows) countBits.push(`銷售總表簽約 <b>${signingRows}</b> 筆`);
  countBits.push(`去化圖簽約／已售 <b>${signed}</b>／<b>${sold}</b> 戶`);
  const salesHref = salesPageUrlForCurrentSite();
  el.innerHTML = `
    <div class="st-missing-box">
      <h3>戶數對不上時請看這裡</h3>
      <p>${countBits.join('，')}。去化圖<strong>同一戶只算一格</strong>（成交＋簽約各 KEY 一次仍是一戶），所以筆數常會比累計簽約少，<strong>已上圖的不必再手動補登</strong>。</p>
      ${dupItems ? `<ul>${dupItems}</ul>` : ''}
      ${items ? `<p>以下才需要改銷售總表戶號（A1-10F）或點空格補登：</p><ul>${items}</ul>` : '<p class="hint">目前沒有「對不到樓層」的戶號；差的數量多半是重複 KEY。</p>'}
      <p class="hint" style="margin:0.45rem 0 0;">可到 <a href="${escapeHtml(salesHref)}">銷售總表</a> 核對戶別。</p>
    </div>`;
}

function memoPhotos() {
  const list = current?.manual?.memoPhotos;
  return Array.isArray(list) ? list : [];
}

function renderMemoPhotos() {
  const el = document.getElementById('weekMemoPhotos');
  if (!el) return;
  const photos = memoPhotos();
  if (!photos.length) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = photos.map((p) => `
    <figure class="budget-photo-card">
      <a href="${escapeHtml(p.url)}" target="_blank" rel="noopener">
        <img src="${escapeHtml(p.url)}" alt="${escapeHtml(p.caption || p.filename || '備註照片')}">
      </a>
      <figcaption title="${escapeHtml(p.caption || p.filename || '')}">${escapeHtml(p.caption || p.filename || '')}</figcaption>
      <button type="button" class="link-btn" data-memo-photo-del="${escapeHtml(p.id || p.path || '')}">刪照片</button>
    </figure>
  `).join('');
}

async function uploadMemoPhoto(file) {
  if (!file || !current) {
    showToast('請先載入本週資料', 'error');
    return;
  }
  const body = new FormData();
  body.append('siteId', current.siteId);
  body.append('weekStart', current.weekStart || '');
  body.append('caption', document.getElementById('weekMemoPhotoCaption')?.value.trim() || '');
  body.append('file', file);
  try {
    const res = await fetch('/api/weekly/photo', { method: 'POST', body });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || '上傳失敗', 'error');
      return;
    }
    current.manual = current.manual || {};
    current.manual.memoPhotos = [...memoPhotos(), json.photo];
    document.getElementById('weekMemoPhotoCaption').value = '';
    renderMemoPhotos();
    showToast('已附上照片，記得按儲存週報');
  } catch {
    showToast('上傳失敗', 'error');
  }
}

async function deleteMemoPhoto(photoId) {
  if (!current) return;
  const photo = memoPhotos().find((p) => String(p.id) === String(photoId) || String(p.path) === String(photoId));
  if (!photo) return;
  try {
    await fetch('/api/weekly/photo', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ siteId: current.siteId, path: photo.path }),
    });
  } catch { /* ignore */ }
  current.manual.memoPhotos = memoPhotos().filter(
    (p) => String(p.id) !== String(photoId) && String(p.path) !== String(photoId),
  );
  renderMemoPhotos();
}

function closeSellthroughCellEditor() {
  stEditCell = null;
  document.getElementById('stCellModal')?.classList.add('hidden');
}

function openSellthroughCellEditor(col, floor) {
  const building = (sellthroughData?.buildings || []).find((b) => b.id === stBuildingId)
    || (sellthroughData?.buildings || [])[0];
  if (!building) {
    showToast('請先設定或載入戶別格局', 'error');
    return;
  }
  const cell = (sellthroughData?.cells || {})[`${building.id}|${col}|${floor}`] || {};
  stEditCell = { buildingId: building.id, col, floor };
  document.getElementById('stCellTitle').textContent = `${col}-${floor}F`;
  const src = document.getElementById('stCellSource');
  if (cell.source === 'sales') {
    src.textContent = `目前來自銷售總表：${cell.unitNo || ''} ${cell.customerName || ''}（儲存會覆蓋為此格手動資料）`;
  } else if (cell.source === 'manual') {
    src.textContent = '目前為手動補登，可修改或改成未售以清除。';
  } else {
    src.textContent = '空格補登後只影響去化圖，不會改銷售總表。建議能改戶號時仍以銷售總表為準。';
  }
  document.getElementById('stCellStatus').value = cell.status && cell.status !== 'available' ? cell.status : 'signed';
  document.getElementById('stCellDate').value = cell.date || '';
  document.getElementById('stCellUnitPrice').value = cell.unitPriceWan || '';
  document.getElementById('stCellTotal').value = cell.totalWan || cell.houseWan || '';
  document.getElementById('stCellModal')?.classList.remove('hidden');
}

async function saveSellthroughCell() {
  if (!stEditCell) return;
  const siteId = document.getElementById('weekSite')?.value || current?.siteId;
  if (!siteId) {
    showToast('請先選擇案場', 'error');
    return;
  }
  const status = document.getElementById('stCellStatus').value;
  const body = {
    siteId,
    asOf: document.getElementById('stIncludeAll')?.checked ? '' : (current?.weekEnd || ''),
    upsertCell: {
      buildingId: stEditCell.buildingId,
      col: stEditCell.col,
      floor: stEditCell.floor,
      status,
      date: document.getElementById('stCellDate').value,
      unitPriceWan: document.getElementById('stCellUnitPrice').value,
      totalWan: document.getElementById('stCellTotal').value,
      override: true,
    },
  };
  try {
    const res = await fetch('/api/sales/unit-map', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || '補登失敗', 'error');
      return;
    }
    closeSellthroughCellEditor();
    renderSellthrough(json);
    showToast(status === 'available' ? '已清除此格手動資料' : '已手動補登此戶');
  } catch {
    showToast('補登失敗', 'error');
  }
}

function collectUnitMapFromForm() {
  const items = Array.from(document.querySelectorAll('#stLayoutEditors [data-st-layout]'));
  const buildings = items.map((box) => {
    const val = (f) => box.querySelector(`[data-st-f="${f}"]`)?.value.trim() || '';
    const pingMap = {};
    val('pings').split(/[、,，;；]/).forEach((part) => {
      const bits = part.split(/[:：]/);
      if (bits.length >= 2) pingMap[bits[0].trim().toUpperCase()] = bits[1].trim();
    });
    const columns = val('columns').split(/[、,，;；\s]+/).filter(Boolean).map((id) => {
      const cid = id.trim().toUpperCase();
      return { id: cid, ping: pingMap[cid] || 0 };
    });
    return {
      id: val('id'),
      name: val('name'),
      columns,
      floorMax: val('floorMax'),
      floorMin: val('floorMin'),
      ownerUnits: val('ownerUnits'),
    };
  });
  return { buildings };
}

async function loadSellthrough() {
  const siteId = document.getElementById('weekSite')?.value || current?.siteId;
  const includeAll = document.getElementById('stIncludeAll')?.checked !== false;
  const asOf = includeAll ? '' : (current?.weekEnd || '');
  const wrap = document.getElementById('stGridWrap');
  if (!siteId || !wrap) return;
  wrap.innerHTML = '<p class="hint" style="padding:0.8rem;">載入去化分析…</p>';
  try {
    const params = new URLSearchParams({ siteId, _: String(Date.now()) });
    if (asOf) params.set('asOf', asOf);
    const res = await fetch(`/api/sales/sellthrough?${params}`, { cache: 'no-store' });
    const json = await res.json();
    if (!res.ok) {
      wrap.innerHTML = `<p class="hint" style="padding:0.8rem;">${escapeHtml(json.error || '去化分析載入失敗')}</p>`;
      return;
    }
    renderSellthrough(json);
  } catch {
    wrap.innerHTML = '<p class="hint" style="padding:0.8rem;">去化分析載入失敗</p>';
  }
}

async function saveSellthroughLayout(clear = false) {
  const siteId = document.getElementById('weekSite')?.value || current?.siteId;
  if (!siteId) {
    showToast('請先選擇案場', 'error');
    return;
  }
  const asOf = document.getElementById('stIncludeAll')?.checked ? '' : (current?.weekEnd || '');
  const body = clear ? { siteId, buildings: [], asOf } : {
    siteId,
    ...collectUnitMapFromForm(),
    asOf,
  };
  try {
    const res = await fetch('/api/sales/unit-map', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || '格局儲存失敗', 'error');
      return;
    }
    renderSellthrough(json);
    showToast(clear ? '已改回依銷售總表自動推估' : '已儲存此案場戶別格局');
  } catch {
    showToast('格局儲存失敗', 'error');
  }
}

function renderAll(payload) {
  current = payload;
  document.getElementById('weekEmpty').classList.add('hidden');
  document.getElementById('weekAllOverview')?.classList.add('hidden');
  document.getElementById('weekWorkspace').classList.remove('hidden');
  document.getElementById('weekNumber').value = payload.weekNumber || '';
  if (payload.week1Start != null && document.getElementById('week1Start')) {
    document.getElementById('week1Start').value = payload.week1Start || '';
  }
  applySuggestedWeekNumber();
  document.getElementById('weekSaveBadge').textContent = payload.saved
    ? `已儲存 ${payload.updatedAt || ''}`
    : '尚未儲存';
  document.getElementById('weekSaveBadge').className = payload.saved ? 'badge' : 'badge badge-muted';

  const manual = payload.manual || {};
  const auto = payload.auto || {};
  const derived = payload.derived || {};
  const suggested = payload.suggested || {};
  renderKpi(auto, manual);
  renderDaily(auto, manual);
  renderPhoneDetail(manual);
  renderAllDimTables();
  renderDealInputs(manual);
  renderInventory(manual, derived.inventory);
  renderCommission(manual, derived.commission);
  document.getElementById('reviewNotes').value = manual.reviewNotes || '';
  document.getElementById('competitorNotes').value = manual.competitorNotes || '';
  document.getElementById('weekMemo').value = manual.memo || '';
  current.manual = current.manual || {};
  current.manual.memoPhotos = Array.isArray(manual.memoPhotos) ? manual.memoPhotos : [];
  renderMemoPhotos();
  renderConversion(auto, manual);
  renderVisitorMini('returnList', auto.returnVisits, '本週尚無回訪');
  renderHopeSection(auto, manual);
  renderVisitors(auto);
  renderHistory(payload.history || []);
  const hint = document.getElementById('salesSuggestHint');
  if (hint) {
    hint.textContent = suggested.totalRecords
      ? `銷售總表 ${suggested.totalRecords} 筆可帶入成交／簽約`
      : '銷售總表尚無資料';
  }
  syncOpenSalesLink();
  loadSellthrough();
}

function fmtWeekAllNum(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '0';
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
}

function readStoredTrendGrain() {
  try {
    const g = localStorage.getItem(TREND_GRAIN_KEY);
    if (g === 'week' || g === 'month' || g === 'year') return g;
  } catch {
    /* ignore */
  }
  return 'week';
}

let trendGrain = readStoredTrendGrain();

function syncTrendGrainButtons() {
  document.querySelectorAll('#trendGrainBtns [data-trend-grain]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.trendGrain === trendGrain);
  });
}

function hideTrendCard() {
  document.getElementById('weekTrendCard')?.classList.add('hidden');
}

function trendNiceMax(values) {
  const nums = (values || []).map(Number).filter((n) => Number.isFinite(n));
  const m = nums.length ? Math.max(0, ...nums) : 0;
  if (m <= 0) return 5;
  const pad = m * 1.15;
  const mag = 10 ** Math.floor(Math.log10(pad));
  const norm = pad / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return nice * mag;
}

function trendLinePath(points) {
  return points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function renderVisitDealChart(el, opts) {
  if (!el) return;
  const labels = opts.labels || [];
  const visits = (opts.visits || []).map(Number);
  const deals = (opts.deals || []).map(Number);
  const compact = !!opts.compact;
  const title = opts.title || '';
  if (!labels.length) {
    el.innerHTML = `<p class="week-trend-empty">此區間尚無資料</p>`;
    return;
  }
  const n = labels.length;
  const step = compact ? 32 : 44;
  const plotW = Math.max(compact ? 240 : 360, n * step);
  const plotH = compact ? 132 : 210;
  const pad = { l: 36, r: 12, t: 10, b: 38 };
  const w = plotW + pad.l + pad.r;
  const h = plotH + pad.t + pad.b;
  const yMax = trendNiceMax(visits.concat(deals));
  const xAt = (i) => pad.l + (n === 1 ? plotW / 2 : (i * plotW) / (n - 1));
  const yAt = (v) => pad.t + plotH - (Math.max(0, v) / yMax) * plotH;
  const visitPts = visits.map((v, i) => ({ x: xAt(i), y: yAt(v || 0) }));
  const dealPts = deals.map((v, i) => ({ x: xAt(i), y: yAt(v || 0) }));
  const tickCount = 5;
  const grids = [];
  for (let i = 0; i <= tickCount; i += 1) {
    const val = yMax * (1 - i / tickCount);
    const y = pad.t + (plotH * i) / tickCount;
    grids.push(`<line x1="${pad.l}" y1="${y}" x2="${pad.l + plotW}" y2="${y}" stroke="#e2e8f0" stroke-width="1"/>
      <text x="${pad.l - 6}" y="${y + 3}" text-anchor="end" font-size="10" fill="#64748b">${Math.round(val)}</text>`);
  }
  const labelEvery = n <= 12 ? 1 : n <= 26 ? 2 : Math.ceil(n / 14);
  const xLabels = labels.map((lb, i) => {
    if (i % labelEvery !== 0 && i !== n - 1) return '';
    return `<text x="${xAt(i)}" y="${h - 8}" text-anchor="middle" font-size="10" fill="#64748b">${escapeHtml(lb)}</text>`;
  }).join('');
  const uid = `tg${Math.random().toString(36).slice(2, 8)}`;
  el.innerHTML = `
    ${title ? `<h3>${escapeHtml(title)}</h3>` : ''}
    <div class="week-trend-legend">
      <span><i style="background:#1a4d7c"></i>來人（組）</span>
      <span><i style="background:#c0392b"></i>成交（戶）</span>
    </div>
    <div class="week-trend-scroll">
      <svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escapeHtml(title || '來人成交折線圖')}">
        <rect x="${pad.l}" y="${pad.t}" width="${plotW}" height="${plotH}" fill="#fff"></rect>
        ${grids.join('')}
        <path d="${trendLinePath(visitPts)}" fill="none" stroke="#1a4d7c" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
        <path d="${trendLinePath(dealPts)}" fill="none" stroke="#c0392b" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
        ${visitPts.map((p, i) => `<circle class="${uid}-pt" data-i="${i}" cx="${p.x}" cy="${p.y}" r="3.2" fill="#1a4d7c"></circle>`).join('')}
        ${dealPts.map((p, i) => `<circle cx="${p.x}" cy="${p.y}" r="3.2" fill="#c0392b"></circle>`).join('')}
        ${xLabels}
        <rect class="${uid}-hit" x="${pad.l}" y="${pad.t}" width="${plotW}" height="${plotH}" fill="transparent"></rect>
      </svg>
    </div>
    <div class="week-trend-tip" hidden></div>
  `;
  const svg = el.querySelector('svg');
  const tip = el.querySelector('.week-trend-tip');
  const hit = el.querySelector(`.${uid}-hit`);
  if (!svg || !tip || !hit) return;
  const showTip = (i, clientX, clientY) => {
    if (i < 0 || i >= n) return;
    const box = el.getBoundingClientRect();
    tip.hidden = false;
    tip.style.display = 'block';
    tip.innerHTML = `<b>${escapeHtml(labels[i])}</b><br>來人 ${fmtWeekAllNum(visits[i] || 0)} 組<br>成交 ${fmtWeekAllNum(deals[i] || 0)} 戶`;
    const tx = Math.min(box.width - 140, Math.max(8, clientX - box.left + 12));
    const ty = Math.max(8, clientY - box.top - 64);
    tip.style.left = `${tx}px`;
    tip.style.top = `${ty}px`;
  };
  hit.addEventListener('mousemove', (e) => {
    const rect = svg.getBoundingClientRect();
    const scale = w / rect.width;
    const x = (e.clientX - rect.left) * scale;
    let best = 0;
    let bestDist = Infinity;
    visitPts.forEach((p, i) => {
      const d = Math.abs(p.x - x);
      if (d < bestDist) {
        best = i;
        bestDist = d;
      }
    });
    showTip(best, e.clientX, e.clientY);
  });
  hit.addEventListener('mouseleave', () => {
    tip.hidden = true;
    tip.style.display = 'none';
  });
}

function renderTrendCard(payload, { allSites = false } = {}) {
  const card = document.getElementById('weekTrendCard');
  const main = document.getElementById('weekTrendMain');
  const sitesEl = document.getElementById('weekTrendSites');
  const titleEl = document.getElementById('weekTrendTitle');
  if (!card || !main || !sitesEl) return;
  syncTrendGrainButtons();
  const points = payload?.points || [];
  const labels = points.map((p) => p.label || p.key);
  const grainLabel = payload?.grain === 'month' ? '月' : payload?.grain === 'year' ? '年' : '週';
  if (allSites) {
    if (titleEl) titleEl.textContent = `全案來人／成交趨勢（依${grainLabel}）`;
    main.innerHTML = '<div class="week-trend-chart" data-trend-main></div>';
    renderVisitDealChart(main.querySelector('[data-trend-main]'), {
      title: '全案合計',
      labels,
      visits: payload?.total?.visits || [],
      deals: payload?.total?.deals || [],
    });
    const siteRows = payload?.sites || [];
    sitesEl.innerHTML = siteRows.map(() => `<div class="week-trend-chart"></div>`).join('');
    sitesEl.querySelectorAll('.week-trend-chart').forEach((node, idx) => {
      const s = siteRows[idx];
      if (!s) return;
      renderVisitDealChart(node, {
        title: s.siteName,
        labels,
        visits: s.visits || [],
        deals: s.deals || [],
        compact: true,
      });
    });
    document.getElementById('weekTrendSitesCard')?.classList.remove('hidden');
  } else {
    const site = (payload?.sites || [])[0];
    if (titleEl) titleEl.textContent = `${site?.siteName || '本案'}來人／成交趨勢（依${grainLabel}）`;
    main.innerHTML = '<div class="week-trend-chart" data-trend-main></div>';
    renderVisitDealChart(main.querySelector('[data-trend-main]'), {
      title: site?.siteName || '本案',
      labels,
      visits: site?.visits || payload?.total?.visits || [],
      deals: site?.deals || payload?.total?.deals || [],
    });
    sitesEl.innerHTML = '';
    document.getElementById('weekTrendSitesCard')?.classList.add('hidden');
  }
  card.classList.remove('hidden');
}

async function loadTrend(siteId) {
  const weekStart = document.getElementById('weekStart')?.value;
  if (!weekStart) return;
  const params = new URLSearchParams({
    weekStart,
    grain: trendGrain,
    _: String(Date.now()),
  });
  const all = !siteId || siteId === ALL_SITES_ID;
  if (!all) params.set('siteId', siteId);
  try {
    const res = await fetch(`/api/weekly/trend?${params}`, { cache: 'no-store' });
    const json = await res.json();
    if (!res.ok) {
      hideTrendCard();
      return;
    }
    renderTrendCard(json, { allSites: all });
  } catch {
    hideTrendCard();
  }
}

function renderWeekAll(payload) {
  current = null;
  document.getElementById('weekEmpty').classList.add('hidden');
  document.getElementById('weekWorkspace').classList.add('hidden');
  const overview = document.getElementById('weekAllOverview');
  overview.classList.remove('hidden');

  const t = payload.totals || {};
  const kpi = [
    { label: '案場', value: `${t.siteCount ?? 0} 個` },
    { label: '已存週報', value: `${t.saved ?? 0} 份` },
    { label: '來人合計', value: `${fmtWeekAllNum(t.visits)} 組` },
    { label: '新客／回訪', value: `${fmtWeekAllNum(t.newVisits)} / ${fmtWeekAllNum(t.returnVisits)}` },
    { label: '來電合計', value: `${fmtWeekAllNum(t.phoneCalls)} 通` },
    { label: '客資成交', value: `${fmtWeekAllNum(t.customerDeals)} 筆` },
    { label: '本週成交', value: `${fmtWeekAllNum(t.weekDealUnits)} 戶` },
    { label: '成交金額', value: `${fmtWeekAllNum(t.weekDealAmount)} 萬` },
    { label: '累計成交', value: `${fmtWeekAllNum(t.cumDealUnits)} 戶` },
    { label: '本週簽約', value: `${fmtWeekAllNum(t.weekSignUnits)} 戶` },
  ];
  document.getElementById('weekAllKpi').innerHTML = kpi.map((it) => `
    <div class="stat-card">
      <div class="stat-label">${escapeHtml(it.label)}</div>
      <div class="stat-value">${escapeHtml(it.value)}</div>
    </div>
  `).join('');

  const rows = payload.sites || [];
  const tbody = document.querySelector('#weekAllTable tbody');
  tbody.innerHTML = rows.map((r) => {
    if (r.error) {
      return `<tr class="week-all-error">
        <td><button type="button" class="week-all-site-btn" data-open-site="${escapeHtml(r.siteId)}">${escapeHtml(r.siteName)}</button></td>
        <td colspan="14">${escapeHtml(r.error)}</td>
      </tr>`;
    }
    const sold = r.totalUnits
      ? `${fmtWeekAllNum(r.soldUnits)}／${fmtWeekAllNum(r.totalUnits)}`
      : (r.soldUnits ? fmtWeekAllNum(r.soldUnits) : '—');
    const rate = r.totalUnits ? `${fmtWeekAllNum(r.unitRate)}%` : '—';
    const cls = (Number(r.weekDealUnits) || Number(r.customerDeals)) ? 'week-all-has-deal' : '';
    return `<tr class="${cls}">
      <td><button type="button" class="week-all-site-btn" data-open-site="${escapeHtml(r.siteId)}">${escapeHtml(r.siteName)}</button></td>
      <td>${r.weekNumber != null ? escapeHtml(r.weekNumber) : '—'}</td>
      <td>${r.saved ? `已存${r.updatedAt ? `<br><small>${escapeHtml(r.updatedAt)}</small>` : ''}` : '未存'}</td>
      <td>${fmtWeekAllNum(r.visits)}</td>
      <td>${fmtWeekAllNum(r.newVisits)} / ${fmtWeekAllNum(r.returnVisits)}</td>
      <td>${fmtWeekAllNum(r.phoneCalls)}</td>
      <td>${fmtWeekAllNum(r.customerDeals)}</td>
      <td>${fmtWeekAllNum(r.weekDealUnits)} 戶</td>
      <td>${fmtWeekAllNum(r.weekDealAmount)} 萬</td>
      <td>${fmtWeekAllNum(r.cumDealUnits)} 戶</td>
      <td>${fmtWeekAllNum(r.weekSignUnits)} 戶</td>
      <td>${fmtWeekAllNum(r.cumSignUnits)} 戶</td>
      <td>${escapeHtml(sold)}</td>
      <td>${escapeHtml(rate)}</td>
      <td>${fmtWeekAllNum(r.monthVisits)} / ${fmtWeekAllNum(r.monthDeals)}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="15">沒有可顯示的案場</td></tr>';

  const tf = document.querySelector('#weekAllTable tfoot');
  tf.innerHTML = `<tr>
    <th>合計</th>
    <th></th>
    <th>${fmtWeekAllNum(t.saved)} 份已存</th>
    <th>${fmtWeekAllNum(t.visits)}</th>
    <th>${fmtWeekAllNum(t.newVisits)} / ${fmtWeekAllNum(t.returnVisits)}</th>
    <th>${fmtWeekAllNum(t.phoneCalls)}</th>
    <th>${fmtWeekAllNum(t.customerDeals)}</th>
    <th>${fmtWeekAllNum(t.weekDealUnits)} 戶</th>
    <th>${fmtWeekAllNum(t.weekDealAmount)} 萬</th>
    <th>${fmtWeekAllNum(t.cumDealUnits)} 戶</th>
    <th>${fmtWeekAllNum(t.weekSignUnits)} 戶</th>
    <th>${fmtWeekAllNum(t.cumSignUnits)} 戶</th>
    <th></th><th></th>
    <th>${fmtWeekAllNum(t.monthVisits)} / ${fmtWeekAllNum(t.monthDeals)}</th>
  </tr>`;
}

async function openSiteFromAll(siteId) {
  if (!siteId) return;
  stPlanIndex = 0;
  document.getElementById('weekSite').value = siteId;
  syncAllSitesChrome();
  syncWeek1StartField();
  applySuggestedWeekNumber();
  saveWeeklyContext();
  syncOpenSalesLink();
  await loadFieldOptions(siteId);
  await loadWeek();
}

async function loadWeekAll() {
  const weekStart = document.getElementById('weekStart').value;
  if (!weekStart) {
    showToast('請選擇週起始日', 'error');
    return;
  }
  updateRangeLabel();
  saveWeeklyContext();
  hideTrendCard();
  try {
    const params = new URLSearchParams({
      weekStart: document.getElementById('weekStart').value,
      _: String(Date.now()),
    });
    const res = await fetch(`/api/weekly/summary-all?${params}`, { cache: 'no-store' });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || '載入失敗', 'error');
      return;
    }
    renderWeekAll(json);
    await loadTrend(ALL_SITES_ID);
    showToast(`已載入 ${json.totals?.siteCount ?? 0} 個案場`);
  } catch {
    showToast('載入失敗', 'error');
  }
}

async function loadWeek() {
  const siteId = document.getElementById('weekSite').value;
  const weekStart = document.getElementById('weekStart').value;
  if (siteId === ALL_SITES_ID) {
    await loadWeekAll();
    return;
  }
  if (!siteId || !weekStart) {
    showToast('請選擇案場與週起始日', 'error');
    return;
  }
  updateRangeLabel();
  await loadFieldOptions(siteId);
  hideTrendCard();
  try {
    const params = new URLSearchParams({
      siteId,
      weekStart: document.getElementById('weekStart').value,
      _: String(Date.now()),
    });
    const res = await fetch(`/api/weekly/summary?${params}`, { cache: 'no-store' });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || '載入失敗', 'error');
      return;
    }
    if (!document.getElementById('weekNumber').value) {
      document.getElementById('weekNumber').value = json.weekNumber || '';
    }
    saveWeeklyContext();
    const { payload, restored } = mergeWeeklyDraft(json);
    payload.manual = applyWeekCarry(payload.manual || {});
    renderAll(payload);
    await loadTrend(siteId);
    if (restored) {
      showToast('已還原離開頁面前未儲存的編輯');
    } else {
      showToast('已載入本週資料');
    }
  } catch {
    showToast('載入失敗', 'error');
  }
}

async function saveWeek1Start() {
  const siteId = document.getElementById('weekSite').value;
  if (!siteId || siteId === ALL_SITES_ID) {
    showToast('請先選擇單一案場', 'error');
    return;
  }
  const el = document.getElementById('week1Start');
  let week1Start = el.value || '';
  if (week1Start) {
    week1Start = toYmd(mondayOf(parseYmd(week1Start)));
    el.value = week1Start;
  }
  try {
    const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ week1Start }),
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || '儲存失敗', 'error');
      return;
    }
    const site = currentSite();
    if (site) site.week1Start = json.site?.week1Start || '';
    applySuggestedWeekNumber();
    saveWeeklyContext();
    showToast(week1Start ? `已設第 1 週為 ${week1Start}（週一）` : '已清除第 1 週起始日');
  } catch {
    showToast('儲存失敗', 'error');
  }
}

async function saveWeek() {
  if (!current) {
    showToast('請先載入本週資料', 'error');
    return;
  }
  const manual = collectManualFromForm(current.manual);
  manual.commission = normalizeCommissionMatrixFields(manual.commission || {});
  const d = calcCommissionDerived(manual.commission);
  if (!d.matrixBalanceOk) {
    renderCommissionMatrixWarnings(manual.commission);
    const ok = window.confirm(
      '請佣摘要驗算不符：已請款＋未請款＋保留款 須等於 可請總金額。\n仍要儲存嗎？（建議先修正紅字警示的數字）',
    );
    if (!ok) return;
  }
  try {
    const res = await fetch('/api/weekly/reports', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        siteId: current.siteId,
        weekStart: current.weekStart,
        manual,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || '儲存失敗', 'error');
      return;
    }
    clearWeeklyDraft();
    showToast('週報已儲存');
    await loadWeek();
  } catch {
    showToast('儲存失敗', 'error');
  }
}

async function applyVisitorSelection() {
  if (!current) return;
  await saveWeek();
}

function exportWeek(format) {
  if (!current) {
    showToast('請先載入本週資料', 'error');
    return;
  }
  const params = new URLSearchParams({
    siteId: current.siteId,
    weekStart: current.weekStart,
  });
  const path = format === 'csv' ? '/api/weekly/export.csv' : '/api/weekly/export.xlsx';
  fetch(`${path}?${params}`)
    .then(async (res) => {
      if (!res.ok) {
        let msg = '匯出失敗';
        try {
          const json = await res.json();
          msg = json.error || msg;
        } catch {
          msg = `匯出失敗（${res.status}）`;
        }
        showToast(msg, 'error');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const ext = format === 'csv' ? 'csv' : 'xlsx';
      a.download = `weekly_${current.weekStart}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(format === 'csv' ? 'CSV 已下載' : 'Excel 已下載');
    })
    .catch(() => showToast('匯出失敗，請稍後再試', 'error'));
}

function shiftWeek(delta) {
  const el = document.getElementById('weekStart');
  if (!el.value) return;
  captureWeekCarryFromForm();
  const start = mondayOf(parseYmd(el.value));
  el.value = toYmd(addDays(start, delta * 7));
  updateRangeLabel();
  applySuggestedWeekNumber();
  saveWeeklyContext();
  if (document.getElementById('weekSite').value) loadWeek();
}

async function init() {
  for (let i = 0; i < 50 && !window.navReady; i += 1) {
    await new Promise((r) => setTimeout(r, 20));
  }
  if (window.navReady) await window.navReady;

  if (!window.currentUser) {
    window.location.replace('/login.html?next=/weekly.html');
    return;
  }
  if (!(window.currentUser.permissions || []).includes('manage_weekly_reports')) {
    showToast('沒有週報權限', 'error');
    setTimeout(() => { window.location.replace('/'); }, 1200);
    return;
  }

  syncTrendGrainButtons();
  await loadSites();
  await loadMeta();
  const shouldAutoLoad = restoreWeeklyContext();
  syncWeek1StartField();
  syncAllSitesChrome();
  syncOpenSalesLink();
  if (!document.getElementById('weekNumber').value) applySuggestedWeekNumber();
  await loadFieldOptions(document.getElementById('weekSite').value);

  document.getElementById('weekStart').addEventListener('change', () => {
    updateRangeLabel();
    applySuggestedWeekNumber();
    saveWeeklyContext();
  });
  document.getElementById('weekSite').addEventListener('change', () => {
    syncAllSitesChrome();
    syncWeek1StartField();
    applySuggestedWeekNumber();
    saveWeeklyContext();
    loadFieldOptions(document.getElementById('weekSite').value);
    syncOpenSalesLink();
    document.getElementById('weekWorkspace')?.classList.add('hidden');
    document.getElementById('weekAllOverview')?.classList.add('hidden');
    hideTrendCard();
    document.getElementById('weekEmpty')?.classList.remove('hidden');
    current = null;
    stPlanIndex = 0;
  });
  document.getElementById('weekAllTable')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-site]');
    if (!btn) return;
    openSiteFromAll(btn.dataset.openSite);
  });
  document.getElementById('weekNumber').addEventListener('input', saveWeeklyContext);
  document.getElementById('trendGrainBtns')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-trend-grain]');
    if (!btn) return;
    const grain = btn.dataset.trendGrain;
    if (!['week', 'month', 'year'].includes(grain) || grain === trendGrain) return;
    trendGrain = grain;
    try { localStorage.setItem(TREND_GRAIN_KEY, grain); } catch { /* ignore */ }
    syncTrendGrainButtons();
    const siteId = document.getElementById('weekSite')?.value;
    if (siteId && document.getElementById('weekEmpty')?.classList.contains('hidden')) {
      loadTrend(siteId);
    }
  });
  document.getElementById('xinrunPptxBtn')?.addEventListener('click', downloadXinrunPptx);
  document.getElementById('loadWeekBtn').addEventListener('click', loadWeek);
  document.getElementById('prevWeekBtn').addEventListener('click', () => shiftWeek(-1));
  document.getElementById('nextWeekBtn').addEventListener('click', () => shiftWeek(1));
  document.getElementById('saveWeek1Btn')?.addEventListener('click', saveWeek1Start);
  document.getElementById('saveWeekBtn').addEventListener('click', saveWeek);
  document.getElementById('fillFromSalesBtn').addEventListener('click', applySuggestedFromSales);
  document.getElementById('stViewBtns')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-st-view]');
    if (!btn) return;
    const next = btn.dataset.stView;
    stView = next === 'total' || next === 'plan' ? next : 'unit';
    syncStViewButtons();
    if (sellthroughData || stView === 'plan') {
      renderSellthrough(sellthroughData, { refreshLayout: false });
    }
  });
  document.getElementById('stBuildingBtns')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-st-building]');
    if (!btn) return;
    stBuildingId = btn.dataset.stBuilding;
    if (sellthroughData) renderSellthrough(sellthroughData, { refreshLayout: false });
  });
  document.getElementById('stAddBuildingBtn')?.addEventListener('click', () => {
    const el = document.getElementById('stLayoutEditors');
    if (!el) return;
    const idx = el.querySelectorAll('[data-st-layout]').length;
    el.insertAdjacentHTML('beforeend', layoutBuildingHtml({
      id: '', name: '', columns: [], floors: [], ownerUnits: [],
    }, idx));
  });
  document.getElementById('stSaveLayoutBtn')?.addEventListener('click', () => saveSellthroughLayout(false));
  document.getElementById('stClearLayoutBtn')?.addEventListener('click', () => saveSellthroughLayout(true));
  document.getElementById('stIncludeAll')?.addEventListener('change', () => {
    if (current) loadSellthrough();
  });
  document.getElementById('stGridWrap')?.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-st-plan-idx]');
    if (tab) {
      stPlanIndex = Number(tab.dataset.stPlanIdx) || 0;
      renderFloorplanView(floorplansForCurrentSite());
      return;
    }
    const plan = e.target.closest('[data-st-floorplan]');
    if (plan) {
      openFloorplanLightbox(plan.dataset.stFloorplan, plan.dataset.stFloorplanTitle);
      return;
    }
    const hit = e.target.closest('[data-st-col]');
    if (!hit) return;
    openSellthroughCellEditor(hit.dataset.stCol, Number(hit.dataset.stFloor));
  });
  document.getElementById('stFloorplanLightbox')?.addEventListener('click', (e) => {
    if (e.target.id === 'stFloorplanLightboxImg') {
      toggleFloorplanLightboxZoom(e.target);
      return;
    }
    closeFloorplanLightbox();
  });
  document.getElementById('stCellSaveBtn')?.addEventListener('click', saveSellthroughCell);
  document.getElementById('stCellCancelBtn')?.addEventListener('click', closeSellthroughCellEditor);
  document.getElementById('stCellModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'stCellModal') closeSellthroughCellEditor();
  });
  document.getElementById('weekMemoPhotoFile')?.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) await uploadMemoPhoto(file);
  });
  document.getElementById('weekMemoPhotos')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-memo-photo-del]');
    if (!btn) return;
    deleteMemoPhoto(btn.dataset.memoPhotoDel);
  });
  document.getElementById('openSalesFromWeekly')?.addEventListener('click', (e) => {
    saveWeeklyDraft();
    const href = salesPageUrlForCurrentSite();
    const a = e.currentTarget;
    if (a) a.href = href;
  });
  document.getElementById('addPhoneCallBtn')?.addEventListener('click', addPhoneCallRow);
  document.getElementById('dimFilterMode')?.addEventListener('change', renderAllDimTables);
  document.getElementById('exportWeekBtn').addEventListener('click', async () => {
    if (!current) {
      showToast('請先載入本週資料', 'error');
      return;
    }
    await saveWeek();
    exportWeek('xlsx');
  });
  document.getElementById('exportCsvBtn').addEventListener('click', async () => {
    if (!current) {
      showToast('請先載入本週資料', 'error');
      return;
    }
    await saveWeek();
    exportWeek('csv');
  });

  document.getElementById('toggleHopeEditBtn')?.addEventListener('click', () => {
    const editor = document.getElementById('hopeEditor');
    if (!editor) return;
    editor.classList.toggle('hidden');
  });

  document.getElementById('weekWorkspace')?.addEventListener('input', scheduleWeeklyDraftSave);
  document.getElementById('weekWorkspace')?.addEventListener('change', scheduleWeeklyDraftSave);
  window.addEventListener('pagehide', saveWeeklyDraft);

  if (shouldAutoLoad) {
    await loadWeek();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { init(); });
} else {
  init();
}
