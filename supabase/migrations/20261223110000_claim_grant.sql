-- The `claim` grant: claiming a card (`claim_card`, `next_card`), and renewing and releasing the
-- client's own claim. On its own, because a value added to an enum can't be used in the
-- transaction that adds it; `20261223120000_claims.sql` names it.
alter type public.grant_action add value 'claim';
