---
title: Android App
order: 2
---

# Android App

Besides the web app installed to the home screen, Noteriv has an Android app. It works like the [desktop app](../desktop.md): **a vault is a folder on the phone**, with no account or server, and it syncs with a Git repository (GitHub, GitLab or Gitea/Forgejo), the same repository the web or desktop app can sync with, or with a folder on a WebDAV server.

There is no app store listing yet. The app is installed from an APK file.

## Installing

1. Download `noteriv-<version>.apk` from a [GitHub release](https://github.com/covuaduongsinh/Noteriv/releases) named "Noteriv Android …".
2. Open it on the phone. Android asks to allow installing apps from this source (the browser or the file manager) the first time.
3. Install. Later versions install over it and keep your vaults.

Every release is signed with the same Noteriv key, so an update installs over the previous version. A build signed differently (for example a debug build you made yourself) must be uninstalled first, which removes its vaults from the phone. Sync them before that.

## First start

The setup screen asks for a vault name and, optionally, connects it to GitHub: pick an existing repository or create a new one. A new vault can start with the **getting started notes** (on by default). They are added when the vault has no sync or a new repository, not when you connect an existing one.

GitLab and Gitea/Forgejo are set up afterwards in **Settings → Git Sync**, with the repository address and an access token. A WebDAV server is set up in **Settings → WebDAV Sync**.

## Git sync

- For a vault connected to a repository, sync runs when the vault opens, every minute while the app is open, and from **Settings → Git Sync → Sync Now**.
- A note edited on both sides keeps both versions: yours stays in place, the other one is saved next to it as `name (conflict 2026-10-26 0930).md`, the same name the web and desktop apps use, so the web app lists it as a conflict.
- Deleting or renaming a note on the phone deletes or renames it in the repository too, unless someone edited it there in the meantime: then the edit wins and the note comes back.
- Notes deleted from the notes list go to **Trash** (folders too) and can be restored from there.
- Only notes (`.md`) are synced through Git. Images and other attachments are not, yet ([WebDAV sync](#webdav-sync) carries them).
- A repository with no commits yet (new, or made again under the same address) is filled with the notes on the phone; nothing on the phone is deleted because of it.

### Connecting GitLab, Gitea or Forgejo

1. Open **Settings → Git Sync**. The form is under the **Connect GitHub** button.
2. Choose **GitLab** or **Gitea / Forgejo**. This tells the app which API to use, so a server of your own works even when its name does not contain "gitlab", "gitea" or "forgejo".
3. Enter the HTTPS clone address of the repository, for example `https://gitlab.com/you/notes.git` or `https://git.example.com/group/subgroup/notes.git`. The `.git` ending is optional. An SSH address (`git@host:you/notes.git`) is read as `https://host/you/notes`: the phone has no SSH.
4. Enter an access token, then save.

Before anything is saved the app asks the server about the repository. If the address, the token, its scope or its role is wrong, the reason is shown under the form and nothing is saved. The app syncs the repository's default branch, whatever it is called.

### Access tokens

| Host | Token |
|---|---|
| GitHub | A personal access token with the `repo` scope (classic), or a fine-grained token with read and write access to the repository's contents |
| GitLab | A token with the **`api`** scope. `read_repository` and `write_repository` (what the desktop app's `git` needs) are not enough: the phone uses the GitLab REST API, which refuses them with `403`. A project or group access token also has a **role**: Guest cannot read a private repository, Reporter cannot write, and Developer cannot write to a protected branch, which a new project's default branch is. Use the **Maintainer** role, or Developer when the branch is not protected |
| Gitea / Forgejo | An access token (**Settings → Applications**) with read and write access to repositories |

## WebDAV sync

A vault can sync with a folder on a WebDAV server: Nextcloud, ownCloud, a NAS, or any other server that speaks WebDAV. The phone keeps the same layout on the server as the desktop app's WebDAV sync, so a phone and a computer can share one remote folder.

1. Open **Settings → WebDAV Sync**.
2. Enter the server address (for Nextcloud: `https://cloud.example.com/remote.php/dav/files/your-name`), the username and the password. Where the server offers app passwords, use one.
3. Enter the remote folder, for example `/Noteriv`. To share notes with the desktop app, use the same address and folder as on the computer.
4. Tap **Save & Sync**.

Before anything is saved the app asks the server; if something is wrong, the reason is shown under the form. A remote folder that does not exist yet is created. The password is kept in Android's keystore, like the Git tokens.

- **What syncs:** notes and other text files (`.md`, `.txt`, `.canvas`, `.drawing`, `.json`, `.csv` and the like), images and PDFs. Other files are left alone on both sides. `.noteriv/` and `.trash/` are never synced.
- **When:** when the vault opens, once a minute while the app is open, when the app leaves the foreground and when it comes back, and from **Sync Now**. A server that cannot be reached is tried again a minute later.
- **Changes on both sides:** the newer version keeps the name, and the other is kept beside it as `Note (conflict 2026-11-21 14-30-05).md`, on the phone and on the server.
- **Deletions:** a note deleted on another device goes to the phone's **Trash**. A note edited on one device and deleted on another is kept. The first sync deletes nothing, and a vault that suddenly looks empty never empties the server.
- **Not yet:** a remote folder the desktop app encrypted cannot be read (the app says "This remote folder is encrypted" and syncs nothing); a server that answers with a redirect is not followed (enter the address it points to instead); two vaults on the phone cannot share one remote folder.

A vault can be connected to Git and to WebDAV at once, but it is simpler to use one of the two for a vault.

### Client certificates

Some servers ask the device for a certificate of its own (mutual TLS). In **Settings → WebDAV Sync**, the **Client certificate** row opens Android's list of installed certificates; pick the one for this server. Install it first under **Settings → Security → Encryption & credentials → Install a certificate → VPN & app user certificate** (the path differs a little between manufacturers). For a vault already connected, the same row changes or removes the certificate and syncs at once, to show whether the server accepts it.

## Your own server and certificates

- The address has to start with `https://`. The app does not make plain `http://` connections.
- A certificate from a public authority (Let's Encrypt, for example) needs nothing extra.
- A server whose certificate is signed by a private or company authority must be trusted by the phone first: install the authority's CA certificate under **Settings → Security → Encryption & credentials → Install a certificate → CA certificate**. Noteriv trusts the authorities you install this way; it never skips the certificate check.

## Troubleshooting sync

| Message | What to do |
|---|---|
| "the server rejected the token (401)" | The token is mistyped, expired or revoked. |
| "the token is not allowed to do this (403)" on GitLab | The token lacks the `api` scope. Create a new one with `api`. |
| "the token may not write to this branch (403)", or a role named under the form | Use a token with the Maintainer role, or allow its role to push under **Settings → Repository → Protected branches** on GitLab. |
| "repository not found (404)" | Check the address, and that the token's account can see the repository. |
| "the repository has no branch ..." | The default branch changed since the vault was connected. Disconnect and connect it again. |
| "Could not reach ..." | The server did not answer, the address is not `https://`, or its certificate is not trusted by the phone (see above). |
| "The server rejected the username or password (HTTP 401)" (WebDAV) | Check both. On Nextcloud with two-factor sign-in, use an app password. |
| "This remote folder is encrypted" (WebDAV) | Use a remote folder the desktop app did not encrypt. |

## Quick note

Tap the ⚡ button at the top of the notes list, or press and hold the app icon and choose **Quick note**. Type, then **Save**: the note goes into the **Inbox** folder (change the folder below the text box), named after its first line, as on the web.

## Language

The app follows the phone's language (English or Vietnamese). **Settings → General → Language** chooses one explicitly.

## Core plugins

**Settings → Core plugins** turns the built-in plugins on or off for the vault, with the same list as the web and desktop apps. Some have no phone version yet (canvas, drawing, PDF viewer, vault insights, audio recorder, views, footnotes, unique note): the switch is kept and applies when the feature arrives.

## Not on the phone yet

Canvas and drawing, PDF viewing, audio recording, real-time collaboration, attachments in Git sync, encrypted WebDAV folders, and iPhone.
