import fs from 'fs';
import path from 'path';
import { pipeline, env } from '@huggingface/transformers';

const CACHE_DIR = path.resolve(process.cwd(), 'data', 'whisper-models');
const MODELS = ['onnx-community/whisper-tiny.en', 'onnx-community/whisper-base.en'];

function isComplete(repoId) {
  const dir = path.join(CACHE_DIR, ...repoId.split('/'));
  const onnxDir = path.join(dir, 'onnx');
  if (!fs.existsSync(dir) || !fs.existsSync(onnxDir)) return false;
  if (!fs.existsSync(path.join(dir, 'config.json'))) return false;
  if (!fs.existsSync(path.join(dir, 'tokenizer.json')) && !fs.existsSync(path.join(dir, 'tokenizer_config.json'))) {
    return false;
  }
  const files = fs.readdirSync(onnxDir).filter((f) => f.endsWith('.onnx'));
  return files.some((f) => f.startsWith('encoder')) && files.some((f) => f.startsWith('decoder'));
}

async function main() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  env.cacheDir = CACHE_DIR;
  env.localModelPath = CACHE_DIR;
  env.allowLocalModels = true;
  env.allowRemoteModels = true;

  for (const repoId of MODELS) {
    if (isComplete(repoId)) {
      console.log(`[GLORYFLOW] Bundled Whisper model already present: ${repoId}`);
      continue;
    }
    console.log(`[GLORYFLOW] Downloading bundled offline Whisper model (${repoId}) into data/whisper-models...`);
    const pipe = await pipeline('automatic-speech-recognition', repoId, {
      dtype: 'q8',
      local_files_only: false,
    });
    if (typeof pipe?.dispose === 'function') {
      await pipe.dispose().catch(() => {});
    }
    if (!isComplete(repoId)) {
      throw new Error(`Bundled Whisper model verification failed for ${repoId}`);
    }
    console.log(`[GLORYFLOW] Verified bundled Whisper model: ${repoId}`);
  }
}

main().catch((err) => {
  console.error('[GLORYFLOW] Failed to ensure bundled offline Whisper models:', err);
  process.exit(1);
});
