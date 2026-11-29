// Runs the service on a random port and calls it over HTTP, like a site would.
// Run with `npm test`.
import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import {after, before, describe, test} from 'node:test';
import {Resvg} from '@resvg/resvg-js';
import jsQRModule from 'jsqr';
import {PNG} from 'pngjs';
import {app} from '../src/app.ts';

let base: string;
let server: ReturnType<typeof app.listen>;
before(() => new Promise<void>(done => {
  server = app.listen(0, () => {
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    done();
  });
}));
after(() => server.close());

// jsqr is CommonJS: at runtime the default import is the function, but its types say otherwise.
const jsQR = jsQRModule as unknown as typeof jsQRModule.default;

const URL_TEXT = 'https://example.com/orders/1234';

const get = (params: Record<string, string>) => fetch(`${base}/qr-code?${new URLSearchParams(params)}`);
const post = (body: unknown) => fetch(`${base}/qr-code`, {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const bytes = async (res: Response) => Buffer.from(await res.arrayBuffer());

function decodePng(buf: Buffer) {
  const png = PNG.sync.read(buf);
  const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  return {width: png.width, height: png.height, text: code?.data};
}

function decodeSvg(svg: string) {
  return decodePng(Buffer.from(new Resvg(svg).render().asPng()));
}

describe('story 1: generate a scannable code', () => {
  test('a link with no options gives a PNG that decodes to exactly that link', async () => {
    const res = await get({text: URL_TEXT});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    const {text, width, height} = decodePng(await bytes(res));
    assert.equal(text, URL_TEXT);
    assert.deepEqual([width, height], [256, 256]); // default size
  });

  test('format svg gives a valid SVG document that decodes to the text', async () => {
    const res = await get({text: URL_TEXT, format: 'svg'});
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /^image\/svg\+xml/);
    const svg = await res.text();
    assert.match(svg, /^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.equal(decodeSvg(svg).text, URL_TEXT);
  });

  test('size 512 gives a 512 x 512 PNG', async () => {
    const {width, height, text} = decodePng(await bytes(await get({text: URL_TEXT, size: '512'})));
    assert.deepEqual([width, height], [512, 512]);
    assert.equal(text, URL_TEXT);
  });

  test('every size from 64 to 2048 comes out exactly that size', async () => {
    for (const size of [64, 65, 100, 255, 257, 333, 512, 777, 1000, 1999, 2048]) {
      const {width, height} = decodePng(await bytes(await get({text: URL_TEXT, size: String(size)})));
      assert.deepEqual([width, height], [size, size], `size ${size}`);
    }
  });

  test('the same text, size and format twice give byte-for-byte identical images', async () => {
    for (const format of ['png', 'svg']) {
      const params = {text: URL_TEXT, size: '300', format};
      const [a, b] = await Promise.all([get(params).then(bytes), get(params).then(bytes)]);
      assert.ok(a.equals(b), format);
    }
  });

  test('POST with a JSON body gives the same image as GET', async () => {
    const viaPost = await bytes(await post({text: URL_TEXT, size: 512, format: 'png'}));
    const viaGet = await bytes(await get({text: URL_TEXT, size: '512', format: 'png'}));
    assert.ok(viaPost.equals(viaGet));
  });

  test('long and non-ASCII text round-trips', async () => {
    // 2048: the library stretches modules to fractional widths, and a code this dense
    // doesn't decode at some smaller sizes (e.g. 1024). See "How the image is drawn" in the README.
    for (const text of ['x'.repeat(2000), 'Café ☕ naïve 日本語']) {
      const res = await post({text, size: 2048});
      assert.equal(res.status, 200);
      assert.equal(decodePng(await bytes(res)).text, text);
    }
  });

  test('format is case-insensitive', async () => {
    assert.equal((await get({text: URL_TEXT, format: 'SVG'})).status, 200);
  });
});

describe('story 2: reject bad requests clearly', () => {
  async function assert400(res: Response, detail: string) {
    assert.equal(res.status, 400);
    assert.match(res.headers.get('content-type') ?? '', /^application\/json/);
    assert.deepEqual(await res.json(), {detail});
  }

  test('empty or missing text: text is required', async () => {
    await assert400(await get({text: ''}), 'text is required');
    await assert400(await get({}), 'text is required');
    await assert400(await post({text: ''}), 'text is required');
    await assert400(await post({}), 'text is required');
  });

  test('text longer than 2,000 characters: text exceeds 2000 characters', async () => {
    await assert400(await post({text: 'a'.repeat(2001)}), 'text exceeds 2000 characters');
    await assert400(await get({text: 'a'.repeat(2001)}), 'text exceeds 2000 characters');
  });

  test('format jpg: lists the allowed formats', async () => {
    await assert400(await get({text: URL_TEXT, format: 'jpg'}), 'format must be one of: png, svg');
    await assert400(await post({text: URL_TEXT, format: 'jpg'}), 'format must be one of: png, svg');
  });

  test('size outside 64-2048: states the allowed range', async () => {
    for (const size of ['63', '2049', '0', '-5', '100.5', 'big', '']) {
      await assert400(await get({text: URL_TEXT, size}), 'size must be an integer between 64 and 2048');
    }
    await assert400(await post({text: URL_TEXT, size: 4096}), 'size must be an integer between 64 and 2048');
  });

  test('sizes at the edges of the range are accepted', async () => {
    assert.equal((await get({text: URL_TEXT, size: '64'})).status, 200);
    assert.equal((await get({text: URL_TEXT, size: '2048'})).status, 200);
  });

  test('text that needs more pixels than the size: says the smallest size that works', async () => {
    const res = await post({text: 'a'.repeat(2000), size: 64});
    assert.equal(res.status, 400);
    assert.match((await res.json()).detail, /^size must be at least \d+ for this text$/);
  });

  test('multi-byte text too big for any QR code', async () => {
    await assert400(await post({text: '日'.repeat(2000), size: 2048}), 'text is too long to fit in a QR code');
  });

  test('text that is not a string, and broken JSON', async () => {
    await assert400(await post({text: 42}), 'text must be a string');
    await assert400(await post('{not json'), 'body is not valid JSON');
    await assert400(await post([URL_TEXT]), 'body must be a JSON object');
  });

  test('other methods: 405', async () => {
    const res = await fetch(`${base}/qr-code`, {method: 'DELETE'});
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'GET, HEAD, POST');
  });
});
