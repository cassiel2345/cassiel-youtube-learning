/* Corpus data shared by the worker and learning library. */
var YTD_CORPUS = (() => {
  const KEY = "ytd_corpus";
  const compact = (value) => String(value || "").replace(/\s+/g, " ").trim();
  const identity = (value) => compact(value).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const aliases = (item) => [...new Set([identity(item.term), ...(item.types.includes("pattern") ? [identity(item.structure)] : [])].filter(Boolean))];

  function normalize(items, video) {
    const segments = (video.segments || []).map((segment) => ({ text: compact(segment.text), start: Number(segment.start) })).filter(segment => segment.text && Number.isFinite(segment.start) && segment.start >= 0);
    let offset = 0;
    const positions = segments.map(segment => { const item = { ...segment, offset }; offset += segment.text.length + 1; return item; });
    const transcript = segments.map(segment => segment.text).join(" ");
    const normalized = [];
    for (const value of items) {
      const term = compact(value?.term).slice(0, 180);
      const types = [...new Set((Array.isArray(value?.types) ? value.types : []).filter(type => ["phrase", "pattern"].includes(type)))];
      const structure = compact(value?.structure).slice(0, 240);
      const context = compact(value?.sourceContext);
      const surfaceText = compact(value?.surfaceText || context);
      const sourceOffset = transcript.indexOf(context);
      const examples = Array.isArray(value?.examples) ? value.examples.map(item => ({ en: compact(item?.en), zh: compact(item?.zh) })) : [];
      if (!term || !types.length || !value.definitionEn || !value.meaningZh || !context || context.length > 1000 || sourceOffset < 0 || !surfaceText || !context.includes(surfaceText)) continue;
      if (types.includes("pattern") && !structure) continue;
      if (examples.length !== 2 || examples.some(item => !item.en || !item.zh)) continue;
      const segment = positions.findLast(item => item.offset <= sourceOffset);
      normalized.push({ term, types, structure, definitionEn: compact(value.definitionEn), meaningZh: compact(value.meaningZh), examples,
        source: { videoId: video.videoId, videoTitle: compact(video.videoTitle).slice(0, 300), timestampSeconds: segment.start, context, surfaceText } });
    }
    return normalized;
  }

  function select(items, { videoId = null, status = "saved", type = "all", query = "" } = {}) {
    const needle = compact(query).toLowerCase();
    return items.filter(item => (status === "all" || item.saved)
      && (type === "all" || item.types.includes(type))
      && (!videoId || item.sources.some(source => source.videoId === videoId))
      && `${item.term} ${item.structure} ${item.meaningZh} ${item.definitionEn} ${item.note || ""}`.toLowerCase().includes(needle));
  }
  return { KEY, identity, aliases, normalize, select };
})();
