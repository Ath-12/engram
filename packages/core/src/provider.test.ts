import { createImportProvider, describeProviderFailure } from './provider.ts';
import { execFile } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import { text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  createLlmProvider,
  LlmProviderError,
  type GenerateRequest,
} from './index.ts';

interface RecordedRequest {
  method?: string;
  path?: string;
  authorization?: string;
  body: unknown;
  at: number;
}

type FakeHandler = (
  response: http.ServerResponse,
  index: number,
) => void | Promise<void>;
const fakeServers = new Set<http.Server>();
const fakeOrigins = new Set<string>();
const originalHttpRequest = http.request;
const originalTimeout = AbortSignal.timeout;
const sourceText = 'synthetic private prompt';
const fakeKey = 'synthetic fake key';
const outcome = { note: 'validated note' };
const completion = JSON.stringify({
  choices: [{ message: { content: JSON.stringify(outcome) } }],
});

test('warms every eligible local model once, skips a failed model, and restores the ordinary deadline', async () => {
  const unavailable = await startFakeProvider((res) => {
    res.writeHead(503).end();
  });
  const local = await startFakeProvider();
  // The simulated 115-second cold start would abort with the normal deadline.
  let cold = true;
  const deadlines: number[] = [];
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    deadlines.push(ms);
    if (cold && ms < 115_000) return AbortSignal.abort();
    return originalTimeout(2000);
  });
  const provider = createImportProvider({
    LLM_PROVIDERS: 'failed,local,remote',
    FAILED_BASE_URL: unavailable.origin,
    FAILED_MODEL: 'offline',
    LOCAL_BASE_URL: local.origin,
    LOCAL_MODEL: 'ready',
    REMOTE_BASE_URL: 'https://fixture.invalid',
    REMOTE_MODEL: 'external',
  });
  await provider.warmLocalProviders();
  cold = false;
  await provider.generate(request);
  expect(deadlines).toEqual([180000, 180000, 60000]);
  expect(unavailable.requests).toHaveLength(1);
  expect(local.requests).toHaveLength(2);
  expect(JSON.stringify(local.requests[0].body)).not.toContain(sourceText);
  expect(provider.attempts).toBe(3);
});

test('all local warm-ups failing leaves a local-only import resumable', async () => {
  const offline = await startFakeProvider((res) => {
    res.writeHead(500).end();
  });
  const provider = createImportProvider({
    LLM_PROVIDERS: 'offline,remote',
    LLM_LOCAL_ONLY: 'true',
    OFFLINE_BASE_URL: offline.origin,
    OFFLINE_MODEL: 'test',
    REMOTE_BASE_URL: 'https://fixture.invalid',
  });
  await expect(provider.warmLocalProviders()).rejects.toMatchObject({
    resumable: true,
  });
  expect(provider.attempts).toBe(1);
});

test('warm-up accepts a successful response without decoding the body', async () => {
  const local = await startFakeProvider((res, index) => {
    res.end(index === 0 ? 'Ollama is ready' : completion);
  });
  const onAttempt = vi.fn();
  const provider = createImportProvider(
    {
      LLM_PROVIDERS: 'local',
      LOCAL_BASE_URL: local.origin,
      LOCAL_MODEL: 'test',
    },
    { onAttempt },
  );
  await provider.warmLocalProviders();
  expect(onAttempt).toHaveBeenCalledWith(
    expect.objectContaining({ status: 200 }),
  );
  await expect(provider.generate(request)).resolves.toMatchObject({
    value: outcome,
  });
  expect(provider.attempts).toBe(2);
});

test('an outage following invalid output stays retryable for ingest', async () => {
  const mixed = await startFakeProvider((res, i) => {
    if (!i) res.end('invalid');
    else res.writeHead(503).end();
  });
  const provider = createImportProvider({
    LLM_PROVIDERS: 'mixed',
    MIXED_BASE_URL: mixed.origin,
    MIXED_MODEL: 'test',
  });
  await expect(provider.generate(request)).rejects.toMatchObject({
    invalidResponse: false,
    resumable: true,
  });
  expect(provider.attempts).toBe(3);
});

test.each([
  [429, 'Limited limit (429)'],
  [413, 'Limited request too large (413)'],
  [503, 'Limited error (503)'],
  [401, 'Limited access refused (401)'],
])('names the provider and cause of HTTP %s', async (status, cause) => {
  const limited = await startFakeProvider((res) => {
    res.writeHead(status).end();
  });
  const provider = createImportProvider({
    LLM_PROVIDERS: 'limited',
    LIMITED_BASE_URL: limited.origin,
    LIMITED_MODEL: 'test',
  });
  const error = await provider.generate(request).catch((e: unknown) => e);
  expect(describeProviderFailure(error)).toBe(cause);
});

test('still names the limit while a provider is cooling down', async () => {
  const limited = await startFakeProvider((res) => {
    res.writeHead(429, { 'Retry-After': '120' }).end();
  });
  const broken = await startFakeProvider((res) => {
    res.end('invalid');
  });
  const provider = createImportProvider({
    LLM_PROVIDERS: 'groq,my_local',
    GROQ_BASE_URL: limited.origin,
    GROQ_MODEL: 'test',
    MY_LOCAL_BASE_URL: broken.origin,
    MY_LOCAL_MODEL: 'test',
  });
  for (const attempt of [1, 2]) {
    const error = await provider.generate(request).catch((e: unknown) => e);
    expect(describeProviderFailure(error)).toBe(
      'Groq limit (429); My local unusable answer',
    );
    expect(limited.requests, `request ${attempt}`).toHaveLength(1);
  }
});

test('describes only provider failures', () => {
  expect(describeProviderFailure(new Error('synthetic'))).toBeUndefined();
  expect(
    describeProviderFailure(new LlmProviderError('providers_exhausted', 'x')),
  ).toBeUndefined();
});

const request: GenerateRequest<typeof outcome> = {
  messages: [{ role: 'user', content: sourceText }],
  validate: validateNote,
};

function validateNote(value: unknown): typeof outcome {
  if (
    !value ||
    typeof value !== 'object' ||
    !('note' in value) ||
    typeof value.note !== 'string'
  ) {
    throw new Error(`Invalid synthetic note: ${sourceText}`);
  }
  return { note: value.note };
}

async function startFakeProvider(
  handler: FakeHandler = (response) => {
    response.end(completion);
  },
  host = '127.0.0.1',
) {
  const requests: RecordedRequest[] = [];
  const server = http.createServer(async (incoming, response) => {
    const at = performance.now();
    const body = await text(incoming);
    requests.push({
      method: incoming.method,
      path: incoming.url,
      authorization: incoming.headers.authorization,
      body: JSON.parse(body) as unknown,
      at,
    });
    await handler(response, requests.length - 1);
  });
  fakeServers.add(server);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Fake HTTP server did not bind a TCP port.');
  const origin = `http://${address.family === 'IPv6' ? `[${address.address}]` : address.address}:${address.port}`;
  fakeOrigins.add(origin);
  return { origin, requests };
}

async function stopFakeProviders(): Promise<void> {
  await Promise.all(
    [...fakeServers].map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    ),
  );
  fakeServers.clear();
  fakeOrigins.clear();
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(http, 'request').mockImplementation((url, options, callback) => {
    if (!(url instanceof URL) || !fakeOrigins.has(url.origin))
      throw new Error('Blocked a non-fixture HTTP request.');
    return originalHttpRequest(url, options, callback);
  });
  vi.spyOn(https, 'request').mockImplementation(() => {
    throw new Error('Blocked a non-fixture HTTPS request.');
  });
});

afterEach(async () => {
  await stopFakeProviders();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function runProviderChild(script: string, nodeDebug?: string) {
  const providerModule = new URL('./provider.ts', import.meta.url).href;
  return promisify(execFile)(
    process.execPath,
    [
      '--experimental-transform-types',
      '--disable-warning=ExperimentalWarning',
      '--unhandled-rejections=strict',
      '--input-type=module',
      '--eval',
      `import { createLlmProvider } from ${JSON.stringify(providerModule)};
      ${script}`,
    ],
    { env: { SystemRoot: process.env.SystemRoot, NODE_DEBUG: nodeDebug } },
  );
}

test('keeps the bearer token out of Node HTTP diagnostics while sending it to the provider', async () => {
  const groq = await startFakeProvider();
  const { stderr } = await runProviderChild(
    `
    await createLlmProvider(${JSON.stringify({
      LLM_PROVIDERS: 'groq',
      GROQ_BASE_URL: groq.origin,
      GROQ_MODEL: 'groq-fixture-model',
      GROQ_API_KEY: fakeKey,
    })}, { onAttempt() {} }).generate({
      messages: ${JSON.stringify(request.messages)},
      validate(value) { return value; },
    });
  `,
    'http',
  );
  expect(groq.requests).toHaveLength(1);
  expect(groq.requests[0].authorization === `Bearer ${fakeKey}`).toBe(true);
  expect(stderr).toMatch(/HTTP \d+:/);
  expect(stderr.includes(fakeKey)).toBe(false);
  expect(stderr.includes(sourceText)).toBe(false);
});

test.each(['external.invalid', '127.external.invalid', '[2001:db8::1]'])(
  'requires HTTPS for remote provider %s before making a request',
  (host) => {
    const env = {
      LLM_PROVIDERS: 'groq',
      GROQ_BASE_URL: `http://${host}/v1`,
      GROQ_MODEL: 'groq-fixture-model',
    };
    expect(() => createLlmProvider(env)).toThrow(
      expect.objectContaining({
        code: 'configuration',
        message: expect.stringContaining('HTTPS'),
      }),
    );
    expect(() =>
      createLlmProvider({ ...env, GROQ_BASE_URL: `https://${host}/v1` }),
    ).not.toThrow();
    expect(http.request).not.toHaveBeenCalled();
    expect(https.request).not.toHaveBeenCalled();
  },
);

test('uses environment order, model, API prefix and optional auth through one chat adapter', async () => {
  const first = await startFakeProvider();
  const second = await startFakeProvider();
  const env = {
    LLM_PROVIDERS: ' custom_provider , groq ',
    CUSTOM_PROVIDER_BASE_URL: `${first.origin}/custom/v1/`,
    CUSTOM_PROVIDER_MODEL: 'custom-model',
    CUSTOM_PROVIDER_API_KEY: fakeKey,
    GROQ_BASE_URL: `${second.origin}/openai/v1`,
    GROQ_MODEL: 'groq-fixture-model',
  };
  await expect(createLlmProvider(env).generate(request)).resolves.toEqual({
    value: outcome,
    provider: 'custom_provider',
    model: 'custom-model',
  });
  expect(first.requests).toEqual([
    expect.objectContaining({
      path: '/custom/v1/chat/completions',
      method: 'POST',
      authorization: `Bearer ${fakeKey}`,
      body: {
        model: 'custom-model',
        messages: request.messages,
        stream: false,
      },
    }),
  ]);
  expect(second.requests).toHaveLength(0);
  await expect(
    createLlmProvider({
      ...env,
      LLM_PROVIDERS: 'groq,custom_provider',
    }).generate(request),
  ).resolves.toMatchObject({ provider: 'groq', model: 'groq-fixture-model' });
  expect(second.requests[0]).toMatchObject({
    path: '/openai/v1/chat/completions',
    authorization: undefined,
  });
  expect(first.requests).toHaveLength(1);
});

test('reports exactly the five allowed attempt fields to an observer', async () => {
  const groq = await startFakeProvider((response, index) => {
    if (index === 0) {
      response
        .writeHead(429, { 'Retry-After': '0', 'X-Fixture': fakeKey })
        .end(sourceText);
      return;
    }
    response.end(completion);
  });
  const onAttempt = vi.fn();
  const client = createLlmProvider(
    {
      LLM_PROVIDERS: 'groq',
      GROQ_BASE_URL: groq.origin,
      GROQ_MODEL: 'groq-fixture-model',
      GROQ_API_KEY: fakeKey,
    },
    { onAttempt },
  );
  await expect(client.generate(request)).resolves.toMatchObject({
    value: outcome,
  });
  expect(onAttempt.mock.calls).toStrictEqual([
    [
      {
        provider: 'groq',
        model: 'groq-fixture-model',
        status: 429,
        attempt: 1,
        elapsedMs: expect.any(Number),
      },
    ],
    [
      {
        provider: 'groq',
        model: 'groq-fixture-model',
        status: 200,
        attempt: 2,
        elapsedMs: expect.any(Number),
      },
    ],
  ]);
  expect(console.error).not.toHaveBeenCalled();
});

test.each(['seconds', 'HTTP date'])(
  'honors Retry-After in %s before retrying Groq',
  async (format) => {
    let retryDeadline = 0;
    const groq = await startFakeProvider((response, index) => {
      if (index > 0) {
        response.end(completion);
        return;
      }
      const date = Math.ceil((Date.now() + 500) / 1000) * 1000;
      retryDeadline =
        performance.now() + (format === 'seconds' ? 1000 : date - Date.now());
      response
        .writeHead(429, {
          'Retry-After':
            format === 'seconds' ? '1' : new Date(date).toUTCString(),
        })
        .end();
    });
    const client = createLlmProvider({
      LLM_PROVIDERS: 'groq',
      GROQ_BASE_URL: `${groq.origin}/openai/v1`,
      GROQ_MODEL: 'groq-fixture-model',
    });
    await expect(client.generate(request)).resolves.toMatchObject({
      provider: 'groq',
    });
    expect(groq.requests).toHaveLength(2);
    expect(groq.requests[1].at).toBeGreaterThanOrEqual(retryDeadline - 2);
  },
);

test.each([408, 429, 500, 503])(
  'falls back to Ollama after three HTTP %i attempts',
  async (status) => {
    const groq = await startFakeProvider((response) => {
      response.writeHead(status).end();
    });
    const ollama = await startFakeProvider();
    const client = createLlmProvider({
      LLM_PROVIDERS: 'groq,ollama',
      GROQ_BASE_URL: `${groq.origin}/openai/v1`,
      GROQ_MODEL: 'groq-fixture-model',
      OLLAMA_BASE_URL: `${ollama.origin}/v1`,
      OLLAMA_MODEL: 'ollama-fixture-model',
    });
    await expect(client.generate(request)).resolves.toEqual({
      value: outcome,
      provider: 'ollama',
      model: 'ollama-fixture-model',
    });
    expect(groq.requests).toHaveLength(3);
    expect(ollama.requests).toEqual([
      expect.objectContaining({
        path: '/v1/chat/completions',
        body: expect.objectContaining({ model: 'ollama-fixture-model' }),
      }),
    ]);
    expect(ollama.requests[0].at).toBeGreaterThan(groq.requests[2].at);
  },
);

test.each([
  [400, 'bad_request'],
  [401, 'auth'],
  [403, 'auth'],
  [404, 'not_found'],
] as const)(
  'fails fast on HTTP %i with a non-resumable %s error',
  async (status, code) => {
    const groq = await startFakeProvider((response) => {
      response.writeHead(status).end(`${fakeKey} ${sourceText}`);
    });
    const ollama = await startFakeProvider();
    const client = createLlmProvider({
      LLM_PROVIDERS: 'groq,ollama',
      GROQ_BASE_URL: groq.origin,
      GROQ_MODEL: 'groq-fixture-model',
      GROQ_API_KEY: fakeKey,
      OLLAMA_BASE_URL: ollama.origin,
      OLLAMA_MODEL: 'ollama-fixture-model',
    });
    const generation = client.generate(request);
    await expect(generation).rejects.toBeInstanceOf(LlmProviderError);
    await expect(generation).rejects.toMatchObject({
      code,
      resumable: false,
      message: expect.stringContaining(`HTTP ${status}`),
    });
    await expect(generation).rejects.not.toMatchObject({
      message: expect.stringContaining(sourceText),
    });
    await expect(generation).rejects.not.toMatchObject({
      message: expect.stringContaining(fakeKey),
    });
    expect(groq.requests).toHaveLength(1);
    expect(ollama.requests).toHaveLength(0);
  },
);

test.each(['timeout', 'transport_error'])(
  'retries a %s before fallback',
  async (failure) => {
    const groq = await startFakeProvider((response) => {
      if (failure === 'transport_error') response.destroy();
    });
    const ollama = await startFakeProvider();
    if (failure === 'timeout')
      vi.spyOn(AbortSignal, 'timeout').mockImplementation(() =>
        originalTimeout(200),
      );
    const client = createLlmProvider({
      LLM_PROVIDERS: 'groq,ollama',
      GROQ_BASE_URL: groq.origin,
      GROQ_MODEL: 'groq-fixture-model',
      OLLAMA_BASE_URL: ollama.origin,
      OLLAMA_MODEL: 'ollama-fixture-model',
    });
    await expect(client.generate(request)).resolves.toMatchObject({
      provider: 'ollama',
    });
    expect(groq.requests).toHaveLength(3);
    expect(ollama.requests).toHaveLength(1);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining(`"status":"${failure}"`),
    );
  },
);

test.each([
  { budget: undefined, header: '31' },
  { budget: '25', header: '1' },
])(
  'falls back when Retry-After $header exceeds budget $budget and preserves cooldown',
  async ({ budget, header }) => {
    const groq = await startFakeProvider((response) => {
      response.writeHead(429, { 'Retry-After': header }).end();
    });
    const ollama = await startFakeProvider();
    const env = {
      LLM_PROVIDERS: 'groq,ollama',
      LLM_MAX_RETRY_WAIT_MS: budget,
      GROQ_BASE_URL: groq.origin,
      GROQ_MODEL: 'groq-fixture-model',
      OLLAMA_BASE_URL: ollama.origin,
      OLLAMA_MODEL: 'ollama-fixture-model',
    };
    const client = createLlmProvider(env);
    await expect(client.generate(request)).resolves.toMatchObject({
      provider: 'ollama',
    });
    await expect(
      createLlmProvider(env).generate(request),
    ).resolves.toMatchObject({ provider: 'ollama' });
    expect(groq.requests).toHaveLength(1);
    expect(ollama.requests).toHaveLength(2);
  },
);

test('honors Retry-After on 503 and shares the cooldown across clients', async () => {
  const groq = await startFakeProvider((response, index) => {
    if (index === 0) response.writeHead(503, { 'Retry-After': '31' }).end();
    else response.end(completion);
  });
  const ollama = await startFakeProvider();
  const env = {
    LLM_PROVIDERS: 'groq,ollama',
    GROQ_BASE_URL: groq.origin,
    GROQ_MODEL: 'groq-fixture-model',
    OLLAMA_BASE_URL: ollama.origin,
    OLLAMA_MODEL: 'ollama-fixture-model',
  };
  for (const client of [createLlmProvider(env), createLlmProvider(env)]) {
    await expect(client.generate(request)).resolves.toMatchObject({
      provider: 'ollama',
    });
  }
  expect(groq.requests).toHaveLength(1);
  expect(ollama.requests).toHaveLength(2);
});

test.each([
  '2028-12-09T00:00:00Z',
  'Wed, 31 Feb 2028 00:00:00 GMT',
  'Mon, 09 Dec 2028 00:00:00 GMT',
  '-1',
  '1.5',
])('uses backoff for invalid Retry-After %j', async (header) => {
  const groq = await startFakeProvider((response, index) => {
    if (index === 0) response.writeHead(429, { 'Retry-After': header }).end();
    else response.end(completion);
  });
  const client = createLlmProvider({
    LLM_PROVIDERS: 'groq',
    LLM_MAX_RETRY_WAIT_MS: '350',
    GROQ_BASE_URL: groq.origin,
    GROQ_MODEL: 'groq-fixture-model',
  });
  await expect(client.generate(request)).resolves.toMatchObject({
    provider: 'groq',
  });
  expect(groq.requests).toHaveLength(2);
  expect(groq.requests[1].at - groq.requests[0].at).toBeGreaterThanOrEqual(245);
});

test.each([
  ['seconds', '9'.repeat(330)],
  ['IMF-fixdate', 'Sat, 09 Dec 2028 00:00:00 GMT'],
  ['RFC 850 date', 'Saturday, 09-Dec-28 00:00:00 GMT'],
  ['asctime date', 'Sat Dec  9 00:00:00 2028'],
])('caps valid Retry-After %s at five minutes', async (_, header) => {
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  vi.setSystemTime(new Date('2026-12-09T00:00:00Z'));
  const groq = await startFakeProvider((response, index) => {
    if (index === 0) response.writeHead(429, { 'Retry-After': header }).end();
    else response.end(completion);
  });
  const env = {
    LLM_PROVIDERS: 'groq',
    LLM_MAX_RETRY_WAIT_MS: '0',
    GROQ_BASE_URL: groq.origin,
    GROQ_MODEL: 'groq-fixture-model',
  };
  await expect(createLlmProvider(env).generate(request)).rejects.toMatchObject({
    code: 'providers_exhausted',
  });
  vi.advanceTimersByTime(299_999);
  await expect(createLlmProvider(env).generate(request)).rejects.toMatchObject({
    code: 'providers_exhausted',
  });
  expect(groq.requests).toHaveLength(1);
  vi.advanceTimersByTime(1);
  await expect(createLlmProvider(env).generate(request)).resolves.toMatchObject(
    {
      provider: 'groq',
    },
  );
  expect(groq.requests).toHaveLength(2);
});

test('consumes one cumulative retry wait budget across providers', async () => {
  const groq = await startFakeProvider((response) => {
    response.writeHead(503).end();
  });
  const ollama = await startFakeProvider((response) => {
    response.writeHead(503).end();
  });
  const client = createLlmProvider({
    LLM_PROVIDERS: 'groq,ollama',
    LLM_MAX_RETRY_WAIT_MS: '350',
    GROQ_BASE_URL: groq.origin,
    GROQ_MODEL: 'groq-fixture-model',
    OLLAMA_BASE_URL: ollama.origin,
    OLLAMA_MODEL: 'ollama-fixture-model',
  });
  await expect(client.generate(request)).rejects.toMatchObject({
    code: 'providers_exhausted',
    resumable: true,
  });
  expect(groq.requests).toHaveLength(2);
  expect(ollama.requests).toHaveLength(1);
});

test('serializes concurrent Groq requests across clients', async () => {
  let inFlight = 0;
  let peak = 0;
  const groq = await startFakeProvider(async (response) => {
    peak = Math.max(peak, ++inFlight);
    await sleep(50);
    inFlight--;
    response.end(completion);
  });
  const env = {
    LLM_PROVIDERS: 'groq',
    GROQ_BASE_URL: groq.origin,
    GROQ_MODEL: 'groq-fixture-model',
  };
  await Promise.all([
    createLlmProvider(env).generate(request),
    createLlmProvider(env).generate(request),
  ]);
  expect(groq.requests).toHaveLength(2);
  expect(peak).toBe(1);
});

test.each(['0', '25'])(
  'falls back before a queued generation exceeds its %s ms retry budget',
  async (budget) => {
    let signalCooldown!: () => void;
    const cooldown = new Promise<void>((resolve) => {
      signalCooldown = resolve;
    });
    const groq = await startFakeProvider((response, index) => {
      if (index === 0) response.writeHead(429, { 'Retry-After': '1' }).end();
      else response.end(completion);
    });
    const ollama = await startFakeProvider();
    const env = {
      LLM_PROVIDERS: 'groq,ollama',
      GROQ_BASE_URL: groq.origin,
      GROQ_MODEL: 'groq-fixture-model',
      OLLAMA_BASE_URL: ollama.origin,
      OLLAMA_MODEL: 'ollama-fixture-model',
    };
    const first = createLlmProvider(env, {
      onAttempt({ status }) {
        if (status === 429) signalCooldown();
      },
    }).generate(request);
    await cooldown;
    try {
      await expect(
        createLlmProvider({ ...env, LLM_MAX_RETRY_WAIT_MS: budget }).generate(
          request,
        ),
      ).resolves.toMatchObject({ provider: 'ollama' });
      expect(groq.requests).toHaveLength(1);
    } finally {
      await expect(first).resolves.toMatchObject({ provider: 'groq' });
    }
    expect(groq.requests).toHaveLength(2);
  },
);

test('isolates a throwing observer from results and cooldown', async () => {
  const groq = await startFakeProvider((response, index) => {
    if (index === 0) response.writeHead(429, { 'Retry-After': '31' }).end();
    else response.end(completion);
  });
  const ollama = await startFakeProvider();
  const env = {
    LLM_PROVIDERS: 'groq,ollama',
    GROQ_BASE_URL: groq.origin,
    GROQ_MODEL: 'groq-fixture-model',
    OLLAMA_BASE_URL: ollama.origin,
    OLLAMA_MODEL: 'ollama-fixture-model',
  };
  const observer = vi.fn(() => {
    throw new Error('Synthetic observer failure');
  });
  await expect(
    createLlmProvider(env, { onAttempt: observer }).generate(request),
  ).resolves.toMatchObject({ provider: 'ollama' });
  await expect(createLlmProvider(env).generate(request)).resolves.toMatchObject(
    {
      provider: 'ollama',
    },
  );
  expect(observer).toHaveBeenCalledTimes(2);
  expect(groq.requests).toHaveLength(1);
  expect(ollama.requests).toHaveLength(2);
});

test('handles an async observer rejection without crashing the caller', async () => {
  const ollama = await startFakeProvider();
  const { stdout } = await runProviderChild(`
    const result = await createLlmProvider(${JSON.stringify({
      LLM_PROVIDERS: 'ollama',
      OLLAMA_BASE_URL: ollama.origin,
      OLLAMA_MODEL: 'ollama-fixture-model',
    })}, { async onAttempt() { throw new Error('Synthetic observer failure'); } }).generate({
      messages: ${JSON.stringify(request.messages)},
      validate(value) { return value; },
    });
    await new Promise(setImmediate);
    console.log(JSON.stringify(result.value));
  `);
  expect(JSON.parse(stdout)).toEqual(outcome);
  expect(ollama.requests).toHaveLength(1);
});

test.each(['content-length', 'chunked'])(
  'bounds %s responses in bytes and falls back',
  async (framing) => {
    const oversized = JSON.stringify({
      ...JSON.parse(completion),
      padding: 'é'.repeat(16),
    });
    const limit = Buffer.byteLength(oversized) - 4;
    expect(oversized.length).toBeLessThan(limit);
    const groq = await startFakeProvider((response) => {
      if (framing === 'content-length') {
        response.setHeader('Content-Length', Buffer.byteLength(oversized));
        response.end(oversized);
      } else {
        response.write(oversized.slice(0, -10));
        response.end(oversized.slice(-10));
      }
    });
    const ollama = await startFakeProvider();
    const client = createLlmProvider({
      LLM_PROVIDERS: 'groq,ollama',
      LLM_MAX_RESPONSE_BYTES: String(limit),
      LLM_MAX_RETRY_WAIT_MS: '0',
      GROQ_BASE_URL: groq.origin,
      GROQ_MODEL: 'groq-fixture-model',
      OLLAMA_BASE_URL: ollama.origin,
      OLLAMA_MODEL: 'ollama-fixture-model',
    });
    await expect(client.generate(request)).resolves.toMatchObject({
      provider: 'ollama',
      value: outcome,
    });
    expect(groq.requests).toHaveLength(1);
    expect(ollama.requests).toHaveLength(1);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('"status":"invalid_response"'),
    );
  },
);

test('accepts a response exactly at the configured byte limit', async () => {
  const ollama = await startFakeProvider();
  await expect(
    createLlmProvider({
      LLM_PROVIDERS: 'ollama',
      LLM_MAX_RESPONSE_BYTES: String(Buffer.byteLength(completion)),
      OLLAMA_BASE_URL: ollama.origin,
      OLLAMA_MODEL: 'ollama-fixture-model',
    }).generate(request),
  ).resolves.toMatchObject({ value: outcome });
});

test('validates provider output within the retry budget and logs only safe metadata', async () => {
  const groq = await startFakeProvider((response) => {
    response.end(
      JSON.stringify({
        choices: [
          { message: { content: JSON.stringify({ invalid: sourceText }) } },
        ],
      }),
    );
  });
  const ollama = await startFakeProvider();
  const client = createLlmProvider({
    LLM_PROVIDERS: 'groq,ollama',
    GROQ_BASE_URL: groq.origin,
    GROQ_MODEL: 'groq-fixture-model',
    GROQ_API_KEY: fakeKey,
    OLLAMA_BASE_URL: ollama.origin,
    OLLAMA_MODEL: 'ollama-fixture-model',
  });
  await expect(client.generate(request)).resolves.toMatchObject({
    value: outcome,
    provider: 'ollama',
  });
  const logs = vi.mocked(console.error).mock.calls;
  expect(logs).toHaveLength(4);
  for (const [index, args] of logs.entries()) {
    expect(args).toHaveLength(1);
    expect(String(args[0])).not.toContain(fakeKey);
    expect(String(args[0])).not.toContain(sourceText);
    expect(JSON.parse(String(args[0]))).toEqual({
      provider: index < 3 ? 'groq' : 'ollama',
      status: index < 3 ? 'invalid_response' : 200,
      elapsedMs: expect.any(Number),
    });
  }
});

test.each([
  'https://external.invalid/v1',
  'http://127.external.invalid/v1',
  'http://192.0.2.1/v1',
])('refuses %s in local-only mode before any network request', (endpoint) => {
  expect(() =>
    createLlmProvider({
      LLM_PROVIDERS: 'groq',
      LLM_LOCAL_ONLY: 'true',
      GROQ_BASE_URL: endpoint,
    }),
  ).toThrow(
    expect.objectContaining({
      code: 'local_only',
      resumable: false,
      message: expect.stringContaining('External providers are disabled'),
    }),
  );
  expect(http.request).not.toHaveBeenCalled();
  expect(https.request).not.toHaveBeenCalled();
});

test('local-only mode skips external entries and pins localhost to loopback', async () => {
  const ollama = await startFakeProvider();
  const client = createLlmProvider({
    LLM_PROVIDERS: 'groq,ollama',
    LLM_LOCAL_ONLY: 'true',
    GROQ_BASE_URL: 'https://external.invalid/v1',
    OLLAMA_BASE_URL: ollama.origin.replace('127.0.0.1', 'localhost') + '/v1',
    OLLAMA_MODEL: 'ollama-fixture-model',
  });
  await expect(client.generate(request)).resolves.toMatchObject({
    provider: 'ollama',
  });
  expect(https.request).not.toHaveBeenCalled();
  expect(http.request).toHaveBeenCalledTimes(1);
  expect(ollama.requests).toHaveLength(1);
});

test('local-only mode sends a real HTTP request to IPv6 loopback', async () => {
  const ollama = await startFakeProvider(undefined, '::1');
  expect(ollama.origin).toMatch(/^http:\/\/\[::1\]:/);
  const client = createLlmProvider({
    LLM_PROVIDERS: 'groq,ollama',
    LLM_LOCAL_ONLY: 'true',
    GROQ_BASE_URL: 'https://[2001:db8::1]/v1',
    OLLAMA_BASE_URL: `${ollama.origin}/v1`,
    OLLAMA_MODEL: 'ollama-fixture-model',
  });
  await expect(client.generate(request)).resolves.toMatchObject({
    value: outcome,
    provider: 'ollama',
  });
  expect(https.request).not.toHaveBeenCalled();
  expect(ollama.requests).toHaveLength(1);
  expect(ollama.requests[0].path).toBe('/v1/chat/completions');
});

test('does not follow a redirect even when its destination is reachable', async () => {
  const destination = await startFakeProvider();
  const ollama = await startFakeProvider((response) => {
    response.writeHead(307, { Location: `${destination.origin}/canary` }).end();
  });
  const client = createLlmProvider({
    LLM_PROVIDERS: 'ollama',
    LLM_LOCAL_ONLY: 'true',
    OLLAMA_BASE_URL: ollama.origin,
    OLLAMA_MODEL: 'ollama-fixture-model',
  });
  await expect(client.generate(request)).rejects.toMatchObject({
    code: 'providers_exhausted',
    resumable: true,
  });
  expect(ollama.requests).toHaveLength(1);
  expect(destination.requests).toHaveLength(0);
});

test.each(['', '-1', '1.5', '1e3', '2147483648'])(
  'rejects invalid retry wait %j before I/O',
  (wait) => {
    expect(() => createLlmProvider({ LLM_MAX_RETRY_WAIT_MS: wait })).toThrow(
      expect.objectContaining({
        code: 'configuration',
        resumable: false,
        message: expect.stringContaining('LLM_MAX_RETRY_WAIT_MS'),
      }),
    );
    expect(http.request).not.toHaveBeenCalled();
    expect(https.request).not.toHaveBeenCalled();
  },
);

test.each(['', '0', '-1', '1.5', '1e3', '16777217'])(
  'rejects invalid response byte limit %j before I/O',
  (limit) => {
    expect(() =>
      createLlmProvider({
        LLM_PROVIDERS: 'groq',
        GROQ_BASE_URL: 'https://external.invalid/v1',
        GROQ_MODEL: 'groq-fixture-model',
        LLM_MAX_RESPONSE_BYTES: limit,
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'configuration',
        message: expect.stringContaining('LLM_MAX_RESPONSE_BYTES'),
      }),
    );
    expect(http.request).not.toHaveBeenCalled();
    expect(https.request).not.toHaveBeenCalled();
  },
);

test('a shared attempt guard stops retries and fallback before sending another request', async () => {
  const unavailable = await startFakeProvider((res) => {
    res.writeHead(503).end();
  });
  const fallback = await startFakeProvider();
  let attempts = 0;
  const exhausted = new Error('fixture budget exhausted');
  const provider = createLlmProvider(
    {
      LLM_PROVIDERS: 'first,second',
      FIRST_BASE_URL: unavailable.origin,
      FIRST_MODEL: 'test',
      SECOND_BASE_URL: fallback.origin,
      SECOND_MODEL: 'test',
    },
    {
      beforeAttempt: () => {
        if (attempts === 3) throw exhausted;
        attempts++;
      },
    },
  );
  await expect(provider.generate(request)).rejects.toBe(exhausted);
  expect(unavailable.requests).toHaveLength(3);
  expect(fallback.requests).toHaveLength(0);
});

test('the configured provider cap prevents a third fallback', async () => {
  const first = await startFakeProvider((res) => {
    res.writeHead(410).end();
  });
  const second = await startFakeProvider((res) => {
    res.writeHead(410).end();
  });
  const third = await startFakeProvider();
  const provider = createLlmProvider(
    {
      LLM_PROVIDERS: 'first,second,third',
      FIRST_BASE_URL: first.origin,
      FIRST_MODEL: 'test',
      SECOND_BASE_URL: second.origin,
      SECOND_MODEL: 'test',
      THIRD_BASE_URL: third.origin,
      THIRD_MODEL: 'test',
    },
    { maxProviders: 2 },
  );
  await expect(provider.generate(request)).rejects.toBeInstanceOf(
    LlmProviderError,
  );
  expect(first.requests).toHaveLength(1);
  expect(second.requests).toHaveLength(1);
  expect(third.requests).toHaveLength(0);
});
