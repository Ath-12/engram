import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DemoError, demoConnection } from './config.mts';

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
