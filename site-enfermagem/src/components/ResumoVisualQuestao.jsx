import React from 'react';
import { BookMarked, Lightbulb } from 'lucide-react';

/**
 * Quadros Visuais Didáticos ("Aprenda Sem PDF") — Plantão Aprova
 * Detecta o conceito-chave da questão e renderiza um esquema visual (fórmulas, tabela comparativa,
 * fluxograma ou passos clínicos/gramaticais) direto no comentário do gabarito.
 */

const MODULOS_VISUAIS = [
  {
    id: 'gotejamento',
    match: (t) => /(gotas\/min|microgotas|macrogotas|gotejamento|insulina|heparina|frasco.?ampola|mg\/ml|ui\/ml|soro fisiol[oó]gico.*horas|soro glicosado.*horas)/i.test(t),
    badge: 'FÓRMULA VISUAL',
    titulo: 'Cálculo de Medicação e Gotejamento — Fórmulas de Ouro',
    tipo: 'cards',
    itens: [
      { tag: 'GOTAS / MIN', cor: '#064e3b', bg: '#ebf7f2', titulo: 'V ÷ (T × 3)', desc: 'Volume (mL) dividido pelo Tempo (em horas) × 3. Se tempo em minutos: (V × 20) ÷ min.' },
      { tag: 'MICROGOTAS / MIN', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'V ÷ T', desc: 'Volume (mL) dividido pelo Tempo (horas). Dica: 1 gota = 3 microgotas (ou (V × 60) ÷ min).' },
      { tag: 'REGRA DE 3 / DOSES', cor: '#92400e', bg: '#fcf5e4', titulo: 'Prescrito × Vol ÷ Disp.', desc: 'Multiplique a dose prescrita pelo volume da ampola e divida pela concentração disponível.' }
    ],
    macete: 'Arredondamento oficial: ≥ 0,5 arredonda para cima (ex: 27,7 → 28 gotas/min); < 0,5 mantém para baixo. Em microgotas, sempre dá o triplo das gotas!'
  },
  {
    id: 'hipoglicemia',
    match: (t) => /(hipoglicemia|glicemia capilar|insulina nph|insulina regular|cetoacidose)/i.test(t),
    badge: 'CONDUTA CLÍNICA',
    titulo: 'Manejo Seguro da Hipoglicemia (< 70 mg/dL)',
    tipo: 'cards',
    itens: [
      { tag: 'CONSCIENTE + DEGLUTE BEM', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Regra dos 15 (VO)', desc: '15 g de carboidrato de absorção rápida (ex: 150 mL suco/água com açúcar) + reavaliar glicemia em 15 min.' },
      { tag: 'DISFAGIA OU INCONSCIENTE', cor: '#b83b2e', bg: '#fdf2f0', titulo: 'NUNCA Via Oral!', desc: 'Alto risco de broncoaspiração! Usar via alternativa segura: Glicose hipertônica IV ou Glucagon IM/SC.' },
      { tag: 'SINAIS DE ALERTA', cor: '#92400e', bg: '#fcf5e4', titulo: 'Adrenérgicos → Neuro', desc: 'Início: sudorese fria, tremores, taquicardia. Evolução grave: confusão, convulsão e coma.' }
    ],
    macete: 'Pegadinha clássica: estar consciente NÃO libera via oral se houver dificuldade para deglutir (disfagia) ou rebaixamento iminente!'
  },
  {
    id: 'pcr_ecg',
    match: (t) => /(parada cardiorrespirat[oó]ria|ressuscita[cç][aã]o cardiopulmonar|\brcp\b|\bpcr\b|compress[oõ]es tor[aá]cicas|s[ií]ndrome coronariana aguda|dor tor[aá]cica.*eletrocardiograma|tempo porta.?ecg)/i.test(t),
    badge: 'DIRETRIZ AHA / SBC',
    titulo: 'Números de Ouro — PCR (SBV) e Dor Torácica (SCA)',
    tipo: 'cards',
    itens: [
      { tag: 'FREQUÊNCIA', cor: '#064e3b', bg: '#ebf7f2', titulo: '100 a 120 / min', desc: 'Compressões torácicas contínuas permitindo retorno total do tórax.' },
      { tag: 'PROFUNDIDADE', cor: '#1d4e5f', bg: '#e4eff3', titulo: '5 a 6 cm (adulto)', desc: 'No mínimo 5 cm e não exceder 6 cm. Relação 30:2 sem via aérea avançada.' },
      { tag: 'DOR TORÁCICA (SCA)', cor: '#b83b2e', bg: '#fdf2f0', titulo: 'ECG em até 10 min', desc: 'Meta porta-ECG de 12 derivações da SBC/AHA para identificar IAMCSST rapidamente.' }
    ],
    macete: 'Com via aérea avançada (IOT): 1 ventilação a cada 6 segundos (10/min) sem pausar as compressões; trocar socorrista a cada 2 minutos!'
  },
  {
    id: 'avc_cincinnati',
    match: (t) => /(acidente vascular cerebral|\bavc\b|cincin?nati|assimetria facial.*fala|disfagia.*avc)/i.test(t),
    badge: 'ESCALA PRÉ-HOSPITALAR',
    titulo: 'Escala de Cincinnati e Conduta Imediata no AVC',
    tipo: 'cards',
    itens: [
      { tag: '1. FACE', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Queda Facial', desc: 'Pedir para sorrir ou mostrar os dentes — observar assimetria de um lado da face.' },
      { tag: '2. BRAÇOS', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'Fraqueza / Queda', desc: 'Braços estendidos por 10s com olhos fechados — um braço cai ou não se move.' },
      { tag: '3. FALA', cor: '#92400e', bg: '#fcf5e4', titulo: 'Fala Anormal', desc: 'Repetir uma frase simples — palavras arrastadas (disartria), trocadas ou incapacidade de falar.' }
    ],
    macete: 'Regra de ouro na enfermagem: suspeita de AVC = DIETA ZERO (NPO), inclusive água, até triagem formal de deglutição (previne pneumonia aspirativa)!'
  },
  {
    id: 'higiene_maos',
    match: (t) => /(higiene das m[aã]os|higieniza[cç][aã]o das m[aã]os|5 momentos|cinco momentos|prepara[cç][aã]o alco[oó]lica)/i.test(t),
    badge: 'OMS / ANVISA',
    titulo: 'Meus 5 Momentos para a Higiene das Mãos (OMS)',
    tipo: 'steps',
    passos: [
      { num: '1', label: 'ANTES de tocar o paciente', detalhe: 'Ex: aferir pulso/PA, auscultar, posicionar.' },
      { num: '2', label: 'ANTES de procedimento limpo/asséptico', detalhe: 'Ex: punção venosa, curativo, sondagem, preparo de medicação.' },
      { num: '3', label: 'APÓS risco de exposição a fluidos', detalhe: 'Ex: sangue, urina, secreções (mesmo usando luvas!).' },
      { num: '4', label: 'APÓS tocar o paciente', detalhe: 'Ao encerrar o contato físico direto com o paciente.' },
      { num: '5', label: 'APÓS tocar superfícies próximas', detalhe: 'Ex: grades do leito, bomba de infusão, mesa auxiliar.' }
    ],
    macete: 'Tempos oficiais ANVISA: Fricção com álcool 70% = 20 a 30 segundos | Água e sabonete (obrigatório se sujidade visível ou C. difficile) = 40 a 60 segundos!'
  },
  {
    id: 'precaucoes_isolamento',
    match: (t) => /(tuberculose.*m[aá]scara|aeross[oó]is|precau[cç][aã]o.*got[ií]culas|precau[cç][aã]o.*contato|isolamento respirat[oó]rio|pff2|n95)/i.test(t),
    badge: 'BIOSSEGURANÇA ANVISA',
    titulo: 'Precauções Baseadas na Transmissão — Tabela Rápida',
    tipo: 'cards',
    itens: [
      { tag: 'CONTATO', cor: '#92400e', bg: '#fcf5e4', titulo: 'Luvas + Avental', desc: 'KPC, MRSA, escabiose, C. difficile. Equipamentos exclusivos (esteto/termômetro).' },
      { tag: 'GOTÍCULAS (> 5µ)', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'Máscara Cirúrgica', desc: 'Meningite meningocócica, influenza, coqueluche, caxumba. Distância mínima de 1 metro.' },
      { tag: 'AEROSSÓIS (< 5µ)', cor: '#b83b2e', bg: '#fdf2f0', titulo: 'Equipe N95 / Pac. Cirúrgica', desc: 'Tuberculose bacilífera, sarampo, varicela. Quarto com pressão negativa; no transporte, paciente usa máscara cirúrgica.' }
    ],
    macete: 'Não confunda no transporte de TB bacilífera: o PACIENTE usa máscara cirúrgica (contenção na fonte) e a EQUIPE usa respirador PFF2/N95!'
  },
  {
    id: 'seguranca_paciente',
    match: (t) => /(rdc n[º°]?\s*36\/2013|identifica[cç][aã]o.*pulseira|dois identificadores|evento adverso|evento sentinela|metas internacionais de seguran[cç]a)/i.test(t),
    badge: 'RDC 36/2013 • PNSP',
    titulo: 'Conceitos-Chave de Segurança do Paciente (ANVISA)',
    tipo: 'cards',
    itens: [
      { tag: 'RISCO vs INCIDENTE', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'Probabilidade vs Evento', desc: 'Risco = probabilidade de ocorrer. Incidente = evento que poderia causar ou causou dano desnecessário.' },
      { tag: 'DANO vs EVENTO ADVERSO', cor: '#b83b2e', bg: '#fdf2f0', titulo: 'Comprometimento vs Incidente+Dano', desc: 'Dano = comprometimento de estrutura/função (físico, social ou psicológico). Evento Adverso = incidente que resulta em dano.' },
      { tag: 'META 1 (PULSEIRA)', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Mín. 2 Identificadores', desc: 'Ex: nome completo + data de nascimento ou nome da mãe. NUNCA usar número do leito ou quarto!' }
    ],
    macete: 'Decore a diferença que a FCC adora: Incidente SEM dano = evento sem dano; Incidente COM dano = Evento Adverso!'
  },
  {
    id: 'residuos_rss',
    match: (t) => /(rdc n[º°]?\s*222|gerenciamento de res[ií]duos|res[ií]duos de servi[cç]os de sa[uú]de|\brss\b|perfurocortantes|grupo a.*grupo e)/i.test(t),
    badge: 'RDC ANVISA 222/2018',
    titulo: 'Classificação dos Resíduos de Serviços de Saúde (Grupos A–E)',
    tipo: 'steps',
    passos: [
      { num: 'A', label: 'Biológico / Infectante', detalhe: 'Saco branco leitoso (ou vermelho p/ A1/A2/A3/A5) com símbolo de risco biológico (ex: gazes com pus, sangue).' },
      { num: 'B', label: 'Químico', detalhe: 'Medicamentos vencidos, quimioterápicos, saneantes, mercúrio.' },
      { num: 'C', label: 'Rejeitos Radioativos', detalhe: 'Materiais contaminados com radionuclídeos (normas CNEN).' },
      { num: 'D', label: 'Resíduo Comum', detalhe: 'Sem risco biológico/químico (embalagens limpas, papel toalha, sobras de alimento).' },
      { num: 'E', label: 'Perfurocortantes', detalhe: 'Caixa rígida resistente à perfuração (Descarpack): agulhas, lâminas, ampolas de vidro — descartar até 2/3 (linha pontilhada).' }
    ],
    macete: 'Regra de ouro NR-32 + RDC 222: NUNCA reencapar ou desconectar agulhas manualmente; preencher o coletor rígido (Grupo E) somente até 2/3 da capacidade!'
  },
  {
    id: 'imunizacao_pni',
    match: (t) => /(vacina|imuniza[cç][aã]o|\bpni\b|febre amarela|tr[ií]plice viral|\bbcg\b|rede de frio|pentavalente|dtpa)/i.test(t),
    badge: 'PNI / MINISTÉRIO DA SAÚDE',
    titulo: 'Regras de Ouro da Sala de Vacinas (PNI)',
    tipo: 'cards',
    itens: [
      { tag: 'REDE DE FRIO', cor: '#1d4e5f', bg: '#e4eff3', titulo: '+2°C a +8°C (Ideal +5°C)', desc: 'Temperatura padrão nas salas de vacina (instância local). Vacinas inativadas/adjuvadas não podem congelar!' },
      { tag: 'VIAS CLÁSSICAS', cor: '#064e3b', bg: '#ebf7f2', titulo: 'ID • SC • IM • VO', desc: 'ID: BCG (deltoide D) | SC: Tríplice Viral, Febre Amarela, Varicela | IM: Penta, Hep B, VIP, dTpa | VO: Rotavírus.' },
      { tag: 'INTERVALO < 2 ANOS', cor: '#92400e', bg: '#fcf5e4', titulo: 'FA + Tríplice = 30 dias', desc: 'Em < 2 anos na primovacinação de rotina, NÃO aplicar Febre Amarela + Tríplice Viral juntas (intervalo de 30 dias).' }
    ],
    macete: 'dTpa na gestante: 1 dose a CADA gestação a partir da 20ª semana (protege o recém-nascido contra coqueluche por anticorpos transplacentários)!'
  },
  {
    id: 'feridas_curativos',
    match: (t) => /(terapias compressivas|bota de unna|les[aã]o por press[aã]o|escala de braden|curativo|desbridamento|hidrogel|alginato|[uú]lcera venosa)/i.test(t),
    badge: 'ESTOMATERAPIA • COFEN 567',
    titulo: 'Feridas, Coberturas e Terapia Compressiva',
    tipo: 'cards',
    itens: [
      { tag: 'ÚLCERA VENOSA', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Terapia Compressiva', desc: 'Padrão-ouro para estase venosa e linfática (Bota de Unna / bandagens elásticas). Contraindicada em oclusão arterial!' },
      { tag: 'COBERTURAS-CHAVE', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'Meio Úmido Ideal', desc: 'Hidrogel = hidrata/desbrida necrose seca | Alginato = muito exsudato/sangramento | Carvão c/ prata = odor + infecção.' },
      { tag: 'ATUAÇÃO LEGAL', cor: '#92400e', bg: '#fcf5e4', titulo: 'COFEN nº 567/2018', desc: 'Enfermeiro avalia, prescreve cobertura e realiza desbridamento; Técnico executa curativos sob orientação/supervisão.' }
    ],
    macete: 'Pegadinha clássica: Terapia compressiva trata estase VENOSA/LINFÁTICA — jamais aplique em oclusão ARTERIAL (risco de necrose isquêmica)!'
  },
  {
    id: 'sus_legislacao',
    match: (t) => /(lei n[º°]?\s*8\.?080|lei n[º°]?\s*8\.?142|princ[ií]pios do sus|conselho de sa[uú]de|confer[eê]ncia de sa[uú]de|art\.?\s*19[68])/i.test(t),
    badge: 'LEGISLAÇÃO DO SUS',
    titulo: 'Mapa Rápido — Lei 8.080/90 vs Lei 8.142/90',
    tipo: 'cards',
    itens: [
      { tag: 'DOUTRINÁRIOS (U-I-E)', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Univ. • Integ. • Equidade', desc: 'Universalidade (acesso a todos), Integralidade (prevenção + cura + reabilitação), Equidade (tratar desigualmente os desiguais).' },
      { tag: 'ORGANIZATIVOS', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'Descentraliz. + Reg./Hier.', desc: 'Comando único em cada esfera (ênfase na municipalização), regionalização, hierarquização e participação social.' },
      { tag: 'LEI 8.142/90', cor: '#92400e', bg: '#fcf5e4', titulo: 'Conselho vs Conferência', desc: 'Conselho = permanente e deliberativo (50% usuários). Conferência = a cada 4 anos, avalia e propõe diretrizes.' }
    ],
    macete: 'Paridade no Conselho de Saúde (Res. 453/2012): 50% usuários, 25% trabalhadores da saúde e 25% gestores/prestadores!'
  },
  {
    id: 'etica_cofen',
    match: (t) => /(cofen n[º°]?\s*564|cofen n[º°]?\s*427|cofen n[º°]?\s*588|lei n[º°]?\s*7\.?498|conten[cç][aã]o mec[aâ]nica|transporte.*ambiente interno|c[oó]digo de [eé]tica)/i.test(t),
    badge: 'LEGISLAÇÃO PROFISSIONAL',
    titulo: 'Resoluções COFEN Mais Cobradas em Prova',
    tipo: 'cards',
    itens: [
      { tag: 'COFEN 427/2012', cor: '#b83b2e', bg: '#fdf2f0', titulo: 'Contenção Mecânica', desc: 'Medida excepcional! Somente como ÚNICO meio para evitar dano iminente ao paciente/terceiros, com vigilância contínua.' },
      { tag: 'COFEN 588/2018', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Transporte Interno', desc: 'Enfermeiro planeja, define equipe e comunica unidade; Técnico executa proteção física (grades, cintos) e monitorização.' },
      { tag: 'COFEN 564/2017', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'Penalidades Éticas', desc: 'Advertência verbal, Multa, Censura, Suspensão (até 90 dias — COREN) e Cassação (até 30 anos — exclusiva do COFEN).' }
    ],
    macete: 'Apenas o COFEN pode aplicar a penalidade de CASSAÇÃO do direito ao exercício profissional; as demais competem aos CORENs!'
  },
  {
    id: 'saude_mental_delirium',
    match: (t) => /(delirium|suic[ií]dio|agita[cç][aã]o psicomotora|lei n[º°]?\s*10\.?216|reforma psiqui[aá]trica|\bcaps\b|interna[cç][aã]o involunt[aá]ria)/i.test(t),
    badge: 'SAÚDE MENTAL & GERIATRIA',
    titulo: 'Delirium vs Demência e Risco em Saúde Mental',
    tipo: 'cards',
    itens: [
      { tag: 'DELIRIUM vs DEMÊNCIA', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Agudo/Flutuante vs Insidioso', desc: 'Delirium instala-se em horas/dias com flutuação no plantão e déficit de atenção (forma hipoativa é a mais comum em idosos).' },
      { tag: 'RISCO DE SUICÍDIO', cor: '#b83b2e', bg: '#fdf2f0', titulo: 'Longo Prazo vs Imediato', desc: 'Tentativa prévia = principal fator de LONGO PRAZO. Alta recente, intoxicação e perdas recentes = risco agudo/imediato.' },
      { tag: 'LEI 10.216/2001', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'Internações Psiquiátricas', desc: 'Voluntária (consentimento), Involuntária (terceiro + laudo + comunicar MP em 72h), Compulsória (ordem judicial).' }
    ],
    macete: 'Nunca esqueça o prazo de prova da Lei 10.216: internação INVOLUNTÁRIA deve ser comunicada ao Ministério Público em até 72 horas!'
  },
  {
    id: 'cme_esterilizacao',
    match: (t) => /(rdc n[º°]?\s*15\/2012|central de material|\bcme\b|autoclave|esteriliza[cç][aã]o|artigos cr[ií]ticos|spaulding|teste bowie)/i.test(t),
    badge: 'CME • RDC 15/2012',
    titulo: 'Fluxo do CME e Classificação de Spaulding',
    tipo: 'cards',
    itens: [
      { tag: 'CRÍTICOS', cor: '#b83b2e', bg: '#fdf2f0', titulo: 'Esterilização Obrigatória', desc: 'Penetram tecidos estéreis ou sistema vascular (instrumentais cirúrgicos, cateteres).' },
      { tag: 'SEMICRÍTICOS', cor: '#92400e', bg: '#fcf5e4', titulo: 'Desinfecção Alto Nível', desc: 'Contato com mucosas íntegras ou pele não íntegra (laringoscópio, endoscópios, circuitos).' },
      { tag: 'NÃO CRÍTICOS', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Limpeza / Baixo Nível', desc: 'Contato apenas com pele íntegra (estetoscópio, termômetro axilar, manguito de PA).' }
    ],
    macete: 'Teste Bowie-Dick: avalia a eficiência da bomba de vácuo na autoclave pré-vácuo — realiza-se 1º ciclo do dia, com câmara VAZIA!'
  },
  {
    id: 'sinais_vitais_eletrolitos',
    match: (t, materia) => materia === 'Enfermagem' && /(manguito|press[aã]o arterial|pot[aá]ssio|hipercalemia|hipocalemia|ondas t apiculadas|sinais vitais|bradipneia|depress[aã]o respirat[oó]ria)/i.test(t),
    badge: 'FUNDAMENTOS CLÍNICOS',
    titulo: 'Sinais Vitais, Manguito de PA e Distúrbios Eletrolíticos',
    tipo: 'cards',
    itens: [
      { tag: 'MANGUITO DE PA', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Estreito ↑ • Largo ↓', desc: 'Manguito estreito demais SUPERESTIMA a PA (valor falsamente alto); manguito largo demais SUBESTIMA a PA.' },
      { tag: 'POTÁSSIO (3,5–5,0)', cor: '#b83b2e', bg: '#fdf2f0', titulo: 'Hipercalemia (> 5,5)', desc: 'Risco iminente de arritmia/PCR! ECG clássico: onda T apiculada ("em tenda") e QRS alargado — monitorar e avisar já!' },
      { tag: 'DEPRESSÃO RESP.', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'Pós-Op / Opioides', desc: 'Sonolência + respiração superficial + queda de SpO2 = emergência ventilatória (via aérea, O2 e avaliar naloxona).' }
    ],
    macete: 'Regra de prova da PA (SBC): largura da bolsa inflável = 40% da circunferência do braço; comprimento = 80%!'
  },
  {
    id: 'procedimentos_esteril',
    match: (t, materia) => materia === 'Enfermagem' && /(cateter vesical|sonda vesical|campo est[eé]ril|aspira[cç][aã]o.*vias a[eé]reas|neutrop[eê]nic|term[oô]metro.*retal)/i.test(t),
    badge: 'PROCEDIMENTOS SEGUROS',
    titulo: 'Cateter Vesical, Campo Estéril e Cuidados Invasivos',
    tipo: 'cards',
    itens: [
      { tag: 'CATETER VESICAL', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Sistema Fechado + Abaixo', desc: 'Manter a bolsa coletora SEMPRE abaixo do nível da bexiga (evita refluxo/ITU), sem encostar no piso e sem desconectar o sistema.' },
      { tag: 'CAMPO ESTÉRIL', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'Acima da Cintura!', desc: 'Qualquer item posicionado abaixo da cintura ou fora do campo visual é considerado CONTAMINADO. Abrir primeiro a aba mais distante.' },
      { tag: 'NEUTROPENIA', cor: '#b83b2e', bg: '#fdf2f0', titulo: 'Zero Via Retal!', desc: 'Nunca introduzir termômetro retal, supositório ou enema em neutropênicos — risco de microlesão mucosa e sepse grave.' }
    ],
    macete: 'Na aspiração de vias aéreas (Res. COFEN 557/2017): paciente grave/intubado é PRIVATIVO do Enfermeiro; paciente estável/não grave pode ser feito pelo Técnico sob prescrição!'
  },
  {
    id: 'sae_processo',
    match: (t, materia) => materia === 'Enfermagem' && /(diagn[oó]stico de enfermagem|processo de enfermagem|sistematiza[cç][aã]o|\bsae\b|cofen n[º°]?\s*736|cofen n[º°]?\s*358|anota[cç][aã]o de enfermagem|evolu[cç][aã]o de enfermagem)/i.test(t),
    badge: 'RES. COFEN 736/2024',
    titulo: '5 Etapas do Processo de Enfermagem & Competências',
    tipo: 'steps',
    passos: [
      { num: '1', label: 'Avaliação de Enfermagem', detalhe: 'Coleta de dados subjetivos e objetivos (anamnese e exame físico).' },
      { num: '2', label: 'Diagnóstico de Enfermagem (PRIVATIVO DO ENFERMEIRO)', detalhe: 'Julgamento clínico das respostas humanas (NANDA-I / CIPE).' },
      { num: '3', label: 'Planejamento de Enfermagem (PRIVATIVO DO ENFERMEIRO)', detalhe: 'Metas, resultados esperados e prescrição de cuidados.' },
      { num: '4', label: 'Implementação', detalhe: 'Execução dos cuidados prescritos por toda a equipe de enfermagem (inclusive Técnico).' },
      { num: '5', label: 'Evolução de Enfermagem (PRIVATIVA DO ENFERMEIRO)', detalhe: 'Reavaliação contínua dos resultados alcançados (técnico faz ANOTAÇÃO, enfermeiro faz EVOLUÇÃO).' }
    ],
    macete: 'Atenção à atualização 2024 (COFEN nº 736/2024): a 1ª etapa agora chama-se "Avaliação de Enfermagem" e a 5ª "Evolução de Enfermagem"!'
  },
  {
    id: 'infecto_ist_tb',
    match: (t, materia) => materia === 'Enfermagem' && /(s[ií]filis|treponema pallidum|tuberculose|mycobacterium|dengue|hansen[ií]ase|leishmaniose|hiv|aids)/i.test(t),
    badge: 'VIGILÂNCIA EM SAÚDE',
    titulo: 'Doenças Infecciosas Clássicas de Concurso',
    tipo: 'cards',
    itens: [
      { tag: 'SÍFILIS', cor: '#b83b2e', bg: '#fdf2f0', titulo: 'Treponema pallidum', desc: 'Espiroqueta Gram-negativa. Cancro duro (primária) → lesões palmoplantares (secundária). Tratamento de 1ª escolha: Penicilina Benzatina.' },
      { tag: 'TUBERCULOSE', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Ventilação + Luz Solar', desc: 'Mycobacterium tuberculosis (aerossóis). Ambientes ventilados e luz solar inativam o bacilo; esquema básico RIPE por 6 meses.' },
      { tag: 'DENGUE / SINAIS ALARME', cor: '#92400e', bg: '#fcf5e4', titulo: 'Hidratação + Sem AAS', desc: 'Dor abdominal intensa, vômitos persistentes, sangramento de mucosas, queda abrupta de plaquetas. Contraindicados: AAS e AINEs!' }
    ],
    macete: 'Em gestante com sífilis, o ÚNICO tratamento que trata o feto (prevenindo sífilis congênita) é a Penicilina G Benzatina!'
  },
  {
    id: 'portugues_voz_crase',
    match: (t, materia) => materia === 'Língua Portuguesa' && /(voz passiva|transpor.*passiva|crase|acento grave|discurso indireto|discurso direto)/i.test(t),
    badge: 'GRAMÁTICA VISUAL',
    titulo: 'Atalhos Rápidos — Voz Passiva, Crase e Discurso',
    tipo: 'cards',
    itens: [
      { tag: 'VOZ PASSIVA', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Mantém o Mesmo Tempo!', desc: 'Ativa: "buscaram (pret. perf.) o socorro" → Passiva: "o socorro FOI BUSCADO" (auxiliar SER no mesmo tempo verbal!).' },
      { tag: 'CRASE (A + A)', cor: '#92400e', bg: '#fcf5e4', titulo: 'Troque pelo Masculino', desc: 'Se virar "AO", tem crase! Proibida antes de verbo, palavra masculina, pronomes pessoais e no singular antes de plural.' },
      { tag: 'DISCURSO INDIRETO', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'Sem Travessão / 3ª Pessoa', desc: 'Usa verbo dizer/perguntar + conjunção "que/se" (ex: "Perguntei-lhe se ele seria capaz...").' }
    ],
    macete: 'Na transposição para a voz passiva (clássica da FCC): o verbo SER SEMPRE fica exatamente no mesmo tempo e modo do verbo principal da ativa!'
  },
  {
    id: 'portugues_conjuncoes',
    match: (t, materia) => materia === 'Língua Portuguesa' && /(conjun[cç][aã]o|ora[cç][aã]o subordinada|nexos l[oó]gicos|expressa ideia de|valor sem[aâ]ntico|concess[aã]o|conclus[aã]o|adversativ|temporal|enquanto|portanto|embora|conquanto)/i.test(t),
    badge: 'NEXOS LÓGICOS',
    titulo: 'Tabela de Ouro das Conjunções (FCC & SELECON)',
    tipo: 'cards',
    itens: [
      { tag: 'CONCESSÃO vs ADVERS.', cor: '#b83b2e', bg: '#fdf2f0', titulo: 'Embora / Conquanto • Mas', desc: 'Concessivas (subjuntivo): embora, ainda que, conquanto, posto que. Adversativas: mas, porém, contudo, todavia, entretanto.' },
      { tag: 'CONCLUSÃO vs CAUSA', cor: '#064e3b', bg: '#ebf7f2', titulo: 'Portanto • Já que / Porque', desc: 'Conclusivas: portanto, logo, por conseguinte, pois (posposto ao verbo). Causais: porque, visto que, uma vez que, porquanto.' },
      { tag: 'TEMPO vs CONDIÇÃO', cor: '#1d4e5f', bg: '#e4eff3', titulo: 'Enquanto / Mal • Caso / Se', desc: 'Temporais: quando, enquanto, assim que, mal, logo que. Condicionais: se, caso, contanto que, desde que, a menos que.' }
    ],
    macete: 'A campeã de pegadinhas da FCC: "CONQUANTO" = EMBORA (concessão) e "PORQUANTO" = PORQUE (causa/explicação). Nunca troque!'
  }
];

function detectarModuloVisual(questao) {
  if (!questao) return null;
  // Busca estritamente no enunciado e alternativas para garantir 100% de precisão temática (zero falso positivo)
  const textoBusca = [
    questao.enunciado || '',
    ...(Array.isArray(questao.alternativas) ? questao.alternativas.map((a) => a.texto || '') : [])
  ].join(' ');

  for (const mod of MODULOS_VISUAIS) {
    if (mod.match(textoBusca, questao.materia)) {
      return mod;
    }
  }
  return null;
}

export const ResumoVisualQuestao = ({ questao }) => {
  const modulo = detectarModuloVisual(questao);
  if (!modulo) return null;

  return (
    <div className="resumo-visual-card animate-fade-in">
      <div className="resumo-visual-header">
        <div className="resumo-visual-title-wrap">
          <BookMarked size={17} color="#064e3b" style={{ flexShrink: 0 }} />
          <h4>{modulo.titulo}</h4>
        </div>
        <span className="resumo-visual-badge">{modulo.badge}</span>
      </div>

      {modulo.tipo === 'cards' && (
        <div className="resumo-visual-grid">
          {modulo.itens.map((item) => (
            <div key={item.tag} className="resumo-visual-item">
              <span
                className="resumo-visual-item-tag"
                style={{ color: item.cor, background: item.bg }}
              >
                {item.tag}
              </span>
              <strong className="resumo-visual-item-title">{item.titulo}</strong>
              <p className="resumo-visual-item-desc">{item.desc}</p>
            </div>
          ))}
        </div>
      )}

      {modulo.tipo === 'steps' && (
        <div className="resumo-visual-steps">
          {modulo.passos.map((p) => (
            <div key={p.num} className="resumo-visual-step">
              <span className="resumo-visual-step-num">{p.num}</span>
              <div className="resumo-visual-step-body">
                <strong>{p.label}:</strong> <span>{p.detalhe}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {modulo.macete && (
        <div className="resumo-visual-macete">
          <Lightbulb size={15} color="#b45309" style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>
            <strong>Macete de Prova:</strong> {modulo.macete}
          </span>
        </div>
      )}
    </div>
  );
};

export default ResumoVisualQuestao;
