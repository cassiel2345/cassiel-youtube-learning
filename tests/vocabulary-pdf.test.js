const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const word = {
  term: "vocabulary", type: "word", partOfSpeech: "n.",
  ipaUs: "/US-ONLY/", ipaUk: "/UK-ONLY/",
  definitionEn: "The words a person knows or uses.", meaningZh: "词汇；词汇量",
  note: "My <memory> & practice.",
  sources: [{ videoId: "abcdefghijk", videoTitle: "A video", timestampSeconds: 24, context: "You know a lot of vocabulary." }],
  wordLookup: {
    examples: [{ en: "First target example.", zh: "第一个例句。" }, { en: "Second target example.", zh: "第二个例句。" }],
    collocations: [{ en: "build your vocabulary", zh: "积累词汇" }, { en: "a wide vocabulary", zh: "丰富的词汇量" }],
    similarWords: [
      { term: "word", definitionEn: "One unit of language.", meaningZh: "单词", differenceEn: "A single item.", differenceZh: "单个词。", example: { en: "First comparison example.", zh: "第一个对比例句。" } },
      { term: "grammar", definitionEn: "Rules of a language.", meaningZh: "语法", differenceEn: "Rules, rather than words.", differenceZh: "语言规则。", example: { en: "Second comparison example.", zh: "第二个对比例句。" } },
    ],
  },
};

function load() {
  const alerts = [];
  let printCalls = 0, openCalls = 0, html = "", loadHandler, retryHandler;
  const printWindow = {
    addEventListener: (event, fn) => { if (event === "load") loadHandler = fn; },
    focus() {}, print() { printCalls++; },
    document: { fonts: { ready: Promise.resolve() }, open() { loadHandler = undefined; }, close() {},
      write: (value) => { html = value; },
      getElementById: () => ({ addEventListener: (event, fn) => { retryHandler = fn; } }),
    },
  };
  const listeners = { addListener() {} };
  const context = vm.createContext({
    console, URL, setTimeout, clearTimeout, setInterval() {}, clearInterval() {},
    alert: (message) => alerts.push(message),
    window: { getSelection: () => null, open() { openCalls++; return printWindow; } },
    document: { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null, getElementById: () => null,
      createElement: () => ({ set textContent(value) { this.value = value; }, get innerHTML() { return String(this.value || "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"); } }),
    },
    chrome: { storage: { onChanged: listeners }, runtime: { onMessage: listeners, sendMessage() { throw new Error("PDF export must not request AI"); } }, windows: { getCurrent: async () => ({ id: 1 }) }, tabs: { onUpdated: listeners, onActivated: listeners } },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../sidepanel.js"), "utf8"), context);
  return { context, alerts, run: (code) => vm.runInContext(code, context), html: () => html, opened: () => openCalls, prints: () => printCalls, loaded: () => loadHandler(), retry: () => retryHandler() };
}

test("meaning PDF includes part of speech and US IPA while excluding detailed study data and UK IPA", () => {
  const app = load();
  assert.equal(app.run("typeof buildVocabularyPdfHtml"), "function");
  app.context.words = [word];
  const html = app.run('buildVocabularyPdfHtml(words, "meaning")');
  for (const text of ["vocabulary", "n.", "/US-ONLY/", word.definitionEn, word.meaningZh]) assert.ok(html.includes(text), text);
  for (const text of ["/UK-ONLY/", "First target example.", "build your vocabulary", "You know a lot of vocabulary.", "My &lt;memory&gt;"]) assert.ok(!html.includes(text), text);
});

test("detailed PDF retains both target examples, both comparisons, collocations, source and personal note", () => {
  const app = load();
  assert.equal(app.run("typeof buildVocabularyPdfHtml"), "function");
  app.context.words = [word];
  const html = app.run('buildVocabularyPdfHtml(words, "detailed")');
  for (const text of ["First target example.", "Second target example.", "First comparison example.", "Second comparison example.", "build your vocabulary", "a wide vocabulary", "You know a lot of vocabulary.", "A video", "My &lt;memory&gt; &amp; practice.", "/UK-ONLY/", "&amp;t=24s"]) assert.ok(html.includes(text), text);
});

test("PDF renders legacy or incomplete records without inventing definitions or accepting HTML", () => {
  const app = load();
  assert.equal(app.run("typeof buildVocabularyPdfHtml"), "function");
  app.context.words = [{ term: '<img src=x onerror="alert(1)">', type: "phrase", note: "<script>bad()</script>" }];
  const html = app.run('buildVocabularyPdfHtml(words, "detailed")');
  assert.ok(html.includes("&lt;img"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.doesNotMatch(html, /<img|<script|undefined|null/);
});

test("empty vocabulary does not open a print window", () => {
  const app = load();
  assert.equal(app.run("typeof exportVocabularyPdf"), "function");
  app.run('exportVocabularyPdf("meaning")');
  assert.equal(app.opened(), 0);
  assert.equal(app.alerts.length, 1);
});

test("PDF export opens the saved data and prints after fonts load, with a manual retry button", async () => {
  const app = load();
  assert.equal(app.run("typeof exportVocabularyPdf"), "function");
  app.context.words = [word];
  app.run('savedVocabulary=words; exportVocabularyPdf("meaning")');
  assert.equal(app.opened(), 1);
  assert.ok(app.html().includes("vocabulary"));
  assert.equal(app.prints(), 0);
  await app.loaded();
  assert.equal(app.prints(), 1);
  app.retry();
  assert.equal(app.prints(), 2);
});

test("corpus PDF excludes canceled entries and includes structure, the original quote and two examples in detail", () => {
  const app = load();
  assert.equal(app.run("typeof buildCorpusPdfHtml"), "function");
  app.context.entries = [{ ...word, types: ["pattern"], structure: "The more …, the more …", saved: true, examples: word.wordLookup.examples }, { ...word, term: "CANCELED_ENTRY", types: ["phrase"], saved: false }];
  const html = app.run('buildCorpusPdfHtml(entries,"detailed")');
  for (const text of ["我的英语语料库", "The more …, the more …", "You know a lot of vocabulary.", "First target example.", "Second target example."]) assert.ok(html.includes(text), text);
  assert.ok(!html.includes("CANCELED_ENTRY"));
  assert.ok(!html.includes("/US-ONLY/"));
  const compact = app.run('buildCorpusPdfHtml(entries,"meaning")');
  for (const text of ["The more …, the more …", word.definitionEn, word.meaningZh]) assert.ok(compact.includes(text), text);
  for (const text of ["CANCELED_ENTRY", "First target example.", "You know a lot of vocabulary.", "/US-ONLY/"]) assert.ok(!compact.includes(text), text);
});

test("multiple corpus details share one document heading and retain every quote and bilingual example", () => {
  const app = load();
  app.context.entries = [
    { ...word, term: "The more …, the more …", types: ["pattern"], saved: true, examples: word.wordLookup.examples },
    { ...word, term: "get used to", types: ["phrase", "pattern"], saved: true,
      sources: [{ ...word.sources[0], context: "Second original video sentence." }],
      examples: [{ en: "A second daily example.", zh: "第二条生活例句。" }, { en: "A second work example.", zh: "第二条工作例句。" }] },
  ];
  const html = app.run('buildCorpusPdfHtml(entries,"detailed")');
  assert.equal((html.match(/<header\b/g) || []).length, 1);
  assert.equal((html.match(/<footer\b/g) || []).length, 1);
  assert.equal((html.match(/<article\b/g) || []).length, 2);
  for (const text of ["You know a lot of vocabulary.", "Second original video sentence.", "First target example.", "第一个例句。", "Second target example.", "第二个例句。", "A second daily example.", "第二条生活例句。", "A second work example.", "第二条工作例句。"]) assert.ok(html.includes(text), text);
});
