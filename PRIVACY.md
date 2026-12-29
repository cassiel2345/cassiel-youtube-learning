# Privacy

Effective: July 28, 2026

YouTube Digest is a GitHub-only, bring-your-own-key Chrome extension. It has no YouTube Digest account, developer-operated backend, analytics, advertising, or telemetry.

## Data the extension handles

Depending on the feature you use, YouTube Digest handles:

- the canonical URL and video ID of the active YouTube video;
- transcript text and timestamps;
- video metadata such as title, channel, description, and duration;
- text you select in the transcript and nearby transcript context;
- English words hovered or clicked in the plugin's in-player subtitle bar and their current source sentence;
- transcript context around a timestamped note;
- content you ask to translate;
- notes you save;
- words and phrases you save, their notes, and source-video context;
- automatically extracted phrases and reusable patterns, their example sentences, source quotes, video timestamps, and collection/cancellation status;
- Supadata and DeepSeek configuration, including API keys; and
- cached transcript, digest, and translation results.

## Where data goes

### Supadata

YouTube Digest sends the canonical YouTube video URL to `https://api.supadata.ai` with your Supadata API key. Supadata returns the transcript and timestamps. A Supadata key is required for transcript retrieval.

### DeepSeek

The published version sends AI feature content to DeepSeek V4 Flash at `https://api.deepseek.com`:

- transcript plus relevant title, channel, description, or duration for an overview;
- selected text plus nearby transcript context for an explanation;
- manually searched English words or short phrases, or selected words with their source sentence, for dictionary definitions, examples, comparisons, and collocations;
- a hovered English word and its sentence for up to three brief Chinese senses and parts of speech; full learning details are requested only on a click or explicit search;
- after loading subtitles, the current video's title and up to 60,000 transcript characters for automatic phrase/pattern extraction and two bilingual examples per expression; existing corpus results are cached per video, and explicit reanalysis makes a new request;
- small semantic transcript batches currently needed for progressive Chinese
  translation, or requested overview or explanation content;
- nearby transcript context and video metadata when polishing a saved note.

The endpoint and `deepseek-v4-flash` model are fixed in the published Settings page. You provide one DeepSeek API key. To use another provider or model, you must adapt your own local source copy and its permissions. The Settings page provides a coding-agent prompt for that purpose and warns you never to include an API key in the prompt or chat.

Requests go directly from the extension to Supadata or DeepSeek. They are authenticated with the keys you supply. YouTube Digest's developer does not proxy or receive these requests.

Those services process data under their own terms, privacy policies, retention practices, and account settings. Do not send confidential, personal, or regulated content unless their terms and your obligations permit it.

## Local storage and retention

YouTube Digest uses Chrome's local extension storage, not a YouTube Digest cloud service.

- Supadata and DeepSeek settings and API keys remain on the device in Chrome's extension storage.
- Saved notes remain until you delete them or remove/clear the extension's data. The extension keeps up to 100 notes.
- Saved vocabulary, personal word notes, and source-video context remain until you delete them or remove/clear the extension's data.
- Corpus entries and per-video extraction caches are stored separately from vocabulary. Entries are collected by default. Canceling sets a persistent uncollected state instead of deleting the record, so reanalysis and matching expressions in later videos do not recollect it. Restore explicitly to collect it again. Entries, source history, caches, and cancellation state remain until extension data is reset or cleared. Corpus messages return counts or operation status, not private record snapshots to the YouTube content script.
- Vocabulary and corpus PDF export uses locally saved data and the browser print dialog without an AI request or upload. Corpus export excludes canceled entries and follows the current filters and video scope.
- Successful word lookups are automatically saved to vocabulary with learning details and, when available, the original sentence timestamp. Collection can be undone. Up to 200 word-and-context lookup results are cached locally; reset extension data to remove this cache. Revealing Chinese uses the stored result without another provider request.
- Hover previews do not collect vocabulary. Up to 200 hover previews are cached separately. The most recent 20 collection undo records, including previous word data needed to preserve personal notes, remain in trusted extension storage until consumed, replaced by newer records, or removed by resetting extension data. These snapshots are not returned to the YouTube content script.
- Lookup diagnostics include only an error code, stage and, when available, an HTTP status. API keys, request headers and source sentences are not written to diagnostic logs.
- Recent transcript, digest, and per-segment translation cache entries are stored
  locally. The cache is limited to 20 videos, and entries older than 30 days are
  removed when the side panel opens.

Chrome extension storage is not a password vault. Anyone with sufficient access to your browser profile or device may be able to recover locally stored keys or content. Use scoped keys where providers support them, set spending limits, and rotate or revoke a key if the device or browser profile is compromised.

To remove data:

- delete individual saved notes and vocabulary entries in YouTube Digest;
- use the Options page to clear cached digests, delete all notes, or reset all extension data;
- remove the extension or clear its stored data from Chrome to delete all local settings, keys, notes, and cache entries; and
- revoke keys in the Supadata or DeepSeek dashboard to stop their future use.

Clearing local data does not delete information already processed or retained by Supadata or DeepSeek. Use each service's controls for service-side requests.

## Permissions

YouTube Digest uses Chrome permissions for these purposes:

- `sidePanel`: display the YouTube Digest interface beside YouTube.
- `storage`: store settings, keys, notes, vocabulary, and cached results locally.
- `tabs`: identify and interact with the active YouTube tab.
- `scripting`: coordinate the extension's YouTube page controls.
- YouTube host access: read the active video's URL and metadata and provide timestamp controls.
- Supadata host access: retrieve transcripts.
- DeepSeek host access: provide AI overviews, explanations, translation, and note polishing through DeepSeek V4 Flash.

YouTube Digest does not use these permissions to monitor general browsing activity.

## No sale or advertising use

YouTube Digest does not sell personal information, build advertising profiles, or share data with data brokers. It does not include analytics SDKs.

## Changes

Privacy-relevant changes will be documented in this file and in the repository history. Review updates before installing a new version.

## Questions

This repository does not provide a public support or issue channel. Review this policy, the source code, and each provider's documentation before using the extension. For a vulnerability or accidental secret exposure, follow the private process in [SECURITY.md](SECURITY.md).
