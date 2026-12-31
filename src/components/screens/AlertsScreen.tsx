import React from 'react';
import {
  getAlerts,
  markAlertRead,
  markAlertUnread,
  markAllAlertsRead,
  openGroup,
  useStore,
} from '../../store/evenlyStore';
import { fmtTimeAgo } from '../../utils/format';
import { Card, Title } from '../ui/Shared';

export function AlertsScreen() {
  const { data } = useStore();
  const list = getAlerts();
  const read = data.profile.read || {};
  const unreadCount = list.filter((a) => !read[a.key]).length;

  return (
    <div className="stack">
      <div className="head">
        <Title text="Notifications" focus={false} />
        {unreadCount > 0 ? (
          <button type="button" className="link small" onClick={markAllAlertsRead}>
            Mark all as read
          </button>
        ) : null}
      </div>

      {list.length ? (
        <Card className="list">
          {list.map((a) => {
            const isUnread = !read[a.key];
            return (
              <div key={a.key} className={`item ${isUnread ? 'unread' : ''}`}>
                <button
                  type="button"
                  className="rowbtn"
                  onClick={() => {
                    markAlertRead(a.key);
                    if (a.g && data.groups.some((g) => g.id === a.g)) openGroup(a.g);
                  }}
                >
                  <p>{a.text}</p>
                  <div className="acts" style={{ marginTop: 6 }}>
                    <span className="small muted">{fmtTimeAgo(a.at)}</span>
                    {a.type === 'overdue' ? <span className="chip over">Past 7 days</span> : null}
                    {a.type === 'confirm' ? <span className="chip soon">Simulated</span> : null}
                    {a.type === 'deadline' ? <span className="chip soon">7-day check</span> : null}
                  </div>
                </button>
                <button
                  type="button"
                  className="link small muted"
                  style={{ justifySelf: 'start', minHeight: 44 }}
                  onClick={() => (isUnread ? markAlertRead(a.key) : markAlertUnread(a.key))}
                >
                  {isUnread ? 'Mark as read' : 'Mark as unread'}
                </button>
              </div>
            );
          })}
        </Card>
      ) : (
        <Card>
          <p className="muted">You’re all caught up. No notifications right now.</p>
        </Card>
      )}
    </div>
  );
}
