# PDF Tools

Merge PDFs and convert images and documents into one PDF, entirely in the browser.

- **Private by design.** Files are processed on the user's device with JavaScript. Nothing is uploaded, stored or logged by the app.
- **Free to host.** It is deployed as a static-assets-only Cloudflare Worker (no server code). Static asset requests are free and unlimited on the Workers Free plan.

## Supported files

| Type | Formats | How it's converted |
|------|---------|--------------------|
| PDF | `.pdf` | Pages copied as-is (text stays selectable) |
| Images | JPG, PNG, WebP, GIF, BMP, AVIF, SVG, ICO, HEIC/HEIF | One image per page. Page size A4, Letter or same as the image, with optional margin. Phone photos are auto-rotated using their EXIF data |
| Word | `.docx` | Rendered with docx-preview, then captured as page images |
| Excel | `.xlsx`, `.xls`, `.xlsb`, `.ods`, `.csv`, `.tsv` | One table per sheet, landscape when wide (max 2,000 rows × 60 columns per sheet) |
| PowerPoint | `.pptx` | One page per slide, at the original slide size |
| Text and code | `.txt`, `.md`, `.json`, `.xml`, source files… | Monospaced, wrapped |
| HTML | `.html` | Sanitised (no scripts or external resources), rendered in a sandboxed iframe |

Not supported: `.doc`, `.ppt`, `.odt`, `.odp`, `.rtf`, Apple iWork files, TIFF and password-protected PDFs. The page explains this to users.

## Privacy guarantees

1. `wrangler.jsonc` has no `main` script, so the Worker can only return the built files in `dist/`. There is no endpoint that could receive a file.
2. `public/_headers` sets a strict Content-Security-Policy: scripts only from this origin, no `eval`, `connect-src 'self'`, `form-action 'none'`. The page can't send data to other hosts even if a library tried.
3. No cookies, analytics, KV, R2 or D1.
4. `test/e2e.mjs` fails loudly if the page makes requests to another host, or any request other than GET.

## Develop

```bash
npm install
npm run dev        # Vite dev server (no CSP headers)
npm run preview    # build + wrangler dev on http://localhost:8787 (with the real headers)
node test/e2e.mjs  # end-to-end test against the preview server; output in test/out/
```

## Deploy

Pushes to `main` deploy automatically through Cloudflare Workers Builds (build: `npm run build`, deploy: `npx wrangler deploy`). Live at https://pdf-tools.fiqq.workers.dev.

Manual deploy:

```bash
npm run deploy     # vite build && wrangler deploy (manual)
```

Wrangler needs `CLOUDFLARE_API_TOKEN` (permission "Workers Scripts: Edit") and `CLOUDFLARE_ACCOUNT_ID`, or an interactive `wrangler login`.

## Libraries

pdf-lib (MIT), docx-preview (Apache-2.0), SheetJS `xlsx` (Apache-2.0), pptx-preview (closed source, free for personal and commercial use), html2canvas (MIT), heic-to (LGPL-3.0, loaded unmodified as a separate chunk), JSZip (MIT).
