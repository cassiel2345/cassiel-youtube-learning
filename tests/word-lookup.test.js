const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { randomUUID } = require("node:crypto");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const clone = (value) => JSON.parse(JSON.stringify(value));
const fixture = {
  term: "welcome", type: "word", partOfSpeech: "v.",
  ipaUk: "/ˈwelkəm/", ipaUs: "/ˈwelkəm/",
  definitionEn: "To greet someone in a friendly way.", meaningZh: "欢迎；迎接",
  examples: [
    { en: "We welcome new colleagues every month.", zh: "我们每个月都会迎接新同事。" },
    { en: "The team welcomed her warmly.", zh: "团队热情地欢迎了她。" },
  ],
  collocations: [
    { en: "warmly welcome", zh: "热烈欢迎" },
    { en: "welcome a guest", zh: "欢迎客人" },
  ],
  similarWords: [
    { term: "greet", definitionEn: "To say hello to someone.", meaningZh: "打招呼",
      differenceEn: "Greet focuses on saying hello; welcome expresses pleasure at an arrival.",
      differenceZh: "greet 侧重打招呼，welcome 侧重欢迎到来。",
      example: { en: "She greeted me at the door.", zh: "她在门口向我打招呼。" } },
    { term: "receive", definitionEn: "To meet a visitor formally.", meaningZh: "接待",
      differenceEn: "Receive can describe formal reception without the warmth of welcome.",
      differenceZh: "receive 可以指正式接待，不一定含 welcome 的热情。",
      example: { en: "The manager received the visitors.", zh: "经理接待了来访者。" } },
  ],
};

function loadScripts(file, initial = {}, aiResult = fixture) {
  const data = clone(initial);
  let apiCalls = 0;
  let messageHandler;
  const diagnostics = [];
  const listeners = { addListener() {} };
  const sandbox = {
    console: { ...console, warn: (...values) => diagnostics.push(values.join(" ")) }, URL, TextDecoder, TextEncoder, AbortController,
    crypto: { randomUUID }, setTimeout, clearTimeout, setInterval() {}, clearInterval() {},
    window: { getSelection: () => null },
    document: { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null,
      getElementById: () => null,
      createElement: () => ({ set textContent(value) { this.value = value; },
        get innerHTML() { return String(this.value || "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"); } }),
    },
    importScripts() {},
    chrome: {
      storage: { local: {
        async setAccessLevel() {},
        async get(keys) {
          if (keys === null) return clone(data);
          return clone(Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((key) => [key, data[key]])));
        },
        async set(values) { Object.assign(data, clone(values)); },
      } },
      runtime: { onInstalled: listeners, onMessage: { addListener(handler) { messageHandler = handler; } },
        getURL: (resource) => `chrome-extension://test/${resource}` },
      action: { onClicked: listeners },
      sidePanel: { setPanelBehavior() {} },
      tabs: { onUpdated: listeners, onActivated: listeners },
      windows: { getCurrent: async () => ({ id: 1 }) },
    },
    async fetch(url, options) {
      if (url.startsWith("chrome-extension://test/")) {
        return new Response(read(url.slice("chrome-extension://test/".length)));
      }
      assert.equal(url, "https://api.deepseek.com/chat/completions");
      apiCalls++;
      const result = typeof aiResult === "function" ? aiResult(JSON.parse(options.body)) : aiResult;
      if (result instanceof Response) return result;
      return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result) } }] }));
    },
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(read("settings.js"), context);
  if (fs.existsSync(path.join(root, "word-lookup.js"))) vm.runInContext(read("word-lookup.js"), context);
  vm.runInContext(read(file), context);
  return { context, data, diagnostics, calls: () => apiCalls, run: (code) => vm.runInContext(code, context),
    message: (message) => new Promise((resolve) => {
      const waiting = messageHandler(message, {}, resolve);
      if (!waiting) resolve(undefined);
    }),
  };
}

test("runtime advertises the lookup protocol without making a paid request", async () => {
  const app = loadScripts("background.js");
  const result = await app.message({ action: "wordLookupStatus" });
  assert.ok(result, "the worker must acknowledge its lookup protocol");
  assert.equal(result.protocol, "word-lookup-2");
  assert.equal(app.calls(), 0);
});

test("hover returns three Chinese senses with part of speech and does not collect vocabulary", async () => {
  const preview = { term: "train", senses: [
    { partOfSpeech: "v.", meaningZh: "训练；培养", inContext: true },
    { partOfSpeech: "v.", meaningZh: "培训；教导", inContext: false },
    { partOfSpeech: "n.", meaningZh: "火车；列车", inContext: false },
  ] };
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } }, preview);
  const result = await app.message({ action: "previewWord", term: "train", context: "Train your brain." });
  assert.ok(result, "hover requests must be handled");
  assert.equal(result.success, true);
  assert.equal(result.senses.length, 3);
  assert.equal(result.senses[0].partOfSpeech, "v.");
  assert.equal(result.senses[0].meaningZh, "训练；培养");
  assert.equal(result.senses[0].inContext, true);
  assert.equal(app.data.ytd_vocabulary, undefined);
  await app.message({ action: "previewWord", term: "train", context: "Train your brain." });
  assert.equal(app.calls(), 1);
});

test("click collection merges persisted vocabulary and undo preserves earlier notes", async () => {
  const app = loadScripts("background.js", {
    ytd_settings: { aiApiKey: "test-key" },
    ytd_vocabulary: [{ id: "original", term: "welcome", normalized: "welcome", type: "word", note: "my own note", status: "known", sources: [], lookupCount: 2, review: { dueAt: "2030-01-01" } }],
  });
  const result = await app.message({ action: "collectWordLookup", term: "welcome", context: "You are welcome.", source: { videoId: "abcdefghijk", timestampSeconds: 45, videoTitle: "Video" } });
  assert.ok(result, "the player must be able to collect through the worker");
  assert.equal(result.success, true);
  assert.equal(typeof result.undoId, "string");
  assert.equal(result.receipt, undefined, "private note snapshots stay in trusted storage");
  assert.equal(app.data.ytd_vocabulary.length, 1);
  assert.equal(app.data.ytd_vocabulary[0].lookupCount, 3);
  assert.equal(app.data.ytd_vocabulary[0].note, "my own note");
  assert.equal(app.data.ytd_vocabulary[0].status, "known");
  assert.equal(app.data.ytd_vocabulary[0].wordLookup.examples.length, 2);
  assert.equal(app.data.ytd_vocabulary[0].sources[0].timestampSeconds, 45);
  const undone = await app.message({ action: "undoWordLookup", undoId: result.undoId });
  assert.equal(undone.success, true);
  assert.equal(app.data.ytd_vocabulary[0].lookupCount, 2);
  assert.equal(app.data.ytd_vocabulary[0].note, "my own note");
});

test("two simultaneous player collections do not overwrite each other's source", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } });
  const results = await Promise.all([10, 45].map((seconds) => app.message({ action: "collectWordLookup", term: "welcome", context: "Welcome!", source: { videoId: "abcdefghijk", timestampSeconds: seconds } })));
  assert.ok(results.every((result) => result?.success), "both collections must finish");
  assert.equal(app.data.ytd_vocabulary.length, 1);
  assert.equal(app.data.ytd_vocabulary[0].sources.length, 2);
  assert.equal(app.data.ytd_vocabulary[0].lookupCount, 2);
});

test("provider rejection returns a specific diagnostic without exposing credentials", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } }, () => new Response(JSON.stringify({ error: { message: "Invalid credential" } }), { status: 401 }));
  const result = await app.run('handleLookupWord("welcome")');
  assert.equal(result.success, false);
  assert.equal(result.code, "AI_HTTP_401");
  assert.equal(result.stage, "provider");
  assert.equal(result.status, 401);
  assert.doesNotMatch(JSON.stringify(result), /test-key|Bearer/);
  assert.match(app.diagnostics.join(" "), /AI_HTTP_401/);
  assert.doesNotMatch(app.diagnostics.join(" "), /test-key|Bearer/);
});

test("failed clicked lookups never collect an empty word or an undo snapshot", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } }, () => new Response(JSON.stringify({ error: { message: "Unavailable" } }), { status: 503 }));
  const result = await app.message({ action: "collectWordLookup", term: "welcome", context: "Welcome!" });
  assert.equal(result.success, false);
  assert.equal(result.code, "AI_HTTP_503");
  assert.equal(app.data.ytd_vocabulary, undefined);
  assert.equal(app.data.ytd_word_lookup_undo, undefined);
});

test("worker undo preserves a new word that received a later personal note", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } });
  const result = await app.message({ action: "collectWordLookup", term: "welcome" });
  app.data.ytd_vocabulary[0].note = "a later edit";
  const undo = await app.message({ action: "undoWordLookup", undoId: result.undoId });
  assert.equal(undo.success, false);
  assert.equal(undo.code, "VOCABULARY_CHANGED");
  assert.equal(app.data.ytd_vocabulary[0].note, "a later edit");
});

test("hover accepts one legitimate sense and combines identical in-flight requests", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } }, { term: "welcome", senses: [{ partOfSpeech: "interj.", meaningZh: "欢迎", inContext: true }] });
  const results = await Promise.all([app.message({ action: "previewWord", term: "welcome" }), app.message({ action: "previewWord", term: "welcome" })]);
  assert.equal(results[0].senses.length, 1);
  assert.equal(results[1].senses[0].meaningZh, "欢迎");
  assert.equal(app.calls(), 1);
  assert.equal(app.data.ytd_vocabulary, undefined);
});

test("word lookup returns two target examples, two comparisons with one example each, and two collocations", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } });
  assert.equal(app.run("typeof handleLookupWord"), "function", "word lookup handler is missing");
  const result = await app.run('handleLookupWord("welcome", "We welcome new colleagues.")');
  assert.equal(result.success, true);
  assert.equal(result.lookup.definitionEn, "To greet someone in a friendly way.");
  assert.equal(result.lookup.examples.length, 2);
  assert.equal(result.lookup.collocations.length, 2);
  assert.equal(result.lookup.similarWords.length, 2);
  assert.equal(result.lookup.similarWords[0].example.en, "She greeted me at the door.");
  assert.equal(result.lookup.similarWords[1].example.zh, "经理接待了来访者。");
});

test("same word and context reuse one request, while a new context gets its own sense", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } });
  assert.equal(app.run("typeof handleLookupWord"), "function");
  await Promise.all([
    app.run('handleLookupWord("Welcome", "A warm welcome.")'),
    app.run('handleLookupWord("welcome", "A warm welcome.")'),
  ]);
  await app.run('handleLookupWord("welcome", "A warm welcome.")');
  assert.equal(app.calls(), 1);
  await app.run('handleLookupWord("welcome", "We welcome the news.")');
  assert.equal(app.calls(), 2);
  assert.equal(Object.keys(app.data.ytd_word_lookup_cache).length, 2);
});

test("invalid searches do not call the provider or populate the cache", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } });
  assert.equal(app.run("typeof handleLookupWord"), "function");
  for (const input of ["", "123", "你好", "a ".repeat(60)]) {
    app.context.input = input;
    assert.equal((await app.run("handleLookupWord(input)")).success, false);
  }
  assert.equal(app.calls(), 0);
  assert.equal(app.data.ytd_word_lookup_cache, undefined);
});

test("concurrent lookups for different words preserve both cache entries", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } });
  await Promise.all([
    app.run('handleLookupWord("welcome", "First context.")'),
    app.run('handleLookupWord("welcome", "Second context.")'),
  ]);
  assert.equal(Object.keys(app.data.ytd_word_lookup_cache).length, 2);
});

test("lookup cache keeps the newest result and evicts the oldest after 200 entries", async () => {
  const cache = {};
  for (let index = 0; index < 200; index++) {
    cache[JSON.stringify(["welcome", `old ${index}`])] = { lookup: fixture, timestamp: index };
  }
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" }, ytd_word_lookup_cache: cache });
  assert.equal((await app.run('handleLookupWord("welcome", "latest")')).success, true);
  const stored = app.data.ytd_word_lookup_cache;
  assert.equal(Object.keys(stored).length, 200);
  assert.equal(stored['["welcome","old 0"]'], undefined);
  assert.ok(stored['["welcome","latest"]']);
});

test("a complete cached lookup remains usable without another provider request", async () => {
  const app = loadScripts("background.js", { ytd_word_lookup_cache: { '["welcome",""]': { lookup: fixture, timestamp: 1 } } });
  const result = await app.run('handleLookupWord("welcome")');
  assert.equal(result.success, true);
  assert.equal(result.cached, true);
  assert.equal(app.calls(), 0);
});

test("incomplete AI output is rejected instead of saving an empty learning card", async () => {
  const bad = clone(fixture);
  bad.similarWords[1].example.zh = "";
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } }, bad);
  assert.equal(app.run("typeof handleLookupWord"), "function");
  const result = await app.run('handleLookupWord("welcome")');
  assert.equal(result.success, false);
  assert.equal(app.data.ytd_word_lookup_cache, undefined);
});

test("auto-collection merges words without overwriting personal notes or mastery, and undo restores this lookup only", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" }, ytd_vocabulary: [{ id: "old", term: "welcome", normalized: "welcome", type: "word", note: "my memory cue", status: "known", lookupCount: 3, sources: [], review: { dueAt: "2030-01-01" } }] });
  const result = await app.message({ action: "collectWordLookup", term: "Welcome" });
  assert.equal(result.success, true);
  assert.equal(app.data.ytd_vocabulary.length, 1);
  assert.equal(app.data.ytd_vocabulary[0].note, "my memory cue");
  assert.equal(app.data.ytd_vocabulary[0].status, "known");
  assert.equal(app.data.ytd_vocabulary[0].lookupCount, 4);
  assert.equal(app.data.ytd_vocabulary[0].wordLookup.examples.length, 2);
  app.data.ytd_vocabulary[0].note = "edited after lookup";
  assert.equal((await app.message({ action: "undoWordLookup", undoId: result.undoId })).success, true);
  assert.equal(app.data.ytd_vocabulary[0].lookupCount, 3);
  assert.equal(app.data.ytd_vocabulary[0].note, "edited after lookup");
  assert.equal(app.data.ytd_vocabulary[0].status, "known");
});

test("a search without a video saves no fabricated video URL and can be undone", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } });
  const result = await app.message({ action: "collectWordLookup", term: "welcome", source: null });
  assert.equal(result.success, true);
  assert.equal(app.data.ytd_vocabulary[0].sources.length, 0);
  assert.equal((await app.message({ action: "undoWordLookup", undoId: result.undoId })).success, true);
  assert.equal(app.data.ytd_vocabulary.length, 0);
});

test("identical source sentences at different timestamps keep separate replay positions", async () => {
  const app = loadScripts("background.js", { ytd_settings: { aiApiKey: "test-key" } });
  await app.message({ action: "collectWordLookup", term: "welcome", context: "You are welcome.", source: { videoId: "abcdefghijk", timestampSeconds: 10 } });
  await app.message({ action: "collectWordLookup", term: "welcome", context: "You are welcome.", source: { videoId: "abcdefghijk", timestampSeconds: 45 } });
  assert.equal(app.data.ytd_vocabulary[0].sources.length, 2);
  assert.equal(app.data.ytd_vocabulary[0].sources[0].timestampSeconds, 45);
  assert.equal(app.data.ytd_vocabulary[0].sources[1].timestampSeconds, 10);
});

test("pronunciation uses the requested term and an English device voice", () => {
  const app = loadScripts("sidepanel.js");
  const spoken = [];
  app.context.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  app.context.window.speechSynthesis = {
    cancel() {},
    getVoices: () => [{ name: "中文", lang: "zh-CN" }, { name: "English", lang: "en-US" }],
    speak: (utterance) => spoken.push(utterance),
  };
  app.run('speakVocabularyTerm("welcome")');
  assert.equal(spoken[0].text, "welcome");
  assert.equal(spoken[0].lang, "en-US");
  assert.equal(spoken[0].voice.lang, "en-US");
});

test("selected source uses the actual transcript row, including a repeated word at a later timestamp", () => {
  const app = loadScripts("sidepanel.js");
  assert.equal(app.run("typeof getWordLookupSource"), "function");
  app.run('currentVideoId = "abcdefghijk"; currentVideoTitle = "Test video"; currentTranscript = [{ start: 10, text: "We welcome new colleagues and help them settle into their roles." }, { start: 45, text: "You are welcome to join us." }]');
  app.context.anchor = { closest: () => ({ dataset: { seconds: "45" } }) };
  const source = app.run('getWordLookupSource("welcome", anchor)');
  assert.equal(source.timestampSeconds, 45);
  assert.equal(source.context, "You are welcome to join us.");
  assert.equal(source.url, "https://www.youtube.com/watch?v=abcdefghijk&t=45s");
  assert.equal(app.run('getWordLookupSource("unrelated")'), null);
});

test("learning details render four examples and keep every Chinese explanation collapsed", () => {
  const app = loadScripts("sidepanel.js");
  assert.equal(app.run("typeof wordLookupDetailsHtml"), "function");
  app.context.lookupFixture = clone(fixture);
  const html = app.run("wordLookupDetailsHtml(lookupFixture)");
  assert.equal((html.match(/class="lookup-example"/g) || []).length, 2);
  assert.equal((html.match(/class="lookup-comparison-example"/g) || []).length, 2);
  assert.equal((html.match(/class="lookup-collocation"/g) || []).length, 2);
  assert.doesNotMatch(html, /<details[^>]*\bopen\b/);
  assert.match(html, /<details[^>]*>[\s\S]*?<summary>[^<]+<\/summary>/);
  app.context.lookupFixture.examples[0].en = "<img src=x onerror=alert(1)>";
  assert.doesNotMatch(app.run("wordLookupDetailsHtml(lookupFixture)"), /<img/);
});
