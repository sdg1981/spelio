import { thresholds, type Measure } from '../../lib/practice/engagement';
import { AdminCard } from './primitives';

export type EngagementReport = {
  first: string | null;
  rows: { measure: Measure; threshold: number; period: number; total: number }[];
};

export function EngagementSummary({ report, days }: {
  report: EngagementReport | 'error' | null;
  days: number;
}) {
  return <AdminCard className="mt-5 p-5">
    <h2 className="text-lg font-bold">Learner engagement milestones</h2>
    {!report ? <p role="status">Loading milestones…</p> : report === 'error' ?
      <p role="alert">Milestones unavailable. Check access and database configuration.</p> :
      !report.first ? <p>No milestones recorded yet. Earlier practice is not counted.</p> : <>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Each browser profile or installation can reach each cumulative milestone once. These are not verified people.
          Measurement starts with the first eligible completion after rollout. No earlier practice is included.
          Clearing site data or reinstalling can restart the count.
        </p>
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          {(['sessions', 'days'] as const).map(measure => {
            const rows = report.rows.filter(row => row.measure === measure);
            const firstTotal = rows.find(row => row.threshold === thresholds[measure][0])?.total ?? 0;
            const peak = Math.max(1, ...rows.map(row => row.total));
            return <table key={measure} className="w-full self-start text-right text-sm tabular-nums">
              <caption className="mb-2 text-left font-bold">
                {measure === 'sessions' ? 'Completed sessions' : 'Distinct practice days (UTC)'}
              </caption>
              <thead className="text-slate-500"><tr>
                <th className="text-left">Reached</th><th>Last {days} days</th><th>All time</th>
              </tr></thead>
              <tbody>{thresholds[measure].map(n => {
                const row = rows.find(r => r.threshold === n);
                const total = row?.total ?? 0;
                return <tr key={n} className="border-t border-slate-100">
                  <th className="w-2/5 py-2 text-left font-medium">
                    <div className="flex items-center gap-2">
                      <span className="w-5">{n}</span>
                      <div aria-hidden="true" className="h-2 flex-1 rounded bg-slate-100">
                        <div className="h-full rounded bg-teal-700" style={{ width: 100 * total / peak + '%' }} />
                      </div>
                    </div>
                  </th>
                  <td>{row?.period ?? 0}</td>
                  <td className="font-semibold">
                    {total}{' '}
                    <span className="font-normal text-slate-500">
                      {firstTotal ? `(${Math.round(total * 1000 / firstTotal) / 10}%)` : '—'}
                    </span>
                  </td>
                </tr>;
              })}</tbody>
            </table>;
          })}
        </div>
        <p className="mt-3 text-sm text-slate-600">
          The selected period counts reports received on those UTC dates. Bars show all-time counts since the first report on {report.first}.
          Percentages show the proportion of all-time recorded profiles that have reached each milestone, relative to the first milestone in that table.
          One completed session makes a practice day. These counts don’t measure cohort retention.
        </p>
      </>}
  </AdminCard>;
}
