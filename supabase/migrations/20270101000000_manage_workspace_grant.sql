-- The `manage_workspace` grant: a client renames a workspace and sets its repository. On its own,
-- because a value added to an enum can't be used in the transaction that adds it;
-- `20270101010000_agent_workspaces.sql` names it.
alter type public.grant_action add value 'manage_workspace';
