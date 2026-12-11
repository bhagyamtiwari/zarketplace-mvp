// Mail that came in to contact@zarketplace.com, oldest open first.
//
// Oldest first, which is the opposite of every other screen here. The others
// are logs, where the newest row is the interesting one. This is a queue of
// people waiting, and the one who has waited longest is the one to answer
// next. Sorting it newest-first would bury them under every message that
// arrived since, which is the failure this whole feature exists to stop.
//
// Replying happens in a mail client, not here. BT's rule is that refund and
// return answers are drafted for approval rather than sent by anything
// autonomous, so the action on a row is a mailto with the reference already
// in the subject line. Marking it answered is a separate, deliberate press,
// because "I opened the compose window" and "I replied" are not the same
// thing and only one of them is true for the person waiting.
import * as React from 'react';
import { Loader2, Mail, AlertTriangle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cn } from '../../lib/utils';

type Status = 'open' | 'answered' | 'closed';

interface Ticket {
  id: string;
  reference: string;
  from_email: string;
  from_name: string | null;
  subject: string | null;
  body: string | null;
  user_id: string | null;
  order_id: string | null;
  status: Status;
  acknowledged_at: string | null;
  ack_skipped_reason: string | null;
  received_at: string;
}

const LABEL = 'text-[11px] font-black uppercase tracking-widest';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** How long they have been waiting, in the units a person actually thinks in. */
function waiting(iso: string): { text: string; overdue: boolean } {
  const ms = Date.now() - new Date(iso).getTime();
  const hours = Math.floor(ms / 36e5);
  if (hours < 1) return { text: 'just now', overdue: false };
  if (hours < 24) return { text: `${hours}h`, overdue: hours >= 12 };
  const days = Math.floor(hours / 24);
  return { text: `${days}d`, overdue: true };
}

// Why the acknowledgement did not go out. These come from guards.ts, and an
// operator should not have to read that file to understand a row.
const SKIP_REASON: Record<string, string> = {
  auto_submitted: 'Automatic message, so no reply was sent',
  bulk_or_list: 'Bulk or mailing list, so no reply was sent',
  no_reply_sender: 'Came from a no-reply address',
  system_sender: 'Came from a system address',
  own_domain: 'Came from one of our own addresses',
  rate_limited: 'Already acknowledged three times today',
  no_sender: 'No usable sender address',
};

const STATUS_LABEL: Record<Status, string> = {
  open: 'Waiting',
  answered: 'Answered',
  closed: 'Closed',
};

export function SupportQueue() {
  const [rows, setRows] = React.useState<Ticket[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState<string | null>(null);
  const [showClosed, setShowClosed] = React.useState(false);

  const load = React.useCallback(async () => {
    const { data, error: e } = await supabase
      .from('support_tickets')
      .select('id, reference, from_email, from_name, subject, body, user_id, order_id, status, acknowledged_at, ack_skipped_reason, received_at')
      .order('received_at', { ascending: true })
      .limit(500);
    if (e) setError(e.message);
    setRows((data as Ticket[]) ?? []);
    setLoading(false);
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  const setStatus = async (id: string, status: Status) => {
    setSaving(id);
    // Optimistic, then reconciled by the reload. The press is one tap on a
    // list someone is working down, and a row that sits inert for a round
    // trip gets pressed twice.
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
    const { error: e } = await supabase.from('support_tickets').update({ status }).eq('id', id);
    if (e) { setError(e.message); }
    await load();
    setSaving(null);
  };

  if (loading) return <Loader2 className="h-5 w-5 animate-spin" />;

  const open = rows.filter((r) => r.status === 'open');
  const done = rows.filter((r) => r.status !== 'open');
  // Answered and closed read newest-first: they are a record, not a queue.
  const shown = showClosed
    ? [...done].sort((a, b) => +new Date(b.received_at) - +new Date(a.received_at))
    : open;

  const oldest = open.length ? waiting(open[0].received_at) : null;
  const unacked = open.filter((r) => !r.acknowledged_at).length;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <dl className="flex flex-wrap gap-8">
          <div>
            <dt className={LABEL}>Waiting</dt>
            <dd className="text-2xl font-black">{open.length}</dd>
          </div>
          <div>
            <dt className={LABEL}>Longest wait</dt>
            <dd className={cn('text-2xl font-black', oldest?.overdue && 'text-red-600')}>
              {oldest ? oldest.text : '-'}
            </dd>
          </div>
          <div>
            {/* The ones where nothing automatic went out, so the sender has
                had total silence rather than an acknowledgement. */}
            <dt className={LABEL}>Not acknowledged</dt>
            <dd className={cn('text-2xl font-black', unacked > 0 && 'text-red-600')}>{unacked}</dd>
          </div>
        </dl>

        {done.length > 0 && (
          <button
            type="button"
            onClick={() => { setShowClosed((v) => !v); setOpenId(null); }}
            className={cn('press border border-black/20 px-4 py-2 hover:border-black', LABEL)}
          >
            {showClosed ? `Show waiting (${open.length})` : `Show dealt with (${done.length})`}
          </button>
        )}
      </div>

      {error && <p className="text-sm font-bold text-red-600">{error}</p>}

      {shown.length === 0 ? (
        <p className="text-sm ink-mid">
          {showClosed
            ? 'Nothing answered or closed yet.'
            : 'Nothing waiting. Mail to contact@zarketplace.com arrives here, with an acknowledgement already sent.'}
        </p>
      ) : (
        <div className="overflow-x-auto border border-black/10">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-black/10 bg-black/[0.02]">
                {['Waiting', 'From', 'About', 'Reference', ''].map((h, i) => (
                  <th key={h || i} className={cn('py-2.5 px-3', LABEL)}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const isOpen = openId === r.id;
                const w = waiting(r.received_at);
                const skip = r.ack_skipped_reason ? SKIP_REASON[r.ack_skipped_reason] ?? r.ack_skipped_reason : null;
                // Their own reference in the subject, so their reply threads
                // back onto the ticket instead of arriving as a new one.
                const mailto = `mailto:${encodeURIComponent(r.from_email)}?subject=${encodeURIComponent(`Re: ${r.subject ?? 'your message'} · ${r.reference}`)}`;
                return (
                  <React.Fragment key={r.id}>
                    <tr
                      className="border-b border-black/5 align-top cursor-pointer hover:bg-black/[0.02]"
                      onClick={() => setOpenId(isOpen ? null : r.id)}
                    >
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={cn('block text-[13px] font-bold tabular-nums', r.status === 'open' && w.overdue && 'text-red-600')}>
                          {r.status === 'open' ? w.text : STATUS_LABEL[r.status]}
                        </span>
                        <span className="block text-[11px] ink-mid">{when(r.received_at)}</span>
                      </td>
                      <td className="py-3 px-3 text-[13px]">
                        <span className="block">{r.from_name || r.from_email}</span>
                        {r.from_name && <span className="block text-[11px] ink-mid break-all">{r.from_email}</span>}
                      </td>
                      <td className="py-3 px-3 text-[13px]">
                        <span className="block max-w-[420px] break-words">{r.subject || 'No subject'}</span>
                        {!r.acknowledged_at && (
                          <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-black uppercase tracking-wider text-red-600">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            Not acknowledged
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[11px] font-mono whitespace-nowrap">{r.reference}</td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <span className="text-[11px] ink-mid">{isOpen ? 'Hide' : 'Read'}</span>
                      </td>
                    </tr>

                    {isOpen && (
                      <tr className="border-b border-black/5 bg-black/[0.015]">
                        <td colSpan={5} className="px-3 py-4">
                          <dl className="mb-3 flex flex-wrap gap-x-8 gap-y-1 text-[11px]">
                            <div>
                              <dt className="inline ink-mid">Acknowledged </dt>
                              <dd className="inline">{r.acknowledged_at ? when(r.acknowledged_at) : 'no'}</dd>
                            </div>
                            <div>
                              <dt className="inline ink-mid">Has an account </dt>
                              <dd className="inline">{r.user_id ? 'yes' : 'no'}</dd>
                            </div>
                            <div>
                              <dt className="inline ink-mid">Linked order </dt>
                              <dd className="inline font-mono">{r.order_id ? r.order_id.slice(0, 8) : '-'}</dd>
                            </div>
                          </dl>

                          {skip && (
                            <p className="mb-3 text-[11px] font-bold ink-mid">
                              {skip}. Nothing went out, so they have heard nothing at all.
                            </p>
                          )}

                          <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words bg-black/[0.03] p-3 text-[13px] leading-relaxed font-sans">
                            {r.body || 'No message body.'}
                          </pre>

                          <div className="mt-4 flex flex-wrap items-center gap-3">
                            <a
                              href={mailto}
                              className={cn('press inline-flex items-center gap-2 border border-black bg-black px-5 py-3 text-white hover:opacity-80', LABEL)}
                            >
                              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                              Reply by email
                            </a>
                            {r.status !== 'answered' && (
                              <button
                                type="button"
                                disabled={saving === r.id}
                                onClick={() => void setStatus(r.id, 'answered')}
                                className={cn('press border border-black/20 px-5 py-3 hover:border-black disabled:opacity-50', LABEL)}
                              >
                                Mark answered
                              </button>
                            )}
                            {r.status !== 'closed' && (
                              <button
                                type="button"
                                disabled={saving === r.id}
                                onClick={() => void setStatus(r.id, 'closed')}
                                className={cn('press border border-black/20 px-5 py-3 hover:border-black disabled:opacity-50', LABEL)}
                              >
                                Close without replying
                              </button>
                            )}
                            {r.status !== 'open' && (
                              <button
                                type="button"
                                disabled={saving === r.id}
                                onClick={() => void setStatus(r.id, 'open')}
                                className={cn('press border border-black/20 px-5 py-3 hover:border-black disabled:opacity-50', LABEL)}
                              >
                                Put back in the queue
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
