# AdBoard Insights

**Local-First, Bring-Your-Own-Key (BYOK) Advisory Board & Conference Intelligence Platform**

Built by **[Kepler26](https://kepler26.com/)** for **pharma & life sciences agencies** (medcomms, healthcare consulting, market research, medical affairs agencies, congress coverage teams, HEOR) and internal pharma teams who need live transcription, real-time moderation insights, client-branded PowerPoint summaries, and verifiable data privacy—with **zero vendor cloud**.

---

## Why Agencies & InfoSec Teams Trust AdBoard Insights

- **Zero Vendor Cloud or Sub-Processors:** Your audio, slide decks, transcripts, API keys, and exported reports stay strictly inside the local folder you pick. We run no cloud storage, no API proxy, and no hidden telemetry.
- **Direct BYOK & Private Tenant Support:** Connect directly to **Deepgram**, **OpenAI**, **Anthropic Claude**, **Google Gemini**, **Azure OpenAI** (for enterprise pharma BAA / Zero Data Retention tenants), or **100% offline Local AI (Ollama / LM Studio)**.
- **Full Source Auditability:** Dual-licensed under **`AGPL-3.0-only`** + Commercial License so IT and pharma InfoSec reviewers can inspect every line of code before deployment.

---

## Key Capabilities

1. **Up-to-8-Hour Crash-Safe Recording & Live Transcription**
   - Record in-person room microphones, remote Zoom/Teams **Computer Audio**, or hybrid **Computer + Mic** sessions saved continuously in 5-minute WAV chunks, or upload existing `.mp3`/`.wav`/`.m4a`/`.mp4` recordings.
2. **Therapeutic-Area Scientific Ontology & Glossary**
   - Built-in biomedical disambiguation across major therapeutic areas (Oncology, Endocrinology, Neurology, Immunology, Cardiology, Spine/Orthopedics, etc.) so ambiguous acronyms (e.g., `AD`, `PFS`, `PD`, `MS`) and terms like `GLP-1s`, `SGLT2`, `HbA1c`, and `TLIF` resolve accurately in context and boost live Deepgram accuracy.
3. **Private On-Device KOL Voice Recognition**
   - Runs speaker embeddings locally on CPU via `onnxruntime-node`—label speakers once (`Speaker A` -> `KOL Name`) and match recurring voices locally with zero biometric uploads.
4. **Live Copilot Sidebar & Slide Deck Tracking**
   - Pre-load an advisory board or conference briefing `.pptx`/`.pdf`/`.docx` deck with attendee roster (**KOL**, **Pharma Client**, **Agency**). Copilot tracks the active slide automatically, computes **KOL Talk-Time Balance** (excluding moderators and clients), connects contradictions/follow-up probes across hours of discussion, and pulls relevant slide data/visuals live.
5. **Multi-Client Brand Kits & Verified Deliverables (`.pptx` / `.docx` / `.md`)**
   - Agencies rarely use only one template—save a reusable **Brand Kit** (colors, fonts, logo, confidentiality footer) for **each pharma or biotech client** and switch clients in one click when generating **Executive Summaries** and 16:9 **PowerPoint (`.pptx`)** / editable **Word (`.docx`)** deliverables with verbatim quotes locked to real transcript timestamps and optional **KOL Anonymization** (`KOL 1`, `KOL 2`, …).
6. **Pre-AI Privacy Shield, Air-Gapped Mode & Audit Log**
   - Scrub emails, phone numbers, SSNs, MRNs, Patient/Subject IDs, and DOBs (plus optionally mask KOL names) before text leaves the machine, enforce IT domain allowlists or **Air-Gapped Local Only** mode, purge raw audio with 1 click after delivery, and export an IT **Security & Privacy Overview Brief**.

---

## Licensing: Free Open-Source (AGPL-3.0) vs. Commercial License + Annual Updates

Every feature works with **zero watermarks** and **zero artificial feature gates** in both modes:

| Option | Open-Source (`AGPL-3.0-only`) | Commercial License + Annual Updates |
| :--- | :--- | :--- |
| **How You Get It** | Build & run from source (`npm install` / `npm run dev`) | **Pre-built signed Windows `.exe` & Apple-notarized macOS `.dmg`** |
| **Commercial Rights** | Governed by **GNU AGPL-3.0** (source-disclosure obligations apply) | **Clean proprietary commercial license** for client-billed agency work |
| **Offline Activation Key** | Not needed | Signed Ed25519 `ADB1....` offline key (zero phone-home servers) |
| **Signed Updates** | Pull & rebuild source updates manually | **12 months of signed updates** + **Perpetual License** (your owned version works forever even if you don't renew) |
| **Cost** | Free | One-time purchase + optional Annual Updates Pass |

See [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md), inspect the full **[Product Overview on Kepler26](https://kepler26.com/solutions#adboard-insights)**, and visit the **[Updates Showcase](https://modyassociates.github.io/adboardinsights/updates.html)** (or contact [`info@kepler26.com`](mailto:info@kepler26.com)) to see what each release includes and why agencies renew annual updates.

---

## Quick Start (Build & Run from Source)

**Prerequisites:** Node.js `>= 20` (tested on Node 22/24), npm.

```bash
git clone https://github.com/ModyAssociates/adboardinsights.git
cd adboardinsights
npm install
npm run dev
```

On Windows behind a corporate/system root certificate store, set `NODE_OPTIONS="--use-system-ca"` before `npm` commands if needed.

### Tests, Typecheck & Packaging

```bash
npm run typecheck      # TypeScript check
npm test               # Vitest unit & integration suite
npm run build          # Build main, preload, and renderer bundles
npx electron . --smoke-test
npm run package:win    # Build Windows NSIS installer (.exe)
npm run package:mac    # Build macOS installers (.dmg/.zip on macOS)
```

---

## Architecture & Privacy Guarantee

- **Credential Storage:** Electron `safeStorage` (**Windows DPAPI** / **macOS Keychain**); keys stay in volatile RAM only if OS encryption is unavailable and are never exposed to the UI renderer (`contextIsolation: true`, `nodeIntegration: false`, Content-Security-Policy enabled).
- **Local Data Folder:** Audio segments, SQLite + FTS5 database, slide decks, Brand Kits, `network-audit.jsonl`, and deliverables stay strictly in your chosen workspace directory.
- **Documentation:** [COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md) • [CHANGELOG.md](./CHANGELOG.md) • [Updates Showcase](./docs/updates.html)
