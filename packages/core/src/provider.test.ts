import http from 'node:http';
import https from 'node:https';
import { text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';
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
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Fake HTTP server did not bind a TCP port.');
  const origin = `http://127.0.0.1:${address.port}`;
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
});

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
