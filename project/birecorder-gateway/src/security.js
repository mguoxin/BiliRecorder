import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SENSITIVE_KEY = /cookie|user[_-]?script|live[_-]?api[_-]?host|webhook|authorization|password|passwd|secret|credential|token|csrf|sessdata|bili_jct|private[_-]?key/i;
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);

export function randomSecret(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function safeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function redact(value, depth = 0) {
  if (depth > 24) return '[depth-limit]';
  if (Array.isArray(value)) return value.map(item => redact(item, depth + 1));
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      result[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : redact(item, depth + 1);
    }
    return result;
  }
  return value;
}

export function redactJsonText(text) {
  try {
    return JSON.stringify(redact(JSON.parse(text)));
  } catch {
    // Fail closed for content labelled JSON: never forward unparsed secrets.
    return '"[redacted: invalid JSON]"';
  }
}

export function redactText(text) {
  return String(text ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/((?:cookie|set-cookie|sessdata|bili_jct|csrf|token|authorization|password|passwd|secret|credential)\s*[=:]\s*)([^\s,;]+)/gi, '$1[redacted]');
}

export function parseCookies(header) {
  const cookies = new Map();
  if (typeof header !== 'string') return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    if (!/^[A-Za-z0-9_-]+$/.test(name)) continue;
    cookies.set(name, part.slice(index + 1).trim());
  }
  return cookies;
}

export function isJsonContentType(contentType) {
  return /^(?:application\/(?:[\w.+-]*\+)?json|application\/graphql)(?:\s*;|$)/i.test(contentType || '');
}

export function stripHopByHop(headers) {
  const result = {};
  const connectionTokens = String(headers.connection || '')
    .split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (HOP_BY_HOP.has(lower) || connectionTokens.includes(lower)) continue;
    if (lower.startsWith('access-control-') || lower === 'content-security-policy') continue;
    result[name] = value;
  }
  return result;
}

export function securityHeaders(origin, nonce = randomSecret(18)) {
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${origin.replace('http://', 'ws://')}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return {
    'content-security-policy': csp,
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'cache-control': 'no-store',
    'x-dns-prefetch-control': 'off',
  };
}

export function corsHeaders(requestOrigin, allowedOrigin) {
  if (!requestOrigin || requestOrigin !== allowedOrigin) return {};
  return {
    'access-control-allow-origin': allowedOrigin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': 'Content-Type, X-BRec-Token, X-BRec-CSRF, X-BRec-Bootstrap',
    'access-control-max-age': '60',
    vary: 'Origin',
  };
}

function aclScript() {
  return String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$path = $env:BREC_ACL_PATH
if ([string]::IsNullOrWhiteSpace($path)) { throw 'missing path' }
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$sid = $identity.User.Value
$acl = Get-Acl -LiteralPath $path
$acl.SetOwner($identity.User)
$acl.SetAccessRuleProtection($true, $false)
foreach ($rule in @($acl.Access)) { $acl.RemoveAccessRuleSpecific($rule) }
$allow = New-Object System.Security.AccessControl.FileSystemAccessRule($identity.User, 'FullControl', 'Allow')
$acl.AddAccessRule($allow)
[System.IO.File]::SetAccessControl($path, $acl)
$actual = Get-Acl -LiteralPath $path
[pscustomobject]@{
  owner = $actual.GetOwner([System.Security.Principal.SecurityIdentifier]).Value
  protected = $actual.AreAccessRulesProtected
  rules = @($actual.Access | ForEach-Object {
    [pscustomobject]@{
      sid = $_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
      type = $_.AccessControlType.ToString()
      rights = $_.FileSystemRights.ToString()
    }
  })
} | ConvertTo-Json -Compress -Depth 4`;
}

export async function hardenFileForCurrentUser(filePath) {
  if (process.platform !== 'win32') {
    await fs.chmod(filePath, 0o600);
    const stat = await fs.stat(filePath);
    if ((stat.mode & 0o077) !== 0) throw new Error('ACL fallback verification failed');
    return { platform: 'posix-mode-0600' };
  }
  const encoded = Buffer.from(aclScript(), 'utf16le').toString('base64');
  const powershell = process.env.SystemRoot
    ? `${process.env.SystemRoot}/System32/WindowsPowerShell/v1.0/powershell.exe`
    : 'powershell.exe';
  const childEnv = { ...process.env, BREC_ACL_PATH: filePath };
  // Windows PowerShell 5.1 must resolve Get-Acl from its own module path; an inherited PowerShell 7 PSModulePath breaks autoload.
  delete childEnv.PSModulePath;
  const { stdout } = await execFileAsync(powershell, [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded,
  ], {
    env: childEnv,
    windowsHide: true,
    timeout: 15_000,
    maxBuffer: 32_768,
  });
  let acl;
  try { acl = JSON.parse(stdout.trim()); } catch { throw new Error('ACL verification returned invalid JSON'); }
  const identityEnv = { ...process.env };
  delete identityEnv.PSModulePath;
  const identity = await execFileAsync(powershell, [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
    '[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
  ], { env: identityEnv, windowsHide: true, timeout: 15_000, maxBuffer: 4096 });
  const sid = identity.stdout.trim();
  const rules = Array.isArray(acl.rules) ? acl.rules : [];
  const allowed = rules.filter(rule => rule.type === 'Allow');
  if (acl.owner !== sid || acl.protected !== true || allowed.length !== 1 ||
      allowed[0].sid !== sid || allowed[0].rights !== 'FullControl') {
    throw new Error('Windows ACL does not contain exactly the current user FullControl rule');
  }
  return { platform: 'windows-acl', ownerSid: sid, protected: true, ruleCount: rules.length };
}

export function isProcessAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

export async function removeFileIfOwned(filePath, ownerPid, ownerNonce = null) {
  try {
    const text = await fs.readFile(filePath, 'utf8');
    const data = JSON.parse(text);
    if (data.gatewayPid !== ownerPid && data.pid !== ownerPid) return false;
    if (ownerNonce !== null && data.nonce !== ownerNonce) return false;
    await fs.unlink(filePath);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT' || error instanceof SyntaxError) return false;
    throw error;
  }
}
