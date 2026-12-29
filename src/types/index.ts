export type Deadline = {
  id: string;
  user_email: string;
  source: 'gmail' | 'screenshot';
  source_id: string | null;
  source_link: string | null;
  title: string;
  due_at: string; // ISO
  timezone: string | null;
  description: string | null;
  confidence: number | null;
  status: 'pending' | 'approved' | 'added' | 'dismissed';
  calendar_event_id: string | null;
  created_at: string;
};

export type ExtractedDeadline = {
  title: string;
  due_at: string; // ISO 8601
  timezone?: string;
  description?: string;
  confidence?: number; // 0-1
};
