// Loads one group exactly as the app does, including the extra pages for long histories.
import { completeRow, fromRow, GROUP_SELECT, ROWS } from '../../src/utils/sync';
import type { User } from '../security/helpers';

export async function loadAll(u: User, gid: string) {
  const r = await u.get(`groups?select=${encodeURIComponent(GROUP_SELECT)}&id=eq.${gid}`);
  if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  const row = r.body[0];
  if (!row) return null;
  await completeRow(row, async (list, from, to) => {
    const p = await u.get(`${list}?select=${encodeURIComponent(ROWS[list])}&group_id=eq.${gid}&order=at.asc,id.asc&offset=${from}&limit=${to - from + 1}`);
    if (p.status !== 200) throw new Error(JSON.stringify(p.body));
    return p.body;
  });
  return fromRow(row);
}
