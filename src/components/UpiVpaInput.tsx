// UPI VPA dual-input. Two fields, the second blocks paste/drop/context-menu so
// the seller has to type their VPA twice. Surfaces inline validation +
// match status to the parent. Once both fields are valid + match, parent
// receives the normalized VPA string via onChange.
//
// The "locks once submitted" warning used to sit here as grey text under the
// fields. It is the only irreversible thing on the page, so it now lives in the
// Sell form as a warning box above both fields it applies to (UPI, Instagram).

import * as React from 'react';
import { Check, AlertTriangle } from 'lucide-react';
import { cn } from '../lib/utils';

const VPA_REGEX = /^[A-Za-z0-9._\-]{2,256}@[A-Za-z]{2,64}$/;

interface Props {
  value: string;
  onChange: (vpa: string, valid: boolean) => void;
  disabled?: boolean;
  /**
   * Treat both fields empty as valid, for a place where a VPA is optional.
   * The intake needs one and leaves this off. The profile does not: a buyer
   * who has never sold anything has no VPA, and without this the empty field
   * would report invalid and block them saving their own name.
   */
  allowBlank?: boolean;
}

export function UpiVpaInput({ value, onChange, disabled, allowBlank }: Props) {
  const [first, setFirst] = React.useState(value);
  const [confirm, setConfirm] = React.useState(value && first === value ? value : '');
  const [touched, setTouched] = React.useState(false);

  const firstValid = VPA_REGEX.test(first);
  const matches = first.toLowerCase() === confirm.toLowerCase();
  const blank = !first && !confirm;
  // Entered and confirmed. Kept apart from `valid` so that an allowed blank
  // reports valid without also reporting a VPA the parent would then save.
  const complete = firstValid && matches && !!first;
  const valid = complete || (!!allowBlank && blank);

  React.useEffect(() => {
    onChange(complete ? first : '', valid);
  }, [first, complete, valid, onChange]);

  const blockPaste = (e: React.ClipboardEvent | React.DragEvent | React.MouseEvent) => {
    e.preventDefault();
  };

  // Both labels sat beside their field rather than being tied to it, so a
  // screen reader announced two unnamed text boxes on the form that decides
  // where someone's money goes. useId in case the form is ever on a page twice.
  const uid = React.useId();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <label htmlFor={`${uid}-vpa`} className="text-[11px] font-black uppercase tracking-widest">UPI ID (VPA)</label>
        <input
          id={`${uid}-vpa`}
          type="text"
          value={first}
          onChange={(e) => setFirst(e.target.value.trim())}
          onBlur={() => setTouched(true)}
          disabled={disabled}
          placeholder="yourname@upi"
          autoComplete="off"
          spellCheck={false}
          className="border-b border-black/10 py-3 text-sm font-bold focus:border-black focus:outline-none transition-all tracking-wider"
        />
        {touched && first && !firstValid && (
          <p className="text-[11px] font-bold uppercase tracking-widest text-red-600 flex items-center gap-1">
            <AlertTriangle className="h-3 w-3" /> Enter a valid VPA like name@upi.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${uid}-vpa-confirm`} className="text-[11px] font-black uppercase tracking-widest">
          Confirm UPI ID (paste disabled)
        </label>
        <input
          id={`${uid}-vpa-confirm`}
          type="text"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value.trim())}
          onPaste={blockPaste}
          onDrop={blockPaste}
          onContextMenu={blockPaste}
          disabled={disabled}
          placeholder="re-type your UPI ID"
          autoComplete="off"
          spellCheck={false}
          className="border-b border-black/10 py-3 text-sm font-bold focus:border-black focus:outline-none transition-all tracking-wider"
        />
        {confirm && (
          <p className={cn('text-[11px] font-bold uppercase tracking-widest flex items-center gap-1', matches ? 'text-emerald-600' : 'text-red-600')}>
            {matches ? <><Check className="h-3 w-3" /> Matches</> : <><AlertTriangle className="h-3 w-3" /> UPI IDs do not match</>}
          </p>
        )}
      </div>
    </div>
  );
}

export { VPA_REGEX };
