import React, { useState, useEffect } from 'react';
import { ChevronDown, ChevronUp, BookOpen } from 'lucide-react';

/**
 * Utilitário para formatar destaques (**palavra**, __palavra__, <u>palavra</u>, <b>palavra</b>)
 * Garante que termos em destaque fiquem evidentes, com alto contraste e legibilidade.
 */
const formatarTextoComDestaques = (rawText) => {
  if (!rawText || typeof rawText !== 'string') return rawText;
  const regex = /(\*\*([^*]+)\*\*|__([^_]+)__|<u>([^<]+)<\/u>|<b>([^<]+)<\/b>)/g;
  const elements = [];
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      elements.push(rawText.slice(lastIndex, match.index));
    }
    const boldContent = match[2] || match[3] || match[5];
    const underlineContent = match[4];

    if (boldContent) {
      elements.push(
        <strong
          key={`bold-${match.index}`}
          style={{
            fontWeight: 700,
            color: '#0f766e',
            backgroundColor: '#fef3c7',
            padding: '1px 5px',
            borderRadius: '4px',
            textDecoration: 'underline',
            textUnderlineOffset: '3px'
          }}
        >
          {boldContent}
        </strong>
      );
    } else if (underlineContent) {
      elements.push(
        <u
          key={`u-${match.index}`}
          style={{
            fontWeight: 700,
            color: '#0f766e',
            textDecorationThickness: '2px',
            textUnderlineOffset: '3px'
          }}
        >
          {underlineContent}
        </u>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < rawText.length) {
    elements.push(rawText.slice(lastIndex));
  }

  return elements.length > 0 ? elements : rawText;
};

/**
 * Sanitiza URLs de imagens para evitar XSS (bloqueia esquemas perigosos como javascript:, etc.)
 */
const sanitizeImageUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  // Permite apenas caminhos relativos seguros (/ ou ./) ou protocolos http:// / https://
  if (/^(\/|\.\/|https?:\/\/)/i.test(trimmed)) {
    if (/javascript:/i.test(trimmed)) return '';
    return trimmed;
  }
  return '';
};

/**
 * Utilitário para parsear markdown de imagens:
 * ![alt text](/questoes_imagens/...) ou [IMAGEM: /questoes_imagens/... | legenda]
 */
const renderizarTextoComImagens = (texto, onZoom) => {
  if (!texto || typeof texto !== 'string') return null;

  const imageRegex = /(!\[(.*?)\]\((.*?)\)|\[IMAGEM:\s*([^\]|]+)(?:\|\s*([^\]]+))?\])/g;
  const parts = [];
  let lastIndex = 0;
  let match;

  while ((match = imageRegex.exec(texto)) !== null) {
    const matchIndex = match.index;
    if (matchIndex > lastIndex) {
      parts.push({
        type: 'text',
        content: texto.slice(lastIndex, matchIndex)
      });
    }

    let url = '';
    let alt = '';

    if (match[1].startsWith('![')) {
      // Markdown: ![alt](url)
      alt = match[2] || '';
      url = match[3] || '';
    } else {
      // Tag customizada: [IMAGEM: url | alt]
      url = (match[4] || '').trim();
      alt = (match[5] || '').trim();
    }

    parts.push({
      type: 'image',
      url,
      alt
    });

    lastIndex = imageRegex.lastIndex;
  }

  if (lastIndex < texto.length) {
    parts.push({
      type: 'text',
      content: texto.slice(lastIndex)
    });
  }

  // Se não tem imagens, retorna texto com formatação de destaques
  if (parts.length === 1 && parts[0].type === 'text') {
    return <span style={{ whiteSpace: 'pre-line' }}>{formatarTextoComDestaques(parts[0].content)}</span>;
  }

  return parts.map((part, idx) => {
    if (part.type === 'text') {
      return (
        <span key={`txt-${idx}`} style={{ whiteSpace: 'pre-line' }}>
          {formatarTextoComDestaques(part.content)}
        </span>
      );
    }

    const safeUrl = sanitizeImageUrl(part.url);
    if (!safeUrl) return null;

    return (
      <div className="questao-imagem-container" key={`img-${idx}`}>
        <figure className="questao-imagem-card">
          <img
            src={safeUrl}
            alt={part.alt || 'Ilustração da questão'}
            className="questao-imagem-img"
            loading="lazy"
            onClick={() => onZoom && onZoom({ url: safeUrl, alt: part.alt })}
            title="Clique na imagem para ampliar em tela cheia"
          />
          {part.alt && (
            <figcaption className="questao-imagem-caption">
              <span className="icone-lupa">🔍</span>
              <span>{part.alt}</span>
              <span className="dica-zoom">(clique para ampliar)</span>
            </figcaption>
          )}
        </figure>
      </div>
    );
  });
};

export const TextoEnunciado = ({ enunciado, questaoId }) => {
  // Rastreador de expansão por questão: reseta automaticamente na troca de questão
  const [expandidoId, setExpandidoId] = useState(null);
  const [imagemModal, setImagemModal] = useState(null);

  const expandido = expandidoId === questaoId;

  // Fecha o modal de imagem ao pressionar tecla ESC
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setImagemModal(null);
      }
    };
    if (imagemModal) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [imagemModal]);

  const toggleExpandido = () => {
    setExpandidoId(prev => (prev === questaoId ? null : questaoId));
  };

  if (!enunciado) {
    return (
      <p className="question-text" style={{ fontSize: '1.08rem', lineHeight: '1.75' }}>
        <strong>Enunciado:</strong> Analise as alternativas abaixo e assinale a opção correta:
      </p>
    );
  }

  // Detecta textos longos de apoio no padrão SELECON, FCC, Cebraspe, IBFC, etc.
  const triggerRegex = /(.*?)(leia\s+(?:o\s+texto|o\s+fragmento|o\s+trecho|a\s+tirinha|a\s+charge|o\s+poema|a\s+cr[oó]nica|a\s+reportagem|o\s+artigo)?(?:\s+a\s+seguir|\s+abaixo|\s+seguinte)?(?:[^\n.:]*[:.]?)|atenção:\s*(?:para\s+responder[^.\n]*texto[^.\n]*\.|considere[^.\n]*\.|leia[^.\n]*\.)|considere\s+(?:o\s+texto|o\s+seguinte\s+texto|a\s+tirinha|a\s+seguir)[^\n.:]*[:.]?|texto\s+(?:[iIvVxX\d]+)(?:[^\n.:]*[:.]?))\s*([\s\S]*)/i;
  const match = enunciado.match(triggerRegex);
  let isTextoLongoComLeitura = Boolean(match && enunciado.length > 260);

  // Modal Lightbox Render
  const renderLightbox = () => {
    if (!imagemModal) return null;
    return (
      <div
        className="questao-imagem-modal-backdrop"
        onClick={() => setImagemModal(null)}
        role="dialog"
        aria-modal="true"
      >
        <div className="questao-imagem-modal-content" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="questao-imagem-modal-close"
            onClick={() => setImagemModal(null)}
            aria-label="Fechar ampliação"
          >
            ✕
          </button>
          <img
            src={sanitizeImageUrl(imagemModal.url)}
            alt={imagemModal.alt || 'Imagem da questão'}
            className="questao-imagem-modal-img"
          />
          {imagemModal.alt && (
            <div className="questao-imagem-modal-caption">
              {imagemModal.alt}
            </div>
          )}
        </div>
      </div>
    );
  };

  let prefixo = '';
  let triggerLabel = 'Leia o texto a seguir';
  let resto = '';

  if (isTextoLongoComLeitura && match) {
    prefixo = match[1].trim();
    const triggerRaw = match[2].trim();
    triggerLabel = /leia/i.test(triggerRaw) || /texto/i.test(triggerRaw) ? triggerRaw : 'Leia o texto a seguir';
    resto = match[3].trim();
  } else if (enunciado.length > 380 && enunciado.includes('\n')) {
    // Fallback: texto longo com parágrafos cujo último parágrafo é uma pergunta/comando
    const paragrafos = enunciado.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    if (paragrafos.length >= 2) {
      const ultimo = paragrafos[paragrafos.length - 1];
      if (
        ultimo.length >= 15 &&
        ultimo.length <= 520 &&
        (/[:?]\s*$/.test(ultimo) ||
          /^(?:de acordo|segundo|com base|no texto|a frase|a afirmação|a expressão|no trecho|em relação|assinale|está correta|considerando|o segmento|o trecho|na frase|na passagem|no \d+[ºª°]? parágrafo|[“"]|ao recorrer|quanto ao|em conformidade|tendo em vista|o slogan|na palavra)/i.test(ultimo))
      ) {
        isTextoLongoComLeitura = true;
        triggerLabel = 'Texto de Leitura e Interpretação';
        resto = enunciado;
      }
    }
  }

  if (!isTextoLongoComLeitura) {
    return (
      <>
        <div className="question-text" style={{ fontSize: '1.08rem', lineHeight: '1.75' }}>
          <strong>Enunciado:</strong> {renderizarTextoComImagens(enunciado, setImagemModal)}
        </div>
        {renderLightbox()}
      </>
    );
  }

  let textoLeitura = resto;
  let comando = '';

  // 1. Se houver separação explícita por parágrafo (\n\n), o último parágrafo é o comando da questão
  const paragrafos = resto.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  if (paragrafos.length >= 2) {
    const ultimo = paragrafos[paragrafos.length - 1];
    const textoAnterior = paragrafos.slice(0, -1).join('\n\n');
    // Em questões com texto de apoio, o último parágrafo com tamanho proporcional (< 650 caracteres) é o comando da questão
    if (ultimo.length >= 15 && ultimo.length <= 650 && textoAnterior.length >= 120) {
      comando = ultimo;
      textoLeitura = textoAnterior;
    }
  }

  // 2. Fallback por padrão de Fonte / citação / última sentença interrogativa ou terminada em ":"
  if (!comando) {
    const cutPattern = /([\s\S]*?(?:Fonte:\s*Acesso\s+em\s+[^\n]+?(?:Excerto\s+adaptado\.?|\.|$)|Fonte:[^\n]+?(?:Excerto adaptado\.?|\.|$)|(?:\(Adaptado de:[^)]+\)|\(Disponível em:[^)]+\)|Excerto adaptado\.?)))\s+([A-ZÁÉÍÓÚ“"][^\n]*?[:?]\s*)$/i;
    const cutMatch = resto.match(cutPattern);
    if (cutMatch && cutMatch[2].length > 15 && cutMatch[2].length < 520) {
      textoLeitura = cutMatch[1].trim();
      comando = cutMatch[2].trim();
    } else {
      const citPattern = /([\s\S]*?(?:“[^”]+”|"[^"]+")\s*\([^)]+parágrafo\)\.?)\s+(.+[:?]\s*)$/i;
      const citMatch = resto.match(citPattern);
      if (citMatch && citMatch[2].length > 15 && citMatch[2].length < 520) {
        textoLeitura = citMatch[1].trim();
        comando = citMatch[2].trim();
      } else {
        const lastSentencePattern = /([\s\S]*?[.!?])\s+([A-ZÁÉÍÓÚ“"][^.]*?[:?]\s*)$/;
        const lastMatch = resto.match(lastSentencePattern);
        if (lastMatch && lastMatch[2].length >= 15 && lastMatch[2].length < 420) {
          textoLeitura = lastMatch[1].trim();
          comando = lastMatch[2].trim();
        }
      }
    }
  }

  // Limpeza defensiva do comando para evitar que restos de fontes/citações fiquem grudados
  if (comando) {
    comando = comando
      .replace(/^(?:(?:em\s+\d{2}\/\d{2}\/\d{4}\.|\(?Fonte:[^)]+\)?|Excerto(?:\s+adaptado)?\.?|Texto\s+adaptado\.?|Acesso\s+em(?:\s+)?(?:\d{2}[/-]\d{2}[/-]\d{4}|\d{2}\s+[a-z]{3}\.\s+\d{4})?[.:]?)\s*)+/i, '')
      .trim();
  }

  // Versão resumida para quando a caixa estiver recolhida (substitui markdown de imagem por aviso amigável e limpa marcadores de formatação)
  const resumoTextoLeitura = textoLeitura
    .replace(/\*\*/g, '')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/!\[(.*?)\]\(.*?\)/g, ' 🖼️ [$1] ')
    .replace(/\[IMAGEM:\s*[^\]|]+(?:\|\s*([^\]]+))?\]/g, ' 🖼️ [$1] ');

  return (
    <div className="leia-texto-wrapper animate-fade-in">
      {prefixo && (
        <div className="leia-texto-prefixo" style={{ fontSize: '0.9rem', color: '#64748b', marginBottom: '0.35rem' }}>
          {prefixo}
        </div>
      )}

      {/* Caixa Expansível do Texto de Leitura (máximo 2 linhas quando recolhida) */}
      <div className={`leia-texto-box ${expandido ? 'aberto' : 'fechado'}`}>
        <div
          className="leia-texto-header-btn"
          onClick={toggleExpandido}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleExpandido(); } }}
          title={expandido ? 'Clique para recolher o texto' : 'Clique para abrir o texto completo'}
        >
          <div className="leia-texto-header-left">
            <BookOpen size={17} color="#0d9488" />
            <strong className="leia-texto-label">{triggerLabel}</strong>
            <button
              type="button"
              className="setinha-toggle"
              aria-label={expandido ? 'Recolher texto' : 'Abrir texto completo'}
              tabIndex={-1}
            >
              {expandido ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>
          <span className="leia-texto-action-hint">
            {expandido ? 'Recolher texto ▲' : 'Abrir texto completo ▼'}
          </span>
        </div>

        {/* Texto limitado a no máximo 2 linhas quando fechado, ou completo e formatado quando expandido */}
        <div
          className={`leia-texto-content ${expandido ? 'expandido' : 'clamped-2-lines'}`}
          onClick={() => !expandido && setExpandidoId(questaoId)}
          title={!expandido ? 'Clique para expandir e ler o texto completo' : undefined}
        >
          {expandido
            ? renderizarTextoComImagens(textoLeitura, setImagemModal)
            : resumoTextoLeitura}
        </div>
      </div>

      {/* Comando específico da questão */}
      {comando ? (
        <div className="question-text" style={{ fontSize: '1.08rem', lineHeight: '1.75', marginTop: '1rem' }}>
          <strong>Enunciado:</strong> {renderizarTextoComImagens(comando, setImagemModal)}
        </div>
      ) : (
        !expandido && (
          <div className="leia-texto-hint-inline" onClick={() => setExpandidoId(questaoId)}>
            <span>👇 Clique na setinha acima para abrir o texto e o enunciado completo.</span>
          </div>
        )
      )}

      {renderLightbox()}
    </div>
  );
};

export default TextoEnunciado;
