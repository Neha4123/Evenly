import type { DataState, Expense, Group, Member } from '../types/evenly';
import { TERMS_DATE } from '../utils/constants';
import { DAY } from '../utils/ledger';

export function createSampleData(now = Date.now()): DataState {
  const daysAgo = (d: number) => now - d * DAY;
  const isoDaysAgo = (d: number) => {
    const dt = new Date(daysAgo(d));
    return [
      dt.getFullYear(),
      String(dt.getMonth() + 1).padStart(2, '0'),
      String(dt.getDate()).padStart(2, '0'),
    ].join('-');
  };

  const mem = (id: string, name: string, k: number, upi = ''): Member => ({
    id,
    name,
    upi,
    phone: '',
    avatar: { k },
  });

  const splitEqual = (amountPaise: number, ids: string[]): Record<string, number> =>
    Object.fromEntries(
      ids.map((id, idx) => [
        id,
        Math.floor(amountPaise / ids.length) + (idx < amountPaise % ids.length ? 1 : 0),
      ])
    );

  const exp = (
    id: string,
    desc: string,
    rupees: number,
    paidBy: string,
    who: string[],
    d: number
  ): Expense => ({
    id,
    desc,
    amount: rupees * 100,
    paidBy,
    by: paidBy,
    mode: 'equal',
    shares: splitEqual(rupees * 100, who),
    weights: null,
    pcts: null,
    at: daysAgo(d),
    date: isoDaysAgo(d),
  });

  const makeGroup = (
    id: string,
    name: string,
    members: Member[],
    expenses: Expense[],
    settlements: Group['settlements'],
    createdDaysAgo: number
  ): Group => ({
    id,
    name,
    me: 'me',
    createdAt: daysAgo(createdDaysAgo),
    updatedAt: daysAgo(1),
    members,
    expenses,
    settlements,
    reminders: [],
  });

  const asha = mem('me', 'Asha', 10, 'asha@bank');
  const kabir = mem('kabir', 'Kabir', 11, 'kabir@bank');
  const meera = mem('meera', 'Meera', 31, 'meera@bank');
  const rohan = mem('rohan', 'Rohan', 30);

  return {
    profile: {
      name: 'Asha',
      upi: 'asha@bank',
      phone: '',
      tone: 'friendly',
      onboarded: true,
      createdAt: daysAgo(20),
      prefs: {},
      read: {},
      avatar: { k: 10 },
      demo: true,
      plusPop: now,
      agreed: { version: TERMS_DATE, at: now },
    },
    groups: [
      makeGroup(
        'goa',
        'Goa trip',
        [asha, kabir, meera, rohan],
        [
          exp('e1', 'Beach house', 9600, 'me', ['me', 'kabir', 'meera', 'rohan'], 5.2),
          exp('e2', 'Scooter rental', 1800, 'kabir', ['me', 'kabir', 'meera'], 4.1),
          exp('e3', 'Seafood dinner', 3240, 'me', ['me', 'kabir', 'meera', 'rohan'], 3.3),
        ],
        [{ id: 's1', from: 'meera', to: 'me', amount: 160000, status: 'claimed', at: daysAgo(0.3) }],
        6
      ),
      makeGroup(
        'flat',
        'Flat 4B',
        [{ ...asha }, mem('tara', 'Tara', 17, 'tara@bank')],
        [
          exp('e4', 'Electricity bill', 2460, 'tara', ['me', 'tara'], 8.4),
          exp('e5', 'Groceries', 1120, 'me', ['me', 'tara'], 2.2),
        ],
        [],
        18
      ),
      makeGroup(
        'fri',
        'Friday dinners',
        [{ ...asha }, mem('dev', 'Dev', 22, 'dev@bank'), { ...meera }],
        [exp('e6', 'Thali night', 1350, 'me', ['me', 'dev', 'meera'], 12)],
        [
          {
            id: 's2',
            from: 'dev',
            to: 'me',
            amount: 45000,
            status: 'confirmed',
            at: daysAgo(9),
            confirmedAt: daysAgo(9),
            ageDays: 3,
            within7: true,
          },
          {
            id: 's3',
            from: 'meera',
            to: 'me',
            amount: 45000,
            status: 'confirmed',
            at: daysAgo(8),
            confirmedAt: daysAgo(8),
            ageDays: 4,
            within7: true,
          },
        ],
        14
      ),
    ],
  };
}
