import React from 'react';
import {
  effectiveIsAdmin,
  getUnreadCount,
  openAlerts,
  openAssistant,
  openDoc,
  openMoreSub,
  useStore,
} from '../../store/evenlyStore';
import { BELL_PATH, SPARK_PATH } from '../../utils/constants';
import { TEST_MODE } from '../../utils/testing';
import { Avatar } from '../ui/Avatar';
import { Card, DocLinks, MenuList, Title } from '../ui/Shared';

const ICONS = {
  star: 'M12 2l2.9 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14 2 9.27l7.1-1.01z',
  settings:
    'M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.07-.94l2.03-1.58a.5.5 0 0 0 .12-.61l-1.92-3.32a.5.5 0 0 0-.59-.22l-2.39.96a7.1 7.1 0 0 0-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.48.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.5.5 0 0 0-.59.22L2.74 8.87a.5.5 0 0 0 .12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.5.5 0 0 0-.12.61l1.92 3.32c.12.22.37.3.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.5.5 0 0 0-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z',
  guide:
    'M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z',
  calc: 'M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-8 14H7v-2h4v2zm0-4H7v-2h4v2zm6 4h-4v-6h4v6zm0-8H7V7h10v2z',
  chart: 'M5 9.2h3V19H5zM10.6 5h2.8v14h-2.8zm5.6 8H19v6h-2.8z',
};

export function ProfileScreen() {
  const { data, plusDemo } = useStore();
  const unread = getUnreadCount();
  const isAdmin = effectiveIsAdmin();

  const items = [
    {
      id: 'plus',
      title: 'Evenly Plus',
      desc: plusDemo.active
        ? `Plus Demo active (${plusDemo.plan === 'yearly' ? 'Yearly · ₹799/yr' : 'Monthly · ₹99/mo'})`
        : 'AI receipt scan, item split, smart reminders & insights',
      icon: ICONS.star,
      onClick: () => openMoreSub('plus'),
    },
    {
      id: 'guide',
      title: 'User guide',
      desc: 'How Evenly works, in four steps',
      icon: ICONS.guide,
      onClick: () => openMoreSub('guide'),
    },
    {
      id: 'assistant',
      title: 'Ask the assistant',
      desc: 'Summaries & WhatsApp reminders',
      icon: SPARK_PATH,
      onClick: () => openAssistant('ask'),
    },
    {
      id: 'settings',
      title: 'Settings',
      desc: TEST_MODE ? 'Profile, notifications & theme' : 'Profile, UPI ID, notifications & theme',
      icon: ICONS.settings,
      onClick: () => openMoreSub('settings'),
    },
    {
      id: 'alerts',
      title: 'Notifications',
      desc: 'Recent activity and 7-day nudges',
      icon: BELL_PATH,
      badge: unread || undefined,
      onClick: openAlerts,
    },
    {
      id: 'calc',
      title: 'Calculator',
      desc: 'Quick maths before splitting a bill',
      icon: ICONS.calc,
      onClick: () => openMoreSub('calc'),
    },
  ];

  if (isAdmin) {
    items.push({
      id: 'analytics',
      title: 'Product analytics',
      desc: 'Admin view of 7-day settlement & usage',
      icon: ICONS.chart,
      onClick: () => openMoreSub('analytics'),
    });
  }

  return (
    <div className="stack">
      <Title text="Profile" />

      <Card className="who2" style={{ gap: 14 }}>
        <Avatar avatar={data.profile.avatar} name={data.profile.name} size="lg" />
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: 22 }}>{data.profile.name || 'Friend'}</h2>
            {plusDemo.active ? (
              <span className="plus-badge" aria-label="Plus Demo plan active">
                Plus Demo
              </span>
            ) : null}
          </div>
          {TEST_MODE ? null : (
            <p className="small muted">{data.profile.upi || 'No UPI ID saved yet'}</p>
          )}
        </div>
      </Card>

      <MenuList items={items} />

      <div className="legal-footer">
        <DocLinks onOpen={(d) => openDoc(d)} />
      </div>
    </div>
  );
}
