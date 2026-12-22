export interface LabRouteConfig {
  labId: string | null;
  embed: boolean;
  theme: 'light' | 'dark' | null;
  lock: boolean;
  invalidId: string | null;
}

const VALID_LAB_IDS = new Set([
  'lab-01',
  'lab-02',
  'lab-03',
  'lab-04',
  'lab-05',
  'lab-06',
  'lab-07',
  'lab-08',
  'lab-09',
  'lab-10',
  'lab-11',
  'lab-12',
  'lab-13',
  'lab-14',
  'lab-15',
  'lab-16',
]);

export function parseLabRoute(): LabRouteConfig {
  if (typeof window === 'undefined') {
    return { labId: null, embed: false, theme: null, lock: false, invalidId: null };
  }
  const params = new URLSearchParams(window.location.search);
  let rawLab = params.get('lab');
  if (!rawLab) {
    const match = window.location.pathname.match(/\/lab\/(lab-\d{2})/i);
    if (match?.[1]) rawLab = match[1].toLowerCase();
  }
  const embed = params.get('embed') === '1';
  const rawTheme = params.get('theme');
  const theme = rawTheme === 'dark' || rawTheme === 'light' ? rawTheme : null;
  const lockParam = params.get('lock');

  if (rawLab) {
    const normalized = rawLab.toLowerCase();
    if (VALID_LAB_IDS.has(normalized)) {
      return {
        labId: normalized,
        embed,
        theme,
        lock: lockParam !== '0',
        invalidId: null,
      };
    }
    return { labId: null, embed, theme, lock: false, invalidId: rawLab };
  }
  return { labId: null, embed, theme, lock: false, invalidId: null };
}

export function postLabEvent(
  event:
    | { type: 'LAB_READY'; labId: string; title: string; totalSteps: number }
    | { type: 'LAB_STEP_CHANGED'; labId: string; stepIndex: number; totalSteps: number }
    | { type: 'LAB_COMPLETED'; labId: string; outcome: string; metrics?: Record<string, string | number> },
): void {
  if (typeof window === 'undefined' || window.parent === window) return;
  try {
    window.parent.postMessage({ source: '3d-printing-vlab', ...event }, '*');
  } catch {
    // Ignore cross-origin postMessage restrictions
  }
}
