const fs = require('fs');
const path = require('path');

const pkgPath = path.resolve(process.cwd(), 'package.json');
const orig = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

const runtimeDeps = {};
for (const key of ['@google/genai', 'dotenv', 'express', 'ws']) {
  if (orig.dependencies && orig.dependencies[key]) {
    runtimeDeps[key] = orig.dependencies[key];
  }
}

const cleanPkg = {
  name: 'gloryflow-ai',
  private: true,
  version: '1.0.0',
  description: 'GLORYFLOW AI - Autonomous Sanctuary Media Director',
  author: 'GLORYFLOW AI',
  main: 'desktop/main.cjs',
  type: 'module',
  dependencies: runtimeDeps,
  devDependencies: {},
};

fs.writeFileSync(pkgPath, JSON.stringify(cleanPkg, null, 2) + '\n', 'utf8');
console.log('[CI] Prepared clean runtime package.json with dependencies:', Object.keys(runtimeDeps).join(', '));
