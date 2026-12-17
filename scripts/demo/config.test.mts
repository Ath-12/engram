import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DemoError, demoConnection, nightlyDemoConnection } from './config.mts';

const key = 'ENGRAM_DEMO_SEED_DATABASE_URL';
const expectedHost = '127.0.0.1';
const target = `postgresql://engram_app:synthetic@${expectedHost}:5433/engram_demo`;

function validate(url: string) {
  return demoConnection(
    { [key]: url, ENGRAM_DEMO_EXPECT_HOST: expectedHost },
    key,
    'engram_app',
  );
}

test('accepts the expected authority, explicit port and normal TLS settings', () => {
  const url = `${target}?sslmode=require&channel_binding=require`;
  assert.equal(validate(url), url);
});

for (const [name, value] of [
  ['host', '127.0.0.2'],
  ['hostaddr', '127.0.0.2'],
  ['port', '5434'],
  ['service', 'synthetic'],
  ['options', 'synthetic'],
  ['uselibpqcompat', 'true'],
  ['sslmode', 'no-verify'],
] as const) {
  test(`rejects an unsafe ${name} parameter before connecting`, () => {
    const url = new URL(target);
    url.searchParams.set(name, value);
    assert.throws(() => validate(url.href), DemoError);
  });
}

const nightlyUrl =
  'postgresql://engram_app:synthetic@demo.example.invalid/engram_demo?sslmode=verify-full';
const nightlyEnv = {
  ENGRAM_DEMO_DREAM_DATABASE_URL: nightlyUrl,
  ENGRAM_DEMO_EXPECT_HOST: 'demo.example.invalid',
  DATABASE_URL:
    'postgresql://engram_app:synthetic@private.example.invalid/engram',
};

test('nightly dream accepts the dedicated TLS connection', () => {
  assert.equal(nightlyDemoConnection(nightlyEnv), nightlyUrl);
});

for (const [caseName, override] of [
  [
    'a private database',
    {
      ENGRAM_DEMO_DREAM_DATABASE_URL: nightlyUrl.replace(
        '/engram_demo?',
        '/engram?',
      ),
    },
  ],
  [
    'a private host with the demo database name',
    {
      ENGRAM_DEMO_DREAM_DATABASE_URL: nightlyUrl.replace(
        'demo.example.invalid',
        'private.example.invalid',
      ),
    },
  ],
  ['a private fallback URL', { ENGRAM_DEMO_DREAM_DATABASE_URL: undefined }],
  ['a missing expected host', { ENGRAM_DEMO_EXPECT_HOST: undefined }],
  [
    'an effective host override',
    {
      ENGRAM_DEMO_DREAM_DATABASE_URL:
        nightlyUrl + '&host=private.example.invalid',
    },
  ],
  [
    'connection options',
    { ENGRAM_DEMO_DREAM_DATABASE_URL: nightlyUrl + '&options=synthetic' },
  ],
  [
    'a different login',
    {
      ENGRAM_DEMO_DREAM_DATABASE_URL: nightlyUrl.replace(
        'engram_app',
        'engram_demo_owner',
      ),
    },
  ],
  [
    'TLS without hostname verification',
    {
      ENGRAM_DEMO_DREAM_DATABASE_URL: nightlyUrl.replace(
        'verify-full',
        'require',
      ),
    },
  ],
] as const) {
  test(`nightly dream rejects ${caseName} before connecting`, () => {
    assert.throws(
      () => nightlyDemoConnection({ ...nightlyEnv, ...override }),
      DemoError,
    );
  });
}
