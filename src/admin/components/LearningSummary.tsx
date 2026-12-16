import { platformLabels, practiceLabels } from '../../lib/practice/learnerAnalytics';
import { AdminCard } from './primitives';

type Counts = { started: number; completed: number };
type Row = Counts & { label: string; words: number };
export type Report = Counts & {
  first: string | null; today: string; words: number; rate: number | null;
  reviewAttempts?: number | null; reviewRecalls?: number | null; recallRate?: number | null;
  daily: (Counts & { day: string })[] | null;
  platforms: Row[] | null; kinds: Row[] | null; popular: Row[] | null;
};

function Breakdown({ title, rows, labels = {} }: {
  title: string; rows: Row[] | null; labels?: Record<string, string>
}) {
  return <AdminCard className="min-w-0 overflow-x-auto p-5">
    <h2 className="mb-3 text-lg font-bold">{title}</h2>
    {!rows?.length ? <p>No identifiable lists in this period.</p> :
      <table className="w-full text-right text-sm tabular-nums">
        <thead className="text-slate-500"><tr><th className="text-left">Name</th>
          <th className="pl-3">Started</th><th className="pl-3">Completed</th><th className="pl-3">Words</th></tr></thead>
        <tbody>{rows.map((row, i) => <tr key={i} className="border-t border-slate-100">
          <th className="py-3 text-left font-medium">{Object.prototype.hasOwnProperty.call(labels, row.label) ? labels[row.label] : row.label}</th>
          <td>{row.started}</td><td>{row.completed}</td><td>{row.words}</td>
        </tr>)}</tbody>
      </table>}
  </AdminCard>;
}

export function LearningSummary({ report }: { report: Report }) {
  const daily = report.daily ?? [];
  const peak = Math.max(1, ...daily.map(day => day.started));
  return <div className="grid min-w-0 gap-5">
    <p className="text-sm text-slate-600">No history before collection began. {report.first &&
      <>First retained session {report.first}. Reporting through {report.today} UTC.</>}</p>
    {!report.first ? <AdminCard className="p-5">No sessions recorded yet. Check that collection is enabled.</AdminCard> : <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Object.entries({ 'Sessions started': report.started, 'Sessions completed': report.completed,
          'Completion rate': report.rate === null ? '—' : report.rate + '%', 'Words practised': report.words
        }).map(([label, value]) => <AdminCard key={label} className="p-4">
          <p className="text-sm text-slate-600">{label}</p><strong className="text-2xl">{value}</strong>
        </AdminCard>)}
      </div>
      {!report.started ? <p>No sessions started in this period.</p> : <>
        <AdminCard className="p-5">
          <dl className="grid gap-4 sm:grid-cols-3">
            {Object.entries({
              'Successful review recalls': report.reviewRecalls ?? 'Unavailable',
              'Eligible review attempts': report.reviewAttempts ?? 'Unavailable',
              'Successful review recall rate': report.recallRate == null ? '—' : report.recallRate + '%'
            }).map(([label, value]) => <div key={label}>
              <dt className="text-sm text-slate-600">{label}</dt>
              <dd className="text-xl font-bold">{value}</dd>
            </div>)}
          </dl>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Successful review recalls measure occasions when learners correctly spell a previously misspelled word on their first review attempt, without spelling assistance. This indicates short-term learning progress, not necessarily long-term retention.
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Counts are occurrences, not distinct learners or words. Only reviews that recorded these counts are included.
            {report.reviewAttempts == null ? ' No measured reviews in this period.' : report.reviewAttempts === 0 ? ' No eligible attempts for a rate.' : ''}
          </p>
        </AdminCard>
        <AdminCard className="p-5">
          <h2 className="text-lg font-bold">Daily learning activity</h2>
          <p className="my-3 text-sm"><span className="text-slate-600">■ Started</span>　<span className="text-teal-700">■ Completed</span> · Peak {peak}</p>
          <div className="flex h-40 items-end gap-px border-b border-slate-300">
            {daily.map(d => {
              const label = d.day + ' · ' + d.started + ' started, ' + d.completed + ' completed';
              return <div key={d.day} role="img" aria-label={label} title={label}
                className="flex h-full min-w-0 flex-1 items-end justify-center">
                <div className="w-1/2 max-w-6 bg-slate-500" style={{ height: 100 * d.started / peak + '%' }} />
                <div className="w-1/2 max-w-6 bg-teal-700" style={{ height: 100 * d.completed / peak + '%' }} />
              </div>;
            })}
          </div>
          <div className="mt-2 flex justify-between text-xs text-slate-500">
            <span>{daily[0]?.day}</span>{daily.length > 1 && <span>{report.today}</span>}
          </div>
        </AdminCard>
        <div className="grid gap-5 xl:grid-cols-2">
          <Breakdown title="Practice activity" rows={report.kinds} labels={practiceLabels} />
          <Breakdown title="Platform" rows={report.platforms} labels={platformLabels} />
        </div>
        <Breakdown title="Popular lists by sessions started" rows={report.popular} />
      </>}
    </>}
    <p className="text-sm leading-6 text-slate-600">Active and returning learning devices are unavailable. Sessions aren’t linked across visits.
      Returning would mean activity on two or more UTC dates in this period, not cohort retention. Web includes the Android web wrapper.
      Signed-in testing is excluded. Offline or interrupted sessions may be missing.</p>
  </div>;
}
