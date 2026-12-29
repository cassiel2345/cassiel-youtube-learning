const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");

function load(sendMessage = async () => undefined) {
  const context = vm.createContext({
    console, setTimeout, clearTimeout, URL, URLSearchParams,
    setInterval: () => 1, clearInterval() {},
    chrome: { runtime: { sendMessage, onMessage: { addListener() {} } } },
    document: { readyState: "loading", addEventListener() {}, querySelector: () => null,
      head: { appendChild() {} }, createElement: () => ({ style: {}, textContent: "" }),
    },
    window: { location: { pathname: "/watch", href: "https://www.youtube.com/watch?v=abcdefghijk" }, addEventListener() {} },
    MutationObserver: class { observe() {} },
  });
  if (fs.existsSync(path.join(root, "word-lookup.js"))) vm.runInContext(fs.readFileSync(path.join(root, "word-lookup.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(root, "content.js"), "utf8"), context);
  return { run: (code) => vm.runInContext(code, context), context };
}

test("every English word is interactive while apostrophes, hyphens and punctuation stay intact", () => {
  const app = load();
  assert.equal(app.run("typeof YTD_LOOKUP"), "object", "shared word lookup is missing");
  const html = app.run(`YTD_LOOKUP.renderWords("Let's train a well-known skill.", ["train"])`);
  assert.equal((html.match(/data-ytd-word=/g) || []).length, 5);
  assert.match(html, /data-ytd-word="Let's"/);
  assert.match(html, /data-ytd-word="well-known"/);
  assert.match(html, /skill<\/span>\./);
  assert.doesNotMatch(app.run(`YTD_LOOKUP.renderWords('<img onerror="evil">', [])`), /<img/);
});

test("a missing or outdated background gives an actionable reload diagnostic", async () => {
  const app = load();
  assert.equal(app.run("typeof YTD_LOOKUP"), "object");
  await assert.rejects(app.run('YTD_LOOKUP.request("previewWord", { term: "train" })'), (error) => {
    assert.equal(error.code, "BACKGROUND_NO_RESPONSE");
    assert.match(error.message, /重新加载/);
    return true;
  });
});

test("a caught provider failure keeps its stage and code in the displayed diagnostic", async () => {
  const app = load(async (message) => message.action === "wordLookupStatus"
    ? { success: true, protocol: "word-lookup-2" }
    : { success: false, error: "Invalid credential", code: "AI_HTTP_401", status: 401, stage: "provider" });
  assert.equal(app.run("typeof YTD_LOOKUP"), "object");
  await assert.rejects(app.run('YTD_LOOKUP.request("lookupWord", { term: "train" })'), (error) => {
    assert.equal(error.code, "AI_HTTP_401");
    app.context.failure = error;
    const html = app.run("YTD_LOOKUP.errorHtml(failure)");
    assert.match(html, /AI_HTTP_401/);
    assert.match(html, /provider/);
    return true;
  });
});

test("opening a word card pauses playback and closing restores only the prior playing state", () => {
  const app = load();
  assert.equal(app.run("typeof pauseForPlayerWordLookup"), "function");
  const video = { paused: false, isConnected: true, pause() { this.paused = true; }, play() { this.paused = false; return Promise.resolve(); } };
  app.context.video = video;
  app.run("pauseForPlayerWordLookup(video)");
  assert.equal(video.paused, true);
  app.run("resumeAfterPlayerWordLookup()");
  assert.equal(video.paused, false);
  video.paused = true;
  app.run("pauseForPlayerWordLookup(video); resumeAfterPlayerWordLookup()");
  assert.equal(video.paused, true);
});

test("one control reveals and hides every Chinese translation in the current word card", () => {
  const app = load();
  assert.equal(app.run("typeof YTD_LOOKUP.bindChineseToggle"), "function");
  const translations = Array.from({ length: 9 }, () => ({ open: false }));
  const attributes = { "aria-expanded": "false" };
  const button = {
    disabled: true, textContent: "显示中文",
    getAttribute: (name) => attributes[name],
    setAttribute: (name, value) => { attributes[name] = value; },
  };
  app.context.card = {
    querySelector: () => button,
    querySelectorAll: () => translations,
  };
  app.context.reposition = () => {};
  app.run("YTD_LOOKUP.bindChineseToggle(card, reposition)");
  assert.equal(button.disabled, false);
  assert.equal(translations.filter((item) => item.open).length, 0);
  button.onclick();
  assert.equal(translations.filter((item) => item.open).length, 9);
  assert.equal(attributes["aria-expanded"], "true");
  button.onclick();
  assert.equal(translations.filter((item) => item.open).length, 0);
  assert.equal(attributes["aria-expanded"], "false");
});

test("unchanged caption cache keeps the active word nodes stable for hovering", async () => {
  const app = load(async () => ({ success: true, compactSegments: [{ id: "s1", start: 0, text: "Train your brain." }], vocabulary: [], learningItems: [] }));
  app.run('compactDigestVideoId="abcdefghijk"; compactDigestSegments=[{id:"s1",start:0,text:"Train your brain.",translation:"",terms:[]}]; inlineDigestContainer={isConnected:true,dataset:{active:"s1"},querySelector:()=>null};');
  await app.run("refreshCompactDigestCache()");
  assert.equal(app.run("inlineDigestContainer.dataset.active"), "s1");
});

test("a delayed caption cache response cannot replace a newly navigated video", async () => {
  let resolveReply;
  const app = load(() => new Promise(resolve => { resolveReply = resolve; }));
  app.run('compactDigestVideoId="abcdefghijk"; compactDigestSegments=[]; inlineDigestContainer={isConnected:true,dataset:{active:"s1"},querySelector:()=>null};');
  const pending = app.run("refreshCompactDigestCache()");
  app.run('compactDigestVideoId="different01"; compactDigestSegments=[{id:"new",text:"New video."}];');
  resolveReply({ success: true, compactSegments: [{ id: "old", start: 0, text: "Old video." }] });
  await pending;
  assert.equal(app.run("compactDigestSegments[0].text"), "New video.");
});
