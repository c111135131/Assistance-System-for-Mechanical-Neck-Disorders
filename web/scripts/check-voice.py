"""Verify PCM and shorten only the silence after countdowns."""
from array import array
from pathlib import Path
import json, wave
root = Path(__file__).resolve().parents[1] / 'public/audio/zh-TW'
items = json.loads((root / 'manifest.json').read_text(encoding='utf8'))
for item in items:
    path = root / item['file']
    with wave.open(str(path),'rb') as src:
        params = src.getparams()
        assert params.sampwidth == 2 and params.nchannels == 1, path
        data = array('h', src.readframes(params.nframes))
        assert data and max(data) > 100, path
    if item['id'].startswith('countdown.'):
        end = max(i for i, sample in enumerate(data) if abs(sample)>100) + int(params.framerate*.07)
        if end < len(data):
            with wave.open(str(path),'wb') as out:
                out.setparams(params)
                out.writeframes(data[:end].tobytes())
        print(item['id'], round(min(end,len(data))/params.framerate,2))
print(len(items),'verified')
