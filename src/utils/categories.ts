/** What an expense was for. The same list is checked in supabase/labels_and_pilot_numbers.sql. */
export const CATEGORIES = [
  { id: 'food', label: 'Food and drinks' },
  { id: 'groceries', label: 'Groceries' },
  { id: 'travel', label: 'Travel' },
  { id: 'stay', label: 'Hotel or stay' },
  { id: 'rent', label: 'Rent' },
  { id: 'bills', label: 'Bills' },
  { id: 'shopping', label: 'Shopping' },
  { id: 'fun', label: 'Fun' },
  { id: 'health', label: 'Health' },
  { id: 'gifts', label: 'Gifts' },
  { id: 'other', label: 'Other' },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]['id'];

export const categoryLabel = (id?: string | null): string => CATEGORIES.find((c) => c.id === id)?.label || '';
