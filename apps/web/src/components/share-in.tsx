'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ImagePlus, Utensils } from 'lucide-react';
import type { PortalState } from '@life-portal/shared-types';
import { useApi } from '../lib/hooks';
import { useAuth } from '../lib/auth-context';
import { holdShared, onSharedFiles } from '../lib/share-in';
import { Modal } from './ui';

/**
 * LP-151: what to do with photos shared to LifePortal from another app. One photo can be logged as
 * a meal (the food camera reads it, with the usual consent) or posted; several photos or a video
 * can be posted. Nothing is sent anywhere until a choice is made.
 */
export function ShareIn() {
  const router = useRouter();
  const { user } = useAuth();
  const [files, setFiles] = useState<File[] | null>(null);
  const portal = useApi<PortalState>(user ? '/portal' : null).data;
  useEffect(() => onSharedFiles(setFiles), []);
  if (!files || !user) return null;
  const access = portal?.access;
  const canLog = !!access?.nutrition && !portal?.page && files.length === 1 && files[0].type.startsWith('image/');
  const canPost = !!(access?.social && access.foodPosts);
  const go = (path: string) => {
    holdShared(files);
    setFiles(null);
    router.push(path);
  };
  const count = files.length === 1 ? (files[0].type.startsWith('video/') ? 'this video' : 'this photo') : `these ${files.length}`;
  return (
    <Modal open title={`What to do with ${count}?`} onClose={() => setFiles(null)}>
      <div className="space-y-2">
        {canLog && (
          <button type="button" className="btn-primary w-full justify-center" onClick={() => go('/log?shared=1')}>
            <Utensils size={18} aria-hidden /> Log it as a meal
          </button>
        )}
        {canPost && (
          <button type="button" className={`${canLog ? 'btn-ghost' : 'btn-primary'} w-full justify-center`} onClick={() => go('/new?shared=1')}>
            <ImagePlus size={18} aria-hidden /> Post it
          </button>
        )}
        {!canLog && !canPost && <p className="text-sm text-ink-muted">Nothing here can take {count} yet.</p>}
      </div>
    </Modal>
  );
}
