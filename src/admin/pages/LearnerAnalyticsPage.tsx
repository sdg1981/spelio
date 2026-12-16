import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { AdminPageHeader } from '../components/AdminPageHeader';
import { AdminButton, AdminCard } from '../components/primitives';
import { LearningSummary, type Report } from '../components/LearningSummary';

export function LearnerAnalyticsPage() {
  const [days, setDays] = useState(7);
  const [refresh, setRefresh] = useState(0);
  const [report, setReport] = useState<Report | 'error' | null>(null);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        if (!supabase || import.meta.env.VITE_ADMIN_REPOSITORY !== 'supabase') throw Error();
        const { data, error } = await supabase.rpc('learning_report', { p_days: days });
        if (active) setReport(error || !data ? 'error' : data);
      } catch {
        if (active) setReport('error');
      }
    }
    void load();
    return () => { active = false; };
  }, [days, refresh]);

  return <>
    <AdminPageHeader title="Learner Analytics"
      description="Sessions are grouped by their start date in UTC, including today. Completions and words stay with the original start, even across midnight."
      actions={[7, 30, 90].map(n => <AdminButton key={n} aria-pressed={days === n}
        variant={days === n ? 'primary' : 'secondary'} onClick={() => {
          if (days !== n) { setReport(null); setDays(n); }
        }}>Last {n} days</AdminButton>)} />
    {!report ? <p role="status">Loading practice activity…</p> : report === 'error' ?
      <AdminCard className="p-5">
        <p role="alert" className="mb-3">Analytics unavailable. Check admin access and database configuration.</p>
        <AdminButton onClick={() => { setReport(null); setRefresh(n => n + 1); }}>Retry</AdminButton>
      </AdminCard> : <LearningSummary report={report} />}
  </>;
}
