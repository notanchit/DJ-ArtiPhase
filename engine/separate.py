"""Offline four-stem separation. Keep full-resolution audio out of the web server."""
import argparse
import hashlib
import json
import subprocess
import tempfile
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model


def vocal_map(mix, vocals, rate):
    # Half-second bins: suppress quiet bleed using both absolute and relative RMS.
    levels = []
    for offset in range(0, mix.shape[1], rate // 2):
        window = slice(offset, offset + rate // 2)
        rms = mix[:, window].square().mean().sqrt().item()
        voice = vocals[:, window].square().mean().sqrt().item()
        levels.append(round(100 * min(1, voice / max(rms, .04))))
    return levels


def separate(model, path, destination, seconds):
    rate = model.samplerate
    limit = ['-t', str(seconds)] if seconds else []
    raw = subprocess.check_output([
        'ffmpeg', '-nostdin', '-v', 'error', '-i', str(path), *limit,
        '-map', '0:a:0', '-ac', '2', '-ar', str(rate), '-f', 'f32le', 'pipe:1',
    ])
    mix = torch.from_numpy(np.frombuffer(raw, dtype='<f4').reshape(-1, 2).T.copy())
    del raw
    ref = mix.mean(0)
    center, scale = ref.mean(), ref.std()
    if not torch.isfinite(scale) or scale < 1e-6:
        raise ValueError(f'No usable audio in {path.name}')
    # The full track stays in RAM; Demucs only sends individual segments to CUDA.
    with torch.no_grad():
        sources = apply_model(model, ((mix - center) / scale)[None], device='cuda',
                              shifts=0, split=True, overlap=.25)[0]
    sources.mul_(scale).add_(center)
    if not torch.isfinite(sources).all():
        raise ValueError('Non-finite model output')
    levels = vocal_map(mix, sources[model.sources.index('vocals')], rate)
    # Shared gain prevents clipping without changing the balance between stems.
    gain = .99 / max(1, sources.abs().max().item())
    for name, source in zip(model.sources, sources):
        file = destination / f'{name}.flac'
        sf.write(file, (source * gain).T.numpy(), rate, subtype='PCM_24')
        info = sf.info(file)
        if info.frames != mix.shape[1] or info.channels != 2 or info.samplerate != rate:
            raise ValueError(f'Invalid export: {file.name}')
    return levels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', nargs='+', type=Path)
    parser.add_argument('--preview', action='store_true', help='Only separate the first 12 seconds')
    args = parser.parse_args()
    if not torch.cuda.is_available():
        parser.error('CUDA unavailable. Run with the project GPU environment.')
    output = Path(__file__).resolve().parents[1] / 'stems'
    output.mkdir(exist_ok=True)
    model = None
    print('CUDA:', torch.cuda.get_device_name(), flush=True)
    for path in args.files:
        with path.open('rb') as file:
            digest = hashlib.file_digest(file, 'sha256').hexdigest()
        folder = output / (digest + ('-preview' if args.preview else ''))
        if folder.exists():
            print('Already separated:', path.name)
            continue
        if model is None:
            model = get_model('htdemucs').eval()
        started = time.monotonic()
        with tempfile.TemporaryDirectory(dir=output) as directory:
            temp = Path(directory)
            levels = separate(model, path, temp, 12 if args.preview else None)
            (temp / 'source.txt').write_text(path.name, encoding='utf-8')
            if not args.preview:
                (temp / 'vocals.json').write_text(json.dumps(levels), encoding='utf-8')
            temp.rename(folder)
        print(f'{path.name} -> {folder.name} in {time.monotonic()-started:.1f}s', flush=True)
    print(f'Peak CUDA memory: {torch.cuda.max_memory_allocated()/2**30:.2f} GiB')


if __name__ == '__main__':
    main()
