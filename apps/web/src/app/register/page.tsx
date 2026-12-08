'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { nextPath } from '../../lib/next-path';
import { useAuth } from '../../lib/auth-context';
import { SignupForm } from '../../components/signup-form';

export default function RegisterPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    // Spec 046: back to where a visitor came from (a portal), never outside the app.
    if (!loading && user) router.replace(nextPath(window.location.search));
  }, [loading, user, router]);

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <SignupForm />
      </div>
    </div>
  );
}
