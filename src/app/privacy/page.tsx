import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy - Deadline Extractor',
  description: 'How Deadline Extractor handles your Google data.',
};

export default function PrivacyPage() {
  return (
    <main className="container" style={{ maxWidth: 860 }}>
      <div className="header">
        <div className="brand">
          <div className="logo">D</div>
          <div>
            <h1>Privacy Policy</h1>
            <p>Deadline Extractor</p>
          </div>
        </div>
        <div className="row">
          <Link className="btn secondary" href="/">Back to home</Link>
        </div>
      </div>

      <div className="card">
        <p className="muted" style={{ marginBottom: 0 }}>
          <strong>Last updated:</strong> December 30, 2026
        </p>
        <p style={{ marginTop: 12 }}>
          This page explains what Deadline Extractor reads, stores, and shares when you use it.
          It is based on how the app actually works in code.
        </p>
      </div>

      <div className="card">
        <h2>What the app does</h2>
        <p>
          Deadline Extractor helps you find dates/deadlines in your Gmail (or in a screenshot you
          upload) and, only after you approve them, add them to your Google Calendar.
        </p>
      </div>

      <div className="card">
        <h2>Google data the app reads</h2>
        <p>If you sign in with Google, the app requests these Google permissions:</p>
        <ul>
          <li><strong>Gmail read-only</strong> (<code>gmail.readonly</code>) - to read your recent unread inbox messages when you click &quot;Scan recent unread emails&quot;.</li>
          <li><strong>Google Calendar events</strong> (<code>calendar.events</code>) - to create an event on your main calendar when you click &quot;Add to Calendar&quot;.</li>
          <li><strong>Basic profile info</strong> (email address, name, profile) - to identify your account and show who is signed in.</li>
        </ul>
        <p><strong>What is read during a Gmail scan (only when you click scan):</strong></p>
        <ul>
          <li>It looks up to <strong>10 recent unread inbox messages from the last 30 days</strong> (query: <code>in:inbox is:unread newer_than:30d</code>).</li>
          <li>For those messages it reads the message content (subject, from, date, and the email body text) so it can detect dates/deadlines.</li>
        </ul>
        <p>
          The app does <strong>not</strong> send emails, delete emails, or change your mailbox.
          It does not read your Gmail unless you trigger a scan.
        </p>
      </div>

      <div className="card">
        <h2>What the app stores</h2>
        <p>Stored in the app&apos;s database (Supabase, Postgres):</p>
        <ul>
          <li><strong>Account info:</strong> your email address and name.</li>
          <li><strong>Google tokens:</strong> your Google <strong>refresh token</strong> (so the app can access Gmail/Calendar when you ask it to), plus the access token and its expiry time. These are stored in the database and used only for the features you trigger.</li>
          <li><strong>Extracted deadline items you keep in the app:</strong> title, due date/time, timezone, description/context, confidence, status (pending/added/dismissed), the source type (<code>gmail</code> or <code>screenshot</code>), the Gmail message ID and a link back to the email (for Gmail items), and the created calendar event ID (for items you add).</li>
        </ul>
        <p><strong>What is NOT stored:</strong></p>
        <ul>
          <li><strong>Screenshots you upload are not saved.</strong> The image is read in memory to extract dates and then discarded; only the extracted deadline details are saved.</li>
          <li>The app does not store the full body of your emails in the database. (Email text is processed to extract dates; the saved record keeps the extracted details and, for Gmail items, a message ID/link and a short context.)</li>
        </ul>
      </div>

      <div className="card">
        <h2>Third parties that receive data</h2>
        <ul>
          <li><strong>Google (Google APIs)</strong> - used to sign you in, read Gmail messages you scan, and create Google Calendar events you approve.</li>
          <li><strong>Google Gemini (Google AI / Generative Language API)</strong> - the AI provider used to extract dates/deadlines. When you scan Gmail or upload a screenshot, the relevant content (email text for a scan, or the screenshot image for an upload) is sent to Gemini to detect dates. The result returned is the extracted deadline information.</li>
          <li><strong>Supabase</strong> - hosts the database where the account/token and extracted deadline records listed above are stored.</li>
          <li><strong>Vercel</strong> - hosts the website and runs the app.</li>
        </ul>
        <p>
          The app does not sell your personal data. Data is shared with the services above only to
          provide the features you use.
        </p>
      </div>

      <div className="card">
        <h2>Your choices and control</h2>
        <ul>
          <li><strong>Approval first:</strong> nothing is added to your calendar until you review it and click &quot;Add to Calendar&quot;.</li>
          <li><strong>Dismiss items:</strong> you can dismiss extracted items in the app.</li>
          <li><strong>Revoke Google access:</strong> you can remove the app&apos;s access anytime in your Google Account permissions at{' '}
            <a href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">myaccount.google.com/permissions</a>.
          </li>
        </ul>
      </div>

      <div className="card">
        <h2>Deletion and contact</h2>
        <p>
          To ask for your data to be deleted (your account record, stored Google tokens, and saved
          deadline items), or for any privacy question, contact:
        </p>
        <p>
          <strong>Email:</strong>{' '}
          <a href="mailto:prathamesh.sanap24@vit.edu">prathamesh.sanap24@vit.edu</a>
        </p>
        <p>
          Please email from the Google account you used with the app (or include that address) so we
          can locate your data. You can also revoke the app&apos;s Google access at the link above at
          any time.
        </p>
      </div>

      <div className="card">
        <h2>Changes</h2>
        <p>
          If this app&apos;s data handling changes, this page will be updated.
        </p>
      </div>
    </main>
  );
}