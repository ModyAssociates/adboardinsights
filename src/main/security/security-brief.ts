import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_PRIVACY_SETTINGS } from '../../shared/providers';
import type {
  BootstrapConfig,
  NetworkAuditEntry,
  ProviderKeyStatus
} from '../../shared/types';

export function exportSecurityArchitectureBrief(options: {
  workspaceRootPath: string;
  config: BootstrapConfig;
  keyStatuses: ProviderKeyStatus[];
  auditEntries: NetworkAuditEntry[];
  outputsDir?: string;
}): { filePath: string; fileName: string } {
  const targetDir = options.outputsDir ?? options.workspaceRootPath;
  fs.mkdirSync(targetDir, { recursive: true });

  const fileName = 'AdBoard-Insights-Security-Privacy-Overview.md';
  const filePath = path.join(targetDir, fileName);
  const privacy = options.config.privacy ?? DEFAULT_PRIVACY_SETTINGS;

  // Aggregate unique observed hosts without exposing request payloads or credentials
  const hostSummary = new Map<
    string,
    { provider: string; allowed: number; blocked: number; errors: number; lastSeen: string }
  >();
  for (const entry of options.auditEntries) {
    const existing = hostSummary.get(entry.host) ?? {
      provider: entry.provider,
      allowed: 0,
      blocked: 0,
      errors: 0,
      lastSeen: entry.timestamp
    };
    if (entry.status === 'allowed') existing.allowed += 1;
    else if (entry.status === 'blocked') existing.blocked += 1;
    else existing.errors += 1;
    if (entry.timestamp > existing.lastSeen) {
      existing.lastSeen = entry.timestamp;
    }
    hostSummary.set(entry.host, existing);
  }

  const lines: string[] = [
    '# AdBoard Insights — Security, Privacy & Data Governance Overview',
    '',
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Local Data Residency Folder:** \`${options.workspaceRootPath}\``,
    '',
    '## 1. Architecture & Data Residency Guarantees',
    '- **Zero Vendor Cloud or Sub-Processor Hosting:** AdBoard Insights runs 100% locally as a desktop application. The software vendor receives no audio, transcripts, slides, prompts, deliverables, API keys, or analytics.',
    '- **Direct-to-Authorized-Provider BYOK Routing:** When an AI or speech provider is enabled, connections travel directly over encrypted HTTPS/WSS from the user workstation to the endpoint configured by your agency (including private **Azure OpenAI** tenants or 100% local **Ollama / LM Studio** servers).',
    '- **OS-Protected Credential Storage:** BYOK API keys are encrypted at rest using Electron `safeStorage` (**Windows DPAPI** / **macOS Keychain**). Keys are never saved in plaintext and never exposed to the UI renderer.',
    '- **Sandboxed Renderer & Strict Navigation Policy:** BrowserWindow isolation uses `contextIsolation: true`, `nodeIntegration: false`, Content-Security-Policy headers, and denies unexpected navigation or popups.',
    '- **On-Device Speaker Recognition & Offline Licensing:** Speaker voiceprints (`wespeaker_en_voxceleb_CAM++_LM.onnx`) execute locally via `onnxruntime-node`. License verification checks Ed25519 signatures 100% offline with zero phone-home requests.',
    '',
    '## 2. Active Privacy & Security Controls on This Workstation',
    `- **Pre-AI PII Scrubbing (Emails, Phones, SSNs, MRNs, Patient/Subject IDs, DOBs):** ${privacy.redactPiiBeforeLlm ? 'Enabled' : 'Disabled'}`,
    `- **Pre-AI KOL Name Anonymization (Replaces KOL names with KOL 1, KOL 2 before AI calls):** ${privacy.redactKolNamesBeforeLlm ? 'Enabled' : 'Disabled'}`,
    `- **IT Outbound Domain Allowlist:** ${privacy.strictDomainAllowlist ? (privacy.allowedDomains.length > 0 ? `Restricted to: ${privacy.allowedDomains.join(', ')}` : 'Air-Gapped Local-Only Mode (localhost only)') : 'Permissive (Direct to Configured BYOK Providers)'}`,
    `- **Raw Audio Retention Reminder:** ${privacy.audioRetentionDays > 0 ? `${privacy.audioRetentionDays} days` : 'Off'}`,
    `- **Active Live Transcription Mode:** \`${options.config.activeLiveStt}\``,
    `- **Active AI Model Provider:** \`${options.config.activeLlm}\``,
    '',
    '## 3. Configured Credential Status (Keys Never Exported)',
    '| Provider | Credential Status | Storage |',
    '| :--- | :--- | :--- |',
    ...options.keyStatuses.map((k) => {
      const storage =
        k.provider === 'local-llm'
          ? 'Local Endpoint (No Key Required)'
          : k.hasKey
            ? k.encryptionAvailable
              ? 'OS Keychain / DPAPI Encrypted'
              : 'Session Memory Only'
            : 'Not Configured';
      const status =
        k.provider === 'local-llm'
          ? 'Local Offline Ready'
          : k.hasKey
            ? 'Configured'
            : 'Not Configured';
      return `| ${k.provider} | ${status} | ${storage} |`;
    }),
    '',
    '## 4. Observed Outbound Network Destinations (Metadata Only)',
    hostSummary.size === 0
      ? '_No outbound connections recorded in the current audit log._'
      : [
          '| Hostname | Provider Category | Allowed | Blocked | Errors | Last Observed |',
          '| :--- | :--- | ---: | ---: | ---: | :--- |',
          ...Array.from(hostSummary.entries()).map(
            ([host, stats]) =>
              `| \`${host}\` | ${stats.provider} | ${stats.allowed} | ${stats.blocked} | ${stats.errors} | ${stats.lastSeen} |`
          )
        ].join('\n'),
    '',
    '## 5. Enterprise Pharma Procurement Notes',
    '- **Zero Data Retention & BAA Coverage:** Enterprise data retention and HIPAA BAA terms are governed directly by your agency’s commercial API agreement with Azure OpenAI, OpenAI API, Anthropic API, Google Gemini API, or Deepgram.',
    '- **Air-Gapped Molecules:** Pair **Audio Only — Transcribe Later** or **Local AI (Ollama / LM Studio)** with **Air-Gapped Local-Only Mode** to guarantee zero bytes leave the workstation.'
  ];

  fs.writeFileSync(filePath, lines.join('\n'), 'utf8');
  return { filePath, fileName };
}
