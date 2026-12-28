# SnapID

Turns snapshots of printed passport photographs, including ones stapled to registration forms, into clean passport photos. It takes hundreds at a time and runs entirely on your own computer.

## Run it

Needs Node 22 and Python 3.11 or newer.

```
npm install
npm start
```

Then open http://localhost:3000. The first start installs the Python packages and downloads the image models (about 180 MB). On Windows it uses the Redis in `redis5/`; elsewhere it needs `redis-server` installed. Ctrl+C stops everything.

With Docker instead: `docker compose up --build`.

## What happens to a photo

| Stage | What it does | Where |
| --- | --- | --- |
| Find | Finds the face, turns sideways shots upright, then searches outwards for the four edges of the print | `lab/faces.py`, `lab/find_print.py` |
| Flatten | Removes the camera angle | `lab/pipeline.py` |
| Level | Turns the head so the eyes are level | `lab/pipeline.py` |
| Cut out | Separates the person from the old backdrop | `lab/cutout.py` |
| Finish | Light, noise, sharpness, framing, new backdrop | `lab/finish.py`, `lab/frame.py` |

Nothing is generated or repainted on the face. Exposure is judged from the old backdrop, never from skin, so dark skin is not lightened.

If the edges are unclear, no face is found or there are several faces, the photo is marked **Needs you** and you point out the corners. Finished photos with a doubt attached, such as pale clothes on a pale backdrop, are listed under **Worth a look**.

Filenames are kept exactly. Two files with the same name in one batch become `name.jpg` and `name (2).jpg`. The ending only changes if you pick a different file type, or for HEIC and WebP, which become JPG.

## Settings

Environment variables: `PORT` (3000), `HOST` (127.0.0.1), `WORKER_CONCURRENCY` (2), `MODEL_THREADS` (half the cores), `MAX_BATCH_FILES` (2000), `MAX_FILE_BYTES` (20 MB).

## Put it online for free

`npm run share` gives SnapID a public https address through Tailscale Funnel while your computer is on and the window stays open. Install Tailscale from https://tailscale.com/download and sign in first. It asks you to choose a password on first use; `npm run password` changes it and signs everyone out.

Everyone with the password sees every batch. Without a password, SnapID answers only on the computer it runs on. Photos stay in `data/` until you delete the batch from its menu.
