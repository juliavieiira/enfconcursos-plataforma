import React, { StrictMode, Component } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext.jsx';

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary capturou erro:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '2rem',
          fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
          background: '#f4f1ea',
          color: '#18211e',
          textAlign: 'center'
        }}>
          <div style={{
            background: '#fffdf9',
            padding: '2.5rem',
            borderRadius: '16px',
            boxShadow: '0 10px 25px -5px rgba(24, 33, 30, 0.08)',
            maxWidth: '520px',
            border: '1px solid #dfd8ca'
          }}>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#18211e', marginBottom: '0.75rem' }}>
              Plantão <span style={{ color: '#064e3b' }}>Aprova</span>
            </h2>
            <div style={{
              background: '#fdf2f0',
              color: '#991b1b',
              padding: '0.75rem 1rem',
              borderRadius: '8px',
              fontSize: '0.88rem',
              marginBottom: '1rem',
              border: '1px solid #e6b0a8',
              fontWeight: 600
            }}>
              {import.meta.env.DEV && this.state.error
                ? (this.state.error.message || String(this.state.error))
                : 'Detectamos uma instabilidade temporária ao carregar a plataforma.'}
            </div>

            {import.meta.env.DEV && this.state.error?.stack && (
              <pre style={{
                textAlign: 'left',
                background: '#faf7f0',
                border: '1px solid #dfd8ca',
                color: '#515e59',
                padding: '0.75rem',
                borderRadius: '8px',
                fontSize: '0.72rem',
                maxHeight: '160px',
                overflow: 'auto',
                marginBottom: '1.25rem',
                whiteSpace: 'pre-wrap'
              }}>
                {this.state.error.stack}
              </pre>
            )}

            <p style={{ color: '#515e59', fontSize: '0.95rem', marginBottom: '1.5rem', lineHeight: 1.6 }}>
              Clique abaixo para recarregar o acervo de questões comentadas e sincronizar sua sessão:
            </p>
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                onClick={() => {
                  try {
                    sessionStorage.clear();
                    localStorage.removeItem('enfconcursos_supabase_stats_v2');
                    localStorage.removeItem('enfconcursos_mock_session');
                  } catch {}
                  this.setState({ hasError: false, error: null });
                  window.location.reload();
                }}
                style={{
                  backgroundColor: '#064e3b',
                  color: '#fffdf9',
                  border: 'none',
                  padding: '0.85rem 1.75rem',
                  borderRadius: '10px',
                  fontWeight: 700,
                  fontSize: '0.95rem',
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(6, 78, 59, 0.25)',
                  transition: 'all 0.2s'
                }}
              >
                Recarregar Plataforma
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Se esta janela foi aberta como popup de autenticação OAuth e retornou com token, fecha após sincronizar
if (window.opener && (window.location.hash.includes('access_token') || window.location.search.includes('code='))) {
  setTimeout(() => {
    try {
      window.close();
    } catch {}
  }, 1200);
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <AuthProvider>
        <App />
      </AuthProvider>
    </ErrorBoundary>
  </StrictMode>,
);
