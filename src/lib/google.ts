import { google } from 'googleapis';
import { getSupabaseAdmin } from './supabase';

export async function getGoogleClientForUser(email: string) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('users')
    .select('google_refresh_token')
    .eq('email', email)
    .single();
  if (error || !data?.google_refresh_token) {
    throw new Error('No Google connection found for this user. Please sign out and sign in again to grant access.');
  }
  const oauth2 = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  );
  oauth2.setCredentials({ refresh_token: data.google_refresh_token });
  return oauth2;
}

export function gmailLink(messageId: string) {
  return `https://mail.google.com/mail/u/0/#all/${messageId}`;
}
