const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const REPO_PATTERN = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const TRUSTED_GITHUB_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'raw.githubusercontent.com',
]);

function isTrustedGitHubUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return TRUSTED_GITHUB_HOSTS.has(host) || host.endsWith('.githubusercontent.com');
  } catch {
    return false;
  }
}

function compareSemver(a, b) {
  const pa = String(a || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    stream.on('error', reject);
  });
}

function httpsGetJson(url, headers = {}, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Too many redirects'));
    if (!isTrustedGitHubUrl(url)) return reject(new Error(`Blocked untrusted update URL: ${url}`));
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'GLORYFLOW-AI-Updater/1.0',
          Accept: 'application/vnd.github+json',
          ...headers,
        },
        timeout: 15000,
      },
      (res) => {
        if (
          res.statusCode &&
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location
        ) {
          res.resume();
          const nextHeaders = { ...headers };
          // Strip GitHub auth header when redirected to signed S3/CDN download URL
          try {
            const nextHost = new URL(res.headers.location).hostname.toLowerCase();
            if (nextHost !== 'api.github.com' && nextHost !== 'github.com') {
              delete nextHeaders.Authorization;
            }
          } catch {
            delete nextHeaders.Authorization;
          }
          resolve(httpsGetJson(res.headers.location, nextHeaders, redirects + 1));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
          if (body.length > 2 * 1024 * 1024) {
            req.destroy(new Error('Update manifest exceeded size limit'));
          }
        });
        res.on('end', () => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            const err = new Error(`GitHub returned HTTP ${res.statusCode || 0}`);
            err.statusCode = res.statusCode || 0;
            err.responseBody = body.slice(0, 300);
            reject(err);
            return;
          }
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(new Error(`Invalid JSON from update server: ${e.message}`));
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Update check timed out')));
    req.on('error', reject);
  });
}

function downloadFileWithProgress(url, destPath, headers = {}, onChunk = null, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) return reject(new Error('Too many redirects while downloading update'));
    if (!isTrustedGitHubUrl(url)) {
      return reject(new Error(`Blocked untrusted download URL: ${url}`));
    }

    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'GLORYFLOW-AI-Updater/1.0',
          ...headers,
        },
        timeout: 45000,
      },
      (res) => {
        if (
          res.statusCode &&
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location
        ) {
          res.resume();
          const nextHeaders = { ...headers };
          try {
            const nextHost = new URL(res.headers.location).hostname.toLowerCase();
            if (nextHost !== 'api.github.com' && nextHost !== 'github.com') {
              delete nextHeaders.Authorization;
              delete nextHeaders.Accept;
            }
          } catch {
            delete nextHeaders.Authorization;
            delete nextHeaders.Accept;
          }
          resolve(
            downloadFileWithProgress(
              res.headers.location,
              destPath,
              nextHeaders,
              onChunk,
              redirects + 1
            )
          );
          return;
        }

        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          reject(new Error(`Download failed with HTTP ${res.statusCode || 0}`));
          return;
        }

        const totalBytes = Number.parseInt(res.headers['content-length'] || '0', 10) || 0;
        let receivedBytes = 0;
        const out = fs.createWriteStream(destPath);
        res.on('data', (chunk) => {
          receivedBytes += chunk.length;
          if (typeof onChunk === 'function') {
            onChunk(chunk.length, receivedBytes, totalBytes);
          }
        });
        res.pipe(out);
        out.on('finish', () => {
          out.close(() => resolve({ bytes: receivedBytes }));
        });
        out.on('error', (err) => {
          try {
            fs.unlinkSync(destPath);
          } catch {
            // ignore
          }
          reject(err);
        });
        res.on('error', (err) => {
          out.destroy();
          reject(err);
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Update download timed out')));
    req.on('error', reject);
  });
}

function createDesktopUpdater({ appRoot, userDataDir, onStateChange, onBeforeQuitForInstall }) {
  const configPath = path.join(userDataDir, 'updater-config.json');

  function readBuildInfo() {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
      const build = pkg.gloryflowBuild || {};
      const version = String(build.version || pkg.version || '1.0.0');
      const buildNumber =
        typeof build.buildNumber === 'number' && Number.isFinite(build.buildNumber)
          ? build.buildNumber
          : Number.parseInt(version.split('.')[2] || '0', 10) || 0;
      return {
        version,
        buildNumber,
        repo: typeof build.repo === 'string' ? build.repo.trim() : '',
        commitSha: typeof build.commitSha === 'string' ? build.commitSha.trim() : '',
        builtAt: typeof build.builtAt === 'string' ? build.builtAt : '',
      };
    } catch {
      return { version: '1.0.0', buildNumber: 0, repo: '', commitSha: '', builtAt: '' };
    }
  }

  function loadUserConfig() {
    try {
      if (!fs.existsSync(configPath)) return { repoOverride: '', githubToken: '' };
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return {
        repoOverride: typeof parsed.repoOverride === 'string' ? parsed.repoOverride.trim() : '',
        githubToken: typeof parsed.githubToken === 'string' ? parsed.githubToken.trim() : '',
      };
    } catch {
      return { repoOverride: '', githubToken: '' };
    }
  }

  function saveUserConfig(patch) {
    const current = loadUserConfig();
    const next = { ...current };
    if (patch && typeof patch.repoOverride === 'string') {
      const cleaned = patch.repoOverride
        .trim()
        .replace(/^https?:\/\/github\.com\//i, '')
        .replace(/\.git$/i, '')
        .replace(/^\/+|\/+$/g, '');
      if (cleaned && !REPO_PATTERN.test(cleaned)) {
        return { ok: false, error: 'Repository must look like username/repo-name.' };
      }
      next.repoOverride = cleaned;
    }
    if (patch && typeof patch.githubToken === 'string') {
      next.githubToken = patch.githubToken.trim();
    }
    try {
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(configPath, JSON.stringify(next, null, 2), 'utf8');
    } catch (err) {
      return { ok: false, error: err.message || 'Could not save updater settings.' };
    }
    updateState({
      repo: getEffectiveRepo(),
      hasGithubToken: Boolean(next.githubToken),
    });
    return { ok: true, state: getState() };
  }

  const buildInfo = readBuildInfo();

  function getEffectiveRepo() {
    const cfg = loadUserConfig();
    return cfg.repoOverride || buildInfo.repo || '';
  }

  let latestReleasePlan = null;
  let activeInstallPromise = null;

  let state = {
    status: 'idle', // idle | checking | available | up_to_date | downloading | verifying | installing | offline | error
    currentVersion: buildInfo.version,
    currentBuildNumber: buildInfo.buildNumber,
    latestVersion: null,
    latestBuildNumber: null,
    releaseTag: null,
    releaseNotes: null,
    publishedAt: null,
    releaseUrl: null,
    repo: getEffectiveRepo(),
    hasGithubToken: Boolean(loadUserConfig().githubToken),
    progressPercent: 0,
    downloadedMB: 0,
    totalMB: 0,
    currentFile: null,
    message: 'Ready to check GitHub Releases for updates.',
    error: null,
    lastCheckedAt: null,
  };

  function getState() {
    return { ...state };
  }

  function updateState(patch) {
    state = { ...state, ...patch };
    if (typeof onStateChange === 'function') {
      try {
        onStateChange(getState());
      } catch {
        // ignore listener errors
      }
    }
    return getState();
  }

  async function checkForUpdates({ silent = false } = {}) {
    if (state.status === 'downloading' || state.status === 'verifying' || state.status === 'installing') {
      return getState();
    }
    const repo = getEffectiveRepo();
    const cfg = loadUserConfig();
    if (!repo || !REPO_PATTERN.test(repo)) {
      return updateState({
        status: silent ? 'idle' : 'error',
        repo: '',
        error: silent
          ? null
          : 'GitHub repository is not set yet. Build from GitHub once or enter your username/repo in Settings.',
        message: 'Waiting for GitHub repository configuration.',
        lastCheckedAt: new Date().toISOString(),
      });
    }

    updateState({
      status: 'checking',
      repo,
      hasGithubToken: Boolean(cfg.githubToken),
      error: null,
      message: `Checking ${repo} for newer builds…`,
    });

    const authHeaders = cfg.githubToken ? { Authorization: `Bearer ${cfg.githubToken}` } : {};

    try {
      const release = await httpsGetJson(
        `https://api.github.com/repos/${repo}/releases/latest`,
        authHeaders
      );
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const manifestAsset = assets.find((a) => a && a.name === 'update-manifest.json');

      let manifest = null;
      if (manifestAsset) {
        try {
          const manifestUrl = cfg.githubToken
            ? manifestAsset.url
            : manifestAsset.browser_download_url;
          manifest = await httpsGetJson(manifestUrl, {
            ...authHeaders,
            Accept: cfg.githubToken ? 'application/octet-stream' : 'application/json',
          });
        } catch {
          manifest = null;
        }
      }

      const remoteTag = String(release.tag_name || (manifest && manifest.tag) || '').trim();
      const remoteVersion = String(
        (manifest && manifest.version) || remoteTag.replace(/^v/i, '') || '0.0.0'
      ).trim();
      const remoteBuildNumber =
        manifest && typeof manifest.buildNumber === 'number'
          ? manifest.buildNumber
          : Number.parseInt(remoteVersion.split('.')[2] || '0', 10) || 0;

      // Match every required installer file (.exe + any disk-spanning .bin slices)
      const manifestFiles =
        manifest && Array.isArray(manifest.files) && manifest.files.length > 0
          ? manifest.files
          : assets
              .filter((a) => a && /\.(exe|bin)$/i.test(a.name || ''))
              .map((a) => ({ name: a.name, size: a.size || 0, sha256: null }));

      const resolvedFiles = [];
      for (const mf of manifestFiles) {
        const asset = assets.find((a) => a && a.name === mf.name);
        if (!asset) continue;
        resolvedFiles.push({
          name: mf.name,
          size: Number(mf.size || asset.size || 0),
          sha256: typeof mf.sha256 === 'string' && mf.sha256.length === 64 ? mf.sha256.toLowerCase() : null,
          downloadUrl: cfg.githubToken ? asset.url : asset.browser_download_url,
          useOctetStream: Boolean(cfg.githubToken),
        });
      }

      const installerFileName =
        (manifest && manifest.installerFile) ||
        (resolvedFiles.find((f) => /\.exe$/i.test(f.name)) || {}).name ||
        null;

      const isNewer =
        (remoteBuildNumber > 0 && remoteBuildNumber > buildInfo.buildNumber) ||
        compareSemver(remoteVersion, buildInfo.version) > 0;

      const totalBytes = resolvedFiles.reduce((sum, f) => sum + (f.size || 0), 0);
      const totalMB = Math.round((totalBytes / (1024 * 1024)) * 10) / 10;

      if (isNewer && installerFileName && resolvedFiles.length > 0) {
        latestReleasePlan = {
          version: remoteVersion,
          buildNumber: remoteBuildNumber,
          tag: remoteTag || `v${remoteVersion}`,
          installerFileName,
          files: resolvedFiles,
          totalBytes,
        };
        return updateState({
          status: 'available',
          latestVersion: remoteVersion,
          latestBuildNumber: remoteBuildNumber,
          releaseTag: remoteTag || `v${remoteVersion}`,
          releaseNotes:
            (manifest && manifest.releaseNotes) ||
            String(release.body || release.name || '').slice(0, 320),
          publishedAt: release.published_at || (manifest && manifest.publishedAt) || null,
          releaseUrl: release.html_url || `https://github.com/${repo}/releases/latest`,
          totalMB,
          progressPercent: 0,
          downloadedMB: 0,
          message: `Update v${remoteVersion} is ready to install (${totalMB || '?'} MB).`,
          error: null,
          lastCheckedAt: new Date().toISOString(),
        });
      }

      latestReleasePlan = null;
      return updateState({
        status: 'up_to_date',
        latestVersion: remoteVersion || buildInfo.version,
        latestBuildNumber: remoteBuildNumber || buildInfo.buildNumber,
        releaseTag: remoteTag || `v${buildInfo.version}`,
        releaseNotes: (manifest && manifest.releaseNotes) || null,
        publishedAt: release.published_at || null,
        releaseUrl: release.html_url || `https://github.com/${repo}/releases`,
        message: `GLORYFLOW AI v${buildInfo.version} is up to date.`,
        error: null,
        lastCheckedAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      const isNetworkOffline =
        /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|ECONNRESET|ENETUNREACH|timed out|socket hang up/i.test(
          msg
        );
      if (isNetworkOffline) {
        return updateState({
          status: 'offline',
          error: null,
          message: 'Offline mode — connect to the internet to check for updates.',
          lastCheckedAt: new Date().toISOString(),
        });
      }
      if (err && err.statusCode === 404) {
        return updateState({
          status: silent ? 'idle' : 'error',
          error: silent
            ? null
            : 'No GitHub Release found yet (or repository is private — add a GitHub read token in Settings or make the repo public).',
          message: 'No published release found on GitHub yet.',
          lastCheckedAt: new Date().toISOString(),
        });
      }
      return updateState({
        status: silent ? 'idle' : 'error',
        error: silent ? null : `Update check failed: ${msg}`,
        message: 'Could not check for updates right now.',
        lastCheckedAt: new Date().toISOString(),
      });
    }
  }

  async function installUpdate() {
    if (activeInstallPromise) return activeInstallPromise;

    activeInstallPromise = (async () => {
      if (process.platform !== 'win32') {
        return updateState({
          status: 'error',
          error: '1-click installer updates run on the Windows desktop app.',
          message: 'Windows desktop required for automatic install.',
        });
      }
      if (!latestReleasePlan) {
        await checkForUpdates({ silent: false });
      }
      if (!latestReleasePlan || !latestReleasePlan.files.length) {
        return getState();
      }

      const plan = latestReleasePlan;
      const cfg = loadUserConfig();
      const authHeaders = cfg.githubToken ? { Authorization: `Bearer ${cfg.githubToken}` } : {};
      const safeTag = plan.tag.replace(/[^a-zA-Z0-9._-]/g, '');
      const tempDir = path.join(os.tmpdir(), `gloryflow-update-${safeTag || Date.now()}`);

      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
        fs.mkdirSync(tempDir, { recursive: true });

        const grandTotalBytes = Math.max(1, plan.totalBytes);
        let completedBytesBeforeCurrent = 0;
        let lastEmitAt = 0;

        for (let idx = 0; idx < plan.files.length; idx++) {
          const fileSpec = plan.files[idx];
          const safeFileName = path.basename(fileSpec.name);
          const destPath = path.join(tempDir, safeFileName);

          updateState({
            status: 'downloading',
            currentFile: safeFileName,
            message: `Downloading ${safeFileName} (${idx + 1}/${plan.files.length})…`,
            error: null,
          });

          const dlHeaders = {
            ...authHeaders,
            ...(fileSpec.useOctetStream ? { Accept: 'application/octet-stream' } : {}),
          };

          const dlRes = await downloadFileWithProgress(
            fileSpec.downloadUrl,
            destPath,
            dlHeaders,
            (_chunkLen, fileReceived) => {
              const now = Date.now();
              if (now - lastEmitAt < 180) return;
              lastEmitAt = now;
              const totalDownloaded = completedBytesBeforeCurrent + fileReceived;
              const pct = Math.min(99, Math.round((totalDownloaded / grandTotalBytes) * 100));
              updateState({
                status: 'downloading',
                progressPercent: pct,
                downloadedMB: Math.round((totalDownloaded / (1024 * 1024)) * 10) / 10,
                totalMB: Math.round((grandTotalBytes / (1024 * 1024)) * 10) / 10,
                currentFile: safeFileName,
                message: `Downloading update v${plan.version}… ${pct}%`,
              });
            }
          );

          completedBytesBeforeCurrent += dlRes.bytes;
        }

        // Verify SHA-256 checksum for every downloaded file before executing anything
        updateState({
          status: 'verifying',
          progressPercent: 100,
          message: 'Verifying SHA-256 integrity of update package…',
        });

        for (const fileSpec of plan.files) {
          const destPath = path.join(tempDir, path.basename(fileSpec.name));
          if (!fs.existsSync(destPath)) {
            throw new Error(`Missing downloaded update file: ${fileSpec.name}`);
          }
          if (fileSpec.sha256) {
            const actualHash = await sha256File(destPath);
            if (actualHash !== fileSpec.sha256) {
              throw new Error(
                `Security check failed: ${fileSpec.name} checksum mismatch. Update aborted.`
              );
            }
          }
        }

        const installerPath = path.join(tempDir, path.basename(plan.installerFileName));
        if (!fs.existsSync(installerPath)) {
          throw new Error('Downloaded installer executable was not found.');
        }

        updateState({
          status: 'installing',
          progressPercent: 100,
          message: `Installing v${plan.version} — GLORYFLOW AI will restart automatically…`,
        });

        // Launch Inno Setup silently so it updates in place and automatically relaunches GLORYFLOW AI
        const child = spawn(
          installerPath,
          ['/SILENT', '/SUPPRESSMSGBOXES', '/CLOSEAPPLICATIONS', '/RESTARTAPPLICATIONS', '/NORESTART'],
          {
            cwd: tempDir,
            detached: true,
            shell: false,
            stdio: 'ignore',
          }
        );
        child.unref();

        setTimeout(() => {
          if (typeof onBeforeQuitForInstall === 'function') {
            onBeforeQuitForInstall();
          }
        }, 650);

        return getState();
      } catch (err) {
        try {
          fs.rmSync(tempDir, { recursive: true, force: true });
        } catch {
          // ignore temp cleanup error
        }
        const msg = err && err.message ? err.message : String(err);
        return updateState({
          status: 'error',
          progressPercent: 0,
          error: `Update failed: ${msg}`,
          message: 'Update could not be completed.',
        });
      } finally {
        activeInstallPromise = null;
      }
    })();

    return activeInstallPromise;
  }

  return {
    getState,
    checkForUpdates,
    installUpdate,
    saveUserConfig,
  };
}

module.exports = {
  createDesktopUpdater,
  compareSemver,
  isTrustedGitHubUrl,
};
