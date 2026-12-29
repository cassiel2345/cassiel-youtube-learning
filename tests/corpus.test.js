const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { randomUUID } = require("node:crypto");
const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const clone = (value) => JSON.parse(JSON.stringify(value));
const quote = "The more you practice, the more natural it feels.";
const entry = {
  term: "The more …, the more …", types: ["pattern"],
  surfaceText: quote, structure: "The + comparative …, the + comparative …",
  definitionEn: "Two things change together.", meaningZh: "越……，就越……。", sourceContext: quote,
  examples: [{ en: "The more I read, the more I learn.", zh: "我读得越多，学到的就越多。" }, { en: "The more we practice, the better we get.", zh: "我们练得越多，表现就越好。" }],
};
const video = { videoId: "abcdefghijk", videoTitle: "Study video", segments: [{ start: 0, text: "A short introduction." }, { start: 24, text: quote }] };

function worker(initial = {}, response = { items: [entry] }) {
  const data = clone(initial);
  let handler, calls = 0;
  const listeners = { addListener() {} };
  const context = vm.createContext({
    console: { ...console, warn() {} }, URL, AbortController, TextDecoder, TextEncoder, Response, setTimeout, clearTimeout, crypto: { randomUUID },
    importScripts(file) { vm.runInContext(read(file), context); },
    chrome: {
      storage: { local: { setAccessLevel: async () => {}, get: async (keys) => clone(Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(k => [k, data[k]]))), set: async (values) => { Object.assign(data, clone(values)); } } },
      runtime: { onInstalled: listeners, onMessage: { addListener(fn) { handler = fn; } }, getURL: file => `chrome-extension://test/${file}` },
      action: { onClicked: listeners }, sidePanel: { setPanelBehavior() {} }, tabs: { onUpdated: listeners, onActivated: listeners },
    },
    async fetch(url, options) {
      if (url.startsWith("chrome-extension://test/")) return new Response(read(url.slice("chrome-extension://test/".length)));
      assert.equal(url, "https://api.deepseek.com/chat/completions");
      calls++;
      const value = typeof response === "function" ? await response(JSON.parse(options.body), calls) : response;
      return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(value) } }] }));
    },
  });
  vm.runInContext(read("background.js"), context);
  return { data, calls: () => calls, message: message => new Promise(resolve => { if (!handler(message, {}, resolve)) resolve(undefined); }) };
}
const settings = { ytd_settings: { aiApiKey: "test-key" } };

test("AI corpus automatically collects a valid pattern with exact source time and two bilingual examples", async () => {
  const app = worker({ ...settings, ytd_vocabulary: [{ id: "old", term: "goal", note: "Keep this" }] });
  const result = await app.message({ action: "analyzeCorpus", ...video });
  assert.equal(result?.success, true);
  const items = app.data.ytd_corpus;
  assert.equal(items.length, 1);
  assert.equal(items[0].saved, true);
  assert.equal(items[0].examples.length, 2);
  assert.equal(items[0].sources[0].context, quote);
  assert.equal(items[0].sources[0].timestampSeconds, 24);
  assert.equal(app.data.ytd_vocabulary[0].note, "Keep this");
});

test("cancel survives repeated analysis and the same expression in a second video until explicitly restored", async () => {
  const app = worker(settings, (_body, call) => ({ items: [{ ...entry, term: call === 1 ? entry.term : "The more..., the more..." }] }));
  assert.equal((await app.message({ action: "analyzeCorpus", ...video }))?.success, true);
  const id = app.data.ytd_corpus[0].id;
  assert.equal((await app.message({ action: "setCorpusSaved", id, saved: false })).success, true);
  await app.message({ action: "analyzeCorpus", ...video, force: true });
  await app.message({ action: "analyzeCorpus", ...video, videoId: "different01" });
  assert.equal(app.data.ytd_corpus.length, 1);
  assert.equal(app.data.ytd_corpus[0].saved, false);
  assert.equal(app.data.ytd_corpus[0].sources.length, 2);
  await app.message({ action: "setCorpusSaved", id, saved: true });
  assert.equal(app.data.ytd_corpus[0].saved, true);
});

test("a late AI response cannot undo a cancellation made while analysis is running", async () => {
  let finish, arrived;
  const reached = new Promise(resolve => { arrived = resolve; });
  const app = worker(settings, (_body, call) => call === 1 ? { items: [entry] } : new Promise(resolve => { finish = resolve; arrived(); }));
  assert.equal((await app.message({ action: "analyzeCorpus", ...video }))?.success, true);
  const id = app.data.ytd_corpus[0].id;
  const pending = app.message({ action: "analyzeCorpus", ...video, force: true });
  await reached;
  await app.message({ action: "setCorpusSaved", id, saved: false });
  finish({ items: [entry] });
  await pending;
  assert.equal(app.data.ytd_corpus[0].saved, false);
});

test("cached corpus avoids another provider request and preserves cancellation", async () => {
  const app = worker(settings);
  assert.equal((await app.message({ action: "analyzeCorpus", ...video }))?.success, true);
  await app.message({ action: "setCorpusSaved", id: app.data.ytd_corpus[0].id, saved: false });
  const result = await app.message({ action: "analyzeCorpus", ...video });
  assert.equal(result.cached, true);
  assert.equal(app.calls(), 1);
  assert.equal(app.data.ytd_corpus[0].saved, false);
});

test("invalid quotes or incomplete examples are not auto-collected", async () => {
  const app = worker(settings, { items: [{ ...entry, sourceContext: "This is not in the video." }, { ...entry, examples: entry.examples.slice(0, 1) }] });
  const result = await app.message({ action: "analyzeCorpus", ...video });
  assert.equal(result?.success, false);
  assert.equal(app.data.ytd_corpus?.length || 0, 0);
});

test("simultaneous analysis of two videos merges both sources without duplicate entries", async () => {
  const app = worker(settings);
  const results = await Promise.all([app.message({ action: "analyzeCorpus", ...video }), app.message({ action: "analyzeCorpus", ...video, videoId: "different01" })]);
  assert.ok(results.every(result => result?.success));
  assert.equal(app.data.ytd_corpus.length, 1);
  assert.equal(app.data.ytd_corpus[0].sources.length, 2);
});

test("only visible saved corpus is selected for PDF, while canceled and other-video entries are excluded", () => {
  const file = path.join(root, "corpus.js");
  assert.ok(fs.existsSync(file), "corpus model is missing");
  const context = vm.createContext({});
  vm.runInContext(read("corpus.js"), context);
  context.entries = [
    { ...entry, id: "a", saved: true, sources: [{ videoId: "abcdefghijk" }] },
    { ...entry, id: "b", saved: false, sources: [{ videoId: "abcdefghijk" }] },
    { ...entry, id: "c", saved: true, sources: [{ videoId: "different01" }] },
  ];
  const result = vm.runInContext('YTD_CORPUS.select(entries,{videoId:"abcdefghijk",status:"all",type:"all",query:""}).filter(item=>item.saved)', context);
  assert.deepEqual(Array.from(result, item => item.id), ["a"]);
});
