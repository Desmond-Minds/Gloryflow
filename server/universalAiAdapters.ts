import type { AiFunctionSlot } from '../shared/types.ts';
import {
  getProviderDefinition,
  redactSecrets,
  universalAiVault,
  type ResolvedProviderKeyForExecution,
} from './universalAiRegistry.ts';

/**
 * Modular Text Generation Adapter supporting OpenAI-compatible (OpenAI, Groq, Mistral, OpenRouter,
 * Together, Fireworks, DeepSeek, xAI, Perplexity, Custom), Google Gemini, and Anthropic Claude.
 * Automatically fails over across eligible verified vault providers according to administrator priority.
 */
export async function invokeUniversalText(params: {
  fn: Exclude<AiFunctionSlot, 'transcription' | 'live_audio' | 'image_generation'>;
  systemPrompt?: string;
  userPrompt: string;
  jsonMode?: boolean;
  maxTokens?: number;
}): Promise<{
  ok: boolean;
  text: string;
  providerId?: string;
  modelId?: string;
  keyLabel?: string;
  latencyMs: number;
  error?: string;
}> {
  const candidates = universalAiVault.getEligibleProvidersForFunction(params.fn);
  if (candidates.length === 0) {
    return { ok: false, text: '', latencyMs: 0, error: 'No eligible vault provider configured for this task.' };
  }

  let lastError = 'All eligible vault providers failed.';
  for (const cand of candidates) {
    const start = Date.now();
    try {
      const text = await callSingleTextProvider(cand, params);
      const latencyMs = Math.max(1, Date.now() - start);
      universalAiVault.recordExecutionOutcome(cand.keyId, true, latencyMs);
      return {
        ok: true,
        text,
        providerId: cand.providerId,
        modelId: cand.modelId,
        keyLabel: cand.label,
        latencyMs,
      };
    } catch (err) {
      const latencyMs = Math.max(1, Date.now() - start);
      const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err), [cand.apiKey]);
      universalAiVault.recordExecutionOutcome(cand.keyId, false, latencyMs, safeMsg);
      lastError = `${cand.label}: ${safeMsg}`;
    }
  }

  return { ok: false, text: '', latencyMs: 0, error: lastError };
}

async function callSingleTextProvider(
  cand: ResolvedProviderKeyForExecution,
  params: { systemPrompt?: string; userPrompt: string; jsonMode?: boolean; maxTokens?: number }
): Promise<string> {
  const def = getProviderDefinition(cand.providerId);
  const maxTokens = params.maxTokens ?? 1200;

  if (def.apiStyle === 'gemini') {
    const resp = await fetch(
      `${cand.baseUrl}/models/${encodeURIComponent(cand.modelId)}:generateContent?key=${encodeURIComponent(cand.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(18_000),
        body: JSON.stringify({
          ...(params.systemPrompt ? { systemInstruction: { parts: [{ text: params.systemPrompt }] } } : {}),
          contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
          generationConfig: {
            maxOutputTokens: maxTokens,
            ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
          },
        }),
      }
    );
    if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`);
    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const txt = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    if (!txt.trim()) throw new Error('Empty response from Gemini');
    return txt.trim();
  }

  if (def.apiStyle === 'anthropic') {
    const resp = await fetch(`${cand.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'x-api-key': cand.apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(18_000),
      body: JSON.stringify({
        model: cand.modelId,
        max_tokens: maxTokens,
        ...(params.systemPrompt ? { system: params.systemPrompt } : {}),
        messages: [{ role: 'user', content: params.userPrompt }],
      }),
    });
    if (!resp.ok) throw new Error(`Anthropic HTTP ${resp.status}`);
    const data = (await resp.json()) as { content?: Array<{ text?: string }> };
    const txt = data.content?.map((c) => c.text || '').join('') || '';
    if (!txt.trim()) throw new Error('Empty response from Anthropic');
    return txt.trim();
  }

  // OpenAI-compatible chat completions (OpenAI, Groq, Mistral, OpenRouter, Together, Fireworks, DeepSeek, xAI, Perplexity, Custom)
  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (params.systemPrompt) messages.push({ role: 'system', content: params.systemPrompt });
  messages.push({ role: 'user', content: params.userPrompt });

  const resp = await fetch(`${cand.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cand.apiKey}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(18_000),
    body: JSON.stringify({
      model: cand.modelId,
      messages,
      max_tokens: maxTokens,
      ...(params.jsonMode && cand.providerId !== 'perplexity'
        ? { response_format: { type: 'json_object' } }
        : {}),
    }),
  });
  if (!resp.ok) throw new Error(`${def.name} HTTP ${resp.status}`);
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const txt = data.choices?.[0]?.message?.content || '';
  if (!txt.trim()) throw new Error(`Empty response from ${def.name}`);
  return txt.trim();
}
