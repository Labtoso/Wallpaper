// GitHub access for the admin panel. Everything runs in the browser against
// api.github.com; there is no server and no token in the site's code.
// The token is checked on every login: it must belong to the GitHub account
// with the id in ADMIN and have write access to the repository.
import { REPO, ADMIN, COMMITTER } from '../shared.js';

const API = 'https://api.github.com';
const enc = new TextEncoder();
const dec = new TextDecoder();

export class GitHubError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

// Blob creation is content-addressed, so retrying the same bytes is safe.
export function retryableUpload(error) {
  return error instanceof TypeError || error?.name === 'TimeoutError'
    || [408, 429, 500, 502, 503, 504].includes(error?.status);
}

export class GitHub {
  constructor(token) { this.token = token; this.expires = ''; this.scopes = null; }

  async req(method, path, body, { raw = false, signal } = {}) {
    const res = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal,
    });
    this.expires = res.headers.get('github-authentication-token-expiration') || this.expires;
    if (res.headers.has('x-oauth-scopes')) this.scopes = res.headers.get('x-oauth-scopes');
    if (!res.ok) {
      let msg = `${res.status}`;
      try { msg = (await res.json()).message || msg; } catch { /* no body */ }
      throw new GitHubError(msg, res.status);
    }
    if (res.status === 204) return null;
    return raw ? res.text() : res.json();
  }

  repoPath(rest = '') { return `/repos/${REPO.owner}/${REPO.name}${rest}`; }

  // Who is this token? Throws unless it is the admin account with push access.
  async verify() {
    const user = await this.req('GET', '/user');
    if (user.id !== ADMIN.id || String(user.login).toLowerCase() !== ADMIN.login.toLowerCase()) {
      throw new GitHubError(`Kein Zugang für ${user.login}.`, 403);
    }
    const repo = await this.req('GET', this.repoPath());
    if (!repo.permissions?.push) throw new GitHubError('Der Token hat keine Schreibrechte für das Repository.', 403);
    return { user, repo };
  }

  async head() {
    const ref = await this.req('GET', this.repoPath(`/git/ref/heads/${REPO.branch}`));
    const commit = await this.req('GET', this.repoPath(`/git/commits/${ref.object.sha}`));
    return { sha: ref.object.sha, tree: commit.tree.sha };
  }

  async tree(sha) {
    const t = await this.req('GET', this.repoPath(`/git/trees/${sha}?recursive=1`));
    return t.tree.filter(e => e.type === 'blob');
  }

  async readText(path, ref = REPO.branch) {
    try { return await this.req('GET', this.repoPath(`/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${ref}`), null, { raw: true }); }
    catch (e) { if (e.status === 404) return null; throw e; }
  }

  async blobText(sha) {
    const b = await this.req('GET', this.repoPath(`/git/blobs/${sha}`));
    return dec.decode(Uint8Array.from(atob(b.content.replace(/\n/g, '')), c => c.charCodeAt(0)));
  }

  async blob(base64, { onRetry = () => {}, pause = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
    const payload = { content: base64, encoding: 'base64' };
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.req('POST', this.repoPath('/git/blobs'), payload, { signal: AbortSignal.timeout(120_000) });
      } catch (error) {
        if (attempt === 3 || !retryableUpload(error)) throw error;
        onRetry(attempt + 1);
        await pause(attempt * 1500);
      }
    }
  }

  // files: [{ path, sha }] (sha null deletes) or [{ path, text }]
  async commit(message, files, parentSha = null) {
    const head = await this.head();
    if (parentSha && parentSha !== head.sha) {
      // someone else pushed in between: our entries are path based, so we can
      // stack on top, except for text files we built from the old state
      const conflict = files.find(f => f.text != null && f.rebase !== true);
      if (conflict) throw new GitHubError('Inzwischen wurde etwas anderes veröffentlicht. Bitte neu laden.', 409);
    }
    const tree = await this.req('POST', this.repoPath('/git/trees'), {
      base_tree: head.tree,
      tree: files.map(f => f.text != null
        ? { path: f.path, mode: '100644', type: 'blob', content: f.text }
        : { path: f.path, mode: '100644', type: 'blob', sha: f.sha }),
    });
    const now = new Date().toISOString();
    const commit = await this.req('POST', this.repoPath('/git/commits'), {
      message, tree: tree.sha, parents: [head.sha],
      author: { ...COMMITTER, date: now }, committer: { ...COMMITTER, date: now },
    });
    await this.req('PATCH', this.repoPath(`/git/refs/heads/${REPO.branch}`), { sha: commit.sha, force: false });
    return commit;
  }

  commits(n = 12) { return this.req('GET', this.repoPath(`/commits?sha=${REPO.branch}&per_page=${n}`)); }
  async runs(n = 6) {
    try { return (await this.req('GET', this.repoPath(`/actions/workflows/static.yml/runs?branch=${REPO.branch}&per_page=${n}`))).workflow_runs; }
    catch (e) { if (e.status === 403 || e.status === 404) return null; throw e; }
  }
}

// ---------------------------------------------------------------- token storage
// Default: sessionStorage (gone when the tab closes). "Remember this device"
// keeps the token encrypted with AES-GCM (256 bit). The key is generated in the
// browser as non-extractable and lives in IndexedDB: scripts can use it to
// decrypt on this device, but nobody can read or export it, so a copied
// localStorage value or browser backup is useless elsewhere.
// localStorage instead of a cookie: a cookie would travel with every request
// to the web server, localStorage never leaves the browser.
const SESSION_KEY = 'wp-admin-token';
const VAULT_KEY = 'wp-admin-vault';
const DB = 'wp-admin';
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('keys', mode);
      const req = fn(tx.objectStore('keys'));
      tx.oncomplete = () => { open.result.close(); resolve(req?.result); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  });
}
async function deviceKey(create) {
  let key = await idb('readonly', st => st.get('token-key'));
  if (!key && create) {
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await idb('readwrite', st => st.put(key, 'token-key'));
  }
  return key;
}

export const vault = {
  session: () => sessionStorage.getItem(SESSION_KEY),
  setSession: token => sessionStorage.setItem(SESSION_KEY, token),
  has: () => Boolean(localStorage.getItem(VAULT_KEY)),
  async save(token) {
    const key = await deviceKey(true);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(token));
    localStorage.setItem(VAULT_KEY, JSON.stringify({ v: 2, iv: b64(iv), data: b64(data), saved: Date.now() }));
  },
  async open() {
    const v = JSON.parse(localStorage.getItem(VAULT_KEY) || 'null');
    const key = await deviceKey(false);
    if (!v || v.v !== 2 || !key) { this.clear(); return null; }
    try {
      return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(v.iv) }, key, unb64(v.data)));
    } catch { this.clear(); return null; }
  },
  clear() {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(VAULT_KEY);
    try { indexedDB.deleteDatabase(DB); } catch { /* ignore */ }
  },
};

export const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({
  name: 'Wallpaper Admin', description: 'Admin-Editor für wallpaper.labtoso.de', target_name: ADMIN.login,
  expires_in: '90', contents: 'write', actions: 'read',
});

// File → base64 without the data: prefix.
export function fileBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
export const textBase64 = text => b64(enc.encode(text));
