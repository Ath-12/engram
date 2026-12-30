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
  temperature?: number;
  validate: (value: unknown) => T;
  // Pass one map to several requests so they share each provider's attempt limit.
  attemptsUsed?: Map<string, number>;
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

// The last problem each provider had during one request.
export interface ProviderFailure {
  provider: string;
  status: LlmProviderAttempt['status'] | 'busy';
}

type AttemptObserver = (event: LlmProviderAttempt) => void | Promise<void>;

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
    readonly invalidResponse = false,
    readonly failures: readonly ProviderFailure[] = [],
  ) {
    super(message);
    this.name = 'LlmProviderError';
    this.resumable = code === 'providers_exhausted';
  }
}

export function reachedLimit(error: LlmProviderError): boolean {
  return error.failures.some(({ status }) => status === 429);
}

const failureText: Partial<Record<ProviderFailure['status'], string>> = {
  401: 'access refused (401)',
  403: 'access refused (403)',
  413: 'request too large (413)',
  429: 'limit (429)',
  busy: 'busy',
  timeout: 'timeout',
  transport_error: 'unreachable',
  invalid_response: 'unusable answer',
};

// Uses configured provider names and status codes only, never response text.
export function describeProviderFailure(error: unknown): string | undefined {
  if (!(error instanceof LlmProviderError) || !error.failures.length) return;
  return error.failures
    .map(({ provider, status }) => {
      const name = provider.replaceAll('_', ' ');
      return `${name[0].toUpperCase()}${name.slice(1)} ${failureText[status] ?? `error (${status})`}`;
    })
    .join('; ');
}

interface ProviderConfig {
  name: string;
  endpoint: URL;
  model: string;
  apiKey?: string;
}

interface EndpointState {
  busy: boolean;
  waiters: Set<() => boolean>;
  retryNotBefore: number;
  cooldownStatus?: number;
}

interface RetryBudget {
  remainingMs: number;
}

interface ChatResponse {
  status: number;
  retryAfter?: string;
  body?: string;
}

const endpoints = new Map<string, EndpointState>();
const requestTimeoutMs = 60_000;
const retryBackoffMs = [250, 500];
const maxRetryAfterMs = 5 * 60_000;
const defaultResponseBytes = 1024 * 1024;
const maxResponseBytes = 16 * defaultResponseBytes;
const fatalHttpErrors = new Map<number, [ErrorCode, string]>([
  [400, ['bad_request', 'rejected the chat request']],
  [401, ['auth', 'rejected the provider credentials']],
  [403, ['auth', 'denied access to the chat endpoint or model']],
  [404, ['not_found', 'could not find the chat endpoint or model']],
]);

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const httpDateFormats = [
  // IMF-fixdate, obsolete RFC 850, and ANSI C asctime.
  /^(?<weekday>[A-Z][a-z]{2}), (?<day>\d{2}) (?<month>[A-Z][a-z]{2}) (?<year>\d{4}) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2}) GMT$/,
  /^(?<weekday>Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (?<day>\d{2})-(?<month>[A-Z][a-z]{2})-(?<year>\d{2}) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2}) GMT$/,
  /^(?<weekday>[A-Z][a-z]{2}) (?<month>[A-Z][a-z]{2}) (?<day>\d{2}| \d) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2}) (?<year>\d{4})$/,
];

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

  const byteLimit =
    env.LLM_MAX_RESPONSE_BYTES?.trim() ?? String(defaultResponseBytes);
  const responseByteLimit = Number(byteLimit);
  if (
    !/^\d+$/.test(byteLimit) ||
    responseByteLimit < 1 ||
    responseByteLimit > maxResponseBytes
  ) {
    throw new LlmProviderError(
      'configuration',
      `LLM_MAX_RESPONSE_BYTES must be an integer from 1 through ${maxResponseBytes}.`,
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
    const loopback = isLoopbackHost(baseUrl.hostname);
    if (localOnly === 'true' && !loopback) continue;
    if (baseUrl.protocol === 'http:' && !loopback) {
      throw new LlmProviderError(
        'configuration',
        `${prefix}_BASE_URL must use HTTPS for a non-loopback provider.`,
      );
    }
    if (
      baseUrl.hostname === 'localhost' &&
      (baseUrl.protocol === 'http:' || localOnly === 'true')
    ) {
      baseUrl.hostname = '127.0.0.1';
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

  return { providers, maxRetryWaitMs, responseByteLimit };
}

class ResponseTooLargeError extends Error {}

function sendChatCompletion(
  provider: ProviderConfig,
  { messages, temperature }: GenerateRequest<unknown>,
  signal: AbortSignal,
  responseByteLimit: number,
  headersOnly: boolean,
): Promise<ChatResponse> {
  const body = JSON.stringify({
    model: provider.model,
    messages,
    temperature,
    stream: false,
  });
  const headers: http.OutgoingHttpHeaders = {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  };
  const authorization = provider.apiKey
    ? `Bearer ${provider.apiKey}`
    : undefined;
  if (authorization) http.validateHeaderValue('Authorization', authorization);

  // A direct, one-off connection avoids shared proxy configuration and never follows redirects.
  const transport = provider.endpoint.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.request(
      provider.endpoint,
      { method: 'POST', headers, signal, agent: false },
      (response) => {
        const status = response.statusCode ?? 0;
        if (headersOnly || status < 200 || status >= 300) {
          resolve({ status, retryAfter: response.headers['retry-after'] });
          response.destroy();
          return;
        }

        const rejectOversizedResponse = () => {
          reject(new ResponseTooLargeError());
          response.destroy();
        };
        response.once('error', reject);
        if (Number(response.headers['content-length']) > responseByteLimit) {
          rejectOversizedResponse();
          return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > responseByteLimit) rejectOversizedResponse();
          else chunks.push(chunk);
        });
        response.once('end', () => {
          resolve({
            status,
            body: Buffer.concat(chunks, bytes).toString('utf8'),
          });
        });
      },
    );
    request.once('error', reject);
    // NODE_DEBUG=http logs the options passed to request(), including headers.
    if (authorization) request.setHeader('Authorization', authorization);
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

function parseHttpDate(value: string, now: number): number | undefined {
  const fields = httpDateFormats
    .map((format) => format.exec(value))
    .find(Boolean)?.groups;
  if (!fields) return undefined;

  const month = months.indexOf(fields.month);
  const day = Number(fields.day);
  const hour = Number(fields.hour);
  const minute = Number(fields.minute);
  const second = Number(fields.second);
  if (
    month < 0 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 60
  ) {
    return undefined;
  }

  const date = new Date(0);
  date.setUTCHours(hour, minute, Math.min(second, 59), 0);
  let year = Number(fields.year);
  if (fields.year.length === 2) {
    // RFC 9110 interprets dates over fifty years in the future as past dates.
    const latest = new Date(now);
    latest.setUTCFullYear(latest.getUTCFullYear() + 50);
    year += Math.floor(latest.getUTCFullYear() / 100) * 100;
    if (date.setUTCFullYear(year, month, day) > latest.getTime()) year -= 100;
  }
  date.setUTCFullYear(year, month, day);
  if (
    date.getUTCMonth() !== month ||
    weekdays[date.getUTCDay()] !== fields.weekday.slice(0, 3)
  ) {
    return undefined;
  }
  return date.getTime() + (second === 60 ? 1000 : 0);
}

function parseRetryAfterMs(header: string | undefined): number | undefined {
  if (!header) return undefined;
  if (/^\d+$/.test(header))
    return Math.min(maxRetryAfterMs, Number(header) * 1000);
  const now = Date.now();
  const deadline = parseHttpDate(header, now);
  if (deadline !== undefined)
    return Math.min(maxRetryAfterMs, Math.max(0, deadline - now));
}

function acquireEndpoint(
  state: EndpointState,
  budget: RetryBudget,
): boolean | Promise<boolean> {
  if (!state.busy) {
    state.busy = true;
    return true;
  }
  if (budget.remainingMs <= 0) return false;

  const deadline = performance.now() + budget.remainingMs;
  return new Promise((resolve) => {
    const finishWait = (acquired: boolean) => {
      state.waiters.delete(onRelease);
      const remainingMs = deadline - performance.now();
      budget.remainingMs = Math.max(0, remainingMs);
      const withinBudget = acquired && remainingMs >= 0;
      resolve(withinBudget);
      return withinBudget;
    };
    const onRelease = () => {
      clearTimeout(timer);
      return finishWait(true);
    };
    const timer = setTimeout(
      () => finishWait(false),
      Math.ceil(budget.remainingMs),
    );
    state.waiters.add(onRelease);
  });
}

function releaseEndpoint(state: EndpointState): void {
  for (const waiter of state.waiters) {
    if (waiter()) return;
  }
  state.busy = false;
}

function logAttempt({ provider, status, elapsedMs }: LlmProviderAttempt): void {
  console.error(JSON.stringify({ provider, status, elapsedMs }));
}

async function runProvider<T>(
  provider: ProviderConfig,
  request: GenerateRequest<T>,
  retryBudget: RetryBudget,
  responseByteLimit: number,
  onAttempt: AttemptObserver,
  warmup = false,
  beforeAttempt?: () => void,
  onUnavailable?: (status: ProviderFailure['status']) => void,
): Promise<GenerateResult<T> | undefined> {
  const maxAttempts = warmup ? 1 : retryBackoffMs.length + 1;
  const { attemptsUsed } = request;
  const firstAttempt = attemptsUsed?.get(provider.name) ?? 0;
  if (firstAttempt >= maxAttempts) return undefined;

  const endpoint = provider.endpoint.href;
  let state = endpoints.get(endpoint);
  if (!state) {
    state = { busy: false, waiters: new Set(), retryNotBefore: 0 };
    endpoints.set(endpoint, state);
  }

  // The endpoint has one active caller and shares cooldown across clients.
  if (!(await acquireEndpoint(state, retryBudget))) {
    onUnavailable?.('busy');
    return undefined;
  }
  try {
    let retryAt = 0;
    for (let attempt = firstAttempt; attempt < maxAttempts; attempt++) {
      const deadline = Math.max(state.retryNotBefore, retryAt);
      const waitStarted = performance.now();
      let wait = Math.ceil(deadline - waitStarted);
      if (wait > retryBudget.remainingMs) {
        // Keep naming the limit when a cooldown prevents any new attempt.
        if (state.retryNotBefore >= deadline && state.cooldownStatus)
          onUnavailable?.(state.cooldownStatus);
        return undefined;
      }
      if (wait > 0) {
        // Timers can wake just short of a fractional millisecond deadline.
        while (wait > 0) {
          await sleep(wait);
          wait = Math.ceil(deadline - performance.now());
        }
        retryBudget.remainingMs = Math.max(
          0,
          retryBudget.remainingMs - (performance.now() - waitStarted),
        );
      }

      const backoff = retryBackoffMs[attempt] ?? 0;
      const startedAt = performance.now();
      const reportAttempt = async (status: LlmProviderAttempt['status']) => {
        try {
          await onAttempt({
            provider: provider.name,
            model: provider.model,
            status,
            attempt: attempt + 1,
            elapsedMs: Math.round(performance.now() - startedAt),
          });
        } catch {
          // Diagnostics must not change the outcome or expose observer errors.
        }
      };
      const signal = AbortSignal.timeout(warmup ? 180_000 : requestTimeoutMs);
      beforeAttempt?.();
      attemptsUsed?.set(provider.name, attempt + 1);
      let response: ChatResponse | undefined;
      try {
        response = await sendChatCompletion(
          provider,
          request,
          signal,
          responseByteLimit,
          warmup,
        );
      } catch (error) {
        void reportAttempt(
          error instanceof ResponseTooLargeError
            ? 'invalid_response'
            : signal.aborted
              ? 'timeout'
              : 'transport_error',
        );
      }

      if (
        warmup &&
        response &&
        response.status >= 200 &&
        response.status < 300
      ) {
        void reportAttempt(response.status);
        return {
          value: request.validate(undefined),
          provider: provider.name,
          model: provider.model,
        };
      }

      if (response?.body !== undefined) {
        let value: T;
        try {
          value = decodeCompletion(response.body, request.validate);
        } catch {
          void reportAttempt('invalid_response');
          retryAt = performance.now() + backoff;
          continue;
        }
        void reportAttempt(response.status);
        return { value, provider: provider.name, model: provider.model };
      }

      retryAt = performance.now() + backoff;
      if (!response) continue;

      const { status, retryAfter } = response;
      const retryDelay =
        status === 429 || status === 503
          ? parseRetryAfterMs(retryAfter)
          : undefined;
      if (status === 429 || retryDelay !== undefined) {
        retryAt = performance.now() + (retryDelay ?? backoff);
        state.retryNotBefore = retryAt;
        state.cooldownStatus = status;
      }
      void reportAttempt(status);
      const fatal = fatalHttpErrors.get(status);
      if (fatal) {
        throw new LlmProviderError(
          fatal[0],
          `Provider ${provider.name} ${fatal[1]} (HTTP ${status}).`,
          false,
          [{ provider: provider.name, status }],
        );
      }
      if (status !== 429 && status !== 408 && (status < 500 || status > 599)) {
        return undefined;
      }
    }
    return undefined;
  } finally {
    releaseEndpoint(state);
  }
}

export interface ImportProvider extends LlmProvider {
  readonly destinations: readonly string[];
  readonly attempts: number;
  warmLocalProviders(): Promise<void>;
}

export function createImportProvider(
  env: NodeJS.ProcessEnv = process.env,
  {
    onAttempt = logAttempt,
    beforeAttempt,
    maxProviders,
  }: {
    onAttempt?: AttemptObserver;
    beforeAttempt?: () => void;
    maxProviders?: number;
  } = {},
): ImportProvider {
  const config = readProviderConfig(env);
  const { maxRetryWaitMs, responseByteLimit } = config;
  const providers = config.providers.slice(
    0,
    maxProviders ?? config.providers.length,
  );
  let eligible = providers;
  let attempts = 0;
  const countAttempt: AttemptObserver = (event) => {
    attempts++;
    return onAttempt(event);
  };
  return {
    destinations: providers.map(
      (p) => p.name + ' (' + p.endpoint.hostname + ')',
    ),
    get attempts() {
      return attempts;
    },
    async warmLocalProviders() {
      const ready: ProviderConfig[] = [];
      const failures = new Map<string, ProviderFailure>();
      const observeWarmup: AttemptObserver = (event) => {
        failures.set(event.provider, event);
        return countAttempt(event);
      };
      for (const provider of providers) {
        if (isLoopbackHost(provider.endpoint.hostname)) {
          try {
            const result = await runProvider(
              provider,
              {
                messages: [
                  { role: 'user', content: 'Reply with the JSON number 1.' },
                ],
                validate: () => true,
              },
              { remainingMs: maxRetryWaitMs },
              responseByteLimit,
              observeWarmup,
              true,
              beforeAttempt,
            );
            if (!result) continue;
          } catch (error) {
            if (!(error instanceof LlmProviderError)) throw error;
            continue;
          }
        }
        ready.push(provider);
      }
      eligible = ready;
      if (!ready.length)
        throw new LlmProviderError(
          'providers_exhausted',
          'No eligible provider after local warm-up.',
          false,
          [...failures.values()],
        );
    },
    async generate<T>(request: GenerateRequest<T>): Promise<GenerateResult<T>> {
      const retryBudget = { remainingMs: maxRetryWaitMs };
      let invalidResponse = false;
      const failures = new Map<string, ProviderFailure>();
      const observeAttempt: AttemptObserver = (event) => {
        invalidResponse = event.status === 'invalid_response';
        failures.set(event.provider, event);
        return countAttempt(event);
      };
      for (const provider of eligible) {
        const result = await runProvider(
          provider,
          request,
          retryBudget,
          responseByteLimit,
          observeAttempt,
          false,
          beforeAttempt,
          (status) =>
            failures.set(provider.name, { provider: provider.name, status }),
        );
        if (result) return result;
      }
      throw new LlmProviderError(
        'providers_exhausted',
        'All eligible LLM providers failed or are cooling down. The operation can be resumed.',
        invalidResponse,
        [...failures.values()],
      );
    },
  };
}

export function createLlmProvider(
  env: NodeJS.ProcessEnv = process.env,
  options: Parameters<typeof createImportProvider>[1] = {},
): LlmProvider {
  return createImportProvider(env, options);
}
