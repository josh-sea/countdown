import React, { useState, useEffect, useRef, useCallback } from 'react';

function formatTime(dateStr) {
  if (!dateStr) return '';
  const date = new Date(parseInt(dateStr, 10));
  if (isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function formatDateDivider(dateStr) {
  if (!dateStr) return '';
  const date = new Date(parseInt(dateStr, 10));
  if (isNaN(date.getTime())) return '';

  const now = new Date();
  const diff = now - date;
  const oneDay = 86400000;

  if (diff < oneDay && date.getDate() === now.getDate()) {
    return 'Today';
  }
  if (diff < 2 * oneDay) {
    return 'Yesterday';
  }
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

function sanitizeHtml(html) {
  // Strip script tags and event handlers for safety
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '');
}

export default function ChatView({ thread, userEmail, onBack, onSend }) {
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [thread?.messages, scrollToBottom]);

  if (!thread) return null;

  const messages = thread.messages || [];
  const subject = thread.subject || '(no subject)';
  const participantCount = thread.participantCount || 1;

  const handleSend = async () => {
    if (!replyText.trim() || sending) return;

    setSending(true);
    try {
      await onSend(replyText.trim());
      setReplyText('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    } catch (err) {
      console.error('Failed to send:', err);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInput = (e) => {
    setReplyText(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(e.target.scrollHeight, 100) + 'px';
  };

  let lastDate = '';

  return (
    <div className="chat-view active">
      <div className="chat-header">
        <button className="back-button" onClick={onBack}>
          &larr; Messages
        </button>
        <div className="chat-title-container">
          <div className="chat-title">{subject}</div>
          {participantCount > 1 && (
            <div className="chat-subtitle">{participantCount} participants</div>
          )}
        </div>
        <div style={{ width: 80 }} />
      </div>

      <div className="messages-container">
        {messages.map((msg) => {
          const isSent = msg.senderEmail === userEmail ||
            msg.senderEmail?.includes(userEmail);
          const messageClass = isSent ? 'sent' : 'received';
          const messageDate = formatDateDivider(msg.internalDate);
          let dateDivider = null;

          if (messageDate && messageDate !== lastDate) {
            lastDate = messageDate;
            dateDivider = (
              <div className="date-divider">
                <span>{messageDate}</span>
              </div>
            );
          }

          return (
            <React.Fragment key={msg.id}>
              {dateDivider}
              <div className={`message ${messageClass}`}>
                {!isSent && (
                  <div className="sender-name">{msg.senderName}</div>
                )}
                <div
                  className="message-bubble"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeHtml(msg.body || msg.snippet || ''),
                  }}
                />
                <div className="timestamp">{formatTime(msg.internalDate)}</div>
              </div>
            </React.Fragment>
          );
        })}
        <div ref={messagesEndRef} />
      </div>

      <div className="input-container">
        <textarea
          ref={textareaRef}
          className="message-input"
          placeholder="Reply..."
          rows="1"
          value={replyText}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
        />
        <button
          className="send-button"
          disabled={!replyText.trim() || sending}
          onClick={handleSend}
        >
          {sending ? '...' : '\u2191'}
        </button>
      </div>
    </div>
  );
}
