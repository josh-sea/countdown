import React from 'react';

function formatDate(date) {
  if (!date || isNaN(date.getTime())) return '';

  const now = new Date();
  const diff = now - date;
  const oneDay = 86400000;

  if (diff < oneDay && date.getDate() === now.getDate()) {
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }

  if (diff < 7 * oneDay) {
    return date.toLocaleDateString('en-US', { weekday: 'short' });
  }

  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getInitial(name) {
  if (!name) return '?';
  return name.charAt(0).toUpperCase();
}

function getAvatarColor(name) {
  const colors = ['#007aff', '#34c759', '#ff9500', '#ff3b30', '#af52de', '#5856d6', '#ff2d55', '#00c7be'];
  let hash = 0;
  for (let i = 0; i < (name || '').length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

export default function ThreadList({ threads, onOpenThread, onCompose, onSignOut, userEmail, loading }) {
  return (
    <div className="thread-list">
      <div className="thread-list-header">
        <button className="sign-out-button" onClick={onSignOut}>Sign Out</button>
        <div className="thread-list-title">Messages</div>
        <button className="compose-button" onClick={onCompose}>&#9998;</button>
      </div>

      {userEmail && (
        <div className="user-email-bar">{userEmail}</div>
      )}

      <div className="threads-container">
        {loading && threads.length === 0 && (
          <div className="loading-indicator">Loading conversations...</div>
        )}

        {!loading && threads.length === 0 && (
          <div className="loading-indicator">No conversations found</div>
        )}

        {threads.map((thread) => {
          const senderName = thread.participants?.[0] || thread.subject;
          const displayName = thread.messages?.length > 1
            ? thread.subject
            : senderName;

          return (
            <div
              key={thread.id}
              className="thread-item"
              onClick={() => onOpenThread(thread)}
            >
              <div
                className="thread-avatar"
                style={{ backgroundColor: getAvatarColor(displayName) }}
              >
                {getInitial(displayName)}
              </div>
              <div className="thread-content">
                <div className="thread-header">
                  <div className="thread-name">{displayName}</div>
                  <div className="thread-time">{formatDate(thread.date)}</div>
                </div>
                <div className={`thread-preview ${thread.hasUnread ? 'unread' : ''}`}>
                  {thread.snippet}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
