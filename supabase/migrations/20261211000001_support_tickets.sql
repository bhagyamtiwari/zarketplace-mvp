-- Inbound customer mail, as tickets.
--
-- Until now a message to contact@zarketplace.com landed in an inbox and
-- nothing else happened: no record, no reference, and no sign to the person
-- who wrote that it had arrived anywhere. This table is the record, and the
-- inbound-email function is what writes to it and sends the acknowledgement.
--
-- It is also the thing that has to exist before any drafting assistant is
-- worth building: a queue with the message, who sent it and which of their
-- orders it is about is most of that work, and it is useful on its own
-- whether or not the rest ever gets built.

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  -- What we quote back to the person and what they quote at us. Random
  -- rather than sequential: a running count tells everyone who writes in
  -- exactly how much mail we get, which is nobody's business but ours.
  reference text NOT NULL UNIQUE,

  -- Stored lowercased. The address is how a ticket is tied to an account and
  -- how the per-sender rate limit counts, and neither should be defeated by
  -- someone capitalising their own name.
  from_email text NOT NULL,
  from_name text,
  subject text,
  body text,

  -- The provider's Message-ID. Webhooks are retried and redelivered, and the
  -- unique index is what stops one email becoming three tickets and three
  -- acknowledgements.
  message_id text UNIQUE,

  -- The whole payload, for working out what a provider actually sent us when
  -- a parse goes wrong. Never shown to anyone.
  provider_payload jsonb,

  -- Filled in when the address matches an account or an order. Nullable
  -- because most first messages come from someone we cannot identify yet.
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,

  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'answered', 'closed')),

  -- When the automatic acknowledgement went out, not when we replied.
  -- Null means it was deliberately not sent: see the guards in the function.
  acknowledged_at timestamptz,
  -- Why it was not sent, where it was not. One of the guard names.
  ack_skipped_reason text,

  received_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.support_tickets IS
  'Inbound customer email. Written only by the inbound-email edge function.';

-- The queue, newest first, which is the only way anyone reads this.
CREATE INDEX IF NOT EXISTS support_tickets_open_idx
  ON public.support_tickets (received_at DESC)
  WHERE status = 'open';

-- Backs the per-sender rate limit, which runs on every inbound message.
CREATE INDEX IF NOT EXISTS support_tickets_sender_idx
  ON public.support_tickets (from_email, received_at DESC);

-- A reference nobody can guess from the last one.
CREATE OR REPLACE FUNCTION public.new_support_reference()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $fn$
DECLARE
  -- No I, O, 0 or 1: these get read down a phone line and typed back.
  alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  candidate text;
BEGIN
  FOR attempt IN 1..20 LOOP
    candidate := 'ZK-';
    FOR i IN 1..6 LOOP
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.support_tickets WHERE reference = candidate);
  END LOOP;
  RETURN candidate;
END
$fn$;

-- New functions are executable by PUBLIC unless this is said, which means
-- callable by anyone over /rest/v1/rpc.
REVOKE ALL ON FUNCTION public.new_support_reference() FROM PUBLIC;

ALTER TABLE public.support_tickets
  ALTER COLUMN reference SET DEFAULT public.new_support_reference();

-- Nobody reads this but us. The edge function writes with the service role,
-- which is not subject to RLS; everyone else gets nothing, including the
-- person whose message it is, because the message is already in their own
-- sent folder and exposing the table would expose everyone else's.
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_tickets_admin ON public.support_tickets;
CREATE POLICY support_tickets_admin ON public.support_tickets
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

REVOKE ALL ON TABLE public.support_tickets FROM anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.support_tickets TO authenticated;
