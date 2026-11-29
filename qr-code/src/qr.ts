import QRCode from 'qrcode';

export const MAX_TEXT_LENGTH = 2000;
export const MIN_SIZE = 64;
export const MAX_SIZE = 2048;
export const DEFAULT_SIZE = 256;
export const FORMATS = ['png', 'svg'] as const;
export type Format = (typeof FORMATS)[number];

// Fixed settings, so the same text, size and format always give the same bytes.
const ERROR_CORRECTION = 'M';
const MARGIN = 4; // quiet zone in modules, as the QR spec asks

export interface QrRequest {
  text: string;
  size: number;
  format: Format;
}

export class BadRequest extends Error {}

// Checks the raw inputs (from a query string or a JSON body) and fills in defaults.
// Throws BadRequest with the message the client sees.
export function parseRequest(raw: {text?: unknown; size?: unknown; format?: unknown}): QrRequest {
  const {text} = raw;
  if (text === undefined || text === null || text === '') throw new BadRequest('text is required');
  if (typeof text !== 'string') throw new BadRequest('text must be a string');
  // Count characters (code points), not UTF-16 units, so an emoji counts as one.
  if ([...text].length > MAX_TEXT_LENGTH) throw new BadRequest(`text exceeds ${MAX_TEXT_LENGTH} characters`);

  let format: Format = 'png';
  if (raw.format !== undefined) {
    const f = typeof raw.format === 'string' ? raw.format.toLowerCase() : raw.format;
    if (!FORMATS.includes(f as Format)) throw new BadRequest(`format must be one of: ${FORMATS.join(', ')}`);
    format = f as Format;
  }

  let size = DEFAULT_SIZE;
  if (raw.size !== undefined) {
    // Query strings arrive as text; a JSON body can send a number or a numeric string.
    const n = typeof raw.size === 'string' && raw.size.trim() !== '' ? Number(raw.size) : raw.size;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < MIN_SIZE || n > MAX_SIZE) {
      throw new BadRequest(`size must be an integer between ${MIN_SIZE} and ${MAX_SIZE}`);
    }
    size = n;
  }

  return {text, size, format};
}

// Renders the code with the qrcode library, at exactly size x size pixels.
export async function render({text, size, format}: QrRequest): Promise<Buffer> {
  let modules: number;
  try {
    modules = QRCode.create(text, {errorCorrectionLevel: ERROR_CORRECTION}).modules.size;
  } catch {
    // Only reachable with multi-byte text: 2000 ASCII characters always fit.
    throw new BadRequest('text is too long to fit in a QR code');
  }
  // Each module needs at least one pixel; below that the library ignores the width.
  const needed = modules + MARGIN * 2;
  if (size < needed) throw new BadRequest(`size must be at least ${needed} for this text`);

  const options = {errorCorrectionLevel: ERROR_CORRECTION, margin: MARGIN, width: size} as const;
  if (format === 'svg') return Buffer.from(await QRCode.toString(text, {...options, type: 'svg'}), 'utf8');
  return QRCode.toBuffer(text, {...options, type: 'png'});
}
