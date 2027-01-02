import type { SearchResult } from '@engram/core';

export const maxQueryLength = 500;
type Note = SearchResult['notes'][number];
export type DashboardResult = Omit<SearchResult, 'search_id' | 'notes'> & {
  /** With main brains, brain_id and brain_name are those of the main brain. */
  notes: (Note & { group?: string })[];
};
