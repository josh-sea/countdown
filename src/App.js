import React, { useState, useEffect, useCallback, useRef } from 'react';
import './App.css';
import { initGIS, requestAuth, refreshAccessToken, revokeToken } from './services/auth';
import { listThreads, getThread, sendMessage, markAsRead, formatThread } from './services/gmail';
import AuthScreen from './components/AuthScreen';
import ThreadList from './components/ThreadList';
import ChatView from './components/ChatView';

const VIEW = {
  AUTH: 'auth',
  THREADS: 'threads',
  CHAT: 'chat',
};

export default function App() {
  const [view, setView] = useState(VIEW.AUTH);
  const [token, setToken] = useState(null);
  const [threads, setThreads] = useState([]);
  const [currentThread, setCurrentThread] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [gisReady, setGisReady] = useState(false);

  const refreshTimerRef = useRef(null);

  // Wait for the GIS script to load, then initialize
  useEffect(() => {
    let attempts = 0;
    const maxAttempts = 50; // 5 seconds

    const checkGIS = setInterval(() => {
      attempts++;
      if (window.google?.accounts?.oauth2) {
        clearInterval(checkGIS);
        initGIS(
          (tokenData) => {
            setToken(tokenData);
            setView(VIEW.THREADS);
            setError(null);
          },
          (err) => {
            console.error('Auth error:', err);
            setError('Authentication failed. Please try again.');
            setLoading(false);
          }
        );
        setGisReady(true);
      } else if (attempts >= maxAttempts) {
        clearInterval(checkGIS);
        setError('Failed to load Google Identity Services. Check your network.');
      }
    }, 100);

    return () => clearInterval(checkGIS);
  }, []);

  // Schedule silent token refresh before expiry
  useEffect(() => {
    if (!token?.expires_at) return;

    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
    }

    // Refresh 5 minutes before expiry
    const msUntilRefresh = token.expires_at - Date.now() - 5 * 60 * 1000;

    if (msUntilRefresh > 0) {
      refreshTimerRef.current = setTimeout(() => {
        refreshAccessToken();
      }, msUntilRefresh);
    }

    return () => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
    };
  }, [token?.expires_at]);

  const handleTokenExpired = useCallback(() => {
    setError('Session expired. Refreshing...');
    try {
      refreshAccessToken();
    } catch {
      setView(VIEW.AUTH);
      setToken(null);
      setError('Session expired. Please sign in again.');
    }
  }, []);

  // Fetch threads when authenticated
  const fetchThreads = useCallback(async () => {
    if (!token?.access_token) return;

    setLoading(true);
    try {
      const res = await listThreads(token.access_token, { maxResults: 30 });

      if (!res.threads?.length) {
        setThreads([]);
        setLoading(false);
        return;
      }

      // Fetch full thread details in parallel (batch of 10)
      const threadIds = res.threads.map((t) => t.id);
      const batchSize = 10;
      const allFormatted = [];

      for (let i = 0; i < threadIds.length; i += batchSize) {
        const batch = threadIds.slice(i, i + batchSize);
        const details = await Promise.all(
          batch.map((id) => getThread(token.access_token, id).catch(() => null))
        );
        details.filter(Boolean).forEach((t) => allFormatted.push(formatThread(t)));
      }

      // Sort by date descending
      allFormatted.sort((a, b) => b.date - a.date);
      setThreads(allFormatted);
    } catch (err) {
      if (err.message === 'TOKEN_EXPIRED') {
        handleTokenExpired();
      } else {
        setError('Failed to load threads: ' + err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [token?.access_token, handleTokenExpired]);

  useEffect(() => {
    if (view === VIEW.THREADS && token?.access_token) {
      fetchThreads();
    }
  }, [view, token?.access_token, fetchThreads]);

  const handleSignIn = () => {
    if (!gisReady) {
      setError('Google Identity Services not ready yet.');
      return;
    }
    setLoading(true);
    setError(null);
    requestAuth();
  };

  const handleSignOut = () => {
    if (token?.access_token) {
      revokeToken(token.access_token);
    }
    setToken(null);
    setThreads([]);
    setCurrentThread(null);
    setView(VIEW.AUTH);
    setError(null);
  };

  const handleOpenThread = async (thread) => {
    setCurrentThread(thread);
    setView(VIEW.CHAT);

    // Mark unread messages as read
    if (token?.access_token) {
      const unreadMessages = thread.messages.filter((m) => m.isUnread);
      for (const msg of unreadMessages) {
        try {
          await markAsRead(token.access_token, msg.id);
        } catch {
          // Silently fail for read receipts
        }
      }
    }
  };

  const handleBack = () => {
    setCurrentThread(null);
    setView(VIEW.THREADS);
  };

  const handleSendReply = async (text) => {
    if (!currentThread || !token?.access_token) return;

    const lastMsg = currentThread.messages[currentThread.messages.length - 1];
    const replyTo = lastMsg?.senderEmail || lastMsg?.from;
    const subject = currentThread.subject?.startsWith('Re:')
      ? currentThread.subject
      : `Re: ${currentThread.subject}`;

    await sendMessage(token.access_token, {
      to: replyTo,
      subject,
      body: text.replace(/\n/g, '<br>'),
      threadId: currentThread.id,
      inReplyTo: lastMsg?.messageId,
      references: lastMsg?.messageId,
    });

    // Refresh the thread to show the sent message
    try {
      const updated = await getThread(token.access_token, currentThread.id);
      const formatted = formatThread(updated);
      setCurrentThread(formatted);

      // Update in the threads list too
      setThreads((prev) =>
        prev.map((t) => (t.id === formatted.id ? formatted : t))
      );
    } catch {
      // At minimum the message was sent
    }
  };

  const handleCompose = () => {
    // TODO: Implement compose new email flow
    alert('Compose feature coming soon');
  };

  return (
    <>
      {error && (
        <div className="error-banner" onClick={() => setError(null)}>
          {error} (tap to dismiss)
        </div>
      )}

      {view === VIEW.AUTH && (
        <AuthScreen onSignIn={handleSignIn} loading={loading} />
      )}

      {view === VIEW.THREADS && (
        <ThreadList
          threads={threads}
          onOpenThread={handleOpenThread}
          onCompose={handleCompose}
          onSignOut={handleSignOut}
          userEmail={token?.email}
          loading={loading}
        />
      )}

      {view === VIEW.CHAT && (
        <ChatView
          thread={currentThread}
          userEmail={token?.email}
          onBack={handleBack}
          onSend={handleSendReply}
        />
      )}
    </>
  );
}
