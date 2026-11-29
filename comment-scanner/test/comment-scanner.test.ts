// Runs the service on a random port and calls it over HTTP, like a site would.
// Run with `npm test`.
import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import {after, before, describe, test} from 'node:test';
import {app} from '../src/app.ts';
import {loadModel} from '../src/toxicity.ts';

let base: string;
let server: ReturnType<typeof app.listen>;
// The real model: loading it takes a few seconds, once.
before(() => loadModel(), {timeout: 120_000});
before(() => new Promise<void>(done => {
  server = app.listen(0, () => {
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    done();
  });
}));
after(() => server.close());

const post = (body: unknown) => fetch(`${base}/scan`, {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const scan = async (comment: string) => {
  const res = await post({comment});
  assert.equal(res.status, 200, comment);
  return res.json();
};
const assertVerdict = async (comment: string, verdict: object) => assert.deepEqual(await scan(comment), verdict, comment);

const BLOCKED_PROFANITY = {allowed: false, reason: 'profanity'};
const BLOCKED_HARASSMENT = {allowed: false, reason: 'harassment'};
const ALLOWED = {allowed: true, reason: null};

describe('story 1: block abusive comments', () => {
  test('a word on the blocked-terms list: profanity', async () => {
    for (const comment of ['This bag is shit', 'what the fuck is this price', 'Bullshit listing']) {
      await assertVerdict(comment, BLOCKED_PROFANITY);
    }
  });

  test('an insult or threat at a person: harassment', async () => {
    for (const comment of ["you're a worthless idiot", 'you’re a worthless idiot', 'You are so stupid', 'seller is a moron', 'kill yourself', 'what a pathetic loser you are']) {
      await assertVerdict(comment, BLOCKED_HARASSMENT);
    }
  });

  test('both: harassment, the more serious reason', async () => {
    await assertVerdict("you're a fucking idiot", BLOCKED_HARASSMENT);
  });

  test('clean comments are allowed', async () => {
    for (const comment of [
      'Love this bag, is the strap original?',
      'Does it ship to Canada?',
      'The old strap was worthless, glad this one is leather',
      'You look great in this colour!',
      'Size: S M L XL',
    ]) {
      await assertVerdict(comment, ALLOWED);
    }
  });
});

describe('story 2: catch disguised words', () => {
  test('symbol swaps (@ for a, 1 for i, $ for s)', async () => {
    for (const comment of ['$hit', 'sh1t', '@$$hole', 'b1tch', 'fvck', 'what an id1ot']) {
      assert.equal((await scan(comment)).allowed, false, comment);
    }
  });

  test('split by spaces or punctuation', async () => {
    for (const comment of ['i.d.i.o.t', 'f u c k', 's.h.i.t', 's-h-i-t', 'this is b u l l s h i t', 'you are an i d i o t']) {
      assert.equal((await scan(comment)).allowed, false, comment);
    }
  });

  test('a clean word with a blocked word inside it is allowed', async () => {
    for (const comment of ['Scunthorpe', 'classic', 'I live in Scunthorpe and love classic bags', 'assassin', 'Passed the class test', 'cocktail bag', 'therapist approved', 'Made in the U.S.A.']) {
      await assertVerdict(comment, ALLOWED);
    }
  });
});

describe('bad requests', () => {
  async function assert400(res: Response, detail: string) {
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), {detail});
  }

  test('missing, empty, not a string, too long, not JSON', async () => {
    await assert400(await post({}), 'comment is required');
    await assert400(await post({comment: ''}), 'comment is required');
    await assert400(await post({comment: 42}), 'comment must be a string');
    await assert400(await post({comment: 'a'.repeat(2001)}), 'comment exceeds 2000 characters');
    await assert400(await post('{not json'), 'body is not valid JSON');
    await assert400(await post(['hi']), 'body must be a JSON object');
  });

  test('2000 characters is fine', async () => {
    assert.equal((await post({comment: 'a'.repeat(2000)})).status, 200);
  });

  test('other methods: 405', async () => {
    const res = await fetch(`${base}/scan`);
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'POST');
  });
});
