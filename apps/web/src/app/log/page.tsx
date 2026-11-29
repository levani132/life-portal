'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { PortalState } from '@life-portal/shared-types';
import { AppShell } from '../../components/app-shell';
import { FoodCamera } from '../../components/food-camera';
import { rememberCaptureMode } from '../../lib/capture';
import { useApi } from '../../lib/hooks';

/**
 * Spec 051: the Food camera, opened by the centre button. Like the new post page it sits outside
 * the swiping tabs, with no header or tab bar, and closing goes back to where the person was.
 */
function FoodCapture() {
  const router = useRouter();
  const access = useApi<PortalState>('/portal').data?.access;
  const canPost = !!(access?.foodPosts && access.social && access.nutrition);
  useEffect(() => rememberCaptureMode('food'), []);
  return (
    <FoodCamera
      onClose={() => {
        if (window.history.length > 1) router.back();
        else router.replace('/');
      }}
      onPost={canPost ? () => router.replace('/new') : undefined}
    />
  );
}

export default function LogPage() {
  return (
    <AppShell>
      <FoodCapture />
    </AppShell>
  );
}
