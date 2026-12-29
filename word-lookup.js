/* Shared dictionary UI and message contract. No credentials are read here. */
var YTD_LOOKUP = (() => {
  const PROTOCOL = "word-lookup-2";
  let protocolReady = false;
  const escape = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const normalize = (value) => String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
  const validTerm = (term) => term.length <= 100 && term.split(" ").length <= 6 && /^[a-z]+(?:['’-][a-z]+)*(?: [a-z]+(?:['’-][a-z]+)*)*$/i.test(term);
  const safeMessage = (value) => String(value || "查询失败，请重试。")
    .replace(/\b(?:sk-|sd_|ghp_)[A-Za-z0-9_-]{12,}\b/g, "[已隐藏密钥]")
    .replace(/Bearer\s+\S+/gi, "[已隐藏认证信息]").slice(0, 500);

  function failure(result, fallback = "BACKGROUND_RESPONSE_INVALID") {
    const code = result?.code || fallback;
    const descriptions = {
      BACKGROUND_NO_RESPONSE: "查词后台没有响应。请在扩展管理页重新加载插件，再刷新 YouTube。",
      BACKGROUND_RESPONSE_INVALID: "查词后台返回了无法识别的结果。请重新加载插件并刷新页面。",
      BACKGROUND_OUTDATED: "查词界面与后台版本不一致。请重新加载插件并刷新 YouTube。",
      MESSAGE_TIMEOUT: "等待查词后台超时，请重试。",
      NO_AI_KEY: "请先在插件 Settings 中配置 DeepSeek API Key。",
      LOOKUP_TRUNCATED: "释义返回不完整，请重试。",
    };
    const error = new Error(descriptions[code] || safeMessage(result?.error || result?.message));
    return Object.assign(error, { code, stage: result?.stage || "message", status: result?.status });
  }

  function send(message, timeoutMs = 130000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(failure({ code: "MESSAGE_TIMEOUT" })), timeoutMs);
      Promise.resolve().then(() => chrome.runtime.sendMessage(message)).then(resolve, (error) => {
        const invalidated = /context invalidated|receiving end|message port|connection/i.test(error?.message || "");
        reject(failure(invalidated ? { code: "BACKGROUND_NO_RESPONSE" } : { error: error?.message, code: "MESSAGE_ERROR" }));
      }).finally(() => clearTimeout(timer));
    });
  }

  async function request(action, payload = {}) {
    if (!protocolReady) {
      const status = await send({ action: "wordLookupStatus" }, 8000);
      if (!status) throw failure({ code: "BACKGROUND_NO_RESPONSE" });
      if (status.protocol !== PROTOCOL) throw failure({ code: "BACKGROUND_OUTDATED" });
      protocolReady = true;
    }
    const result = await send({ ...payload, action });
    if (!result) throw failure({ code: "BACKGROUND_NO_RESPONSE" });
    if (result.success !== true) throw failure(result);
    if ((action === "lookupWord" || action === "collectWordLookup") && !result.lookup) throw failure();
    if (action === "previewWord" && !Array.isArray(result.senses)) throw failure();
    return result;
  }

  const chinese = (text, label = "查看中文") => text ? `<details class="lookup-chinese"><summary>${escape(label)}</summary><p>${escape(text)}</p></details>` : "";
  const chineseToggleHtml = () => '<button class="lookup-toggle-chinese" type="button" aria-expanded="false" disabled>显示中文</button>';
  function bindChineseToggle(card, position) {
    const button = card.querySelector(".lookup-toggle-chinese");
    button.disabled = false;
    button.onclick = () => {
      const expanded = button.getAttribute("aria-expanded") !== "true";
      card.querySelectorAll(".lookup-chinese").forEach((item) => { item.open = expanded; });
      button.setAttribute("aria-expanded", String(expanded));
      button.textContent = expanded ? "隐藏中文" : "显示中文";
      position();
    };
  }
  function details(lookup) {
    return `<section class="lookup-section"><h3>Examples <span>2 个例句</span></h3><ol>${lookup.examples.map((item) => `<li class="lookup-example"><p>${escape(item.en)}</p>${chinese(item.zh, "查看例句翻译")}</li>`).join("")}</ol></section>
      <section class="lookup-section"><h3>Collocations <span>2 个常用搭配</span></h3><div class="lookup-grid">${lookup.collocations.map((item) => `<div class="lookup-collocation"><p>${escape(item.en)}</p>${chinese(item.zh, "查看搭配中文")}</div>`).join("")}</div></section>
      <section class="lookup-section"><h3>Compare <span>相似词辨析</span></h3><div class="lookup-grid">${lookup.similarWords.map((item) => `<article class="lookup-comparison"><h4>${escape(item.term)}</h4><p>${escape(item.definitionEn)}</p><p class="lookup-difference">${escape(item.differenceEn)}</p>${chinese(`${item.meaningZh}；${item.differenceZh}`, "查看中文辨析")}<div class="lookup-comparison-example"><p>${escape(item.example.en)}</p>${chinese(item.example.zh, "查看例句翻译")}</div></article>`).join("")}</div></section>
      <p class="lookup-ai-label">AI 生成的释义、音标、例句与搭配 · 视频原句单独列出</p>`;
  }
  function pronunciation(item) {
    if (item.type !== "word") return "";
    return `<div class="vocabulary-pronunciation"><span>${escape(item.partOfSpeech)}</span><span>US ${escape(item.ipaUs)} · UK ${escape(item.ipaUk)}</span><button class="vocabulary-speak" type="button" aria-label="Play pronunciation">🔊</button></div>`;
  }
  function previewHtml(term, senses) {
    return `<strong>${escape(term)}</strong><ol>${senses.slice(0, 3).map((item) => `<li><span class="word-preview-pos">${escape(item.partOfSpeech)}</span> ${escape(item.meaningZh)}${item.inContext ? '<small>本句</small>' : ""}</li>`).join("")}</ol><small class="word-preview-hint">点击查看完整解释 · AI 词义</small>`;
  }
  function errorHtml(error) {
    const diagnostic = [error?.code, error?.stage, Number.isFinite(error?.status) ? `HTTP ${error.status}` : ""].filter(Boolean).join(" · ");
    return `<p role="alert">${escape(safeMessage(error?.message || error?.error))}</p>${diagnostic ? `<details class="lookup-diagnostic"><summary>错误详情</summary><code>${escape(diagnostic)}</code></details>` : ""}`;
  }
  function renderWords(text, terms = []) {
    const source = String(text || "");
    const known = new Set(terms.map(normalize));
    let html = "", last = 0;
    for (const match of source.matchAll(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)) {
      html += escape(source.slice(last, match.index));
      html += `<span class="ytd-lookup-word${known.has(normalize(match[0])) ? " ytd-lookup-known" : ""}" data-ytd-word="${escape(match[0])}" role="button" tabindex="0">${escape(match[0])}</span>`;
      last = match.index + match[0].length;
    }
    return html + escape(source.slice(last));
  }
  function speak(term) {
    if (!term || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(term);
    utterance.lang = "en-US"; utterance.rate = 0.82;
    utterance.voice = window.speechSynthesis.getVoices().find((voice) => voice.lang === "en-US") || null;
    window.speechSynthesis.speak(utterance);
  }
  return { PROTOCOL, escape, normalize, validTerm, safeMessage, failure, request, chinese, chineseToggleHtml, bindChineseToggle, details, pronunciation, previewHtml, errorHtml, renderWords, speak };
})();
