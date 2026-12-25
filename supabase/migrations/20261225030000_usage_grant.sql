-- The `report_usage` grant: Claude Code's plugin sends the token counts of a claim. On its own,
-- because a value added to an enum can't be used in the transaction that adds it;
-- `20261225040000_usage.sql` names it.
alter type public.grant_action add value 'report_usage';
