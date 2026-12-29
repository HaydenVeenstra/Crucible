import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveConfinedPath,
  validateExternalApiUrl,
  validateGitHubSlug,
  VolatileCredentialVault,
} from './security';

test('validateExternalApiUrl blocks loopback, private, metadata, and non-HTTPS URLs', () => {
  const blocked = [
    'http://api.openai.com/v1/chat/completions',
    'https://localhost/v1/chat',
    'https://127.0.0.1/v1/chat',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.5/api',
    'https://192.168.1.1/api',
    'https://172.20.0.1/api',
    'https://[::1]/api',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@api.openai.com/v1/chat',
  ];

  for (const url of blocked) {
    const res = validateExternalApiUrl(url);
    assert.equal(res.ok, false, `Expected "${url}" to be blocked`);
  }
});

test('validateExternalApiUrl accepts valid external HTTPS API endpoints', () => {
  const allowed = [
    'https://api.openai.com/v1/chat/completions',
    'https://api.anthropic.com/v1/messages',
    'https://openrouter.ai/api/v1/chat/completions',
  ];

  for (const url of allowed) {
    const res = validateExternalApiUrl(url);
    assert.equal(res.ok, true, `Expected "${url}" to be allowed`);
  }
});

test('validateGitHubSlug normalizes URLs and blocks traversal', () => {
  const ok1 = validateGitHubSlug('facebook/react');
  assert.equal(ok1.ok, true);
  if (ok1.ok) assert.equal(ok1.slug, 'facebook/react');

  const ok2 = validateGitHubSlug('https://github.com/vercel/next.js.git');
  assert.equal(ok2.ok, true);
  if (ok2.ok) assert.equal(ok2.slug, 'vercel/next.js');

  assert.equal(validateGitHubSlug('../etc/passwd').ok, false);
  assert.equal(validateGitHubSlug('only-one-segment').ok, false);
});

test('resolveConfinedPath blocks path traversal outside base directory', () => {
  assert.equal(resolveConfinedPath('/tmp/workspace', '../secret.txt'), null);
  assert.equal(resolveConfinedPath('/tmp/workspace', '/etc/passwd'), null);
  assert.equal(resolveConfinedPath('/tmp/workspace', 'src/App.tsx'), '/tmp/workspace/src/App.tsx');
});

test('VolatileCredentialVault masks keys and removes them cleanly', () => {
  const vault = new VolatileCredentialVault();
  const status = vault.set('openai-1', 'sk-test-1234567890abcd');
  assert.equal(status.hasServerKey, true);
  assert.equal(status.maskedKey, 'sk-••••abcd');
  assert.equal(vault.get('openai-1'), 'sk-test-1234567890abcd');
  vault.remove('openai-1');
  assert.equal(vault.get('openai-1'), undefined);
});
