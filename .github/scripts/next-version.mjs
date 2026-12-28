// Calcula a próxima versão do instalador para publicar no GitHub Releases.
// Regra:
//  - se a versão do desktop/package.json for maior que todas as versões já publicadas, usa ela;
//  - senão, incrementa o patch da maior versão já publicada (ex.: 1.0.4 -> 1.0.5).
// Assim basta enviar as alterações para o GitHub que o instalador novo é gerado e publicado.
import fs from 'node:fs';
import path from 'node:path';

const repo = process.env.GITHUB_REPOSITORY || 'pallazzoinsano-crypto/daggo-app';
const token = process.env.GITHUB_TOKEN || '';
const headers = {
  'User-Agent': 'Daggo-ERP-Release',
  Accept: 'application/vnd.github+json'
};
if (token) headers.Authorization = `Bearer ${token}`;

const pkgPath = path.join(process.cwd(), 'desktop', 'package.json');
const lockPath = path.join(process.cwd(), 'desktop', 'package-lock.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

function parseVersion(value) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value || '').trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
function compare(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

async function fetchJson(url) {
  try {
    const res = await fetch(url, { headers });
    if (!res.ok) {
      console.warn(`[version] aviso: ${url} respondeu ${res.status}`);
      return null;
    }
    return await res.json();
  } catch (err) {
    console.warn('[version] aviso ao consultar GitHub:', err && err.message ? err.message : err);
    return null;
  }
}

let maxVersion = null;
const consider = (value) => {
  const v = parseVersion(value);
  if (!v) return;
  if (!maxVersion || compare(v, maxVersion) > 0) maxVersion = v;
};

const releases = await fetchJson(`https://api.github.com/repos/${repo}/releases?per_page=100`);
if (Array.isArray(releases)) {
  for (const r of releases) {
    consider(r.tag_name);
    consider(r.name);
  }
}
const tags = await fetchJson(`https://api.github.com/repos/${repo}/tags?per_page=100`);
if (Array.isArray(tags)) {
  for (const t of tags) consider(t.name);
}

const baseVersion = parseVersion(pkg.version) || [1, 0, 0];
const latestVersion = maxVersion || [0, 0, 0];
const nextVersion = compare(baseVersion, latestVersion) > 0
  ? baseVersion
  : [latestVersion[0], latestVersion[1], latestVersion[2] + 1];
const version = nextVersion.join('.');

pkg.version = version;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

if (fs.existsSync(lockPath)) {
  try {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    lock.version = version;
    if (lock.packages && lock.packages['']) lock.packages[''].version = version;
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
  } catch (err) {
    console.warn('[version] não foi possível atualizar package-lock.json:', err && err.message ? err.message : err);
  }
}

console.log(`[version] versão base: ${pkg.version ? baseVersion.join('.') : ''}`);
console.log(`[version] última publicada: ${maxVersion ? maxVersion.join('.') : 'nenhuma'}`);
console.log(`[version] próxima versão: ${version}`);

if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
}
