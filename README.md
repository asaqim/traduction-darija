# Traduction en direct multilingue -> Darija/Arabe/Francais/Anglais (seminaires & conferences)

Application web en temps reel :
- **Page orateur** (`/admin.html`) : l'orateur choisit sa langue source (francais, anglais, chinois, espagnol, allemand, italien, portugais, arabe, russe, turc, neerlandais, japonais, coreen, hindi, ou "Darija melangee" pour le parler marocain naturel qui mele Darija/francais/anglais/tamazight dans la meme phrase) et tape ou dicte (micro) son discours. L'app traduit vers la langue de sortie choisie et l'envoie en direct.
- **Note sur le tamazight** : les modeles d'IA actuels (Claude, GPT, Llama/Groq) ont un support tres limite du tamazight. Un mot isole en tamazight peut etre mal traduit ou laisse tel quel plutot que d'etre invente.
- **Langues de sortie disponibles** : Arabe marocain (Darija), Arabe standard (Fusha), Francais, Anglais.
- **Page public** (`/audience.html`) : les participants ouvrent un lien (ou scannent un QR code genere automatiquement) et voient la traduction s'afficher en direct sur leur telephone, sans rien installer. Un bouton "Activer la voix" permet aussi d'**entendre** la traduction lue a voix haute (synthese vocale du navigateur, aucune cle API supplementaire), avec la voix adaptee automatiquement a la langue de sortie choisie.

## Fonctionnement technique
- Node.js + Express + Socket.io pour la diffusion en temps reel.
- La traduction est faite via une API d'IA (Anthropic Claude ou OpenAI, au choix) car Darija n'est pas bien gere par les traducteurs classiques type Google Translate.
- Chaque session a un code unique ; le lien/QR genere pour le public inclut ce code (`audience.html?session=XXXXX`).

## Avant de deployer : il vous faut une cle API
Choisissez un fournisseur :
- **Groq** (rapide, free tier genereux) : creez une cle sur https://console.groq.com/keys
- **Hugging Face** (gratuit, modele NLLB-200 qui supporte explicitement le Darija marocain) : creez un jeton (role "Read" suffit) sur https://huggingface.co/settings/tokens
- **Anthropic** : creez une cle sur https://console.anthropic.com
- **OpenAI** : creez une cle sur https://platform.openai.com

Vous la renseignerez comme variable d'environnement sur Railway (voir etapes ci-dessous).

### A propos du fournisseur Hugging Face (NLLB-200)
- Gratuit, mais l'API d'inference "endort" les modeles peu utilises : le tout premier appel peut prendre 10-20 secondes pendant que le modele se charge (l'app retente automatiquement une fois).
- NLLB est un modele de **traduction pure** (pas une IA conversationnelle) : il traduit une langue propre vers une autre. Il ne comprend **pas** l'option "Darija melangee" (phrase qui mele plusieurs langues) aussi bien que Claude/GPT/Llama -- pour ce cas d'usage, preferez un fournisseur IA (anthropic/openai/groq).
- Avantage : NLLB-200 est l'un des tres rares modeles a supporter explicitement le darija marocain comme langue distincte (code `ary_Arab`), la ou Google Translate n'en a pas.

## Etapes pour heberger sur Railway

1. **Creer un compte Railway**
   - Allez sur https://railway.app et connectez-vous (le plus simple est "Login with GitHub").

2. **Mettre le code sur GitHub**
   - Creez un nouveau depot GitHub (ex: `traduction-darija`).
   - Poussez tous les fichiers de ce dossier dedans :
     ```
     git init
     git add .
     git commit -m "Premiere version"
     git branch -M main
     git remote add origin https://github.com/VOTRE-COMPTE/traduction-darija.git
     git push -u origin main
     ```

3. **Creer le projet sur Railway**
   - Dans le dashboard Railway, cliquez "New Project".
   - Choisissez "Deploy from GitHub repo", puis selectionnez le depot que vous venez de creer.
   - Railway detecte automatiquement qu'il s'agit d'une app Node.js (grace a `package.json`) et lance `npm install` puis `npm start`.

4. **Ajouter les variables d'environnement**
   - Dans le projet Railway, ouvrez l'onglet **Variables**.
   - Ajoutez :
     - `TRANSLATION_PROVIDER` = `groq` (ou `anthropic` / `openai`)
     - `TRANSLATION_API_KEY` = votre cle API
     - `TRANSLATION_MODEL` = (optionnel, sinon valeur par defaut utilisee)
   - Railway redeploiera automatiquement apres l'ajout des variables.

5. **Generer un domaine public**
   - Allez dans l'onglet **Settings** du service, section **Networking**.
   - Cliquez sur **Generate Domain**. Railway vous donne une adresse du type :
     `https://traduction-darija-production.up.railway.app`

6. **Utiliser l'application**
   - Orateur : ouvrez `https://votre-domaine.up.railway.app/admin.html`
     - Cliquez "Demarrer / rejoindre la session" (un code et un QR code apparaissent).
     - Choisissez la langue source, tapez ou dictez le texte, cliquez "Traduire et envoyer".
   - Public : scannez le QR code affiche sur la page orateur, ou partagez le lien `/audience.html?session=XXXX` affiche a cote.
     - La traduction en Darija s'affiche en direct et en grand sur leur telephone.

## Deploiement alternatif (sans GitHub), via la CLI Railway
```
npm install -g @railway/cli
railway login
railway init
railway up
railway variables set TRANSLATION_PROVIDER=anthropic
railway variables set TRANSLATION_API_KEY=votre_cle
railway domain
```

## Tester en local avant de deployer
```
npm install
cp .env.example .env   # puis remplissez TRANSLATION_API_KEY
npm start
```
Ouvrez ensuite `http://localhost:3000/admin.html`.

## Limites a connaitre
- La dictee vocale (bouton "Dicter", page orateur) fonctionne via Chrome (Web Speech API) ; pas disponible sur tous les navigateurs/mobiles.
- La lecture a voix haute (bouton "Activer la voix", page public) utilise la synthese vocale du navigateur du participant. La disponibilite d'une **voix arabe** depend de son appareil :
  - Android/Chrome : generalement de bonnes voix arabes disponibles.
  - iPhone/Safari : voix arabes plus limitees selon la version iOS.
  - Si aucune voix arabe n'est trouvee, le navigateur utilise sa voix par defaut (la prononciation sera moins naturelle).
  - Sur mobile, l'utilisateur doit cliquer une fois sur "Activer la voix" (regle de securite des navigateurs qui bloque le son automatique).
- La qualite de la traduction en Darija depend du modele d'IA utilise (Groq/Llama, Claude ou GPT).
- L'app ne stocke rien en base de donnees : l'historique disparait si la page est rechargee.
