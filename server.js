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
  groq: 'llama-3.3-70b-versatile'
}[PROVIDER] || 'gpt-4o-mini');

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

  if (PROVIDER === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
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
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || 'Erreur API Anthropic');
    translated = data.content[0].text.trim();
  } else if (PROVIDER === 'openai' || PROVIDER === 'groq') {
    const url = PROVIDER === 'openai'
      ? 'https://api.openai.com/v1/chat/completions'
      : 'https://api.groq.com/openai/v1/chat/completions';
    const res = await fetch(url, {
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
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || `Erreur API ${PROVIDER}`);
    translated = data.choices[0].message.content.trim();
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
