import { GitProvider } from '@/types';
import * as FS from '@/lib/file-system';
import * as GitHub from '@/lib/github-sync';
import { getItem, KEYS } from '@/lib/storage';
import {
  contentHash,
  fetchWithTimeout,
  loadSyncBase,
  loadSyncShas,
  mayUpload,
  pullAction,
  saveSyncBase,
  shouldDeleteLocal,
  vaultFileUri,
  vaultRelativePath,
  writeConflictCopy,
} from '@/lib/sync-state';

export type SyncProvider = GitProvider;
export type SyncResult = GitHub.SyncResult;

interface Remote {
  provider: SyncProvider;
  baseUrl: string;
  project: string;
}

interface RemoteFile {
  path: string;
  sha?: string;
}

function originFromRemote(remote: string): { origin: string; project: string } | null {
  const trimmed = remote.trim().replace(/\.git\/?$/, '');
  const ssh = trimmed.match(/^(?:ssh:\/\/)?git@([^/:]+)(?::(\d+))?[:/]([^\s]+)$/);
  if (ssh) return { origin: `https://${ssh[1]}${ssh[2] ? `:${ssh[2]}` : ''}`, project: ssh[3] };
  try {
    const url = new URL(trimmed);
    return { origin: url.origin, project: url.pathname.replace(/^\/+|\/+$/g, '') };
  } catch {
    return null;
  }
}

export function detectProvider(remote: string, hint?: SyncProvider): SyncProvider | null {
  if (hint) return hint;
  const host = originFromRemote(remote)?.origin.toLowerCase() ?? '';
  if (host.includes('github.com')) return 'github';
  if (host.includes('gitlab')) return 'gitlab';
  if (host.includes('gitea') || host.includes('forgejo')) return 'gitea';
  return null;
}

function parseRemote(remoteUrl: string, hint?: SyncProvider): Remote | null {
  const parsed = originFromRemote(remoteUrl);
  const provider = detectProvider(remoteUrl, hint);
  if (!parsed || !provider || !parsed.project) return null;
  return { provider, baseUrl: parsed.origin, project: parsed.project };
}

export async function getVaultToken(vaultId: string): Promise<string | null> {
  // Old installs keep working without migrating their GitHub token.
  return (await getItem<string>(KEYS.GIT_TOKEN(vaultId))) ?? await getItem<string>(KEYS.GITHUB_TOKEN(vaultId));
}

function encodeBase64(value: string): string {
  const utf8 = encodeURIComponent(value).replace(/%([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  if (typeof btoa === 'function') return btoa(utf8);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes = new TextEncoder().encode(value);
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const first = bytes[i];
    const second = bytes[i + 1] ?? 0;
    const third = bytes[i + 2] ?? 0;
    result += chars[first >> 2];
    result += chars[((first & 3) << 4) | (second >> 4)];
    result += i + 1 < bytes.length ? chars[((second & 15) << 2) | (third >> 6)] : '=';
    result += i + 2 < bytes.length ? chars[third & 63] : '=';
  }
  return result;
}

function decodeBase64(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9+/]/g, '');
  if (typeof atob === 'function') {
    const latin1 = atob(cleaned);
    return decodeURIComponent(latin1.split('').map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''));
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i += 4) {
    const first = chars.indexOf(cleaned[i]);
    const second = chars.indexOf(cleaned[i + 1]);
    const third = chars.indexOf(cleaned[i + 2]);
    const fourth = chars.indexOf(cleaned[i + 3]);
    bytes.push((first << 2) | (second >> 4));
    if (third !== -1) bytes.push(((second & 15) << 4) | (third >> 2));
    if (fourth !== -1) bytes.push(((third & 3) << 6) | fourth);
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function api(remote: Remote, path: string, token: string, options: RequestInit = {}): Promise<Response> {
  const headers = remote.provider === 'gitlab'
    ? { 'PRIVATE-TOKEN': token, 'Content-Type': 'application/json', ...(options.headers as Record<string, string>) }
    : { Authorization: `token ${token}`, 'Content-Type': 'application/json', ...(options.headers as Record<string, string>) };
  const prefix = remote.provider === 'gitlab' ? '/api/v4' : '/api/v1';
  return fetchWithTimeout(`${remote.baseUrl}${prefix}${path}`, { ...options, headers });
}

/** The server's own words for a refusal, when its answer has any. */
function serverMessage(body: string): string {
  try {
    const parsed = JSON.parse(body);
    const text = parsed.message ?? parsed.error_description ?? parsed.error;
    if (typeof text === 'string') return text;
  } catch {}
  return body.trim().slice(0, 200);
}

/** What a refused request most likely means, in words the person holding the phone can act on. */
export function explainStatus(provider: SyncProvider, status: number, body = ''): string {
  if (status === 401) return 'the server rejected the token (401). It may be mistyped, expired or revoked.';
  if (status === 404) return 'repository not found (404). Check the address, and that the token can see this repository.';
  // GitLab names a scope problem; every other 403 is about what the account may do.
  if (status === 403 && provider === 'gitlab' && body.includes('insufficient_scope')) {
    return 'the token is not allowed to do this (403). A GitLab token needs the "api" scope; read_repository and write_repository are not enough for the phone app.';
  }
  // GitLab's words for a token whose role may not write to the branch.
  if (status === 403 && provider === 'gitlab' && body.includes('not allowed to push into this branch')) {
    return 'the token may not write to this branch (403). Its role is too low, or the branch is protected: give the token the Maintainer role, or allow its role to push under Settings > Repository > Protected branches on GitLab.';
  }
  const said = serverMessage(body);
  if (status === 403) {
    const role = provider === 'gitlab' ? ' On GitLab, check the role of the token: Guest cannot read a private repository, and writing needs Developer or Maintainer.' : '';
    return `the server refused this (403${said ? `: ${said}` : ''}). The token or its account may not be allowed to read or change this repository.${role}`;
  }
  return `the server answered ${status}${said ? `: ${said}` : ''}.`;
}

async function refusal(remote: Remote, response: Response): Promise<string> {
  return explainStatus(remote.provider, response.status, await response.text().catch(() => ''));
}

function repositoryPath(remote: Remote): string {
  return remote.provider === 'gitlab' ? `/projects/${encodeURIComponent(remote.project)}` : `/repos/${remote.project}`;
}

/** The parts of a repository's own description that the app reads (GitLab's project, Gitea's repository). */
interface RepositoryInfo {
  default_branch?: string | null;
  permissions?: {
    project_access?: { access_level?: number } | null;
    group_access?: { access_level?: number } | null;
  } | null;
}

/** What the server says about the repository itself: its default branch, and what this token may do with it. */
async function describeRepository(remote: Remote, token: string): Promise<RepositoryInfo> {
  const response = await api(remote, repositoryPath(remote), token);
  if (!response.ok) throw new Error(`Could not read the repository: ${await refusal(remote, response)}`);
  return response.json();
}

async function branch(remote: Remote, token: string): Promise<string> {
  return (await describeRepository(remote, token)).default_branch ?? 'main';
}

const GITLAB_ROLES: Record<number, string> = { 5: 'Minimal Access', 10: 'Guest', 15: 'Planner', 20: 'Reporter', 30: 'Developer', 40: 'Maintainer', 50: 'Owner' };

/** The role a GitLab token has in a project: its own or the one its group gives it, whichever is higher. */
function gitlabRole(info: RepositoryInfo): number | null {
  const levels = [info.permissions?.project_access?.access_level, info.permissions?.group_access?.access_level]
    .filter((level): level is number => typeof level === 'number');
  return levels.length > 0 ? Math.max(...levels) : null;
}

/**
 * What stops a GitLab token from syncing this repository, or null when
 * nothing does. The "api" scope is not all a token needs. A project or group
 * access token also has a role, picked when it is created. Guest cannot read
 * a private repository at all, Reporter reads and cannot write, and Developer
 * cannot write to a protected branch, which the default branch is unless
 * someone changed that. Every one of them can read the project's
 * description, so before this check they all "connected" and then failed on
 * every sync (issue 51).
 *
 * GitLab answers the question itself: a branch says whether this token may
 * push to it. A repository with no commits has no branch to ask, so there
 * only a role that can never write is turned away.
 */
async function gitlabAccessProblem(remote: Remote, token: string, info: RepositoryInfo, ref: string): Promise<string | null> {
  const level = gitlabRole(info);
  const role = level === null ? null : GITLAB_ROLES[level] ?? null;
  const needs = 'Syncing needs the Maintainer role (Developer is enough when the branch is not protected). For a project or group access token the role is chosen when the token is created.';
  const response = await api(remote, `${repositoryPath(remote)}/repository/branches/${encodeURIComponent(ref)}`, token);
  if (response.status === 403) {
    return `This token may not read the files in this repository.${role ? ` It has the ${role} role.` : ''} ${needs}`;
  }
  const readOnly = `This token may read this repository but not write to ${response.ok ? `its branch "${ref}"` : 'it'}, so notes from the phone could not be saved there.`;
  if (response.ok) {
    const found = await response.json();
    if (found.can_push !== false) return null;
    if (level !== null && level >= 30 && found.protected) {
      return `${readOnly} The branch is protected and the token has the ${role} role: use a token with the Maintainer role, or allow ${role}s to push under Settings > Repository > Protected branches on GitLab.`;
    }
    return `${readOnly}${role ? ` It has the ${role} role.` : ''} ${needs}`;
  }
  if (level !== null && level < 30) return `${readOnly} It has the ${role ?? 'a low'} role. ${needs}`;
  return null;
}

/**
 * A tree request fails the same way for a repository that has no commits yet,
 * for a branch that is not there, and for a repository that is gone (GitLab:
 * 404 for all three; Gitea: "sha not found"). Only the first may be read as
 * "no files", so ask the repository itself which one it is.
 */
async function missingTree(remote: Remote, token: string, ref: string): Promise<null> {
  const response = await api(remote, repositoryPath(remote), token);
  if (!response.ok) throw new Error(`Failed to get repository tree: ${await refusal(remote, response)}`);
  const info = await response.json();
  if (remote.provider === 'gitlab' ? info.empty_repo === true : info.empty === true) return null;
  throw new Error(`Failed to get repository tree: the repository has no branch "${ref}". Disconnect it and connect it again in Settings, so the app picks up its default branch.`);
}

/** The files on the remote, or null when the repository has no commits yet. */
async function listFiles(remote: Remote, token: string, ref: string): Promise<RemoteFile[] | null> {
  if (remote.provider === 'gitlab') {
    const files: RemoteFile[] = [];
    for (let page = 1; ; page++) {
      const response = await api(remote, `/projects/${encodeURIComponent(remote.project)}/repository/tree?ref=${encodeURIComponent(ref)}&recursive=true&per_page=100&page=${page}`, token);
      if (response.status === 404 && page === 1) return missingTree(remote, token, ref);
      if (!response.ok) throw new Error(`Failed to get repository tree: ${await refusal(remote, response)}`);
      const items = await response.json();
      files.push(...items.filter((item: { type: string }) => item.type === 'blob').map((item: { path: string; id: string }) => ({ path: item.path, sha: item.id })));
      if (items.length < 100) break;
    }
    return files;
  }
  // Gitea/Forgejo send a recursive tree in pages (`truncated` until the last one). A cut-off listing would make
  // every note past the cut look deleted on the remote, so all pages are read, or the sync stops.
  const files: RemoteFile[] = [];
  for (let page = 1; page <= 200; page++) {
    const response = await api(remote, `/repos/${remote.project}/git/trees/${encodeURIComponent(ref)}?recursive=1&per_page=1000&page=${page}`, token);
    if (page === 1 && (response.status === 404 || response.status === 400)) return missingTree(remote, token, ref);
    if (!response.ok) throw new Error(`Failed to get repository tree: ${await refusal(remote, response)}`);
    const data = await response.json();
    const items: { type: string; path: string; sha: string }[] = data.tree ?? [];
    files.push(...items.filter((item) => item.type === 'blob').map((item) => ({ path: item.path, sha: item.sha })));
    if (!data.truncated) return files;
    if (items.length === 0) break;
  }
  throw new Error('The repository is too large to list; sync stopped so no note is lost');
}

/** GitLab's files API takes the path as one encoded segment; Gitea's contents API takes it as segments. */
function encodeFilePath(remote: Remote, path: string): string {
  return remote.provider === 'gitlab' ? encodeURIComponent(path) : path.split('/').map(encodeURIComponent).join('/');
}

async function readRemoteFile(remote: Remote, token: string, ref: string, path: string): Promise<{ content: string; sha?: string }> {
  const encodedPath = encodeFilePath(remote, path);
  if (remote.provider === 'gitlab') {
    const response = await api(remote, `/projects/${encodeURIComponent(remote.project)}/repository/files/${encodedPath}/raw?ref=${encodeURIComponent(ref)}`, token);
    if (!response.ok) throw new Error(`Failed to get file ${path}: ${response.status}`);
    return { content: await response.text() };
  }
  const response = await api(remote, `/repos/${remote.project}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`, token);
  if (!response.ok) throw new Error(`Failed to get file ${path}: ${response.status}`);
  const data = await response.json();
  return { content: decodeBase64(data.content), sha: data.sha };
}

/**
 * GitLab checks no sha on update or delete. This reads the file's current blob and last commit first: if the blob
 * is no longer `sha`, it changed since the listing and the write stops; otherwise its commit id goes with the
 * request (`last_commit_id`), so GitLab refuses it if the file changes in between.
 */
async function gitlabLastCommit(remote: Remote, token: string, ref: string, path: string, sha: string): Promise<string> {
  const response = await api(remote, `/projects/${encodeURIComponent(remote.project)}/repository/files/${encodeFilePath(remote, path)}?ref=${encodeURIComponent(ref)}`, token, { method: 'HEAD' });
  if (!response.ok) throw new Error(`Failed to check file ${path}: ${response.status}`);
  if (response.headers.get('x-gitlab-blob-id') !== sha) throw new Error(`${path} changed on the remote; it is merged on the next sync`);
  const commit = response.headers.get('x-gitlab-last-commit-id');
  if (!commit) throw new Error(`Failed to check file ${path}: no commit id`);
  return commit;
}

async function writeRemoteFile(remote: Remote, token: string, ref: string, path: string, content: string, sha?: string): Promise<void> {
  const encodedPath = encodeFilePath(remote, path);
  const message = 'Sync from Noteriv Mobile';
  if (remote.provider === 'gitlab') {
    const lastCommit = sha ? await gitlabLastCommit(remote, token, ref, path, sha) : undefined;
    const response = await api(remote, `/projects/${encodeURIComponent(remote.project)}/repository/files/${encodedPath}`, token, {
      method: sha ? 'PUT' : 'POST',
      body: JSON.stringify({ branch: ref, content, commit_message: message, encoding: 'text', ...(lastCommit ? { last_commit_id: lastCommit } : {}) }),
    });
    if (!response.ok) throw new Error(`Failed to write file ${path}: ${await refusal(remote, response)}`);
    return;
  }
  // Gitea/Forgejo create with POST and update with PUT (which requires the sha).
  const response = await api(remote, `/repos/${remote.project}/contents/${encodedPath}`, token, {
    method: sha ? 'PUT' : 'POST',
    body: JSON.stringify({ branch: ref, content: encodeBase64(content), message, ...(sha ? { sha } : {}) }),
  });
  if (!response.ok) throw new Error(`Failed to write file ${path}: ${await refusal(remote, response)}`);
}

export type RemoteCheck = { ok: true; branch: string } | { ok: false; problem: string };

/**
 * Asks the server about a GitLab or Gitea/Forgejo repository before anything
 * is saved. A remote that works comes back with its default branch, which is
 * the one to sync (not every repository calls it "main"). One that does not
 * comes back with what is wrong in a sentence. Without this a wrong address, a
 * wrong token, a token with too little scope and a token with too low a role
 * all looked the same: "connected", and nothing synced.
 */
export async function checkRemote(remoteUrl: string, token: string, hint?: SyncProvider): Promise<RemoteCheck> {
  const no = (problem: string): RemoteCheck => ({ ok: false, problem });
  if (hint === 'github' || detectProvider(remoteUrl) === 'github') return no('This is a GitHub address. Use "Connect GitHub" for it.');
  const remote = parseRemote(remoteUrl, hint);
  if (!remote) return no('That does not look like a repository address. Use the HTTPS clone URL, for example https://gitlab.com/you/notes.git');
  try {
    if (remote.provider === 'gitlab') {
      // Any GitLab token may read its own description, whatever its scopes.
      const self = await api(remote, '/personal_access_tokens/self', token);
      if (self.status === 401) return no(`Could not sign in: ${explainStatus('gitlab', 401)}`);
      if (self.ok) {
        const info = await self.json();
        if (!info.granular && Array.isArray(info.scopes) && !info.scopes.includes('api')) {
          return no(`This token has the scope${info.scopes.length === 1 ? '' : 's'} ${info.scopes.join(', ')}. The phone app talks to the GitLab API and needs a token with the "api" scope.`);
        }
      }
    }
    const info = await describeRepository(remote, token);
    const ref = info.default_branch ?? 'main';
    if (remote.provider === 'gitlab') {
      const problem = await gitlabAccessProblem(remote, token, info, ref);
      if (problem) return no(problem);
    }
    return { ok: true, branch: ref };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.startsWith('Could not read the repository')) return no(message);
    const plainHttp = remote.baseUrl.startsWith('http://') ? ' The address should start with https://.' : '';
    return no(`Could not reach ${remote.baseUrl} (${message}).${plainHttp} Check the address and the connection. If the server uses a certificate from a private authority, install that CA certificate on the phone first.`);
  }
}

/**
 * One line for the sync status row. With errors it leads with the first one
 * in full, because a bare count ("Errors: 2") gave nothing to act on.
 */
export function describeResult(result: SyncResult): string {
  const counts = `Pulled: ${result.pulled}, Pushed: ${result.pushed}`;
  if (result.errors.length === 0) return counts;
  const first = result.errors[0].replace(/^(Pull|Push) failed: /, '').replace(/\.$/, '');
  const more = result.errors.length > 1 ? ` (and ${result.errors.length - 1} more)` : '';
  return `Sync failed: ${first}${more}. ${counts}`;
}

const markdown = (path: string) => /\.(md|markdown)$/i.test(path) && !path.startsWith('.noteriv/');

async function deleteRemoteFile(remote: Remote, token: string, ref: string, path: string, sha: string): Promise<void> {
  const encodedPath = encodeFilePath(remote, path);
  const message = 'Sync from Noteriv Mobile';
  const response = remote.provider === 'gitlab'
    ? await api(remote, `/projects/${encodeURIComponent(remote.project)}/repository/files/${encodedPath}`, token, {
        method: 'DELETE',
        body: JSON.stringify({ branch: ref, commit_message: message, last_commit_id: await gitlabLastCommit(remote, token, ref, path, sha) }),
      })
    : await api(remote, `/repos/${remote.project}/contents/${encodedPath}`, token, {
        method: 'DELETE',
        body: JSON.stringify({ branch: ref, message, sha }),
      });
  if (!response.ok) throw new Error(`Failed to delete file ${path}: ${response.status} ${await response.text()}`);
}

/**
 * GitLab and Gitea/Forgejo, the same rules as GitHub (lib/github-sync.ts): both trees give each file's blob sha,
 * recorded at each agreement, so only notes whose sha moved are downloaded.
 */
async function pullOnce(vaultPath: string, token: string, remoteUrl: string, branchName?: string, hint?: SyncProvider): Promise<SyncResult> {
  const remote = parseRemote(remoteUrl, hint);
  if (!remote) return { pulled: 0, pushed: 0, errors: ['Unknown Git provider. Choose GitLab or Gitea/Forgejo for self-hosted remotes.'] };
  if (remote.provider === 'github') return GitHub.pull(vaultPath, token, remoteUrl, branchName);
  const result: SyncResult = { pulled: 0, pushed: 0, errors: [] };
  try {
    const ref = branchName || await branch(remote, token);
    const base = await loadSyncBase(vaultPath, remoteUrl, branchName);
    const shas = await loadSyncShas(vaultPath, remoteUrl, branchName);
    const listed = await listFiles(remote, token, ref);
    // A repository with no commits has nothing to give and has deleted nothing:
    // leave every local note alone and let push fill it.
    if (listed === null) return result;
    const files = listed.filter((file) => markdown(file.path));
    const paths = new Set(files.map((file) => file.path));
    // Apply remote deletions only to notes that haven't changed here since the last sync.
    for (const file of await FS.listAllMarkdownFiles(vaultPath)) {
      const path = vaultRelativePath(vaultPath, file.filePath);
      if (path.startsWith('.trash/') || !markdown(path) || paths.has(path)) continue;
      if (shouldDeleteLocal(await FS.readFile(file.filePath), base[path]) && FS.deleteFile(file.filePath)) {
        delete base[path];
        delete shas[path];
        result.pulled++;
      }
    }
    for (const file of files) {
      try {
        const localPath = vaultFileUri(vaultPath, file.path);
        const local = await FS.readFile(localPath);
        const unmoved = base[file.path] !== undefined && file.sha !== undefined && shas[file.path] === file.sha;
        // Unchanged on the remote since the last sync: an edit here is push's, and so is a deletion here.
        if (unmoved && (local !== null || FS.fileMissing(localPath))) continue;
        const remoteFile = await readRemoteFile(remote, token, ref, file.path);
        // Read again: the note may have been saved while the download was in flight.
        const current = await FS.readFile(localPath);
        const remoteHash = contentHash(remoteFile.content);
        // Deleted here, and the remote holds the agreed text (its sha was not recorded yet): push deletes it.
        if (current === null && base[file.path] === remoteHash && FS.fileMissing(localPath)) {
          if (file.sha) shas[file.path] = file.sha;
          continue;
        }
        switch (pullAction(current, remoteFile.content, base[file.path])) {
          case 'skip':
            base[file.path] = remoteHash;
            break;
          case 'take-remote':
            if (!FS.writeFile(localPath, remoteFile.content)) throw new Error('could not write the note');
            base[file.path] = remoteHash;
            result.pulled++;
            break;
          case 'keep-local':
            break;
          case 'conflict':
            // Both versions kept; with the remote's saved as a copy, push may upload this device's.
            if (!(await writeConflictCopy(vaultPath, file.path, remoteFile.content))) throw new Error('could not keep the remote version as a conflict copy');
            base[file.path] = remoteHash;
            result.pulled++;
            break;
        }
        if (file.sha) shas[file.path] = file.sha;
      } catch (error) { result.errors.push(`Pull ${file.path}: ${error instanceof Error ? error.message : String(error)}`); }
    }
    saveSyncBase(vaultPath, remoteUrl, branchName, base, shas);
  } catch (error) { result.errors.push(`Pull failed: ${error instanceof Error ? error.message : String(error)}`); }
  return result;
}

async function pushOnce(vaultPath: string, token: string, remoteUrl: string, branchName?: string, hint?: SyncProvider): Promise<SyncResult> {
  const remote = parseRemote(remoteUrl, hint);
  if (!remote) return { pulled: 0, pushed: 0, errors: ['Unknown Git provider. Choose GitLab or Gitea/Forgejo for self-hosted remotes.'] };
  if (remote.provider === 'github') return GitHub.push(vaultPath, token, remoteUrl, branchName);
  const result: SyncResult = { pulled: 0, pushed: 0, errors: [] };
  try {
    const ref = branchName || await branch(remote, token);
    const tree = await listFiles(remote, token, ref);
    // As in pull and on GitHub: a repository with no commits (null; new, or made again under the same address)
    // shares no history with this device, so every note here is uploaded.
    const base = tree ? await loadSyncBase(vaultPath, remoteUrl, branchName) : {};
    const shas = tree ? await loadSyncShas(vaultPath, remoteUrl, branchName) : {};
    const files = new Map((tree ?? []).map((file) => [file.path, file]));
    const localFiles = await FS.listAllMarkdownFiles(vaultPath);
    for (const file of localFiles) {
      const path = vaultRelativePath(vaultPath, file.filePath);
      if (!markdown(path)) continue;
      try {
        const content = await FS.readFile(file.filePath);
        if (content === null) continue;
        const hash = contentHash(content);
        // Not edited here since the last agreement: whatever the remote did is pull's to apply.
        if (base[path] === hash) continue;
        const existing = files.get(path);
        // The remote is still the agreed version when its sha has not moved; otherwise read it to compare.
        const unmoved = existing?.sha !== undefined && shas[path] === existing.sha && base[path] !== undefined;
        const remoteHash = !existing
          ? null
          : unmoved
            ? base[path]
            : contentHash((await readRemoteFile(remote, token, ref, path)).content);
        if (remoteHash === hash) {
          base[path] = hash;
          if (existing?.sha) shas[path] = existing.sha;
          continue;
        }
        // Writing over a remote edit made elsewhere would lose it; the next pull keeps both versions first.
        if (!mayUpload(hash, remoteHash, base[path])) continue;
        await writeRemoteFile(remote, token, ref, path, content, existing?.sha);
        base[path] = hash;
        // The new sha is not returned here; the next pull reads the note once, finds it equal and records it.
        delete shas[path];
        result.pushed++;
      } catch (error) { result.errors.push(`Push ${path}: ${error instanceof Error ? error.message : String(error)}`); }
    }

    // Notes deleted (or renamed away) here since the last agreement; checked one by one, as on GitHub.
    // Skipped after a failed upload: a rename whose new note did not go up must not take the old one down.
    const listed = new Set(localFiles.map((file) => vaultRelativePath(vaultPath, file.filePath)));
    if (listed.size > 0 && result.errors.length === 0) {
      for (const path of Object.keys(base)) {
        if (listed.has(path) || !markdown(path)) continue;
        if (!FS.fileMissing(vaultFileUri(vaultPath, path))) continue;
        const existing = files.get(path);
        try {
          if (existing) {
            // Edited elsewhere since (or its sha never recorded): the edit wins, and the next pull brings it back.
            if (existing.sha === undefined || shas[path] !== existing.sha) continue;
            await deleteRemoteFile(remote, token, ref, path, existing.sha);
            result.pushed++;
          }
          delete base[path];
          delete shas[path];
        } catch (error) { result.errors.push(`Delete ${path}: ${error instanceof Error ? error.message : String(error)}`); }
      }
    }
    saveSyncBase(vaultPath, remoteUrl, branchName, base, shas);
  } catch (error) { result.errors.push(`Push failed: ${error instanceof Error ? error.message : String(error)}`); }
  return result;
}

// --- One sync at a time, whoever starts it (the timers in AppContext, Settings) ---

export interface SyncHooks {
  /** Before a run: save the open note, so the sync sees what is on screen. */
  before?: () => void | Promise<void>;
  /** After a run: the open note may have changed on disk. */
  after?: (result: SyncResult) => void | Promise<void>;
}

let hooks: SyncHooks = {};
let queue: Promise<unknown> = Promise.resolve();

export function setSyncHooks(next: SyncHooks): void {
  hooks = next;
}

/** Runs `run` after any sync already going (two at once would overwrite each other's sync state). */
function serialized(run: () => Promise<SyncResult>): Promise<SyncResult> {
  const next = queue.then(async () => {
    await hooks.before?.();
    const result = await run();
    // The sync itself is done and saved; a failing check of the open note must not report it as failed.
    try {
      await hooks.after?.(result);
    } catch (error) {
      console.warn('[Noteriv] After-sync check failed:', error);
    }
    return result;
  });
  queue = next.catch(() => undefined);
  return next;
}

export function pull(vaultPath: string, token: string, remoteUrl: string, branchName?: string, hint?: SyncProvider): Promise<SyncResult> {
  return serialized(() => pullOnce(vaultPath, token, remoteUrl, branchName, hint));
}

export function push(vaultPath: string, token: string, remoteUrl: string, branchName?: string, hint?: SyncProvider): Promise<SyncResult> {
  return serialized(() => pushOnce(vaultPath, token, remoteUrl, branchName, hint));
}

export function sync(vaultPath: string, token: string, remote: string, branch?: string, hint?: SyncProvider): Promise<SyncResult> {
  return serialized(async () => {
    const pulled = await pullOnce(vaultPath, token, remote, branch, hint);
    const pushed = await pushOnce(vaultPath, token, remote, branch, hint);
    return { pulled: pulled.pulled, pushed: pushed.pushed, errors: [...pulled.errors, ...pushed.errors] };
  });
}

export function freshClone(vaultPath: string, token: string, remoteUrl: string, branch?: string, hint?: SyncProvider): Promise<SyncResult> {
  const remote = parseRemote(remoteUrl, hint);
  if (remote?.provider === 'github') return serialized(() => GitHub.freshClone(vaultPath, token, remoteUrl, branch));
  return Promise.resolve({ pulled: 0, pushed: 0, errors: ['Fresh Clone is currently available for GitHub remotes only. Use Sync Now for this provider.'] });
}
