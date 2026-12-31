#!/usr/bin/env node
/**
 * Zero-dependency Ed25519 Offline License Key Generator for AdBoard Insights.
 *
 * Usage:
 *   1) Generate your private/public keypair once (keep private key offline/secret):
 *      node scripts/generate-license-key.mjs --init-keys
 *
 *   2) Mint a perpetual commercial customer license key (with 365-day updates by default):
 *      node scripts/generate-license-key.mjs \
 *        --private-key ./adboard-license-private.pem \
 *        --name "Alex Rivera" \
 *        --company "Summit MedComms" \
 *        --email "alex@summitmedcomms.com" \
 *        --tier agency \
 *        --seats 10
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

function getArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return null;
  return process.argv[idx + 1];
}

if (process.argv.includes('--init-keys')) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  fs.writeFileSync('adboard-license-private.pem', privPem, 'utf8');
  fs.writeFileSync('adboard-license-public.pem', pubPem, 'utf8');
  console.log('Generated adboard-license-private.pem (keep SECRET) and adboard-license-public.pem.');
  console.log('\nPaste this public key into DEFAULT_LICENSE_PUBLIC_KEY_PEM in src/main/licensing/license-manager.ts:\n');
  console.log(pubPem);
  process.exit(0);
}

const privPath = getArg('--private-key');
const licenseeName = getArg('--name');
const company = getArg('--company') ?? '';
const email = getArg('--email') ?? '';
const tier = getArg('--tier') ?? 'agency';
const seats = Number(getArg('--seats') ?? '5');
const expiresAt = getArg('--expires') ?? null;

let updatesUntil = null;
if (!process.argv.includes('--lifetime-updates')) {
  const explicitUpdatesUntil = getArg('--updates-until');
  if (explicitUpdatesUntil) {
    updatesUntil = explicitUpdatesUntil;
  } else {
    const days = Number(getArg('--updates-days') ?? '365');
    if (Number.isFinite(days) && days > 0) {
      updatesUntil = new Date(Date.now() + days * 86_400_000).toISOString();
    }
  }
}

if (!privPath || !licenseeName) {
  console.error(
    'Usage: node scripts/generate-license-key.mjs --private-key <path.pem> --name <Name> [--company <Company>] [--email <Email>] [--tier solo|agency|enterprise] [--seats N] [--updates-days 365 | --updates-until ISO_DATE | --lifetime-updates] [--expires ISO_DATE]'
  );
  process.exit(1);
}

const privateKeyPem = fs.readFileSync(privPath, 'utf8');
const payload = {
  licenseId: `LIC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
  licenseeName,
  company,
  email,
  tier,
  seats,
  issuedAt: new Date().toISOString(),
  expiresAt,
  updatesUntil
};

const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
const signature = crypto.sign(null, Buffer.from(payloadB64, 'utf8'), privateKeyPem);
const key = `ADB1.${payloadB64}.${signature.toString('base64url')}`;

console.log('\nGenerated AdBoard Insights Commercial Offline License Key:\n');
console.log(key);
console.log('\nPayload:', JSON.stringify(payload, null, 2));
