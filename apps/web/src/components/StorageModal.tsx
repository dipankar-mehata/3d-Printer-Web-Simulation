import * as Dialog from '@radix-ui/react-dialog';
import { CheckCircle2, HardDrive, ShieldCheck, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useLabStore } from '../store/useLabStore';
import {
  clearAllLocalCachesAndOpfs,
  inspectLocalStorageInventory,
  type StorageInventory,
} from '../storage/opfsManager';

export function StorageModal() {
  const open = useLabStore((s) => s.storageModalOpen);
  const setOpen = useLabStore((s) => s.setStorageModalOpen);
  const [inventory, setInventory] = useState<StorageInventory | null>(null);
  const [verifying, setVerifying] = useState(false);

  const refresh = useCallback(async (verifyAssets = false) => {
    setVerifying(verifyAssets);
    const inv = await inspectLocalStorageInventory(verifyAssets);
    setInventory(inv);
    setVerifying(false);
  }, []);

  useEffect(() => {
    if (open) {
      void refresh(false);
    }
  }, [open, refresh]);

  const handleClearCaches = async () => {
    await clearAllLocalCachesAndOpfs();
    await refresh(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/30 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[62] w-[calc(100vw-24px)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 text-xs text-[var(--text-primary)] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
            <Dialog.Title className="flex items-center gap-2 text-sm font-semibold text-[#111113]">
              <HardDrive className="h-4 w-4 text-[#52525B]" />
              Local Browser Cache &amp; OPFS Storage
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1 text-[#71717A] transition hover:bg-[#F3F4F6] hover:text-[#111113]">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>
          <div className="space-y-3 py-4">
            <p className="leading-relaxed text-[#52525B]">
              All models, sliced G-code, knowledge base indices, and optional quantized AI weights
              are stored locally in your browser via OPFS and Cache API ($0 server storage).
            </p>
            <div className="space-y-1 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6] p-3 font-mono text-[11px] text-[#111113] tabular-nums">
              <div>Origin Storage Used: {inventory ? `${inventory.usageMb.toFixed(2)} MB` : 'Checking...'}</div>
              <div>Estimated Browser Quota: {inventory ? `${inventory.quotaMb} MB` : '...'}</div>
              <div>
                OPFS Support: {inventory?.opfsSupported ? 'Enabled' : 'Fallback'} (
                {inventory?.opfsFiles.length ?? 0} files) • Cache API Buckets:{' '}
                {inventory?.cacheApiNames.length ?? 0}
              </div>
            </div>

            {inventory?.verifiedAssets && inventory.verifiedAssets.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-[#E4E4E7] bg-[#F3F4F6]/60 p-2.5 font-mono text-[10px]">
                <div className="font-semibold text-[#111113]">SHA-256 Asset Integrity:</div>
                {inventory.verifiedAssets.map((a) => (
                  <div key={a.path} className="flex items-center justify-between gap-2 text-[#52525B]">
                    <span className="flex items-center gap-1.5 truncate text-[#111113]">
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-[#111113]" />
                      {a.path}
                    </span>
                    <span className="shrink-0 text-[#71717A] tabular-nums">
                      {(a.bytes / 1024).toFixed(0)} KiB • {a.sha256Prefix}…
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                data-testid="verify-sha256-btn"
                disabled={verifying}
                onClick={() => refresh(true)}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-[#111113] py-2 font-medium text-white transition hover:bg-[#27272A] disabled:opacity-50"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {verifying ? 'Hashing...' : 'Verify SHA-256 Integrity'}
              </button>
              <button
                type="button"
                data-testid="clear-cache-btn"
                onClick={handleClearCaches}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white py-2 font-medium text-red-700 transition hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear OPFS &amp; Cache
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
