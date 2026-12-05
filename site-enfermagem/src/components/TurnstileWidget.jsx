import React, { useEffect, useId, useRef } from 'react';

let turnstilePromise = null;

function carregarTurnstileSdk() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Sem navegador'));
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstilePromise) return turnstilePromise;

  turnstilePromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-cf-turnstile="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.turnstile), { once: true });
      existing.addEventListener('error', () => {
        turnstilePromise = null;
        reject(new Error('Falha ao carregar Cloudflare Turnstile'));
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.dataset.cfTurnstile = 'true';
    script.onload = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
      } else {
        turnstilePromise = null;
        reject(new Error('SDK Turnstile não inicializado'));
      }
    };
    script.onerror = () => {
      turnstilePromise = null;
      reject(new Error('Não foi possível conectar ao verificador anti-robô.'));
    };
    document.head.appendChild(script);
  });

  return turnstilePromise;
}

/**
 * Widget oficial Cloudflare Turnstile (anti-bot invisível/gerenciado) para Supabase Auth.
 * Só renderiza quando VITE_TURNSTILE_SITE_KEY estiver configurada.
 */
export const TurnstileWidget = ({ siteKey, resetKey = 0, onToken, onExpire, onError }) => {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const containerId = `cf-turnstile-${reactId}`;
  const widgetIdRef = useRef(null);
  const callbacksRef = useRef({ onToken, onExpire, onError });

  useEffect(() => {
    callbacksRef.current = { onToken, onExpire, onError };
  }, [onToken, onExpire, onError]);

  useEffect(() => {
    if (!siteKey) return;
    let cancelado = false;

    const montar = async () => {
      try {
        const turnstile = await carregarTurnstileSdk();
        if (cancelado) return;
        const el = document.getElementById(containerId);
        if (!el) return;
        el.innerHTML = '';

        widgetIdRef.current = turnstile.render(el, {
          sitekey: siteKey,
          theme: 'light',
          language: 'pt-br',
          callback: (token) => {
            if (!cancelado) callbacksRef.current.onToken?.(token);
          },
          'expired-callback': () => {
            if (!cancelado) {
              callbacksRef.current.onToken?.('');
              callbacksRef.current.onExpire?.();
            }
          },
          'error-callback': () => {
            if (!cancelado) {
              callbacksRef.current.onToken?.('');
              callbacksRef.current.onError?.();
            }
          }
        });
      } catch {
        if (!cancelado) {
          callbacksRef.current.onToken?.('');
          callbacksRef.current.onError?.();
        }
      }
    };

    montar();

    return () => {
      cancelado = true;
      if (widgetIdRef.current !== null && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignora se já removido
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, containerId]);

  useEffect(() => {
    if (resetKey > 0 && widgetIdRef.current !== null && window.turnstile?.reset) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignora erro de reset
      }
    }
  }, [resetKey]);

  if (!siteKey) return null;

  return (
    <div style={{ display: 'flex', justifyContent: 'center', margin: '0.25rem 0 0.55rem' }}>
      <div id={containerId} />
    </div>
  );
};

export default TurnstileWidget;
