import assert from 'node:assert/strict';
import test from 'node:test';
import { bridgeDestination } from '../tools/iphone-local-bridge.mjs';

test('iPhone development HTTPS relay routes member requests to fixed local origins', () => {
  assert.equal(bridgeDestination('GET', '/v1/ready'), 8787);
  assert.equal(bridgeDestination('HEAD', '/v1/audio/synthetic-id/download'), 8787);
  assert.equal(bridgeDestination('PUT', '/v1/official/publications/synthetic-id/uploads/synthetic-id/body'), 8787);
  assert.equal(bridgeDestination('GET', '/v1/posts?q=%E6%97%A5%E6%9C%AC%E8%AA%9E'), 8787);
  assert.equal(bridgeDestination('POST', '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-local-key'), 9099);
  assert.equal(bridgeDestination('POST', '/securetoken.googleapis.com/v1/token?key=demo-local-key'), 9099);

  for (const path of [
    '/emulator/v1/projects/demo-soramaru-auth/accounts', '/v1/staff/auth/token',
    '/v1/public/deletion-requests', '/v1/STAFF', '/v1/staff%2Fauth',
    '/v1/../v1/posts', '/v1/staff/../posts', '//example.invalid/v1/posts',
    '/\\example.invalid/v1/posts', 'https://example.invalid/v1/posts',
    '/securetoken.googleapis.com/v1/token?key=other',
  ]) assert.equal(bridgeDestination('POST', path), null, path);
  assert.equal(bridgeDestination('GET', '/securetoken.googleapis.com/v1/token?key=demo-local-key'), null);
  assert.equal(bridgeDestination('CONNECT', '/v1/posts'), null);
});
