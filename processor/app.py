"""Local image service. Pictures are read from and written to this machine's disk and go nowhere else."""
import json
import os
import traceback
from contextlib import asynccontextmanager
from pathlib import Path

import cv2
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from lab import cutout, faces, pipeline

DATA = Path(os.getenv('DATA_DIR') or Path(__file__).resolve().parents[1] / 'data').resolve()


@asynccontextmanager
async def lifespan(_):
    cv2.setNumThreads(2)
    cutout.session()                    # downloads on first run, then loads, before the first photo arrives
    faces.weights.path('face_detection_yunet_2023mar.onnx')
    yield


app = FastAPI(title='passport-image-service', lifespan=lifespan)


class Job(BaseModel):
    input_path: str
    output_path: str
    work: str
    settings: dict = {}
    corners: list[tuple[float, float]] | None = None


def _inside(path):
    p = Path(path).resolve()
    if not p.is_relative_to(DATA):
        raise HTTPException(400, 'Path is outside the data folder')
    return str(p)


@app.get('/health')
def health():
    return {'ok': True}


@app.post('/process')
def process(job: Job):
    """Streams one JSON object per line: a line per stage, then the outcome."""
    src, dst, work = _inside(job.input_path), _inside(job.output_path), _inside(job.work)
    if job.corners is not None and len(job.corners) != 4:
        raise HTTPException(400, 'Four corners are needed')

    def lines():
        try:
            for step in pipeline.run(src, dst, work, job.settings, job.corners):
                yield json.dumps(step) + '\n'
        except pipeline.NeedsYou as e:
            yield json.dumps({'review': str(e), 'choices': e.choices}) + '\n'
        except Exception as e:
            traceback.print_exc()
            yield json.dumps({'error': f'{type(e).__name__}: {e}'[:300]}) + '\n'
    return StreamingResponse(lines(), media_type='application/x-ndjson')
