/** Which people were already invited from this device, so the group page stops asking. Holds ids only. */
export const INVITED_KEY = 'evenly_invited_v1';

function read(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(INVITED_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export const alreadyInvited = (groupId: string, memberId: string) => read().includes(`${groupId}/${memberId}`);

// The group made a moment ago with friends in it: its first invite opens by itself.
let justMade = '';
export const noteJustMade = (groupId: string) => { justMade = groupId; };
export function takeJustMade(groupId: string): boolean {
  if (justMade !== groupId) return false;
  justMade = '';
  return true;
}

export function noteInvited(groupId: string, memberId: string) {
  const id = `${groupId}/${memberId}`;
  try {
    localStorage.setItem(INVITED_KEY, JSON.stringify([...read().filter((x) => x !== id), id].slice(-500)));
  } catch {
    // The group page only asks once more.
  }
}
