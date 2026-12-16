import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { buildProceduralPrinterRig } from '../apps/web/src/viewport/PrinterRig.ts';

// Minimal Blob/FileReader shim for GLTFExporter binary export in Node.js
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class NodeFileReader {
    result = null;
    onloadend = null;
    onerror = null;
    readAsArrayBuffer(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          if (this.onloadend) this.onloadend({ target: this });
        })
        .catch((err) => {
          if (this.onerror) this.onerror(err);
        });
    }
    readAsDataURL(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
          if (this.onloadend) this.onloadend({ target: this });
        })
        .catch((err) => {
          if (this.onerror) this.onerror(err);
        });
    }
  };
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(rootDir, 'apps', 'web', 'public', 'assets', 'printer');
fs.mkdirSync(outDir, { recursive: true });

const nodes = buildProceduralPrinterRig(false);
const exporter = new GLTFExporter();
const glbBuffer = await exporter.parseAsync(nodes.root, { binary: true });
const outFile = path.join(outDir, 'fdm_printer.glb');
fs.writeFileSync(outFile, Buffer.from(glbBuffer));
console.log(`[generate-printer-glb] Wrote ${outFile} (${(glbBuffer.byteLength / 1024).toFixed(1)} KiB)`);
