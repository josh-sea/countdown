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
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('primary');
  const [nextPageToken, setNextPageToken] = useState(null);
  const [hasMore, setHasMore] = useState(true);
  const [groupBy, setGroupBy] = useState('thread'); // 'thread' or 'sender'

  const refreshTimerRef = useRef(null);
  const lastFetchTimeRef = useRef(0);
  const fetchInProgressRef = useRef(false);
  const FETCH_COOLDOWN = 2000; // 2 seconds minimum between fetches

  // Load token from localStorage on mount
  useEffect(() => {
    const savedToken = localStorage.getItem('gmail_token');
    if (savedToken) {
      try {
        const parsedToken = JSON.parse(savedToken);
        // Check if token is still valid (not expired)
        if (parsedToken.expires_at > Date.now()) {
          setToken(parsedToken);
          setView(VIEW.THREADS);
        } else {
          // Token expired, remove it
          localStorage.removeItem('gmail_token');
        }
      } catch (err) {
        console.error('Failed to parse saved token:', err);
        localStorage.removeItem('gmail_token');
      }
    }
  }, []);

  // Save token to localStorage whenever it changes
  useEffect(() => {
    if (token?.access_token) {
      localStorage.setItem('gmail_token', JSON.stringify(token));
    }
  }, [token]);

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
  const fetchThreads = useCallback(async (append = false) => {
    if (!token?.access_token) return;

    // Prevent overlapping fetches
    if (fetchInProgressRef.current) {
      console.log('Fetch already in progress, skipping');
      return;
    }

    // Prevent rapid successive fetches (rate limiting)
    const now = Date.now();
    if (!append && now - lastFetchTimeRef.current < FETCH_COOLDOWN) {
      console.log('Fetch cooldown active, skipping fetch');
      return;
    }
    lastFetchTimeRef.current = now;
    fetchInProgressRef.current = true;

    setLoading(true);
    try {
      // Build query based on search and category
      let query = searchQuery;
      
      // Add category filter to query
      if (categoryFilter === 'starred') {
        query = query ? `${query} is:starred` : 'is:starred';
      } else if (categoryFilter === 'primary') {
        query = query ? `${query} category:primary` : 'category:primary';
      } else if (categoryFilter === 'promotions') {
        query = query ? `${query} category:promotions` : 'category:promotions';
      } else if (categoryFilter === 'social') {
        query = query ? `${query} category:social` : 'category:social';
      } else if (categoryFilter === 'updates') {
        query = query ? `${query} category:updates` : 'category:updates';
      }

      const res = await listThreads(token.access_token, { 
        maxResults: 100,
        pageToken: append ? nextPageToken : null,
        q: query || undefined
      });

      if (!res.threads?.length) {
        if (!append) setThreads([]);
        setHasMore(false);
        setLoading(false);
        return;
      }

      // Update pagination state
      setNextPageToken(res.nextPageToken || null);
      setHasMore(!!res.nextPageToken);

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
      
      // Append or replace threads
      if (append) {
        setThreads((prev) => [...prev, ...allFormatted]);
      } else {
        setThreads(allFormatted);
      }
    } catch (err) {
      if (err.message === 'TOKEN_EXPIRED') {
        handleTokenExpired();
      } else if (err.message.includes('rateLimitExceeded') || err.message.includes('Quota exceeded')) {
        setError('Rate limit exceeded. Please wait a moment before refreshing.');
        // Add extra cooldown for rate limit errors
        lastFetchTimeRef.current = Date.now() + 30000; // 30 second cooldown
      } else {
        setError('Failed to load threads: ' + err.message);
      }
    } finally {
      setLoading(false);
      fetchInProgressRef.current = false;
    }
  }, [token?.access_token, handleTokenExpired, searchQuery, categoryFilter, nextPageToken]);

  // Load more threads
  const loadMoreThreads = useCallback(() => {
    if (!loading && hasMore && nextPageToken) {
      fetchThreads(true);
    }
  }, [loading, hasMore, nextPageToken, fetchThreads]);

  useEffect(() => {
    if (view === VIEW.THREADS && token?.access_token) {
      // Reset pagination when search or category changes
      setNextPageToken(null);
      setHasMore(true);
      fetchThreads(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, token?.access_token, searchQuery, categoryFilter]);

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
    localStorage.removeItem('gmail_token');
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

  // Group threads by sender
  const groupThreadsBySender = useCallback((threadList) => {
    const senderMap = new Map();
    
    threadList.forEach((thread) => {
      // Get the sender email from the first message (usually the one who started the thread)
      const senderEmail = thread.participants?.[0] || thread.senderEmail || 'unknown';
      
      if (!senderMap.has(senderEmail)) {
        senderMap.set(senderEmail, {
          id: `sender-${senderEmail}`,
          senderEmail: senderEmail,
          subject: thread.participants?.[0] || senderEmail,
          participants: [senderEmail],
          messages: [],
          snippet: '',
          date: thread.date,
          hasUnread: false,
          isSenderGroup: true, // Flag to identify sender-grouped threads
          originalThreadIds: []
        });
      }
      
      const senderGroup = senderMap.get(senderEmail);
      
      // Add all messages from this thread to the sender group
      if (thread.messages) {
        senderGroup.messages.push(...thread.messages);
      }
      
      // Track original thread IDs
      senderGroup.originalThreadIds.push(thread.id);
      
      // Update snippet to most recent message
      if (thread.date > senderGroup.date) {
        senderGroup.date = thread.date;
        senderGroup.snippet = thread.snippet;
      }
      
      // Update unread status
      if (thread.hasUnread) {
        senderGroup.hasUnread = true;
      }
    });
    
    // Convert map to array and sort by date
    const grouped = Array.from(senderMap.values());
    grouped.forEach(group => {
      // Sort messages within each group by date
      group.messages.sort((a, b) => (a.date || 0) - (b.date || 0));
    });
    grouped.sort((a, b) => b.date - a.date);
    
    return grouped;
  }, []);

  // Get display threads based on groupBy mode
  const displayThreads = groupBy === 'sender' ? groupThreadsBySender(threads) : threads;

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
          threads={displayThreads}
          onOpenThread={handleOpenThread}
          onCompose={handleCompose}
          onSignOut={handleSignOut}
          onRefresh={() => fetchThreads(false)}
          onLoadMore={loadMoreThreads}
          userEmail={token?.email}
          loading={loading}
          hasMore={hasMore}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          categoryFilter={categoryFilter}
          onCategoryChange={setCategoryFilter}
          groupBy={groupBy}
          onGroupByChange={setGroupBy}
        />
      )}

      {view === VIEW.CHAT && (
        <ChatView
          thread={currentThread}
          userEmail={token?.email}
          accessToken={token?.access_token}
          onBack={handleBack}
          onSend={handleSendReply}
        />
      )}
    </>
  );
}
