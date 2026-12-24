const fs = require('fs');
const path = require('path');

const pkgPath = path.resolve(process.cwd(), 'package.json');
const orig = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

const runtimeDeps = {};
for (const key of ['@google/genai', '@huggingface/transformers', 'dotenv', 'express', 'ws']) {
  if (orig.dependencies && orig.dependencies[key]) {
    runtimeDeps[key] = orig.dependencies[key];
  }
}

const rawRunNum = Number.parseInt(process.env.GITHUB_RUN_NUMBER || '0', 10);
const buildNumber = Number.isFinite(rawRunNum) && rawRunNum > 0 ? rawRunNum : 0;
const appVersion = buildNumber > 0 ? `1.0.${buildNumber}` : '1.0.0';
const githubRepo = (process.env.GITHUB_REPOSITORY || '').trim();
const commitSha = (process.env.GITHUB_SHA || '').trim().slice(0, 7);

const cleanPkg = {
  name: 'gloryflow-ai',
  private: true,
  version: appVersion,
  description: 'GLORYFLOW AI - Autonomous Sanctuary Media Director',
  author: 'GLORYFLOW AI',
  main: 'desktop/main.cjs',
  type: 'module',
  gloryflowBuild: {
    version: appVersion,
    buildNumber,
    repo: githubRepo,
    commitSha,
    builtAt: new Date().toISOString(),
  },
  dependencies: runtimeDeps,
  devDependencies: {},
};

fs.writeFileSync(pkgPath, JSON.stringify(cleanPkg, null, 2) + '\n', 'utf8');
console.log(
  `[CI] Prepared clean runtime package.json v${appVersion} (repo=${githubRepo || 'local'}) with dependencies:`,
  Object.keys(runtimeDeps).join(', ')
);
