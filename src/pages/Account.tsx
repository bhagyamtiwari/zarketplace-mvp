// My Profile - a signed-in user's details and how we pay them.
//
// Editable: first name and surname, UPI ID (until the first sale locks it),
// and PAN.
// Shown but not editable: email and phone. Both are how we reach someone
// about an order in flight, and the phone is the number a courier already
// holds, so changing either mid-delivery loses parcels. They are also the two
// fields an account takeover would want to move first. Email is tied to the
// sign-in itself.
//
// PAN is asked for only of someone who has sold to us, because it exists for
// paying them: it lives on their vendor record (public.vendors.pan, which a
// vendor may update on their own row), and that record is created by their
// first submission. A buyer who has never sold to us never sees the field.
//
// It is optional until it is not. The database watches what we have paid
// someone over a financial year and, when that crosses the line an accountant
// set, stamps vendors.pan_required_at. From then on the field here says so,
// their payouts page says so, and the payout itself will not go out without
// it. Nothing on this side knows the threshold; see src/lib/pan.ts.

import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Loader2, Check } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { RequireAuth } from '../components/RequireAuth';
import { AccountLayout } from '../components/AccountLayout';
import { adminHref } from '../lib/adminHost';
import { UpiVpaInput } from '../components/UpiVpaInput';
import { log } from '../lib/log';
import { usePageMeta, META } from '../lib/pageMeta';
import { ui } from '../lib/ui';
import { DUR, EASE } from '../lib/motion';
import { cn } from '../lib/utils';

import { ErrorText } from '../components/ErrorText';
import { normalisePan, isValidPan, panOutstanding } from '../lib/pan';
const acclog = log('account');

export function Account() {
  usePageMeta(META.account);

  return (
    <RequireAuth message="Sign in to view your profile.">
      <AccountInner />
    </RequireAuth>
  );
}

function AccountInner() {
  const { user, profile, refreshProfile } = useAuth();
  const [fullName, setFullName] = React.useState('');
  const [upiVpa, setUpiVpa] = React.useState('');
  // Whether the two UPI fields currently agree. Seeded true: a VPA already on
  // file arrives prefilled in both fields and must not read as an error.
  const [upiOk, setUpiOk] = React.useState(true);
  const [pan, setPan] = React.useState('');
  const [savedPan, setSavedPan] = React.useState('');
  const [isVendor, setIsVendor] = React.useState(false);
  // Set by the database the first time this vendor's payouts for the year
  // crossed the threshold. Never written from here.
  const [panRequiredAt, setPanRequiredAt] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [saved, setSaved] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  // One field, because a name is one thing. Two boxes asked an Indian
  // vendor to decide which half of a name is the surname, which is a
  // question with no answer for a mononym and the wrong answer for plenty
  // of names besides. The column has always been full_name; splitting it at
  // the first space on the way in and gluing it back on the way out was a
  // round trip that could only lose information.
  //
  // Falls back to the name given at sign-up for accounts whose profile row
  // predates it.
  React.useEffect(() => {
    const full = (profile?.full_name ?? '').trim();
    const meta = String(user?.user_metadata?.full_name ?? '').trim()
      || [user?.user_metadata?.first_name, user?.user_metadata?.last_name]
        .map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');
    setFullName(full || meta);
    setUpiVpa(profile?.default_upi_vpa ?? '');
    setUpiOk(true);
  }, [profile, user]);

  // The vendor record, if there is one. Its existence is what decides whether
  // PAN is asked for at all.
  React.useEffect(() => {
    if (!user) return;
    let cancelled = false;
    supabase.from('vendors').select('pan, pan_required_at').eq('id', user.id).maybeSingle().then(({ data, error }) => {
      if (cancelled) return;
      if (error) { acclog.warn('vendor read failed', error); return; }
      setIsVendor(!!data);
      setPan(data?.pan ?? '');
      setSavedPan(data?.pan ?? '');
      setPanRequiredAt(data?.pan_required_at ?? null);
    });
    return () => { cancelled = true; };
  }, [user]);

  // The dual input is the only judge of this now: it reports valid when both
  // fields agree, and when both are empty. Stable identity, because the input
  // reports through an effect that depends on this callback.
  const onUpiChange = React.useCallback((v: string, valid: boolean) => {
    setUpiOk(valid);
    if (valid) setUpiVpa(v);
  }, []);
  const upiValid = upiOk;
  const panValid = !pan || isValidPan(pan);
  // What the payouts page and the hub both read: we asked, and we still do
  // not have one. Checked against the saved value, not what is in the box.
  const panNeeded = panOutstanding({ pan: savedPan || null, pan_required_at: panRequiredAt });
  // Once payout details are submitted at first sale, the UPI ID is frozen -
  // the database rejects a change either way, so don't offer the field.
  const upiLocked = !!profile?.payout_locked_at;

  const handleSave = async () => {
    if (!user) return;
    setErrorMsg(null);
    setSaved(false);
    const name = fullName.trim().replace(/\s+/g, ' ');
    if (!name) {
      setErrorMsg('Enter your name.');
      return;
    }
    if (!upiValid) {
      setErrorMsg('Enter your UPI ID the same way in both fields, or leave both empty.');
      return;
    }
    if (pan && !panValid) {
      setErrorMsg('Enter your PAN as it is printed on the card: five letters, four numbers, one letter.');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: name,
          ...(upiLocked ? {} : { default_upi_vpa: upiVpa.trim() || null }),
        })
        .eq('id', user.id);
      if (error) throw error;
      // Kept in step on the sign-in record too, which is where the greeting
      // looks first. A failure here costs nothing: the profile is the record.
      // first_name is still written: the greeting reads it, and so do rows
      // created before this page asked for one name.
      const { error: metaError } = await supabase.auth.updateUser({
        data: { full_name: name, first_name: name.split(' ')[0] },
      });
      if (metaError) acclog.warn('name metadata update failed', metaError);
      // Only an update, never an insert: the vendor record is created by a
      // first submission, not by saving a profile.
      if (isVendor && pan !== savedPan) {
        const { error: panError } = await supabase.from('vendors').update({ pan: pan || null }).eq('id', user.id);
        if (panError) throw panError;
        setSavedPan(pan);
      }
      await refreshProfile();
      setSaved(true);
    } catch (err: any) {
      acclog.error('save profile failed', err);
      setErrorMsg(err?.message || 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AccountForm
      email={user?.email ?? profile?.email ?? ''}
      phone={profile?.phone ?? null}
      fullName={fullName} onFullName={setFullName}
      upiVpa={upiVpa} onUpiVpa={onUpiChange} upiValid={upiValid} upiLocked={upiLocked}
      showPan={isVendor} pan={pan} onPan={setPan} panValid={panValid} panNeeded={panNeeded}
      saving={saving} saved={saved} errorMsg={errorMsg} onSave={handleSave}
    />
  );
}

/** The page, from values. Kept apart from loading and saving so it can be looked at. */
export function AccountForm({
  email, phone, fullName, onFullName, upiVpa, onUpiVpa, upiValid, upiLocked,
  showPan, pan, onPan, panValid, panNeeded, saving, saved, errorMsg, onSave,
}: {
  email: string; phone: string | null;
  fullName: string; onFullName: (v: string) => void;
  upiVpa: string; onUpiVpa: (v: string, valid: boolean) => void; upiValid: boolean; upiLocked: boolean;
  showPan: boolean; pan: string; onPan: (v: string) => void; panValid: boolean; panNeeded?: boolean;
  saving: boolean; saved: boolean; errorMsg: string | null; onSave: () => void;
}) {
  return (
    <AccountLayout tab="profile">
      {/* Side by side where there is room. Payouts was below the fold under
          Your details, which is how a vendor came to ask where payout
          details are set: they are set here, and now you can see that
          without scrolling. One column under lg, details first. */}
      <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-2 lg:gap-x-16">

        <section className="flex max-w-xl flex-col gap-6">
          <h2 className={ui.sectionTitle}>Your details</h2>
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="acc-name" className={ui.label}>Full name</label>
            <input
              id="acc-name"
              type="text"
              value={fullName}
              onChange={(e) => onFullName(e.target.value)}
              autoComplete="name"
              autoCapitalize="words"
              className={ui.input}
            />
          </div>
          <ReadOnly label="Email" value={email} />
          <ReadOnly label="Phone" value={phone || 'Not on file'} />
          <p className={ui.help}>
            To change your email or phone, <Link to="/contact" className={cn(ui.link, 'font-bold')}>write to us</Link>.
          </p>
        </section>

        <section className="flex max-w-xl flex-col gap-6">
          <h2 className={ui.sectionTitle}>Payouts</h2>
          {upiLocked ? (
            <div className="flex flex-col gap-2">
              <ReadOnly label="UPI ID" value={upiVpa || 'Not on file'} />
              <p className={ui.help}>
                Locked since your first sale, so money is never sent somewhere new by mistake.{' '}
                <Link to="/contact" className={cn(ui.link, 'font-bold')}>Write to us</Link> to change it.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {/* Typed twice, with paste blocked on the second field, exactly
                  as it is at intake. This was a single plain input, which made
                  the profile the one place a payout address could be changed
                  on one unconfirmed keystroke. It is the only field here where
                  a wrong character sends your money to a stranger. */}
              <UpiVpaInput value={upiVpa} onChange={onUpiVpa} allowBlank />
              <p className={ui.help}>
                This is where your payouts go, so it is typed twice and the second field will not take a paste.
              </p>
              {!upiValid && <ErrorText urgency="polite">Both UPI fields need to match, or leave both empty.</ErrorText>}
            </div>
          )}
          {showPan && (
            /* Optional until the year's payouts pass the line, and loud from
               then on, because at that point it is the only thing standing
               between someone and their money. */
            <div className={cn('flex flex-col gap-2', panNeeded && 'border border-black bg-amber-100 p-4')}>
              <label htmlFor="acc-pan" className={ui.label}>PAN</label>
              <input
                id="acc-pan"
                type="text"
                value={pan}
                onChange={(e) => onPan(normalisePan(e.target.value))}
                placeholder="ABCDE1234F"
                autoComplete="off"
                spellCheck={false}
                /* No maxLength: the browser counts the characters typed, not
                   the ones kept, so a PAN typed with a space or a dash hit
                   the limit early and lost its last letter in silence.
                   normalisePan is the only thing that trims it. */
                className={cn(ui.input, 'tracking-wider', panNeeded && 'bg-white')}
              />
              <p className={ui.help}>
                {panNeeded
                  ? 'We need this before your next payout. What we are paying you this year has passed the point where we are expected to hold a PAN for the person we are paying.'
                  : 'We may ask for your PAN before a payout, which is a standard requirement on payments of this kind.'}
              </p>
              {pan && !panValid && <ErrorText urgency="polite">A PAN is five letters, four numbers and one letter.</ErrorText>}
            </div>
          )}
        </section>

        {/* Saves both columns, so it sits under both. */}
        <div className="flex flex-col gap-4 lg:col-span-2">
          {errorMsg && <ErrorText>{errorMsg}</ErrorText>}
          {/* BrandKit's loading state in full: the spinner and a present-
              progressive label. The button is full width on a phone and
              sized by its longer label above that, so neither state changes
              its box. */}
          <button type="button" onClick={onSave} disabled={saving} className={cn(ui.btnPrimary, 'w-full sm:w-auto sm:self-start')}>
            {saving && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
            {saving ? 'Saving changes' : 'Save changes'}
          </button>
          {/* Saving used to end with one word arriving in place, which on a
              long form is a change nobody is looking at. It arrives with the
              mark the rest of the site uses for a thing that has happened. */}
          <AnimatePresence initial={false}>
            {saved && (
              <motion.p
                role="status"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: DUR.micro, ease: EASE }}
                className="flex items-center gap-2 text-sm font-bold"
              >
                <Check aria-hidden className="h-4 w-4" strokeWidth={2.5} />
                Saved.
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        <div className="lg:col-span-2"><AccountFooter /></div>
      </div>
    </AccountLayout>
  );
}

/** Sign out, and the way to the admin portal for an operator. */
function AccountFooter() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-black/10 pt-8 text-sm">
      <button
        type="button"
        /* Leaving first keeps the OTP form from flashing up behind it. */
        onClick={async () => { navigate('/'); await signOut(); }}
        className={cn(ui.link, 'press font-bold')}
      >
        Sign out
      </button>
      {profile?.is_admin && <a href={adminHref('/admin/today')} className={cn(ui.link, 'font-bold')}>Admin portal</a>}
    </div>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-2">
      <span className={ui.label}>{label}</span>
      {/* No underline: only what you can change looks like a field. */}
      <span className="text-sm">{value}</span>
    </div>
  );
}
