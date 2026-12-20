# Canvas preview performance

Measured on 2026-12-20 against baseline `c3ce6bd41063` and the optimized working
tree on the same shared Linux 7.0.0-48-generic VPS (x86-64, Intel Xeon E5-2680 v4,
10 logical CPUs). Node 24.23.0 and Playwright 1.65.2 were used. Tests started an
isolated loopback server and a synthetic database.

## Browser playback

The regression tests instrument `putImageData` on the preview canvas and advance
the Chromium clock by 500 ms after playback starts. The studio fixture has two
16×16 frames with 2000 ms durations, so its first frame remains visible during
the measurement. The template fixture is Bouncing slime, with four 125 ms frames.

| Workload | Baseline Canvas writes | Optimized Canvas writes |
| --- | ---: | ---: |
| Studio, stable frame | 31 | 0 |
| Template, animated preview | 32 | 4 |

The first render, frame transitions and edits to the displayed frame still
produce the expected RGBA pixels. The studio test also verifies that playback
continues after an edit and wraps back to the updated frame. The counts measure
Canvas writes, independently of wall-clock frame rate or CPU utilization.

After building the isolated preview, run the regressions with the project runtime.

```sh
npm --prefix frontend run build -- --outDir ../.preview-dist --emptyOutDir
npm --prefix frontend run test:e2e -- --grep 'animation preview repaints only|template animation renders only'
```

## Drawing preview composition

The previous implementation cloned the active layer and recomposited the full
stack for every brush update. The optimized implementation copies the existing
composite and resolves the visible color at each changed coordinate. The test
workload uses a 128×128 canvas with four visible layers, a dense background,
patterned upper layers and a 64-pixel brush draft. Both implementations returned
identical pixels, including transparent draft colors.

| Composition method | Median time | Observed range |
| --- | ---: | ---: |
| Full stack recomposition | 1.203 ms | 1.134–1.252 ms |
| Draft coordinate recomposition | 0.146 ms | 0.135–0.176 ms |

The measured median ratio was 8.22×. The measurement covered seven batches of
400 iterations per implementation, 100 warmup iterations per implementation, and
alternating execution order. It isolates composition from Canvas upload, React
rendering and network activity, so it does not establish an end-to-end frame rate.

For reproducibility, run the following from the repository root with Node 24.23.0.

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { composite, compositeDraft } from './frontend/src/editor.ts';
const width = 128, area = width * width;
const colors = ['#abcdef', '#227799', '#a99244', '#123456'];
const layers = Array.from({ length: 4 }, (_, layer) => ({
  id: String(layer), name: `Layer ${layer}`, visible: true, locked: false,
  state: Array.from({ length: area }, (_, i) =>
    layer === 0 || (i + layer) % (layer + 3) === 0
      ? colors[(i + layer) % colors.length] : null),
}));
const base = composite(layers, area);
const draft = new Map(Array.from({ length: 64 }, (_, i) =>
  [((i >> 3) + 60) * width + (i % 8) + 60, i % 2 ? '#f0d0a0' : null]));
const before = () => composite(layers.map(layer => layer.id === '1'
  ? { ...layer, state: layer.state.map((color, i) =>
      draft.has(i) ? draft.get(i) : color) }
  : layer), area);
const after = () => compositeDraft(layers, base, '1', draft);
assert.deepEqual(before(), after());
let checksum = 0;
function measure(fn, count) {
  const start = performance.now();
  for (let i = 0; i < count; i++) checksum += fn()[i % area]?.length || 0;
  return (performance.now() - start) / count;
}
measure(before, 100);
measure(after, 100);
const oldTimes = [], newTimes = [];
for (let i = 0; i < 7; i++) {
  if (i % 2) {
    newTimes.push(measure(after, 400));
    oldTimes.push(measure(before, 400));
  } else {
    oldTimes.push(measure(before, 400));
    newTimes.push(measure(after, 400));
  }
}
for (const [label, times] of [['baseline', oldTimes], ['optimized', newTimes]]) {
  times.sort((a, b) => a - b);
  console.log(label, { min: times[0], median: times[3], max: times[6] });
}
console.log({ checksum });
JS
```

A separate five-batch sweep (100 iterations each, 40 warmups per variant) ran
while the isolated browser suite was active. It verified identical results and
showed that large selections benefit as well. These are exploratory median
composition times under that concurrent workload.

| Changed coordinates | Baseline | Optimized |
| ---: | ---: | ---: |
| 1 | 1.248 ms | 0.163 ms |
| 64 | 1.293 ms | 0.167 ms |
| 1,024 | 1.292 ms | 0.234 ms |
| 8,192 | 1.647 ms | 0.461 ms |
| 16,384 | 1.779 ms | 0.736 ms |
