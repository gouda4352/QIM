import React, { useEffect, useState } from 'react';
import './styles.css';

// ==================== CONFIGURATION ====================
const API_BASE = import.meta.env.VITE_API_BASE || 'http://127.0.0.1:8000';

// ==================== HOOKS ====================
const useAuth = () => {
  const [token, setToken] = useState(() => localStorage.getItem('token') || '');
  const [currentUser, setCurrentUser] = useState(null);
  
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
  
  const login = (accessToken) => {
    setToken(accessToken);
    localStorage.setItem('token', accessToken);
  };
  
  const logout = () => {
    setToken('');
    localStorage.removeItem('token');
    setCurrentUser(null);
  };
  
  return { token, currentUser, authHeaders, login, logout, setCurrentUser };
};

const useConversations = (token, authHeaders) => {
  const [conversations, setConversations] = useState([]);
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');
  
  const fetchConversations = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/conversations`, { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        setConversations(data);
      }
    } catch (err) {
      console.error('Failed to fetch conversations:', err);
    }
  };
  
  const filteredConversations = conversations
    .filter((c) => {
      const hay = `${c.title || ''} ${c.participant_username || ''}`.toLowerCase();
      return hay.includes(searchQuery.toLowerCase());
    })
    .filter((c) => {
      if (activeFilter === 'unanswered') return (c.unread_count || 0) > 0;
      if (activeFilter === 'pinned') return !!c.is_pinned;
      return true;
    })
    .sort((a, b) => (b.last_message_at || '').localeCompare(a.last_message_at || ''));
  
  return {
    conversations,
    selectedConversation,
    searchQuery,
    activeFilter,
    filteredConversations,
    fetchConversations,
    setSelectedConversation,
    setSearchQuery,
    setActiveFilter
  };
};

const useMessages = (selectedConversation, authHeaders) => {
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [filePreviews, setFilePreviews] = useState({});
  
  const fetchMessages = async () => {
    if (!selectedConversation) return;
    try {
      const url = `${API_BASE}/message/list?conversation_id=${selectedConversation.id}`;
      const res = await fetch(url, { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
      }
    } catch (err) {
      console.error('Failed to fetch messages:', err);
    }
  };
  
  const sendMessage = async () => {
    if (!messageText.trim() || !selectedConversation) return;
    try {
      const body = {
        conversation_id: selectedConversation.id,
        text: messageText,
      };
      const res = await fetch(`${API_BASE}/message/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        setMessageText('');
        await fetchMessages();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(`Send failed: ${errData.detail || res.status}`);
      }
    } catch (err) {
      console.error('Error sending message:', err);
      alert('Error sending message');
    } finally {
      setIsTyping(false);
    }
  };
  
  const handleUploadFile = async (e) => {
    if (!selectedConversation) return;
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const form = new FormData();
      form.append('conversation_id', String(selectedConversation.id));
      form.append('file', file);
      
      const res = await fetch(`${API_BASE}/file/upload`, {
        method: 'POST',
        headers: authHeaders,
        body: form,
      });
      if (res.ok) {
        await fetchMessages();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(`Upload failed: ${errData.detail || res.status}`);
      }
    } catch (err) {
      console.error('Error uploading file:', err);
      alert('Error uploading file');
    } finally {
      e.target.value = '';
    }
  };
  
  return {
    messages,
    messageText,
    isTyping,
    filePreviews,
    setMessageText,
    setIsTyping,
    setFilePreviews,
    fetchMessages,
    sendMessage,
    handleUploadFile
  };
};

const useSession = (selectedConversation, authHeaders) => {
  const [sessionStatus, setSessionStatus] = useState('No session');
  const [sessionInfo, setSessionInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  
  const hasSession = sessionStatus === 'Session active';
  
  const startSession = async () => {
    if (!selectedConversation) return;
    setLoading(true);
    setSessionStatus('Starting session...');
    setSessionInfo(null);
    try {
      const body = { conversation_id: selectedConversation.id };
      const res = await fetch(`${API_BASE}/session/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (data.status === 'ok') {
        setSessionStatus('Session active');
        setSessionInfo(data);
      } else {
        setSessionStatus(`Session failed: ${data.status}`);
        setSessionInfo(data);
      }
    } catch (err) {
      console.error('Error starting session:', err);
      setSessionStatus('Error starting session');
      setSessionInfo(null);
    } finally {
      setLoading(false);
    }
  };
  
  const rotateSession = async () => {
    if (!selectedConversation) return;
    setLoading(true);
    try {
      const body = { conversation_id: selectedConversation.id };
      const res = await fetch(`${API_BASE}/session/rotate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (data.status === 'ok') {
        setSessionStatus('Session active');
        setSessionInfo(data);
      } else {
        alert(`Rotate failed: ${data.status}`);
      }
    } catch (err) {
      console.error('Error rotating key:', err);
      alert('Error rotating key');
    } finally {
      setLoading(false);
    }
  };
  
  return {
    sessionStatus,
    sessionInfo,
    loading,
    hasSession,
    startSession,
    rotateSession,
    setSessionStatus,
    setSessionInfo
  };
};

// ==================== UTILITIES ====================
const initials = (name) =>
  (name || '')
    .split(' ')
    .map((s) => s[0])
    .filter(Boolean)
    .join('')
    .slice(0, 2)
    .toUpperCase();

// ==================== COMPONENTS ====================
const AuthForm = ({ 
  authMode, 
  setAuthMode, 
  username, 
  setUsername, 
  password, 
  setPassword, 
  email, 
  setEmail, 
  authError, 
  setAuthError,
  onLogin,
  onRegister 
}) => {
  return (
    <div className="app-root">
      <div className="app-shell auth-shell">
        <header className="app-header">
          <div className="app-header-left">
            <div className="app-logo">QK</div>
            <div className="app-title">BB84 Messenger</div>
          </div>
        </header>

        <div className="auth-form-container">
          <div className="auth-mode-toggle">
            <button
              className={`auth-mode-btn ${authMode === 'login' ? 'active' : ''}`}
              onClick={() => {
                setAuthMode('login');
                setAuthError('');
              }}
            >
              Login
            </button>
            <button
              className={`auth-mode-btn ${authMode === 'register' ? 'active' : ''}`}
              onClick={() => {
                setAuthMode('register');
                setAuthError('');
              }}
            >
              Register
            </button>
          </div>

          {authMode === 'register' ? (
            <form onSubmit={onRegister} className="auth-form">
              <input
                className="field-input"
                placeholder="Username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
              <input
                className="field-input"
                type="email"
                placeholder="Email (optional)"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <input
                className="field-input"
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              {authError && <div className="auth-error">{authError}</div>}
              <button type="submit" className="sidebar-new-btn">
                Create account
              </button>
            </form>
          ) : (
            <form onSubmit={onLogin} className="auth-form">
              <input
                className="field-input"
                placeholder="Username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
              <input
                className="field-input"
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              {authError && <div className="auth-error">{authError}</div>}
              <button type="submit" className="sidebar-new-btn">
                Sign in
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

const ConversationList = ({
  conversations,
  selectedConversation,
  onSelectConversation,
  onCreateConversation,
  searchQuery,
  onSearchChange,
  activeFilter,
  onFilterChange,
  participantUsername,
  onParticipantChange,
  conversationTitle,
  onTitleChange
}) => {
  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="sidebar-title">Conversations</div>
        <div className="sidebar-chip">Secure</div>
      </div>

      <div className="sidebar-form">
        <form onSubmit={onCreateConversation} className="conversation-form">
          <input
            className="field-input"
            placeholder="Participant username *"
            value={participantUsername}
            onChange={(e) => onParticipantChange(e.target.value)}
            required
          />
          <input
            className="field-input"
            placeholder="Title (optional)"
            value={conversationTitle}
            onChange={(e) => onTitleChange(e.target.value)}
          />
          <button type="submit" className="sidebar-new-btn">
            START CHAT
          </button>
        </form>
      </div>

      <div className="sidebar-search">
        <div className="search-label">Search conversations</div>
        <input
          className="field-input"
          placeholder="Search..."
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>

      <div className="filter-chips">
        {['all', 'unanswered', 'pinned'].map((filter) => (
          <button
            key={filter}
            className={`filter-chip ${activeFilter === filter ? 'active' : ''}`}
            onClick={() => onFilterChange(filter)}
            type="button"
          >
            {filter === 'all' ? 'All' : filter === 'unanswered' ? 'Unanswered' : 'Pinned'}
          </button>
        ))}
      </div>

      <div className="sidebar-list">
        {conversations.length === 0 ? (
          <div className="sidebar-empty">No conversations yet. Create one above.</div>
        ) : (
          conversations.map((conv) => (
            <div
              key={conv.id}
              className={`conversation-item ${selectedConversation?.id === conv.id ? 'active' : ''}`}
              onClick={() => onSelectConversation(conv)}
            >
              <div className="conversation-avatar">
                {initials(conv.participant_username || conv.title || 'U')}
              </div>
              <div className="conversation-content">
                <div className="conversation-header">
                  <div className="conversation-title">
                    {conv.participant_username || conv.title || 'Chat'}
                  </div>
                  <div className="conversation-time">
                    {conv.last_message_at 
                      ? new Date(conv.last_message_at).toLocaleTimeString([], { 
                          hour: '2-digit', 
                          minute: '2-digit' 
                        }) 
                      : ''}
                  </div>
                </div>
                <div className="conversation-preview">
                  {conv.last_message || (conv.qkd_active ? 'QKD active' : 'No messages yet')}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
};

const ChatArea = ({
  selectedConversation,
  currentUser,
  messages,
  messageText,
  isTyping,
  filePreviews,
  sessionStatus,
  sessionInfo,
  hasSession,
  loading,
  onMessageChange,
  onSendMessage,
  onFileUpload,
  onStartSession,
  onRotateSession,
  onTypingChange,
  setFilePreviews,
  authHeaders,
  onMobileMenuToggle
}) => {
  return (
    <section className="chat-column">
      <div className="mobile-conversation-selector" onClick={onMobileMenuToggle}>
        {selectedConversation ? (
          <>
            <div className="mobile-conversation-info">
              <div className="mobile-conversation-name">
                {selectedConversation.participant_username || selectedConversation.title || 'Chat'}
              </div>
              <div className="mobile-conversation-status">
                {hasSession ? 'QKD Active' : sessionStatus}
              </div>
            </div>
            <div className="mobile-conversation-chevron">▼</div>
          </>
        ) : (
          <div className="mobile-no-conversation">
            Tap to select or create a conversation
          </div>
        )}
      </div>

      <div className="chat-header">
        <div>
          <div className="chat-header-title">
            {selectedConversation
              ? selectedConversation.participant_username || selectedConversation.title || 'Chat'
              : 'No conversation selected'}
          </div>
          <div className="chat-header-sub">
            {selectedConversation
              ? hasSession ? 'QKD Active' : sessionStatus
              : 'Select or create a conversation'}
          </div>
        </div>
        <div className="chat-header-actions">
          {selectedConversation && !hasSession && (
            <button onClick={onStartSession} disabled={loading} className="session-btn">
              Start BB84 session
            </button>
          )}
        </div>
      </div>

      <div className="chat-main-wrap">
        <div className="chat-main" id="chat-scroll-container">
          {!selectedConversation || messages.length === 0 ? (
            <div className="chat-empty">
              {selectedConversation ? 'No messages yet.' : 'Select or create a conversation.'}
            </div>
          ) : (
            messages.map((message, idx) => {
              const isOwn = message.from === currentUser?.username;
              return (
                <div key={idx} className={`chat-row ${isOwn ? 'self' : 'other'}`}>
                  <div className={`chat-bubble ${isOwn ? 'self' : 'other'}`}>
                    <div className="chat-bubble-from">
                      {isOwn ? 'You' : message.from}
                    </div>
                    <div className="chat-bubble-text">
                      {message.text}
                    </div>
                    {message.created_at && (
                      <div className="chat-bubble-time">
                        {new Date(message.created_at).toLocaleTimeString()}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="chat-input-bar">
        <div className="chat-input-inner">
          <div className="chat-input-top">
            <span className="chat-typing-indicator">
              {isTyping && hasSession ? 'Typing…' : '\u00A0'}
            </span>
          </div>

          <div className="chat-input-area">
            <textarea
              className="chat-textarea"
              rows={2}
              value={messageText}
              onChange={(e) => {
                onMessageChange(e.target.value);
                onTypingChange(Boolean(e.target.value));
              }}
              placeholder={
                hasSession && selectedConversation
                  ? 'Type a message'
                  : selectedConversation
                  ? 'Start BB84 session to send secure messages'
                  : 'Select or create a conversation first'
              }
              disabled={!hasSession || !selectedConversation}
            />
            <button
              className={`chat-send-btn ${!hasSession || loading || !selectedConversation ? 'disabled' : ''}`}
              onClick={onSendMessage}
              disabled={!hasSession || loading || !selectedConversation}
            >
              ➤
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};

// ==================== PARTICIPANT SELECTION PAGE ====================
const ParticipantSelection = ({ currentUser, onStartChat, onBack }) => {
  const [participantUsername, setParticipantUsername] = useState('');
  const [conversationTitle, setConversationTitle] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleCreateConversation = async (e) => {
    e.preventDefault();
    if (!participantUsername.trim()) {
      setError('Please enter a participant username');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const API_BASE = import.meta.env.VITE_API_BASE || 'http://127.0.0.1:8000';
      const token = localStorage.getItem('token');
      const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

      const res = await fetch(`${API_BASE}/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          title: conversationTitle || null,
          participant_username: participantUsername,
        }),
      });
      
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || 'Failed to create conversation');
        return;
      }
      
      // Pass the conversation data to the chat page
      onStartChat(data);
    } catch (err) {
      console.error('Error creating conversation:', err);
      setError('Error creating conversation');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="participant-selection">
      <div className="participant-header">
        <button className="back-btn" onClick={onBack}>
          ← Back
        </button>
        <h1>New Conversation</h1>
        <div className="desktop-logout-container">
          <button className="mobile-logout-btn" onClick={() => {
            localStorage.removeItem('token');
            window.location.reload();
          }}>
            Logout
          </button>
        </div>
      </div>

      <div className="participant-content">
        <div className="participant-form-card">
          <h2>Start Secure Chat</h2>
          <p>Begin a quantum-encrypted conversation</p>
          
          <form onSubmit={handleCreateConversation} className="participant-form">
            <div className="form-group">
              <label className="form-label">Participant Username *</label>
              <input
                className="form-input"
                type="text"
                placeholder="Enter username"
                value={participantUsername}
                onChange={(e) => setParticipantUsername(e.target.value)}
                required
                disabled={isLoading}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Conversation Title (Optional)</label>
              <input
                className="form-input"
                type="text"
                placeholder="Enter title"
                value={conversationTitle}
                onChange={(e) => setConversationTitle(e.target.value)}
                disabled={isLoading}
              />
            </div>

            {error && <div className="form-error">{error}</div>}

            <button 
              type="submit" 
              className="start-chat-btn"
              disabled={isLoading || !participantUsername.trim()}
            >
              {isLoading ? 'Creating...' : 'Start Chat'}
            </button>
          </form>
        </div>

        <div className="participant-features">
          <div className="feature-card">
            <div className="feature-icon">🔐</div>
            <h3>Quantum Inspired Encryption</h3>
            <p>Your messages are protected with BB84 quantum protocol</p>
          </div>
          <div className="feature-card">
            <div className="feature-icon">🛡️</div>
            <h3>Secure Channel</h3>
            <p>End-to-end encryption ensures only you can read messages</p>
          </div>
          <div className="feature-card">
            <div className="feature-icon">⚡</div>
            <h3>Real-time</h3>
            <p>Instant quantum-secure messaging</p>
          </div>
        </div>
      </div>
    </div>
  );
};
const ParticipantsList = ({ currentUser, onSelectConversation, onBack, onLogout }) => {
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const API_BASE = import.meta.env.VITE_API_BASE || 'http://127.0.0.1:8000';
  const token = localStorage.getItem('token');
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  // Fetch conversations
  const fetchConversations = async () => {
    try {
      const res = await fetch(`${API_BASE}/conversations`, { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        setConversations(data.conversations || []);
      } else {
        setError('Failed to load conversations');
      }
    } catch (err) {
      console.error('Error fetching conversations:', err);
      setError('Error loading conversations');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConversations();
  }, []);

  if (loading) {
    return (
      <div className="participants-list">
        <div className="participants-header">
          <button className="back-btn" onClick={onBack}>
            ← Back
          </button>
          <h1>Conversations</h1>
          <button className="mobile-logout-btn" onClick={() => {
            localStorage.removeItem('token');
            window.location.reload();
          }}>
            Logout
          </button>
        </div>
        <div className="participants-content">
          <div className="loading-state">
            <div className="loading-spinner">⟳</div>
            <p>Loading conversations...</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="participants-list">
      <div className="participants-header">
        <button className="back-btn" onClick={onBack}>
          ← Back
        </button>
        <h1>Conversations</h1>
        <button className="mobile-logout-btn" onClick={() => {
          localStorage.removeItem('token');
          window.location.reload();
        }}>
          Logout
        </button>
      </div>

      <div className="participants-content">
        {error && (
          <div className="error-message">
            <p>{error}</p>
            <button onClick={fetchConversations} className="retry-btn">
              Retry
            </button>
          </div>
        )}

        {conversations.length === 0 && !error && (
          <div className="empty-conversations">
            <div className="empty-icon">💬</div>
            <h3>No conversations yet</h3>
            <p>Start a new conversation to begin chatting</p>
          </div>
        )}

        <div className="conversations-list">
          {conversations.map((conversation) => (
            <div
              key={conversation.id}
              className="conversation-item"
              onClick={() => onSelectConversation(conversation)}
            >
              <div className="conversation-avatar">
                {conversation.participant_username?.charAt(0).toUpperCase() || 'U'}
              </div>
              <div className="conversation-info">
                <h3>{conversation.participant_username || conversation.title || 'Unknown'}</h3>
                <p>{conversation.title || 'No title'}</p>
              </div>
              <div className="conversation-arrow">
                ➤
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
// ==================== MOBILE LANDING PAGE ====================
const MobileLanding = ({ currentUser, onStartChat }) => {
  return (
    <div className="mobile-landing">
      <div className="mobile-landing-header">
        <div className="mobile-landing-logo">PX</div>
        <h1 className="mobile-landing-title">Privexa</h1>
        <p className="mobile-landing-subtitle">Quantum Secure Messaging</p>
      </div>
      
      <div className="mobile-landing-content">
        <div className="mobile-welcome-card">
          <h2>Welcome, {currentUser?.username}!</h2>
          <p>Start a secure quantum conversation</p>
        </div>
        
        <button className="mobile-start-btn" onClick={onStartChat}>
          Start Chatting
        </button>
        
        <div className="mobile-features">
          <div className="feature-item">
            <div className="feature-icon">🔒</div>
            <div className="feature-text">Quantum Inspired Encryption</div>
          </div>
          <div className="feature-item">
            <div className="feature-icon">🛡️</div>
            <div className="feature-text">BB84 Protocol</div>
          </div>
          <div className="feature-item">
            <div className="feature-icon">🔐</div>
            <div className="feature-text">End-to-End Security</div>
          </div>
        </div>
      </div>
    </div>
  );
};
// ==================== CHAT INTERFACE ====================
const ChatInterface = ({ currentUser, conversation, onBack, onLogout }) => {
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [sessionStatus, setSessionStatus] = useState('No session');
  const [sessionInfo, setSessionInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [filePreviews, setFilePreviews] = useState({});

  const API_BASE = import.meta.env.VITE_API_BASE || 'http://127.0.0.1:8000';
  const token = localStorage.getItem('token');
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  // Fetch messages
  const fetchMessages = async () => {
    if (!conversation) return;
    try {
      const url = `${API_BASE}/message/list?conversation_id=${conversation.id}`;
      const res = await fetch(url, { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
      }
    } catch (err) {
      console.error('Failed to fetch messages:', err);
    }
  };

  // Start BB84 session
  const startSession = async () => {
    if (!conversation) return;
    setLoading(true);
    setSessionStatus('Starting session...');
    setSessionInfo(null);
    try {
      const body = { conversation_id: conversation.id };
      const res = await fetch(`${API_BASE}/session/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (data.status === 'ok') {
        setSessionStatus('Session active');
        setSessionInfo(data);
        setHasSession(true);
      } else {
        setSessionStatus(`Session failed: ${data.status}`);
        setSessionInfo(data);
      }
    } catch (err) {
      console.error('Error starting session:', err);
      setSessionStatus('Error starting session');
      setSessionInfo(null);
    } finally {
      setLoading(false);
    }
  };

  // Send message
  const sendMessage = async () => {
    if (!messageText.trim() || !conversation) return;
    try {
      const body = {
        conversation_id: conversation.id,
        text: messageText,
      };
      const res = await fetch(`${API_BASE}/message/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        setMessageText('');
        await fetchMessages();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(`Send failed: ${errData.detail || res.status}`);
      }
    } catch (err) {
      console.error('Error sending message:', err);
      alert('Error sending message');
    } finally {
      setIsTyping(false);
    }
  };

  // Handle file upload
  const handleFileUpload = async (e) => {
    if (!conversation) return;
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const form = new FormData();
      form.append('conversation_id', String(conversation.id));
      form.append('file', file);
      
      const res = await fetch(`${API_BASE}/file/upload`, {
        method: 'POST',
        headers: authHeaders,
        body: form,
      });
      if (res.ok) {
        await fetchMessages();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(`Upload failed: ${errData.detail || res.status}`);
      }
    } catch (err) {
      console.error('Error uploading file:', err);
      alert('Error uploading file');
    } finally {
      e.target.value = '';
    }
  };

  // Handle file click/download
  const handleFileClick = async (message) => {
    if (!message.is_file) return;
    try {
      const res = await fetch(`${API_BASE}/file/download/${message.id}`, {
        headers: authHeaders,
      });
      if (!res.ok) {
        console.error('Download failed', res.status);
        return;
      }
      const blob = await res.blob();

      if (message.file_name && message.file_name.match(/\.(png|jpe?g|gif|webp)$/i)) {
        const url = window.URL.createObjectURL(blob);
        setFilePreviews((prev) => ({ ...prev, [message.id]: url }));
      } else if (message.file_name && message.file_name.match(/\.pdf$/i)) {
        const pdfBlob = new Blob([blob], { type: 'application/pdf' });
        const url = window.URL.createObjectURL(pdfBlob);
        window.open(url, '_blank');
      } else {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = message.file_name || 'file';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (err) {
      console.error('Download error', err);
    }
  };

  // Auto-scroll to bottom
  useEffect(() => {
    const container = document.getElementById('chat-scroll-container');
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages]);

  // Fetch messages on mount and interval
  useEffect(() => {
    if (conversation) {
      fetchMessages();
      const id = setInterval(fetchMessages, 3000);
      return () => clearInterval(id);
    }
  }, [conversation]);

  return (
    <div className="chat-interface">
      <div className="chat-header">
        <button className="back-btn" onClick={onBack}>
          ← Back
        </button>
        <div className="chat-info">
          <h2>{conversation?.participant_username || conversation?.title || 'Chat'}</h2>
          <p className="session-status">
            {hasSession
              ? `QKD Active • Key bits: ${sessionInfo?.final_key_bits || 256}`
              : sessionStatus}
          </p>
        </div>
        <button className="mobile-logout-btn" onClick={() => {
          localStorage.removeItem('token');
          window.location.reload();
        }}>
          Logout
        </button>
      </div>

      <div className="chat-main">
        <div className="chat-messages" id="chat-scroll-container">
          {messages.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">💬</div>
              <h3>No messages yet</h3>
              <p>Start the conversation below</p>
            </div>
          ) : (
            messages.map((message, idx) => {
              const isOwn = message.from === currentUser?.username;
              const isFile = message.is_file;
              const mainText = isFile
                ? `File: ${message.file_name || 'file'}${
                    message.file_size ? ` (${Math.round(message.file_size / 1024) || 1} KB)` : ''
                  }`
                : message.text;

              return (
                <div key={idx} className={`message-row ${isOwn ? 'own' : 'other'}`}>
                  <div className={`message-bubble ${isOwn ? 'own' : 'other'}`}>
                    <div className="message-sender">
                      {isOwn ? 'You' : message.from}
                    </div>
                    <div 
                      className={`message-text ${isFile ? 'file' : ''}`}
                      onClick={() => handleFileClick(message)}
                    >
                      {mainText}
                    </div>
                    {isFile && filePreviews[message.id] && (
                      <div className="file-preview">
                        {message.file_name?.match(/\.(png|jpe?g|gif|webp)$/i) && (
                          <img
                            src={filePreviews[message.id]}
                            alt={message.file_name}
                            className="preview-image"
                          />
                        )}
                      </div>
                    )}
                    {message.created_at && (
                      <div className="message-time">
                        {new Date(message.created_at).toLocaleTimeString()}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="chat-input-area">
        {!hasSession && (
          <div className="session-prompt">
            <p>Start a BB84 session to send secure messages</p>
            <button 
              className="session-btn"
              onClick={startSession}
              disabled={loading}
            >
              {loading ? 'Starting...' : 'Start BB84 Session'}
            </button>
          </div>
        )}
        
        {hasSession && (
          <div className="message-input-container">
            <div className="message-input-wrapper">
              <textarea
                className="message-input"
                rows={2}
                value={messageText}
                onChange={(e) => {
                  setMessageText(e.target.value);
                  setIsTyping(Boolean(e.target.value));
                }}
                placeholder="Type a secure message..."
                disabled={!hasSession}
              />
              <label className="file-attach-label">
                📎 Attach
                <input
                  type="file"
                  style={{ display: 'none' }}
                  onChange={handleFileUpload}
                  disabled={!hasSession}
                />
              </label>
            </div>
            <button
              className="send-btn"
              onClick={sendMessage}
              disabled={!hasSession || !messageText.trim()}
            >
              Send
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
function App() {
  // Auth state
  const { token, currentUser, authHeaders, login, logout, setCurrentUser } = useAuth();
  
  // Mobile page state
  const [currentPage, setCurrentPage] = useState('landing'); // 'landing', 'selection', 'chat'
  
  // Form state
  const [authMode, setAuthMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [authError, setAuthError] = useState('');
  
  // Conversation state
  const {
    conversations,
    selectedConversation,
    searchQuery,
    activeFilter,
    filteredConversations,
    fetchConversations,
    setSelectedConversation,
    setSearchQuery,
    setActiveFilter
  } = useConversations(token, authHeaders);
  
  // Message state
  const {
    messages,
    messageText,
    isTyping,
    filePreviews,
    setMessageText,
    setIsTyping,
    setFilePreviews,
    fetchMessages,
    sendMessage,
    handleUploadFile
  } = useMessages(selectedConversation, authHeaders);
  
  // Session state
  const {
    sessionStatus,
    sessionInfo,
    loading,
    hasSession,
    startSession,
    rotateSession,
    setSessionStatus,
    setSessionInfo
  } = useSession(selectedConversation, authHeaders);
  
  // Conversation form state
  const [participantUsername, setParticipantUsername] = useState('');
  const [conversationTitle, setConversationTitle] = useState('');

  // Mobile menu state
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Mobile menu toggle
  const toggleMobileMenu = () => {
    setIsMobileMenuOpen(!isMobileMenuOpen);
  };

  // Close mobile menu when conversation is selected
  const handleSelectConversation = (conv) => {
    setSelectedConversation(conv);
    setSessionStatus(conv.qkd_active ? 'Session active' : 'No session');
    setSessionInfo(null);
    setMessages([]);
    setIsMobileMenuOpen(false); // Close mobile menu
  };

  // ==================== API FUNCTIONS ====================
  const fetchCurrentUser = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/me`, { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        setCurrentUser(data);
      } else if (res.status === 401) {
        logout();
      }
    } catch (err) {
      console.error('Failed to fetch current user:', err);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const form = new URLSearchParams();
      form.append('username', username);
      form.append('password', password);

      const res = await fetch(`${API_BASE}/auth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setAuthError(data.detail || 'Login failed');
        return;
      }
      
      const data = await res.json();
      login(data.access_token);
    } catch (err) {
      console.error('Login error:', err);
      setAuthError('Login error');
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, email: email || null }),
      });
      
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setAuthError(data.detail || 'Registration failed');
        return;
      }
      
      setAuthMode('login');
    } catch (err) {
      console.error('Registration error:', err);
      setAuthError('Registration error');
    }
  };

  const handleCreateConversation = async (e) => {
    e.preventDefault();
    if (!participantUsername.trim()) return;
    try {
      const res = await fetch(`${API_BASE}/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          title: conversationTitle || null,
          participant_username: participantUsername,
        }),
      });
      
      const data = await res.json();
      if (!res.ok) {
        alert(data.detail || 'Failed to create conversation');
        return;
      }
      
      setConversationTitle('');
      setParticipantUsername('');
      await fetchConversations();
      setSelectedConversation(data);
      setSessionStatus('No session');
      setSessionInfo(null);
      setMessages([]);
      setIsMobileMenuOpen(false); // Close mobile menu after creating conversation
    } catch (err) {
      console.error('Error creating conversation:', err);
      alert('Error creating conversation');
    }
  };

  // ==================== EFFECTS ====================
  useEffect(() => {
    if (token) {
      fetchCurrentUser();
      fetchConversations();
    }
  }, [token]);

  useEffect(() => {
    if (selectedConversation) {
      fetchMessages();
      const id = setInterval(fetchMessages, 3000);
      return () => clearInterval(id);
    }
  }, [selectedConversation]);

  useEffect(() => {
    const container = document.getElementById('chat-scroll-container');
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages]);

  // ==================== RENDER ====================
  if (!token || !currentUser) {
    return (
      <AuthForm
        authMode={authMode}
        setAuthMode={setAuthMode}
        username={username}
        setUsername={setUsername}
        password={password}
        setPassword={setPassword}
        email={email}
        setEmail={setEmail}
        authError={authError}
        setAuthError={setAuthError}
        onLogin={handleLogin}
        onRegister={handleRegister}
      />
    );
  }

  // Show mobile landing page first
  if (currentPage === 'landing') {
    return (
      <MobileLanding 
        currentUser={currentUser}
        onStartChat={() => setCurrentPage('selection')}
      />
    );
  }

  // Show participant selection page
  if (currentPage === 'selection') {
    return (
      <ParticipantSelection 
        currentUser={currentUser}
        onStartChat={(conversation) => {
          setSelectedConversation(conversation);
          setCurrentPage('chat');
        }}
        onBack={() => setCurrentPage('landing')}
      />
    );
  }

  // Show chat interface
  return (
    <ChatInterface 
      currentUser={currentUser}
      conversation={selectedConversation}
      onBack={() => setCurrentPage('selection')}
      onLogout={logout}
    />
  );
}

export default App;
