import { WorkspaceShell } from './app/WorkspaceShell';

export default function App() {
  // Note: crates/slicer-wasm initializes inside slicer.worker.ts so the main UI
  // thread avoids duplicating WASM linear heap (< 250 MB memory budget).
  return <WorkspaceShell />;
}
