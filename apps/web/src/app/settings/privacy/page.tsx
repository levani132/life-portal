'use client';
import { FoodSharingControls } from '../../../components/food-sharing-controls';
import { TrainingSharingControls } from '../../../components/training-sharing-controls';
import { AppShell } from '../../../components/app-shell';
import { PortalPreferencesPanel } from '../../../components/portal-preferences';
import { OnlineStatusSetting } from '../../../components/online-status-setting';
export default function PrivacyPage() {
  return (
    <AppShell>
      <PortalPreferencesPanel mode="privacy" />
      <div className="mx-auto max-w-2xl">
        <FoodSharingControls />
        <TrainingSharingControls />
        <div className="mt-4 empty:hidden">
          <OnlineStatusSetting />
        </div>
      </div>
    </AppShell>
  );
}
