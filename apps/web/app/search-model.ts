import type { SearchResult } from '@engram/core';

export const maxQueryLength = 500;
export type DashboardResult = Omit<SearchResult, 'search_id'>;
