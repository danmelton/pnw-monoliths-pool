---
title: QR code
description: A stateless QR code generator microservice
---

# qr-code

Turns any text or link into a QR code image that a phone camera can scan. TypeScript +
Express; spec in `openapi.json`. Stateless: nothing is stored, and the same text, size and
format always give byte-for-byte the same image.

- Endpoint: `GET` or `POST http://localhost:3003/qr-code` (under `docker compose`)
- Communication: REST API (HTTP; JSON in, PNG or SVG out, JSON errors)

## Run it

From the repo root: `docker compose up --build -d qr-code`. `src/` is mounted, so edits
reload live. After adding a package (`npm install <pkg>` in this folder), rebuild with the
same command.

Alone, without Docker: `npm install && npm start` (http://localhost:3000).

Tests: `npm test` starts the service on a random port, calls it over HTTP and decodes the
images it returns. `npm run typecheck` checks the types.

## How to request data

Three inputs, sent either as a query string (`GET`) or a JSON body (`POST`). Both give the
same image.

| Input    | Description |
| -------- | ----------- |
| `text`   | Required. The text or link to encode, 1 to 2000 characters. |
| `size`   | Width and height in pixels, an integer from 64 to 2048. Defaults to 256. |
| `format` | `png` or `svg` (any case). Defaults to `png`. |

`GET` is the easy one for a web page, because the URL can go straight into an image tag:

```html
<img src="http://localhost:3003/qr-code?text=https%3A%2F%2Fexample.com%2Forders%2F1234&size=512" alt="QR code">
```

`POST` suits long text or code that already has a JSON client:

```ts
const res = await fetch('http://localhost:3003/qr-code', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({text: 'https://example.com/orders/1234', size: 512, format: 'svg'}),
});
```

## How to receive data

| Status | When | Body |
| ------ | ---- | ---- |
| 200 | The request is valid | The image: `image/png` or `image/svg+xml`, exactly `size` × `size` pixels |
| 400 | `text` is missing or empty | `{"detail": "text is required"}` |
| 400 | `text` is longer than 2000 characters | `{"detail": "text exceeds 2000 characters"}` |
| 400 | `format` isn't `png` or `svg` | `{"detail": "format must be one of: png, svg"}` |
| 400 | `size` isn't an integer from 64 to 2048 | `{"detail": "size must be an integer between 64 and 2048"}` |
| 400 | The text needs more pixels than `size` gives (long text at a small size) | `{"detail": "size must be at least 185 for this text"}` |
| 400 | Other problems (text not a string, body not JSON, multi-byte text too big for any QR code) | `{"detail": "..."}` |
| 405 | Any method other than GET, HEAD or POST | `{"detail": "Method not allowed"}` |

Images come with `Cache-Control: public, max-age=31536000, immutable`, since the same
request always gives the same image.

```ts
if (res.ok) {
  const image = await res.blob();           // the PNG or SVG
} else {
  const {detail} = await res.json();
  console.error(res.status, detail);        // 400 text exceeds 2000 characters
}
```

## How the image is drawn

The [`qrcode`](https://www.npmjs.com/package/qrcode) package encodes and draws the code,
with error correction level M and a 4-module quiet zone (the white border the QR standard
asks for). The image is always exactly `size` × `size`. To fit that, the library scales
modules to fractional pixel widths, so very dense codes (close to 2000 characters) can fail
to decode at some sizes. A larger size, or shorter text, fixes it.

## Test program

The **QR code generator** panel in the repo's `test.html` calls the service with
`getQrCode(text, size, format)` and `postQrCode(body)`, and reports what came back (type, bytes, width and height; for GET, a URL you can open to see and scan the code).
It only talks to the service over HTTP (`fetch`). Open `test.html` in a browser and press
**Send request**.

## UML sequence diagram

```mermaid
sequenceDiagram
    actor Client as Site
    participant API as qr-code API

    Client->>API: GET /qr-code?text=...&size=&format=<br/>or POST /qr-code { text, size?, format? }
    Note over Client,API: size: 64 to 2048, default 256. format: png or svg, default png

    alt request is valid
        API-->>Client: 200 image/png or image/svg+xml<br/>size x size pixels, same bytes every time
    else text, size or format is invalid
        API-->>Client: 400 application/json<br/>Error { detail }
    end

    Client->>API: PUT, DELETE, ... /qr-code
    API-->>Client: 405 application/json, Allow: GET, HEAD, POST<br/>Error { detail }
```
