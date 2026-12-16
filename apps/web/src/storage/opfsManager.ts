export interface OpfsCacheEntry {
  name: string;
  sizeBytes: number;
  sha256Prefix: string;
}

export interface StorageInventory {
  usageMb: number;
  quotaMb: number;
  opfsSupported: boolean;
  opfsFiles: OpfsCacheEntry[];
  cacheApiNames: string[];
  verifiedAssets: { path: string; bytes: number; sha256Prefix: string; ok: boolean }[];
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuf = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(hashBuf);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export async function writeOpfsFileWithDigest(
  filename: string,
  data: ArrayBuffer,
  expectedSha256?: string,
): Promise<{ sha256: string; bytes: number }> {
  const digest = await computeSha256Hex(data);
  if (expectedSha256 && digest !== expectedSha256.toLowerCase()) {
    throw new Error(`SHA-256 mismatch for ${filename}: expected ${expectedSha256}, got ${digest}`);
  }
  if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(filename, { create: true });
    const writable = await handle.createWritable();
    await writable.write(data);
    await writable.close();
  }
  return { sha256: digest, bytes: data.byteLength };
}

export async function inspectLocalStorageInventory(verifyStaticAssets = false): Promise<StorageInventory> {
  let usageMb = 0;
  let quotaMb = 0;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      usageMb = Math.round(((est.usage ?? 0) / (1024 * 1024)) * 100) / 100;
      quotaMb = Math.round((est.quota ?? 0) / (1024 * 1024));
    } catch {
      // Ignore browser quota restrictions
    }
  }

  const opfsFiles: OpfsCacheEntry[] = [];
  const opfsSupported = typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function';
  if (opfsSupported) {
    try {
      const root = await navigator.storage.getDirectory();
      const entries = (root as unknown as { values?: () => AsyncIterable<FileSystemHandle> }).values?.();
      if (entries) {
        for await (const handle of entries) {
          if (handle.kind === 'file') {
            const file = await (handle as FileSystemFileHandle).getFile();
            const buf = await file.arrayBuffer();
            const hex = await computeSha256Hex(buf);
            opfsFiles.push({
              name: handle.name,
              sizeBytes: file.size,
              sha256Prefix: hex.slice(0, 12),
            });
          }
        }
      }
    } catch {
      // Ignore if OPFS blocked in private browsing
    }
  }

  let cacheApiNames: string[] = [];
  if (typeof caches !== 'undefined') {
    try {
      cacheApiNames = await caches.keys();
    } catch {
      cacheApiNames = [];
    }
  }

  const verifiedAssets: StorageInventory['verifiedAssets'] = [];
  if (verifyStaticAssets && typeof fetch !== 'undefined') {
    const base = import.meta.env?.BASE_URL ?? '/';
    for (const assetPath of [
      `${base}kb/kb-centroids.json`,
      `${base}kb/kb-index.orama.json`,
      `${base}assets/printer/fdm_printer.glb`,
    ]) {
      try {
        const res = await fetch(assetPath);
        if (!res.ok) {
          verifiedAssets.push({ path: assetPath, bytes: 0, sha256Prefix: 'missing', ok: false });
          continue;
        }
        const buf = await res.arrayBuffer();
        const sha = await computeSha256Hex(buf);
        verifiedAssets.push({
          path: assetPath,
          bytes: buf.byteLength,
          sha256Prefix: sha.slice(0, 16),
          ok: true,
        });
      } catch {
        verifiedAssets.push({ path: assetPath, bytes: 0, sha256Prefix: 'error', ok: false });
      }
    }
  }

  return {
    usageMb,
    quotaMb,
    opfsSupported,
    opfsFiles,
    cacheApiNames,
    verifiedAssets,
  };
}

export async function clearAllLocalCachesAndOpfs(): Promise<void> {
  if (typeof caches !== 'undefined') {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  }
  if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
    try {
      const root = await navigator.storage.getDirectory();
      const entries = (root as unknown as { values?: () => AsyncIterable<FileSystemHandle> }).values?.();
      if (entries) {
        for await (const handle of entries) {
          await root.removeEntry(handle.name, { recursive: true });
        }
      }
    } catch {
      // Ignore OPFS errors in restricted contexts
    }
  }
}
