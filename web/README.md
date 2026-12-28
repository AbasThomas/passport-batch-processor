# SnapID for the web

`site/` is the whole public website: static files, no server. Photos are processed in the visitor's browser and never uploaded.

- **Publish on Cloudflare Pages:** drag `site` into Workers & Pages, Create application, Pages, upload. It reads `_headers`.
- **Publish on Vercel:** in a terminal inside `site`, run `npx vercel --prod`. It reads `vercel.json`. Keep the folder under 100 MB.
- Both files hold the same security headers and switch on multi-core processing, so change them together.
- **Preview:** `python tools/serve.py`, then open http://localhost:4000. Opening index.html directly does not work.
- **Changing anything inside `engine-1/`:** browsers keep that folder for a year. Rename it (`engine-2`), change the name in `js/worker.js` and `_headers`, and update `sizes.json` with the new file sizes.

`engine-1/lab` is the image pipeline, adapted from `processor/lab` so the browser runs the model. The two copies are separate: a fix in one does not reach the other.
- **The 3D desk on the opening screen** is written in `scene/` (people, paper, desk) with three.js. After a change run `npm install` once, then `npm run build`, which writes `site/js/desk.js`.
