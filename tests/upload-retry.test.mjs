import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GitHub, GitHubError } from '../src/admin/github.js';

test('a transient blob failure retries identical content and stops after success', async () => {
  const client = new GitHub('test');
  const sent = [], retries = [];
  client.req = async (method, url, payload) => {
    sent.push({ method, url, payload });
    if (sent.length === 1) throw new GitHubError('unavailable', 503);
    return { sha: 'same-content' };
  };
  assert.deepEqual(await client.blob('abc', { pause: async () => {}, onRetry: n => retries.push(n) }), { sha: 'same-content' });
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0], sent[1]);
  assert.deepEqual(retries, [2]);
});

test('authorization failures never retry and persistent service failures are bounded', async () => {
  const client = new GitHub('test');
  for (const [status, limit] of [[403, 1], [503, 3]]) {
    let calls = 0;
    client.req = async () => { calls++; throw new GitHubError('test error', status); };
    await assert.rejects(client.blob('abc', { pause: async () => {} }), e => e.status === status);
    assert.equal(calls, limit);
  }
});
