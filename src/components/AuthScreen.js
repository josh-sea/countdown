import React from 'react';

export default function AuthScreen({ onSignIn, loading }) {
  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-icon">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#007aff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="M22 4L12 13L2 4" />
          </svg>
        </div>
        <h1 className="auth-title">Messages</h1>
        <p className="auth-subtitle">Sign in with Google to access your Gmail</p>
        <button
          className="auth-button"
          onClick={onSignIn}
          disabled={loading}
        >
          {loading ? 'Connecting...' : 'Sign in with Google'}
        </button>
      </div>
    </div>
  );
}
