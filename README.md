# ⚡ QCM Auto Solver AI (Extension Google Chrome - Manifest V3)

Extension Google Chrome professionnelle permettant d'analyser, résoudre et cocher automatiquement les formulaires et QCM en ligne grâce à l'IA Google Gemini.

---

## 🚀 Fonctionnalités Clés

1. **Popup moderne et ergonomique :**
   - Saisie et mémorisation automatique de la clé API Gemini via `chrome.storage.local` (aucune ressaisie nécessaire).
   - Sélecteur de modèle avec **fallback automatique** (tente le modèle demandé, puis bascule sans interruption vers des modèles de secours en cas de saturation ou quota dépassé).
   - Option activable pour passer automatiquement à la question suivante après cochage (clic sur *Suivant*, *Next*, *Valider*).
   - Suivi d'avancement par étapes claires en temps réel.

2. **Content Script intelligent :**
   - Analyse dynamique du DOM compatible avec la plupart des plateformes (Moodle, Google Forms, Canvas, Quizlet, formulaires sur-mesure React/Vue/Angular).
   - Détection des `<input type="radio">`, `<input type="checkbox">`, `role="radio"`, `role="checkbox"` et labels.
   - Simulation réaliste d'événements de clic utilisateur (`PointerEvent`, `MouseEvent`, `change`, `input`) pour garantir la prise en compte par les frameworks frontend.
   - Surlignage visuel vert temporaire pour visualiser instantanément ce que l'IA a sélectionné.

3. **Sécurité & Conformité Manifest V3 :**
   - Aucune dépendance externe lourde.
   - Permissions minimales requises (`activeTab`, `scripting`, `storage`, autorisations d'hôtes Google Generative Language).

---

## 📂 Structure des Fichiers

```text
E:\qcm-auto-solver/
├── manifest.json       # Déclaration de l'extension Chrome (Manifest V3)
├── popup.html          # Interface graphique du popup
├── popup.css           # Styles CSS (Dark theme moderne)
├── popup.js            # Contrôleur du popup & gestion des appels API Gemini
├── content.js          # Script injecté pour l'analyse chirurgicale (Moodle & QCM génériques)
├── test_moodle.html     # Simulation exacte du QCM Moodle (IPNet Learning Hub)
├── test_page.html      # Page de démonstration locale standard
└── README.md           # Documentation
```

---

## 🚀 Mode Pilote Automatique (100% Autonome en arrière-plan)

C'est la fonctionnalité phare pour les questionnaires longs (ex: 200 questions) :
1. Ouvrez votre page de QCM.
2. Cliquez sur l'extension et cliquez sur le gros bouton vert **« 🚀 Démarrer l'Auto-Pilote (Arrière-plan) »**.
3. **Le popup se ferme automatiquement** : vous pouvez partir, faire autre chose ou réduire la fenêtre !
4. L'extension continue de tourner en arrière-plan grâce au service worker :
   - Elle analyse la question.
   - Interroge l'IA Gemini.
   - Coche la bonne réponse avec surlignage vert.
   - Clique sur « Suivant ».
   - Un discret badge flottant en bas à droite de votre écran affiche l'avancement (`⚡ PILOTE AUTOMATIQUE | Question #12 traitée`) et propose un bouton rouge **« Arrêter »** à tout moment.
   - S'arrête automatiquement à la fin du quiz !

---

## 🛠️ Installation dans Microsoft Edge (ou Chrome)

Microsoft Edge étant basé sur le moteur Chromium, l'extension est **100% compatible** sans aucune modification :

1. Ouvrez Microsoft Edge et accédez à :
   ```text
   edge://extensions/
   ```
2. Dans le menu de gauche, activez l'interrupteur **« Mode développeur »**.
3. Cliquez sur le bouton **« Charger les fichiers décompressés »** (en haut de la page).
4. Sélectionnez le dossier : `E:\qcm-auto-solver`
5. L'extension s'affiche immédiatement dans vos extensions !

> **Astuce Edge :** Cliquez sur l'icône puzzle (Extensions) en haut à droite de Microsoft Edge, puis cliquez sur l'icône en forme d'œil à côté de **QCM Solver AI** pour l'épingler visiblement dans votre barre d'outils.

---

## 🔑 Obtenir une clé API Gemini (Gratuite)

1. Rendez-vous sur [Google AI Studio](https://aistudio.google.com/app/apikey).
2. Connectez-vous avec votre compte Google.
3. Cliquez sur **« Create API key »** (Créer une clé API).
4. Copiez votre clé et collez-la dans le champ prévu de l'extension. Elle sera sauvegardée automatiquement sur votre navigateur.

---

## 🧪 Tester l'extension en 10 secondes

Une page de simulation est incluse dans le dossier :
1. Dans Chrome, ouvrez un nouvel onglet et tapez l'adresse :
   ```text
   file:///E:/qcm-auto-solver/test_page.html
   ```
2. Cliquez sur l'icône de l'extension **QCM Solver AI**.
3. Renseignez votre clé API.
4. Cliquez sur **« Résoudre et cocher »**.
5. Observez l'analyse, le cochage automatique avec surlignage vert et le passage automatique aux questions suivantes !
