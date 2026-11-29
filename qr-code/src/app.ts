import express, {type Request, type Response} from 'express';
import {BadRequest, parseRequest, render} from './qr.ts';

export const app = express();
app.use(express.json({limit: '64kb'}));

// Log one line per request once it finishes; shows up in `docker compose logs qr-code`.
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`${new Date().toISOString()} ${req.method} ${req.path} ${res.statusCode} ${Date.now() - start}ms`);
  });
  next();
});

// Let the test page (and other browser origins) call this API.
app.use((req, res, next) => {
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  if (req.method === 'OPTIONS') return void res.sendStatus(204);
  next();
});

const CONTENT_TYPES = {png: 'image/png', svg: 'image/svg+xml'} as const;

async function sendCode(raw: Record<string, unknown>, res: Response) {
  try {
    const request = parseRequest(raw);
    const image = await render(request);
    // Nothing is stored and the output depends only on the input, so it can be cached for good.
    res.set({'Content-Type': CONTENT_TYPES[request.format], 'Cache-Control': 'public, max-age=31536000, immutable'});
    res.send(image);
  } catch (e) {
    if (e instanceof BadRequest) return void res.status(400).json({detail: e.message});
    throw e;
  }
}

// GET suits <img src="...">; POST suits long text or a JSON client. Same inputs, same result.
app.get('/qr-code', (req: Request, res: Response) => sendCode(req.query, res));
app.post('/qr-code', (req: Request, res: Response) => {
  if (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body)) {
    return void res.status(400).json({detail: 'body must be a JSON object'});
  }
  return sendCode(req.body, res);
});

app.all('/qr-code', (_req, res) => {
  res.set('Allow', 'GET, HEAD, POST').status(405).json({detail: 'Method not allowed'});
});

// Malformed JSON bodies: a clear 400 instead of Express's HTML error page.
app.use((err: {status?: number; type?: string}, _req: Request, res: Response, next: (e: unknown) => void) => {
  if (err.type === 'entity.parse.failed') return void res.status(400).json({detail: 'body is not valid JSON'});
  if (err.type === 'entity.too.large') return void res.status(400).json({detail: 'body is too large'});
  next(err);
});
