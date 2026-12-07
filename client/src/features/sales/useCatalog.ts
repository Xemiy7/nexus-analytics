import type { CategoryDto, CustomerOptionDto, OrderDetailDto, ProductOptionDto } from '@nexus/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { useWorkspace } from '../auth/session';

export function useOrder(id: string | undefined) {
  const workspace = useWorkspace();
  return useQuery({
    queryKey: ['ws', workspace.id, 'order', id],
    queryFn: ({ signal }) => api<OrderDetailDto>(`/orders/${encodeURIComponent(id!)}`, { signal }),
    enabled: Boolean(id),
  });
}

/** Suggestions for the customer and product pickers; only queries while a picker is in use. */
export function useCatalogSearch<K extends 'customers' | 'products'>(kind: K, text: string, enabled: boolean) {
  const workspace = useWorkspace();
  const q = useDebouncedValue(text.trim(), 200);
  return useQuery({
    queryKey: ['ws', workspace.id, 'catalog', kind, q],
    queryFn: ({ signal }) =>
      api<K extends 'customers' ? CustomerOptionDto[] : ProductOptionDto[]>(`/catalog/${kind}`, {
        query: { q, limit: 8 },
        signal,
      }),
    enabled,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

export function useCategories() {
  const workspace = useWorkspace();
  return useQuery({
    queryKey: ['ws', workspace.id, 'categories'],
    queryFn: ({ signal }) => api<CategoryDto[]>('/reports/categories', { signal }),
    staleTime: 60_000,
  });
}
