export const DEFAULT_NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
export const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
export const DEFAULT_TIMEOUT_MS = 45_000;

export type NvidiaContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface NvidiaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | NvidiaContentPart[];
}

export interface NvidiaCallOptions {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  fallbackModel?: string;
  messages: NvidiaChatMessage[];
  temperature?: number;
  maxTokens?: number;
  enableThinking?: boolean;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export interface NvidiaCallResult {
  content: string;
  modelUsed: string;
}

export function extractJsonFromText(raw: string): string {
  const withoutThinking = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(withoutThinking);
  const candidate = (fenceMatch?.[1] ?? withoutThinking).trim();

  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('La respuesta del modelo no contiene un objeto JSON válido.');
  }

  return candidate.slice(start, end + 1);
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

async function invokeSingleModel(
  model: string,
  options: NvidiaCallOptions
): Promise<string> {
  const fetchImpl = options.fetchFn ?? fetch;
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? DEFAULT_NVIDIA_BASE_URL);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: options.messages,
        temperature: options.temperature ?? 0.1,
        max_tokens: options.maxTokens ?? 4096,
        chat_template_kwargs: { enable_thinking: options.enableThinking ?? false },
        stream: false,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = '';
      try {
        const errBody = (await response.json()) as {
          detail?: string;
          error?: { message?: string } | string;
          title?: string;
        };
        detail =
          errBody.detail ??
          (typeof errBody.error === 'string'
            ? errBody.error
            : errBody.error?.message) ??
          errBody.title ??
          '';
      } catch {
        detail = await response.text().catch(() => '');
      }

      if (response.status === 401) {
        throw new Error(
          'NVIDIA_API_KEY inválida o expirada (HTTP 401). Verificá tu clave en build.nvidia.com.'
        );
      }
      if (response.status === 403) {
        throw new Error(
          'Tu organización de NVIDIA NIM no tiene habilitado el acceso a este modelo (HTTP 403).'
        );
      }
      if (response.status === 429) {
        throw new Error(
          'Se alcanzó el límite de consultas por minuto en NVIDIA NIM (HTTP 429). Reintentá en unos segundos.'
        );
      }

      throw new Error(
        `NVIDIA NIM (${model}) respondió HTTP ${response.status}${detail ? `: ${detail}` : ''}`
      );
    }

    const payload = (await response.json()) as {
      choices?: Array<{
        message?: { content?: string | Array<{ type?: string; text?: string }> };
      }>;
    };

    const rawContent = payload.choices?.[0]?.message?.content;
    const text = Array.isArray(rawContent)
      ? rawContent
          .map((part) => (typeof part.text === 'string' ? part.text : ''))
          .join('')
          .trim()
      : (rawContent ?? '').trim();

    if (!text) {
      throw new Error(`El modelo ${model} devolvió una respuesta vacía.`);
    }

    return text;
  } finally {
    clearTimeout(timer);
  }
}

export async function callNvidiaChat(
  options: NvidiaCallOptions
): Promise<NvidiaCallResult> {
  const primaryModel = options.model ?? DEFAULT_NVIDIA_MODEL;
  const fallbackModel = options.fallbackModel?.trim();

  try {
    const content = await invokeSingleModel(primaryModel, options);
    return { content, modelUsed: primaryModel };
  } catch (primaryError) {
    const msg = primaryError instanceof Error ? primaryError.message : '';
    const isAuthError = msg.includes('HTTP 401') || msg.includes('HTTP 403');

    if (fallbackModel && fallbackModel !== primaryModel && !isAuthError) {
      const content = await invokeSingleModel(fallbackModel, options);
      return { content, modelUsed: fallbackModel };
    }

    throw primaryError;
  }
}
