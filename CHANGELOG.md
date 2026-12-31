# Changelog

All notable releases and Annual Update Pass highlights for **AdBoard Insights** are documented in this file.

## [1.0.0] — 2026-12-31

### Added
- **Local-First BYOK Desktop Workspace:** Crash-safe 8-hour audio recording (Mic, System Audio, and System + Mic) saved in 5-minute WAV segments with full-text SQLite FTS5 indexing inside a user-chosen local folder.
- **Live & Batch BYOK Speech-to-Text:** Real-time WebSocket streaming with Deepgram (`nova-3-medical`) plus batch upload transcription with Deepgram or OpenAI (`gpt-4o-transcribe` / `whisper-1`), and an offline Audio-Only recording mode.
- **Therapeutic-Area Scientific Ontology & Glossary Engine:** Built-in biomedical disambiguation across major therapeutic areas plus per-adboard glossary extraction, agency CSV/JSON glossary import, and live STT keyterm boosting.
- **Private On-Device KOL Voiceprints:** CPU-based ONNX speaker embeddings (`wespeaker_en_voxceleb_CAM++_LM.onnx`) for live speaker separation, cross-session voice library matching, and manual split/merge re-attribution.
- **Live Copilot Sidebar & Deck Tracking:** Real-time KOL talk-time balance alerts (excluding agency moderators and pharma clients), Per-KOL Memory Ledger for contradiction/follow-up probes, active slide tracking across uploaded `.pptx`/`.pdf`/`.docx` decks, and slide image callouts.
- **Executive Summary Studio & Multi-Client Deliverables:** Map-Reduce synthesis (with offline fallback), strict verbatim-quote verification locked to timestamps, optional KOL anonymization (`KOL 1`, `KOL 2`), **Multi-Client Brand Kits** for matching each pharma sponsor's colors/fonts/logos/footers, and exports to `.pptx`, `.docx`, and `.md`.
- **Enterprise Security & Privacy Shield:** OS Keychain/DPAPI API key encryption, Pre-AI PII & KOL-name redaction with local re-hydration, IT Domain Allowlist & Air-Gapped Local-Only mode, metadata-only `network-audit.jsonl`, 1-click Local AI (`Ollama` / `LM Studio`), raw audio retention purge, and Security Brief export.
- **Dual Licensing & Opt-In Updates:** `AGPL-3.0-only` + Commercial License with offline Ed25519 keys, Perpetual License `updatesUntil` tracking, and explicit opt-in update check (`docs/updates.html` & `docs/releases.json`).
