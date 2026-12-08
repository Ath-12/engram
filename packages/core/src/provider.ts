import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GenerateRequest<T> {
  messages: readonly ChatMessage[];
  validate: (value: unknown) => T;
}

export interface GenerateResult<T> {
  value: T;
  provider: string;
  model: string;
}

export interface LlmProvider {
  generate<T>(request: GenerateRequest<T>): Promise<GenerateResult<T>>;
}

export interface LlmProviderAttempt {
  provider: string;
  model: string;
  status: number | 'timeout' | 'transport_error' | 'invalid_response';
  attempt: number;
  elapsedMs: number;
}

type ErrorCode =
  | 'configuration'
  | 'local_only'
  | 'bad_request'
  | 'auth'
  | 'not_found'
  | 'providers_exhausted';

export class LlmProviderError extends Error {
  readonly resumable: boolean;

  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'LlmProviderError';
    this.resumable = code === 'providers_exhausted';
  }
}

interface ProviderConfig {
  name: string;
  endpoint: URL;
  model: string;
  apiKey?: string;
}

interface EndpointState {
  tail: Promise<void>;
  retryNotBefore: number;
}

interface ChatResponse {
  status: number;
  retryAfter?: string;
  body?: string;
}

const endpoints = new Map<string, EndpointState>();
const requestTimeoutMs = 60_000;
const retryBackoffMs = [250, 500];
const fatalHttpErrors = new Map<number, [ErrorCode, string]>([
  [400, ['bad_request', 'rejected the chat request']],
  [401, ['auth', 'rejected the provider credentials']],
  [403, ['auth', 'denied access to the chat endpoint or model']],
  [404, ['not_found', 'could not find the chat endpoint or model']],
]);

function isLoopbackHost(host: string): boolean {
  return (
    host === 'localhost' ||
    host === '[::1]' ||
    (isIP(host) === 4 && host.startsWith('127.'))
  );
}

function readProviderConfig(env: NodeJS.ProcessEnv) {
  const localOnly = env.LLM_LOCAL_ONLY?.trim() || 'false';
  if (localOnly !== 'true' && localOnly !== 'false') {
    throw new LlmProviderError(
      'configuration',
      'LLM_LOCAL_ONLY must be true or false.',
    );
  }

  const retryWait = env.LLM_MAX_RETRY_WAIT_MS?.trim() ?? '30000';
  const maxRetryWaitMs = Number(retryWait);
  if (!/^\d+$/.test(retryWait) || maxRetryWaitMs > 2_147_483_647) {
    throw new LlmProviderError(
      'configuration',
      'LLM_MAX_RETRY_WAIT_MS must be an integer from 0 through 2147483647.',
    );
  }

  const names = (env.LLM_PROVIDERS ?? '').split(',').map((name) => name.trim());
  if (
    names.some((name) => !/^[a-z][a-z0-9_]*$/.test(name)) ||
    new Set(names).size !== names.length
  ) {
    throw new LlmProviderError(
      'configuration',
      'LLM_PROVIDERS must list unique lowercase provider names.',
    );
  }

  const providers: ProviderConfig[] = [];
  for (const name of names) {
    const prefix = name.toUpperCase();
    const baseUrl = URL.parse(env[`${prefix}_BASE_URL`]?.trim() ?? '');
    if (
      !baseUrl ||
      !['http:', 'https:'].includes(baseUrl.protocol) ||
      baseUrl.username ||
      baseUrl.password ||
      baseUrl.search ||
      baseUrl.hash
    ) {
      throw new LlmProviderError(
        'configuration',
        `${prefix}_BASE_URL must be an HTTP(S) API base URL without credentials, a query or a fragment.`,
      );
    }
    if (localOnly === 'true') {
      if (!isLoopbackHost(baseUrl.hostname)) continue;
      if (baseUrl.hostname === 'localhost') baseUrl.hostname = '127.0.0.1';
    }

    const model = env[`${prefix}_MODEL`]?.trim();
    if (!model) {
      throw new LlmProviderError(
        'configuration',
        `${prefix}_MODEL is required.`,
      );
    }
    baseUrl.pathname = `${baseUrl.pathname.replace(/\/+$/, '')}/chat/completions`;
    providers.push({
      name,
      endpoint: baseUrl,
      model,
      apiKey: env[`${prefix}_API_KEY`]?.trim() || undefined,
    });
  }

  if (providers.length === 0) {
    throw new LlmProviderError(
      'local_only',
      'Local-only mode requires a provider with a loopback base URL. External providers are disabled.',
    );
  }

  return { providers, maxRetryWaitMs };
}

function sendChatCompletion(
  provider: ProviderConfig,
  messages: readonly ChatMessage[],
  signal: AbortSignal,
): Promise<ChatResponse> {
  const body = JSON.stringify({
    model: provider.model,
    messages,
    stream: false,
  });
  const headers: http.OutgoingHttpHeaders = {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  };
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;

  // A direct, one-off connection avoids shared proxy configuration and never follows redirects.
  const transport = provider.endpoint.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.request(
      provider.endpoint,
      { method: 'POST', headers, signal, agent: false },
      (response) => {
        const status = response.statusCode ?? 0;
        if (status < 200 || status >= 300) {
          resolve({ status, retryAfter: response.headers['retry-after'] });
          response.destroy();
          return;
        }

        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          body += chunk;
        });
        response.once('end', () => resolve({ status, body }));
        response.once('error', reject);
      },
    );
    request.once('error', reject);
    request.end(body);
  });
}

function decodeCompletion<T>(body: string, validate: (value: unknown) => T): T {
  const completion = JSON.parse(body) as {
    choices?: { message?: { content?: unknown } }[];
  } | null;
  const content = Array.isArray(completion?.choices)
    ? completion.choices[0]?.message?.content
    : undefined;
  if (typeof content !== 'string')
    throw new Error('Missing chat completion content.');
  return validate(JSON.parse(content) as unknown);
}

function parseRetryAfterMs(header: string | undefined): number | undefined {
  if (!header) return undefined;
  if (/^\d+$/.test(header)) return Number(header) * 1000;
  // HTTP dates use a named month. Exclude numeric strings Date.parse accepts as dates.
  if (!/[a-z]/i.test(header)) return undefined;
  const deadline = Date.parse(header);
  return Number.isFinite(deadline)
    ? Math.max(0, deadline - Date.now())
    : undefined;
}

function logAttempt({ provider, status, elapsedMs }: LlmProviderAttempt): void {
  console.error(JSON.stringify({ provider, status, elapsedMs }));
}

async function runProvider<T>(
  provider: ProviderConfig,
  request: GenerateRequest<T>,
  retryBudget: { remainingMs: number },
  onAttempt: (event: LlmProviderAttempt) => void,
): Promise<GenerateResult<T> | undefined> {
  const endpoint = provider.endpoint.href;
  let state = endpoints.get(endpoint);
  if (!state) {
    state = { tail: Promise.resolve(), retryNotBefore: 0 };
    endpoints.set(endpoint, state);
  }

  // Keep queued calls behind this provider's retries and share any rate-limit cooldown.
  const previous = state.tail;
  let release!: () => void;
  state.tail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    let retryAt = 0;
    for (let attempt = 0; attempt <= retryBackoffMs.length; attempt++) {
      const deadline = Math.max(state.retryNotBefore, retryAt);
      let wait = Math.ceil(deadline - performance.now());
      if (wait > retryBudget.remainingMs) return undefined;
      if (wait > 0) {
        retryBudget.remainingMs -= wait;
        // Timers can wake just short of a fractional millisecond deadline.
        while (wait > 0) {
          await sleep(wait);
          wait = Math.ceil(deadline - performance.now());
        }
      }

      const backoff = retryBackoffMs[attempt] ?? 0;
      const startedAt = performance.now();
      const reportAttempt = (status: LlmProviderAttempt['status']) => {
        onAttempt({
          provider: provider.name,
          model: provider.model,
          status,
          attempt: attempt + 1,
          elapsedMs: Math.round(performance.now() - startedAt),
        });
      };
      const signal = AbortSignal.timeout(requestTimeoutMs);
      let response: ChatResponse | undefined;
      try {
        response = await sendChatCompletion(provider, request.messages, signal);
      } catch {
        reportAttempt(signal.aborted ? 'timeout' : 'transport_error');
      }

      if (response?.body !== undefined) {
        let value: T;
        try {
          value = decodeCompletion(response.body, request.validate);
        } catch {
          reportAttempt('invalid_response');
          retryAt = performance.now() + backoff;
          continue;
        }
        reportAttempt(response.status);
        return { value, provider: provider.name, model: provider.model };
      }

      retryAt = performance.now() + backoff;
      if (!response) continue;

      const { status, retryAfter } = response;
      reportAttempt(status);
      const fatal = fatalHttpErrors.get(status);
      if (fatal) {
        throw new LlmProviderError(
          fatal[0],
          `Provider ${provider.name} ${fatal[1]} (HTTP ${status}).`,
        );
      }
      if (status === 429) {
        const retryDelay = parseRetryAfterMs(retryAfter) ?? backoff;
        state.retryNotBefore = performance.now() + retryDelay;
        retryAt = state.retryNotBefore;
      } else if (status !== 408 && (status < 500 || status > 599)) {
        return undefined;
      }
    }
    return undefined;
  } finally {
    release();
  }
}

export function createLlmProvider(
  env: NodeJS.ProcessEnv = process.env,
  {
    onAttempt = logAttempt,
  }: { onAttempt?: (event: LlmProviderAttempt) => void } = {},
): LlmProvider {
  const { providers, maxRetryWaitMs } = readProviderConfig(env);
  return {
    async generate<T>(request: GenerateRequest<T>): Promise<GenerateResult<T>> {
      const retryBudget = { remainingMs: maxRetryWaitMs };
      for (const provider of providers) {
        const result = await runProvider(
          provider,
          request,
          retryBudget,
          onAttempt,
        );
        if (result) return result;
      }
      throw new LlmProviderError(
        'providers_exhausted',
        'All eligible LLM providers failed or are cooling down. The operation can be resumed.',
      );
    },
  };
}
