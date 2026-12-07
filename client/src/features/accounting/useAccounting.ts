import type { ExpenseDto, ExpensesPageDto, ProfitLossDto } from '@nexus/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, type Query } from '../../lib/api';
import { useWorkspace } from '../auth/session';

export function useExpenses(query: Query) {
  const workspace = useWorkspace();
  return useQuery({
    queryKey: ['ws', workspace.id, 'expenses', 'list', query],
    queryFn: ({ signal }) => api<ExpensesPageDto>('/expenses', { query, signal }),
    placeholderData: keepPreviousData,
  });
}

export function useExpense(id: string | undefined) {
  const workspace = useWorkspace();
  return useQuery({
    queryKey: ['ws', workspace.id, 'expenses', 'one', id],
    queryFn: ({ signal }) => api<ExpenseDto>(`/expenses/${encodeURIComponent(id!)}`, { signal }),
    enabled: Boolean(id),
  });
}

export function useProfitLoss(period: { from?: string; to?: string }) {
  const workspace = useWorkspace();
  return useQuery({
    queryKey: ['ws', workspace.id, 'profit-loss', period],
    queryFn: ({ signal }) => api<ProfitLossDto>('/accounting/profit-loss', { query: period, signal }),
    placeholderData: keepPreviousData,
  });
}
