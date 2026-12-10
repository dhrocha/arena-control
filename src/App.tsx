import { Navigate, Route, Routes } from "react-router-dom";
import { DashboardPage } from "./client/dashboard/DashboardPage";
import { AdminPage } from "./client/admin/AdminPage";
import { ControlPage } from "./client/control/ControlPage";
import { ArenaPage } from "./client/arena/ArenaPage";
import { PeladaPage } from "./client/pelada/PeladaPage";
import { SetupPage } from "./client/setup/SetupPage";
import { SettingsPage } from "./client/settings/SettingsPage";
import { EffectsPage } from "./client/effects/EffectsPage";
import { SponsorsPage } from "./client/sponsors/SponsorsPage";
import { AdminPinGate } from "./components/auth/AdminPinGate";

export function App() {
  return (
    <div className="app-shell">
      <Routes>
        <Route path="/" element={<AdminPinGate><DashboardPage /></AdminPinGate>} />
        <Route path="/admin" element={<AdminPinGate><AdminPage /></AdminPinGate>} />
        <Route path="/control" element={<ControlPage />} />
        <Route path="/pelada" element={<PeladaPage />} />
        <Route path="/arena" element={<ArenaPage />} />
        <Route path="/setup" element={<AdminPinGate><SetupPage /></AdminPinGate>} />
        <Route path="/settings" element={<AdminPinGate><SettingsPage /></AdminPinGate>} />
        <Route path="/effects" element={<AdminPinGate><EffectsPage /></AdminPinGate>} />
        <Route path="/sponsors" element={<AdminPinGate><SponsorsPage /></AdminPinGate>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}
