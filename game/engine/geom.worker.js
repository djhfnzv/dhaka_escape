// Module worker for the streaming world engine: decodes DKB1 building tiles and builds their geometry with the
// WASM kernel (wasm/kernels.wasm), or with the plain-JS port in kernel.js if WebAssembly is unavailable.
// It does not import three (workers can't use the page's import map); it returns raw typed arrays, transferred.
// Protocol: see createGeomHandler() in kernel.js. On start it posts { type: 'ready', wasm, error }.
import { loadKernel, createGeomHandler } from './kernel.js';

const boot = loadKernel(new URL('./wasm/kernels.wasm', import.meta.url)).then(({ kernel, error }) => {
  postMessage({ type: 'ready', wasm: kernel.wasm, error });
  return createGeomHandler(kernel);
});
const queue = [];
let handle = null;
boot.then(h => { handle = h; for (const m of queue.splice(0)) run(m); });
function run(m) {
  const out = handle(m);
  if (out) postMessage(out.msg, out.transfer);
}
self.onmessage = e => { if (handle) run(e.data); else queue.push(e.data); };
