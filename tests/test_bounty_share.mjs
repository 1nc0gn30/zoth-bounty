import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const BountyShare = require('../public/bounty_share.js');

test('parseBountyView accepts the six views, rejects junk', () => {
  assert.deepEqual(BountyShare.parseBountyView('?view=pending'), { view: 'pending' });
  assert.deepEqual(BountyShare.parseBountyView('?view=comms'), { view: 'comms' });
  assert.equal(BountyShare.parseBountyView('?view=deleted'), null);
  assert.equal(BountyShare.parseBountyView('?view='), null);
  assert.equal(BountyShare.parseBountyView(''), null);
  assert.equal(BountyShare.parseBountyView('?foo=1'), null);
});

test('buildBountyQuery emits minimal query strings', () => {
  assert.equal(BountyShare.buildBountyQuery('ongoing'), '?view=ongoing');
  assert.equal(BountyShare.buildBountyQuery('all'), '');
  assert.equal(BountyShare.buildBountyQuery('nope'), '');
  assert.equal(BountyShare.buildBountyQuery(undefined), '');
});

test('build/parse round-trip', () => {
  assert.deepEqual(BountyShare.parseBountyView(BountyShare.buildBountyQuery('completed')), { view: 'completed' });
  assert.equal(BountyShare.parseBountyView(BountyShare.buildBountyQuery('all')), null);
});

test('VIEWS matches the six board filters', () => {
  assert.deepEqual(BountyShare.VIEWS, ['all', 'pending', 'ongoing', 'completed', 'possible', 'comms']);
});
