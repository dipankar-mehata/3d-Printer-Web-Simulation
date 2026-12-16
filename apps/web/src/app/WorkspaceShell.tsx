import { CommandBar } from '../components/CommandBar';
import { SlicerDrawer } from '../components/SlicerDrawer';
import { ViewportPane } from '../components/ViewportPane';
import { TelemetryDrawer } from '../components/TelemetryDrawer';
import { ChatbotDrawer } from '../components/ChatbotDrawer';
import { StorageModal } from '../components/StorageModal';

export function WorkspaceShell() {
  return (
    <div className="relative h-full w-full overflow-hidden bg-gradient-to-b from-[#F6F6F8] to-[#EAECEF] text-[#111113]">
      {/* Full-Bleed Open 3D Studio Viewport (80%+ unobstructed visual stage) */}
      <ViewportPane />

      {/* Minimal Floating Top Command Bar */}
      <CommandBar />

      {/* Floating Left Collapsible Controls Drawer (Simple + Advanced) */}
      <SlicerDrawer />

      {/* On-Demand Slide-Over Telemetry, Diagnostics & AI Assistant Drawers */}
      <TelemetryDrawer />
      <ChatbotDrawer />

      {/* Local Browser Cache & SHA-256 Storage Manager Modal */}
      <StorageModal />
    </div>
  );
}
