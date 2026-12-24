import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import {
  createOrderFromConversation,
  searchCustomersAcrossConversations,
} from "./customer-conversation-order.functions";
import { scopeKey, type Scope } from "./scope";

export function useCustomerConversationSearch(s: Scope, query: string) {
  const [debounced, setDebounced] = useState("");
  const search = useServerFn(searchCustomersAcrossConversations);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  return useQuery({
    queryKey: ["customer-conversation-search", ...scopeKey(s), debounced],
    queryFn: () => search({ data: { workspaceId: s.workspaceId, query: debounced } }),
    enabled: query.trim().length > 0 && debounced === query.trim(),
  });
}

export function useCreateOrderFromConversation(s: Scope, customerId: string) {
  const createOrder = useServerFn(createOrderFromConversation);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: { allowDuplicate: boolean }) =>
      createOrder({
        data: { workspaceId: s.workspaceId, customerId, allowDuplicate: input.allowDuplicate },
      }),
    onSuccess: (result) => {
      if (result?.status !== "created") return;
      void queryClient.invalidateQueries({ queryKey: ["customers", ...scopeKey(s)] });
      void queryClient.invalidateQueries({
        queryKey: ["customers", ...scopeKey(s), customerId],
      });
    },
  });
}
