'use client';
import { signIn } from 'next-auth/react';

export function SignInCard() {
  return (
    <div style={{ marginTop: 8 }}>
      <button className="btn" onClick={() => signIn('google', { callbackUrl: '/dashboard' })}>
        Sign in with Google
      </button>
      <p className="status" style={{ marginTop: 12 }}>
        You&apos;ll be asked to allow reading your Gmail and adding events to your Calendar. You can remove access anytime.
      </p>
    </div>
  );
}
