import { GoogleGenAI } from '@google/genai';

const VALID_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
] as const;

export type ValidGeminiModel = (typeof VALID_MODELS)[number];

export interface GeminiCallOptions {
  prompt: string;
  systemInstruction?: string;
  jsonMode?: boolean;
  schema?: Record<string, unknown>;
  model?: string;
}

export interface GeminiCallResult {
  text: string;
  modelUsed: string;
  parsed?: unknown;
}

export function getConfiguredGeminiKey(): string {
  return (
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    process.env.API_KEY?.trim() ||
    ''
  );
}

export function isGeminiConfigured(): boolean {
  return Boolean(getConfiguredGeminiKey());
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = getConfiguredGeminiKey();
  if (!apiKey) {
    throw new Error('Gemini AI service is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function resolveModelCandidates(preferred?: string): string[] {
  const clean = (preferred || '').trim();
  if (clean && clean !== 'auto' && VALID_MODELS.includes(clean as ValidGeminiModel)) {
    return [clean, ...VALID_MODELS.filter((m) => m !== clean)];
  }
  return [...VALID_MODELS];
}

export function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as {
    output_text?: unknown;
    steps?: Array<{
      type?: string;
      content?: Array<{ type?: string; text?: string }>;
    }>;
  };

  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }

  if (Array.isArray(obj.steps)) {
    let combined = '';
    for (const step of obj.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const part of step.content) {
          if (part?.type === 'text' && typeof part.text === 'string') {
            combined += part.text;
          }
        }
      }
    }
    if (combined.trim()) return combined.trim();
  }

  return '';
}

export function parseGeminiJsonOutput(rawText: string): unknown {
  const stripped = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
  const firstBrace = stripped.indexOf('{');
  const lastBrace = stripped.lastIndexOf('}');
  const firstBracket = stripped.indexOf('[');
  const lastBracket = stripped.lastIndexOf(']');

  let jsonSlice = stripped;
  if (firstBrace !== -1 && lastBrace > firstBrace && (firstBracket === -1 || firstBrace < firstBracket)) {
    jsonSlice = stripped.slice(firstBrace, lastBrace + 1);
  } else if (firstBracket !== -1 && lastBracket > firstBracket) {
    jsonSlice = stripped.slice(firstBracket, lastBracket + 1);
  }
  return JSON.parse(jsonSlice);
}

async function invokeModelInteraction(
  ai: GoogleGenAI,
  modelName: string,
  options: GeminiCallOptions,
  includeSchema: boolean
): Promise<GeminiCallResult> {
  const requestPayload: Record<string, unknown> = {
    model: modelName,
    input: options.prompt,
    stream: false,
    store: false,
  };

  if (modelName === 'gemini-4-hydrogen') {
    requestPayload.generation_config = { thinking_level: 'low' };
  }

  if (options.systemInstruction) {
    requestPayload.system_instruction = options.systemInstruction;
  }

  if (options.jsonMode) {
    requestPayload.response_format =
      includeSchema && options.schema
        ? { type: 'text', mime_type: 'application/json', schema: options.schema }
        : { type: 'text', mime_type: 'application/json' };
  }

  const interaction = await ai.interactions.create(
    requestPayload as Parameters<typeof ai.interactions.create>[0]
  );
  const text = extractInteractionText(interaction);

  if (!text) {
    throw new Error(`Model ${modelName} returned an empty response.`);
  }

  if (options.jsonMode) {
    const parsed = parseGeminiJsonOutput(text);
    return { text, modelUsed: modelName, parsed };
  }

  return { text, modelUsed: modelName };
}

export async function runGeminiInteraction(options: GeminiCallOptions): Promise<GeminiCallResult> {
  const ai = getGeminiClient();
  const candidates = resolveModelCandidates(options.model);
  let lastError: unknown = new Error('Gemini interaction failed.');

  for (const modelName of candidates) {
    try {
      return await invokeModelInteraction(ai, modelName, options, true);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);

      // If strict JSON schema caused a 400 INVALID_ARGUMENT, retry same model with unconstrained JSON
      if (options.jsonMode && options.schema && /400|INVALID_ARGUMENT|schema/i.test(msg)) {
        try {
          return await invokeModelInteraction(ai, modelName, options, false);
        } catch (fallbackErr) {
          lastError = fallbackErr;
        }
      }

      const retryMsg = lastError instanceof Error ? lastError.message : String(lastError);
      const isRetryable = /404|NOT_FOUND|429|RESOURCE_EXHAUSTED|503|UNAVAILABLE|500|INTERNAL/i.test(retryMsg);
      if (!isRetryable) {
        break;
      }
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export interface GroundedWebSource {
  url: string;
  title?: string;
}

export async function runGeminiWebSearch(
  prompt: string,
  systemInstruction?: string
): Promise<{ text: string; modelUsed: string; sources: GroundedWebSource[] }> {
  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    system_instruction: systemInstruction,
    tools: [{ type: 'google_search' }],
    store: false,
  } as Parameters<typeof ai.interactions.create>[0]);

  const text = extractInteractionText(interaction);
  const sources: GroundedWebSource[] = [];
  const obj = interaction as {
    steps?: Array<{
      type?: string;
      content?: Array<{
        type?: string;
        annotations?: Array<{ type?: string; url?: string; title?: string }>;
      }>;
    }>;
  };

  for (const step of obj.steps ?? []) {
    if (step?.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block?.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann?.type === 'url_citation' && ann.url) {
              sources.push({ url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }

  return { text, modelUsed: 'gemini-4-hydrogen', sources };
}

