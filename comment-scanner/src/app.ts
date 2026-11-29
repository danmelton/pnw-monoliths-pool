import express, {type Request, type Response} from 'express';
import {parseComment, scan} from './scanner.ts';

export const app = express();
app.use(express.json({limit: '64kb'}));

// Log one line per request once it finishes; shows up in `docker compose logs comment-scanner`.
// The comment itself is never logged.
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
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  if (req.method === 'OPTIONS') return void res.sendStatus(204);
  next();
});

app.post('/scan', async (req: Request, res: Response) => {
  if (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body)) {
    return void res.status(400).json({detail: 'body must be a JSON object'});
  }
  const input = parseComment(req.body);
  if ('error' in input) return void res.status(400).json({detail: input.error});
  res.json(await scan(input.comment));
});

app.all('/scan', (_req, res) => {
  res.set('Allow', 'POST').status(405).json({detail: 'Method not allowed'});
});

// Malformed JSON bodies: a clear 400 instead of Express's HTML error page.
app.use((err: {type?: string}, _req: Request, res: Response, next: (e: unknown) => void) => {
  if (err.type === 'entity.parse.failed') return void res.status(400).json({detail: 'body is not valid JSON'});
  if (err.type === 'entity.too.large') return void res.status(400).json({detail: 'body is too large'});
  next(err);
});
