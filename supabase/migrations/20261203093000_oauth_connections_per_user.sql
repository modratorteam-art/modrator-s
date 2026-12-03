-- OAuth connections are personal account links, not workspace-wide links.
-- Keep existing rows intact while allowing each user in a workspace to link
-- the same partner app independently for each direction.

begin;

alter table public.oauth_connections
  drop constraint if exists oauth_connections_unique_workspace_app_dir;

alter table public.oauth_connections
  add constraint oauth_connections_unique_workspace_owner_app_dir
  unique (workspace_id, owner_user_id, app_id, direction);

commit;
