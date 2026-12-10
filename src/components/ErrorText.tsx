/**
 * An error message that is actually delivered.
 *
 * ui.error is only a colour and a weight, and a className cannot announce
 * itself. So fifteen error messages across the app shared the style and four
 * of them shared the behaviour: the rest, including "Payment failed. You can
 * try again." on the checkout, were red text that a screen reader never
 * mentioned. Someone could press Complete purchase, have the payment fail,
 * and be told nothing at all.
 *
 * `assertive` (the default) is for an error that answers something the person
 * just did: pressing pay, saving, submitting. It interrupts, which is correct,
 * because they are waiting on the result.
 *
 * `polite` is for validation that appears while they are still typing. Those
 * fire on every keystroke that changes validity, and interrupting someone
 * mid-word to read an error about the word they have not finished is how a
 * form becomes unusable with a screen reader on.
 */

import * as React from 'react';
import { cn } from '../lib/utils';
import { ui } from '../lib/ui';

export function ErrorText({
  children, urgency = 'assertive', className, as: Tag = 'p',
}: {
  children: React.ReactNode;
  urgency?: 'assertive' | 'polite';
  className?: string;
  as?: 'p' | 'span' | 'div';
}) {
  return (
    <Tag
      {...(urgency === 'assertive'
        ? { role: 'alert' as const }
        : { 'aria-live': 'polite' as const })}
      className={cn(ui.error, className)}
    >
      {children}
    </Tag>
  );
}
