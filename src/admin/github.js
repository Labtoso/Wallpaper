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

export class GitHub {
  constructor(token) { this.token = token; this.expires = ''; this.scopes = null; }

  async req(method, path, body, { raw = false } = {}) {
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

  blob(base64) { return this.req('POST', this.repoPath('/git/blobs'), { content: base64, encoding: 'base64' }); }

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
    try { return (await this.req('GET', this.repoPath(`/actions/runs?branch=${REPO.branch}&per_page=${n}`))).workflow_runs; }
    catch (e) { if (e.status === 403 || e.status === 404) return null; throw e; }
  }
}

// ---------------------------------------------------------------- token storage
// Default: sessionStorage (gone when the tab closes). "Remember" encrypts the
// token with a key derived from a PIN (PBKDF2, 310 000 rounds, AES-GCM); only
// the ciphertext is stored. Five wrong PINs delete it.
const SESSION_KEY = 'wp-admin-token';
const VAULT_KEY = 'wp-admin-vault';
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function keyFrom(pin, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export const vault = {
  session: () => sessionStorage.getItem(SESSION_KEY),
  setSession: token => sessionStorage.setItem(SESSION_KEY, token),
  has: () => Boolean(localStorage.getItem(VAULT_KEY)),
  async save(token, pin) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pin, salt), enc.encode(token));
    localStorage.setItem(VAULT_KEY, JSON.stringify({ salt: b64(salt), iv: b64(iv), data: b64(data), fails: 0 }));
  },
  async open(pin) {
    const v = JSON.parse(localStorage.getItem(VAULT_KEY) || 'null');
    if (!v) throw new Error('Kein gespeicherter Zugang.');
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(v.iv) }, await keyFrom(pin, unb64(v.salt)), unb64(v.data));
      v.fails = 0; localStorage.setItem(VAULT_KEY, JSON.stringify(v));
      return dec.decode(plain);
    } catch {
      v.fails = (v.fails || 0) + 1;
      if (v.fails >= 5) { localStorage.removeItem(VAULT_KEY); throw new Error('Fünfmal falsche PIN. Der gespeicherte Zugang wurde gelöscht.'); }
      localStorage.setItem(VAULT_KEY, JSON.stringify(v));
      throw new Error(`Falsche PIN. Noch ${5 - v.fails} Versuche.`);
    }
  },
  clear() { sessionStorage.removeItem(SESSION_KEY); localStorage.removeItem(VAULT_KEY); },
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
