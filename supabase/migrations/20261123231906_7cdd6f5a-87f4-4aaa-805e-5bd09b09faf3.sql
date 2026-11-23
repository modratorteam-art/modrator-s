CREATE INDEX IF NOT EXISTS facebook_comment_events_conversation_idx ON public.facebook_comment_events (conversation_id);
CREATE INDEX IF NOT EXISTS facebook_comment_events_customer_idx ON public.facebook_comment_events (customer_id);
CREATE INDEX IF NOT EXISTS system_inquiry_messages_workspace_idx ON public.system_inquiry_messages (workspace_id);