import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { authOptions } from '@/lib/auth';
import { SignInCard } from '@/components/SignInCard';

export default async function HomePage() {
  const session = await getServerSession(authOptions);
  if (session?.user?.email) {
    redirect('/dashboard');
  }
  return (
    <main className="container">
      <div className="header">
        <div className="brand">
          <div className="logo">D</div>
          <div>
            <h1>Deadline Extractor</h1>
            <p>Find deadlines in your emails and put them on your calendar.</p>
          </div>
        </div>
      </div>

      <div className="hero">
        <h2>Never miss a deadline hidden in your inbox</h2>
        <p>
          Connect your Gmail or upload a screenshot of an email. We&apos;ll find the dates that matter
          and, after you approve them, add them to your Google Calendar.
        </p>
        <SignInCard />

        <div className="features">
          <div className="feature">
            <h3>1. Connect or upload</h3>
            <p>Sign in with Google to scan recent unread emails, or just upload a screenshot of an email.</p>
          </div>
          <div className="feature">
            <h3>2. Review what we found</h3>
            <p>We show you the deadlines we spotted. You can check, edit, or dismiss them before anything is added.</p>
          </div>
          <div className="feature">
            <h3>3. Add to your calendar</h3>
            <p>Approve a deadline and it goes straight onto your main Google Calendar, with a link back to the source.</p>
          </div>
        </div>
      </div>

      <p className="footer-note">
        You control what gets added. We only scan recent unread inbox messages when you ask, and uploaded screenshots are not saved.{' '}
        <Link href="/privacy">Privacy Policy</Link>
      </p>
    </main>
  );
}
