'use client';
import { AppShell } from '../../components/app-shell';
import { ActivityList } from '../../components/notifications';
import { OwnWallpaper } from '../../components/portal-wallpaper';
import { useIsDesktop } from '../../lib/desk';

export default function ActivityPage() {
  // LP-265: on a desktop Activity is one of the rail's screens, beside Home, Messages and Search,
  // so your wallpaper stays behind it; on a phone it is a screen opened from Home.
  const desktop = useIsDesktop();
  return (
    <AppShell>
      <OwnWallpaper enabled={desktop} />
      <div className="mx-auto max-w-2xl">
        <ActivityList />
      </div>
    </AppShell>
  );
}
