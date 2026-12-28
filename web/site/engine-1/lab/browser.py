"""Steps the pipeline from JavaScript, which runs the model between steps."""
import json

import numpy as np

from . import pipeline

_run = None
tensor = None


def begin(source, target, work, settings, corners):
    global _run
    _run = pipeline.run(source, target, work, json.loads(settings), json.loads(corners))


def step(mask=None):
    global tensor
    try:
        out = _run.send(None if mask is None else np.asarray(mask, np.float32).reshape(320, 320))
    except StopIteration:
        return ''
    except pipeline.NeedsYou as e:
        return json.dumps({'review': str(e), 'choices': e.choices})
    except Exception as e:
        return json.dumps({'error': f'{type(e).__name__}: {e}'[:300]})
    if 'infer' in out:
        tensor = out['infer']
        return 'infer'
    return json.dumps(out)
