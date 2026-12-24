const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.redirect('/admin.html');
});

// Configuration via variables d'environnement (a definir sur Railway)
const PROVIDER = (process.env.TRANSLATION_PROVIDER || 'anthropic').toLowerCase();
const API_KEY = process.env.TRANSLATION_API_KEY;
const MODEL = process.env.TRANSLATION_MODEL || ({
  anthropic: 'claude-3-5-haiku-20241022',
  openai: 'gpt-4o-mini',
  groq: 'openai/gpt-oss-120b',
  huggingface: 'facebook/nllb-200-distilled-600M'
}[PROVIDER] || 'gpt-4o-mini');

// Codes de langue NLLB-200 (utilises uniquement par le fournisseur "huggingface").
// NLLB est l'un des rares modeles a supporter explicitement le darija marocain (ary_Arab).
const NLLB_TARGET_CODES = {
  darija: 'ary_Arab',
  arabe_standard: 'arb_Arab',
  francais: 'fra_Latn',
  anglais: 'eng_Latn'
};
const NLLB_SOURCE_CODES = {
  francais: 'fra_Latn',
  anglais: 'eng_Latn',
  chinois: 'zho_Hans',
  espagnol: 'spa_Latn',
  allemand: 'deu_Latn',
  italien: 'ita_Latn',
  portugais: 'por_Latn',
  arabe: 'arb_Arab',
  russe: 'rus_Cyrl',
  turc: 'tur_Latn',
  neerlandais: 'nld_Latn',
  japonais: 'jpn_Jpan',
  coreen: 'kor_Hang',
  hindi: 'hin_Deva',
  darija_melangee: 'ary_Arab' // approximation : NLLB ne gere pas le melange de langues
};

// Langues de sortie proposees. voicePrefix sert a choisir une voix compatible
// cote navigateur (audience.html) ; dir sert au sens d'affichage du texte.
const TARGET_LANGS = {
  darija: {
    label: 'arabe marocain (Darija), ecrit en alphabet arabe, avec un style oral naturel adapte a une traduction en direct',
    voicePrefix: 'ar',
    dir: 'rtl'
  },
  arabe_standard: {
    label: 'arabe standard moderne (Fusha), ecrit en alphabet arabe',
    voicePrefix: 'ar',
    dir: 'rtl'
  },
  francais: {
    label: 'francais',
    voicePrefix: 'fr',
    dir: 'ltr'
  },
  anglais: {
    label: 'anglais',
    voicePrefix: 'en',
    dir: 'ltr'
  }
};

// Reessaie une fois en cas d'echec reseau (ex: "fetch failed"), frequent et
// generalement transitoire entre Railway et une API externe. N'intervient pas
// sur les erreurs renvoyees par l'API elle-meme (celles-ci ont une reponse HTTP).
async function fetchJsonWithRetry(url, options) {
  try {
    const res = await fetch(url, options);
    const data = await res.json();
    return { res, data };
  } catch (err) {
    console.error('Echec reseau, nouvelle tentative :', err.message);
    await new Promise(r => setTimeout(r, 1000));
    try {
      const res = await fetch(url, options);
      const data = await res.json();
      return { res, data };
    } catch (err2) {
      throw new Error(
        `Impossible de joindre ${new URL(url).hostname} (erreur reseau persistante : ${err2.message}). ` +
        `Verifiez que l'adresse de l'API est correcte et que Railway autorise les connexions sortantes vers ce service.`
      );
    }
  }
}

async function translateText(text, sourceLang, targetLangKey) {
  if (!API_KEY) {
    throw new Error("Cle API manquante: definissez TRANSLATION_API_KEY dans les variables d'environnement");
  }

  const target = TARGET_LANGS[targetLangKey] || TARGET_LANGS.darija;

  let prompt;
  if (sourceLang === 'darija_melangee') {
    // Parler marocain typique : Darija melangee avec du francais, de l'anglais
    // et parfois du tamazight dans la meme phrase (changement de code / "code-switching").
    prompt =
      `Tu es un interprete simultane pour une conference au Maroc. ` +
      `Le texte suivant est une transcription de parole marocaine naturelle : elle peut melanger ` +
      `l'arabe marocain (Darija), le francais, l'anglais, et parfois quelques mots de tamazight (berbere), ` +
      `souvent dans la meme phrase (changement de code courant au Maroc). ` +
      `Comprends le sens global de cette phrase mixte, meme si elle n'est pas dans une seule langue, ` +
      `puis traduis l'ensemble vers le ${target.label}. ` +
      `Si un mot isole en tamazight ne peut pas etre traduit avec certitude, garde-le tel quel plutot que d'inventer. ` +
      `Reponds UNIQUEMENT avec la traduction, sans aucune explication ni guillemets.\n\n` +
      `Texte: ${text}`;
  } else {
    prompt =
      `Tu es un interprete simultane pour une conference. ` +
      `Traduis le texte suivant, prononce en ${sourceLang}, vers le ${target.label}. ` +
      `Reponds UNIQUEMENT avec la traduction, sans aucune explication ni guillemets.\n\n` +
      `Texte: ${text}`;
  }

  let translated;

  if (PROVIDER === 'huggingface') {
    const tgtCode = NLLB_TARGET_CODES[targetLangKey] || NLLB_TARGET_CODES.darija;
    const srcCode = NLLB_SOURCE_CODES[sourceLang] || 'fra_Latn';

    // L'API d'inference gratuite "endort" les modeles peu utilises : le premier
    // appel peut renvoyer une erreur 503 avec un temps de chargement estime.
    // On retente une fois apres ce delai avant d'abandonner.
    async function callHuggingFace() {
      const res = await fetch(`https://api-inference.huggingface.co/models/${MODEL}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'authorization': `Bearer ${API_KEY}`
        },
        body: JSON.stringify({
          inputs: text,
          parameters: { src_lang: srcCode, tgt_lang: tgtCode }
        })
      });
      const data = await res.json();
      return { res, data };
    }

    let { res, data } = await callHuggingFace();
    if (!res.ok && data.error && /loading/i.test(data.error) && data.estimated_time) {
      const waitMs = Math.min(Math.ceil(data.estimated_time * 1000) + 500, 20000);
      await new Promise(r => setTimeout(r, waitMs));
      ({ res, data } = await callHuggingFace());
    }
    if (!res.ok) {
      throw new Error(data.error || 'Erreur API Hugging Face');
    }
    translated = Array.isArray(data) ? data[0].translation_text.trim() : (data.translation_text || '').trim();
  } else if (PROVIDER === 'anthropic') {
    const { res, data } = await fetchJsonWithRetry('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 500,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    if (!res.ok) throw new Error(data.error?.message || 'Erreur API Anthropic');
    translated = data.content[0].text.trim();
  } else if (PROVIDER === 'openai' || PROVIDER === 'groq') {
    const url = PROVIDER === 'openai'
      ? 'https://api.openai.com/v1/chat/completions'
      : 'https://api.groq.com/openai/v1/chat/completions';
    const { res, data } = await fetchJsonWithRetry(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 500,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    if (!res.ok) throw new Error(data.error?.message || `Erreur API ${PROVIDER} (${res.status})`);
    if (!data.choices || !data.choices[0] || !data.choices[0].message) {
      throw new Error(`Reponse inattendue de l'API ${PROVIDER} : ${JSON.stringify(data).slice(0, 300)}`);
    }
    translated = (data.choices[0].message.content || '').trim();
    if (!translated) {
      throw new Error(`Le modele "${MODEL}" a renvoye une reponse vide. Verifiez que ce nom de modele existe bien sur ${PROVIDER}.`);
    }
  } else {
    throw new Error(`Fournisseur de traduction inconnu: ${PROVIDER}`);
  }

  return { translated, voicePrefix: target.voicePrefix, dir: target.dir };
}

io.on('connection', (socket) => {
  socket.on('join-session', (sessionId) => {
    if (sessionId) socket.join(sessionId);
  });

  socket.on('send-text', async ({ sessionId, text, sourceLang, targetLang }) => {
    if (!sessionId || !text) return;
    try {
      const { translated, voicePrefix, dir } = await translateText(text, sourceLang, targetLang);
      io.to(sessionId).emit('new-translation', { original: text, translated, voicePrefix, dir });
    } catch (err) {
      socket.emit('translation-error', err.message);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Serveur demarre sur le port ${PORT}`);
  console.log(`Fournisseur de traduction: ${PROVIDER} / modele: ${MODEL}`);
});
