import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { createOrderFromConversation, searchConversations } from "./conversation-order.functions";
import { scopeKey, type Scope } from "./scope";

export function useConversationContentSearch(s: Scope, query: string) {
  const [debounced, setDebounced] = useState("");
  const search = useServerFn(searchConversations);
  const trimmed = query.trim();
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  return useQuery({
    queryKey: ["conversation-content-search", ...scopeKey(s), debounced],
    queryFn: () => search({ data: { workspaceId: s.workspaceId, query: debounced } }),
    enabled: trimmed.length > 0 && debounced === trimmed,
  });
}

export function useCreateOrderFromConversation(s: Scope, conversationId: string) {
  const create = useServerFn(createOrderFromConversation);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { allowDuplicate: boolean }) =>
      create({
        data: { workspaceId: s.workspaceId, conversationId, allowDuplicate: input.allowDuplicate },
      }),
    onSuccess: (result) => {
      if (result?.status !== "created") return;
      void queryClient.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s)] });
      void queryClient.invalidateQueries({
        queryKey: ["conversations", ...scopeKey(s), conversationId],
      });
      void queryClient.invalidateQueries({ queryKey: ["operations", ...scopeKey(s)] });
    },
  });
}
