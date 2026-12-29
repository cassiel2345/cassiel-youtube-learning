/* AI-generated expression library. Mutations are serialized by the worker. */
let corpusRecords = [];
let corpusStatusFilter = "saved";
let corpusTypeFilter = "all";
let corpusOpen = new Set();
let corpusChinese = new Set();
let corpusOpenVideo = undefined;
let corpusInitialOpen = false;
const corpusAnalysisState = new Map();

function corpusSource(item) {
  return item.sources.find(source => source.videoId === currentVideoId) || item.sources[0];
}

function corpusVisible() {
  const currentOnly = document.getElementById("corpusVideoScope")?.value !== "all";
  if (currentOnly && !currentVideoId) return [];
  return YTD_CORPUS.select(corpusRecords, { videoId: currentOnly ? currentVideoId : null, status: corpusStatusFilter, type: corpusTypeFilter, query: document.getElementById("corpusSearch")?.value || "" });
}

async function refreshCorpusLibrary() {
  const stored = await chrome.storage.local.get(YTD_CORPUS.KEY);
  corpusRecords = Array.isArray(stored[YTD_CORPUS.KEY]) ? stored[YTD_CORPUS.KEY] : [];
  renderCorpusLibrary();
}

function renderCorpusLibrary() {
  const root = document.getElementById("corpusCards");
  if (!root) return;
  const e = YTD_LOOKUP.escape;
  if (corpusOpenVideo !== currentVideoId) { corpusOpenVideo = currentVideoId; corpusOpen.clear(); corpusInitialOpen = false; }
  const state = corpusAnalysisState.get(currentVideoId);
  const currentOnly = document.getElementById("corpusVideoScope").value !== "all";
  const scoped = currentOnly ? corpusRecords.filter(item => item.sources.some(source => source.videoId === currentVideoId)) : corpusRecords;
  const status = document.getElementById("corpusStatus");
  status.textContent = state?.loading ? "AI 正在自动整理词组和句型…" : state?.error ? "本次分析未完成，已有语料仍保留。" : scoped.length || state?.complete ? `AI 已完成整理 · ${currentOnly ? "本视频" : "全部视频"}识别 ${scoped.length} 条，已收藏 ${scoped.filter(item => item.saved).length} 条` : "加载视频字幕后，AI 会自动整理语料。";
  const analyze = document.getElementById("corpusAnalyzeBtn");
  analyze.disabled = !!state?.loading || !currentVideoId || !currentTranscript?.length;
  analyze.textContent = state?.error ? "重试" : "重新分析";
  const error = document.getElementById("corpusError");
  error.hidden = !state?.error;
  error.innerHTML = state?.error ? YTD_LOOKUP.errorHtml(state.error) : "";
  document.querySelectorAll("[data-corpus-status]").forEach(button => { const active = button.dataset.corpusStatus === corpusStatusFilter; button.classList.toggle("active", active); button.setAttribute("aria-pressed", String(active)); });
  document.querySelectorAll("[data-corpus-type]").forEach(button => { const active = button.dataset.corpusType === corpusTypeFilter; button.classList.toggle("active", active); button.setAttribute("aria-pressed", String(active)); });
  const items = corpusVisible();
  if (items.length && !corpusInitialOpen) { corpusOpen.add(items[0].id); corpusInitialOpen = true; }
  root.innerHTML = items.length ? items.map(item => {
    const source = corpusSource(item);
    const open = corpusOpen.has(item.id), showZh = corpusChinese.has(item.id);
    const zh = value => `<p class="corpus-zh" ${showZh ? "" : "hidden"}>${e(value)}</p>`;
    const time = `${Math.floor(source.timestampSeconds / 60)}:${String(Math.floor(source.timestampSeconds % 60)).padStart(2, "0")}`;
    return `<article class="corpus-card ${item.saved ? "" : "is-cancelled"}" data-corpus-id="${e(item.id)}"><div class="corpus-card-head"><div><div class="corpus-title-group"><button class="corpus-title" type="button" data-corpus-open="${e(item.id)}" aria-expanded="${open}">${e(item.term)}</button>${item.types.map(type => `<span class="corpus-tag ${type}">${type === "phrase" ? "词组" : "句型"}</span>`).join("")}</div><p class="corpus-description">${e(item.definitionEn)}</p>${zh(item.meaningZh)}</div><button class="corpus-save ${item.saved ? "" : "cancelled"}" type="button" data-corpus-save="${e(item.id)}" aria-label="${item.saved ? "取消收藏" : "恢复收藏"} ${e(item.term)}">${item.saved ? "✓ 已收藏" : "＋ 恢复收藏"}</button></div>
      <div class="corpus-card-tools"><button class="corpus-zh-toggle" type="button" data-corpus-chinese="${e(item.id)}" aria-expanded="${showZh}">${showZh ? "隐藏中文" : "显示中文"}</button><button class="corpus-expand" type="button" data-corpus-open="${e(item.id)}">${open ? "收起详情 ▴" : "查看原句与 2 个例句 ▾"}</button><span class="corpus-meta">${e(source.videoTitle || "视频来源")} · ${time}</span></div>
      ${open ? `<div class="corpus-card-body">${item.structure ? `<div class="corpus-structure"><span>句型 / 用法结构</span><span>${e(item.structure)}</span></div>` : ""}<section class="corpus-original"><div class="corpus-original-head"><span>视频原句</span><button class="corpus-replay" type="button" data-corpus-replay="${e(item.id)}">▶ 原句回放 · ${time}</button></div><p>${e(source.context)}</p></section><div class="corpus-examples-heading"><strong>2 个例句</strong><small>AI 例句，与视频原句分开保存</small></div><div class="corpus-examples">${item.examples.map((example, index) => `<div class="corpus-example"><span>例句 ${index + 1} · ${index ? "工作" : "生活"}</span><p>${e(example.en)}</p>${zh(example.zh)}</div>`).join("")}</div><div class="corpus-card-footer"><span>来源：${e(source.videoTitle || "YouTube 视频")}</span><span>${new Set(item.sources.map(entry => entry.videoId)).size} 个视频出处</span></div></div>` : ""}
      ${item.saved ? "" : '<p class="corpus-cancel-note">已取消收藏 · 不纳入 PDF 导出，重新分析也不会自动恢复</p>'}</article>`;
  }).join("") : `<p class="corpus-empty">${state?.loading ? "正在自动整理，完成后会出现在这里。" : scoped.length && corpusStatusFilter === "saved" ? "没有符合条件的已收藏语料，可切换“全部识别结果”查看或恢复。" : state?.complete ? "没有符合条件的语料，可调整筛选或查看全部视频。" : "加载字幕后会自动生成词组和句型，也可查看全部视频中已保存的语料。"}</p>`;
}

async function runCorpusAnalysis({ automatic = false } = {}) {
  const videoId = currentVideoId;
  if (!videoId || !currentTranscript?.length || corpusAnalysisState.get(videoId)?.loading) return;
  corpusAnalysisState.set(videoId, { loading: true });
  renderCorpusLibrary();
  try {
    await YTD_LOOKUP.request("analyzeCorpus", { videoId, videoTitle: currentVideoTitle, segments: getActiveTranscriptSegments().map(item => ({ start: item.start, text: item.text })), force: !automatic });
    corpusAnalysisState.set(videoId, { complete: true });
  } catch (error) { corpusAnalysisState.set(videoId, { error }); }
  await refreshCorpusLibrary();
}

function exportCorpusPdf(format) {
  const items = corpusVisible().filter(item => item.saved).map(item => ({ ...item, sources: [corpusSource(item)] }));
  if (!items.length) { alert("当前筛选下没有已收藏语料，请先查看或恢复需要导出的内容。"); return; }
  openStudyPdf(buildCorpusPdfHtml(items, format));
}

document.addEventListener("DOMContentLoaded", () => {
  if (!document.getElementById("corpusCards")) return;
  document.querySelectorAll("[data-library]").forEach(button => button.addEventListener("click", () => {
    const corpus = button.dataset.library === "corpus";
    document.getElementById("wordLibraryPane").hidden = corpus;
    document.getElementById("corpusLibraryPane").hidden = !corpus;
    document.querySelectorAll("[data-library]").forEach(tab => { const active = tab === button; tab.classList.toggle("active", active); tab.setAttribute("aria-pressed", String(active)); });
    if (corpus) void refreshCorpusLibrary();
  }));
  document.querySelectorAll("[data-corpus-status]").forEach(button => button.addEventListener("click", () => { corpusStatusFilter = button.dataset.corpusStatus; renderCorpusLibrary(); }));
  document.querySelectorAll("[data-corpus-type]").forEach(button => button.addEventListener("click", () => { corpusTypeFilter = button.dataset.corpusType; renderCorpusLibrary(); }));
  document.getElementById("corpusSearch").addEventListener("input", renderCorpusLibrary);
  document.getElementById("corpusVideoScope").addEventListener("change", renderCorpusLibrary);
  document.getElementById("corpusAnalyzeBtn").addEventListener("click", () => runCorpusAnalysis());
  document.querySelectorAll("[data-corpus-pdf]").forEach(button => button.addEventListener("click", () => { document.getElementById("corpusPdfMenu").open = false; exportCorpusPdf(button.dataset.corpusPdf); }));
  document.getElementById("corpusCards").addEventListener("click", async event => {
    const button = event.target.closest("button");
    if (!button) return;
    const id = button.dataset.corpusSave || button.dataset.corpusOpen || button.dataset.corpusChinese || button.dataset.corpusReplay;
    const item = corpusRecords.find(entry => entry.id === id);
    if (!item) return;
    if (button.dataset.corpusSave) {
      button.disabled = true;
      try { await YTD_LOOKUP.request("setCorpusSaved", { id, saved: !item.saved }); await refreshCorpusLibrary(); }
      catch (error) { document.getElementById("corpusError").hidden = false; document.getElementById("corpusError").innerHTML = YTD_LOOKUP.errorHtml(error); button.disabled = false; }
    } else if (button.dataset.corpusOpen) { corpusOpen.has(id) ? corpusOpen.delete(id) : corpusOpen.add(id); renderCorpusLibrary(); }
    else if (button.dataset.corpusChinese) { corpusChinese.has(id) ? corpusChinese.delete(id) : corpusChinese.add(id); renderCorpusLibrary(); }
    else if (button.dataset.corpusReplay) await playWordLookupSource(corpusSource(item));
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[YTD_CORPUS.KEY]) { corpusRecords = changes[YTD_CORPUS.KEY].newValue || []; renderCorpusLibrary(); }
  });
  void refreshCorpusLibrary();
});
