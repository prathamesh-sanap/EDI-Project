import type { NextAuthOptions } from 'next-auth';
import GoogleProvider from 'next-auth/providers/google';
import { getSupabaseAdmin } from './supabase';

/**
 * Stores the Google refresh token in Supabase so we can scan Gmail / add Calendar events later.
 * The access token is kept in the JWT for the active session.
 */
export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: {
          scope: [
            'openid',
            'email',
            'profile',
            'https://www.googleapis.com/auth/gmail.readonly',
            'https://www.googleapis.com/auth/calendar.events',
          ].join(' '),
          access_type: 'offline',
          prompt: 'consent', // ensures refresh_token on first consent
        },
      },
    }),
  ],
  session: { strategy: 'jwt' },
  callbacks: {
    async jwt({ token, account, profile }) {
      if (account) {
        token.accessToken = account.access_token;
        // refresh_token is only returned on first consent; preserve existing if missing
        if (account.refresh_token) {
          token.refreshToken = account.refresh_token;
        }
        token.expiresAt = account.expires_at ? account.expires_at * 1000 : undefined;
        token.email = (profile?.email as string) || token.email;

        // Persist refresh token + user
        try {
          const supabase = getSupabaseAdmin();
          const email = (profile?.email as string) || (token.email as string);
          if (email) {
            await supabase.from('users').upsert(
              {
                email,
                name: (profile as any)?.name ?? null,
                google_refresh_token: account.refresh_token ?? undefined,
                google_access_token: account.access_token ?? null,
                google_token_expiry: account.expires_at
                  ? new Date(account.expires_at * 1000).toISOString()
                  : null,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'email' }
            );
          }
        } catch (e) {
          console.error('Failed to persist user token', e);
        }
      }
      return token;
    },
    async session({ session, token }) {
      (session as any).accessToken = token.accessToken;
      (session as any).error = token.error;
      if (session.user) (session.user as any).email = token.email;
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};

export function getAuthedEmail(session: any): string | null {
  return session?.user?.email ?? null;
}
