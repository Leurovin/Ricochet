# Installation de Ricochet

Durée : environ 30 minutes. Vous aurez besoin d'un hébergement PHP, d'un compte Google et de Chrome.

Dans tout ce guide, `ricochet.example.com` désigne **votre** sous-domaine.

## 0. Générer la clé secrète

La clé est une suite de 48 caractères hexadécimaux. Elle doit être **identique** dans trois fichiers. Générez-la une fois :

- sur Linux ou macOS : `openssl rand -hex 24`
- ou avec PHP : `php -r "echo bin2hex(random_bytes(24));"`

Générez aussi un sel aléatoire pour le serveur : `openssl rand -hex 8`.

Notez la clé dans un gestionnaire de mots de passe. Ne la collez jamais dans un dépôt public ni dans un message.

## 1. Serveur PHP

1. Créez le sous-domaine `ricochet.example.com` pointant vers un dossier dédié, avec un certificat HTTPS actif.
2. Copiez `serveur/config.example.php` en `serveur/config.php`, puis remplacez `REMPLACER_PAR_VOTRE_CLE_SECRETE` par votre clé et `REMPLACER_PAR_UN_SEL_ALEATOIRE` par votre sel.
3. Déposez **tout** le contenu de `serveur/` dans le dossier de l'hébergement, sans oublier les fichiers cachés `.htaccess` (à la racine et dans `data/`). `config.example.php` peut rester ou être supprimé.
4. Vérifiez `https://ricochet.example.com/api/ping` : la réponse doit contenir `"ok":true`.
5. Vérifiez la protection : `https://ricochet.example.com/config.php` et `https://ricochet.example.com/data/events.ndjson` doivent afficher « Forbidden » ou « Not Found », jamais du contenu.

## 2. Extension Chrome

1. Dans `extension/config.js`, remplacez `https://ricochet.example.com` par votre adresse.
2. Dans `extension/manifest.json`, remplacez `https://ricochet.example.com/*` (dans `host_permissions`) par votre adresse, en gardant `/*` à la fin.
3. Copiez `extension/secret.example.js` en `extension/secret.js`, puis remplacez la clé. Laissez `RICOCHET_SCRIPT_URL` vide pour l'instant (étape 4).
4. Dans Chrome : `chrome://extensions`, activez le « Mode développeur », puis « Charger l'extension non empaquetée » et choisissez le dossier `extension/`.
5. Actualisez Gmail. Un clic sur l'icône orange active ou désactive le suivi.

## 3. Google Sheet et Apps Script

1. Créez un Google Sheet (par exemple « Ricochet »).
2. **Extensions > Apps Script**. Dans les paramètres du projet, cochez « Afficher le fichier manifeste appsscript.json ».
3. Remplacez le contenu de `appsscript.json` par celui du dépôt.
4. Créez quatre fichiers, chacun avec son propre contenu :
   - `Code.gs` : contenu de `appsscript/Code.gs`. Dans `CFG`, remplacez `SERVER` par votre adresse et `KEY` par votre clé. Laissez `WEBAPP_URL` vide.
   - `Verrou.gs` : contenu de `appsscript/Verrou.gs` (nouveau fichier de script nommé `Verrou`).
   - `Certificat.gs` : contenu de `appsscript/Certificat.gs` (nouveau fichier de script nommé `Certificat`).
   - `Suivi.gs` : contenu de `appsscript/Suivi.gs` (nouveau fichier de script nommé `Suivi`).
   - `Campagnes.gs` : contenu de `appsscript/Campagnes.gs` (nouveau fichier de script nommé `Campagnes`).
   - `Interface.html` : nouveau fichier HTML nommé exactement `Interface` (sans extension), avec le contenu de `appsscript/Interface.html`.
5. Si Apps Script signale un service introuvable (Gmail ou People), ajoutez-le avec **Services +** (« Gmail API » et « People API »).
6. Enregistrez, rechargez le Sheet, puis menu **Ricochet > Installer** et acceptez les autorisations. Le script crée les libellés, les feuilles et une synchronisation toutes les 5 minutes.
7. Dans l'éditeur, lancez une fois la fonction `ecrireAutoriser` et acceptez l'autorisation (signatures Gmail et contacts Google).

## 4. Déployer l'interface web

1. **Déployer > Nouveau déploiement > Application web**.
2. Exécuter en tant que : **moi**. Qui a accès : **Tout le monde**. L'accès est protégé par la clé contenue dans l'adresse, et par le verrou de l'étape 5.
3. Menu **Ricochet > Adresses (interface et extension)** :
   - la ligne INTERFACE est l'adresse à mettre en favori ;
   - la ligne EXTENSION se copie dans `extension/secret.js`, à la place de `RICOCHET_SCRIPT_URL = ''`. Rechargez ensuite l'extension dans `chrome://extensions` puis actualisez Gmail.
4. Après **chaque** changement de code : **Déployer > Gérer les déploiements >** crayon **> Nouvelle version**. N'utilisez jamais « Nouveau déploiement », qui changerait l'adresse.

## 5. Verrou d'accès (recommandé)

Menu **Ricochet > Verrou d'accès > Définir identifiant, mot de passe et PIN**.

- Identifiant (3 caractères minimum), mot de passe (10 minimum), PIN de 4 à 12 caractères. Seules des empreintes salées sont conservées dans les propriétés du script.
- Première ouverture ou plus de 5 jours sans usage sur l'appareil : identifiant et mot de passe. Ensuite : PIN seul (durée réglable de 1 à 60 jours).
- Session de 4 heures sans activité, verrouillage de l'écran après 30 minutes sans action.
- 5 essais ratés : blocage de 15 minutes. 3 PIN faux de suite : connexion complète exigée.
- Chaque fonction de l'interface vérifie un jeton de session côté Google.
- Tant que le verrou n'est pas défini, l'interface reste ouverte à qui connaît l'adresse complète.

L'extension et le serveur utilisent la clé secrète, pas le verrou.

## 6. Premier essai

1. Dans l'interface, onglet **Écrire** : envoyez-vous un **essai** (aucun suivi, aucun enregistrement).
2. Puis écrivez à une autre de vos adresses, avec un lien dans le texte et les options de suivi cochées. Ouvrez le message depuis cette autre boîte et cliquez sur le lien.
3. Au bout de 5 minutes au plus, l'envoi apparaît dans le Sheet (feuille « Comparaison ») et dans l'interface, avec l'ouverture et le clic.
4. Si rien n'apparaît : menu **Ricochet > Tester la connexion au serveur**, et consultez `serveur/data/events.ndjson` (une ligne `reg` par envoi).

## Fonctionnement en bref

- **Un destinataire** : envoi normal avec un pixel.
- **Deux destinataires ou plus** : une fenêtre propose des copies individuelles (un pixel par personne) ou un seul courriel.
- **« Planifier l'envoi »** n'est pas intercepté : un seul pixel, suivi complet.
- **Onglet Écrire** : nouveau message uniquement (pas de réponse dans un fil), 25 destinataires et 10 Mo de pièces jointes au maximum.
- **Relances** : créent des brouillons dans la conversation d'origine. Elles n'envoient jamais rien.
- **Campagnes** : menu **Ricochet > Campagne > Préparer les feuilles**, puis renseignez les feuilles « Campagne » et « Destinataires ». Envoi par lots (90 par jour par défaut), reprise chaque matin, désinscription et mention RGPD dans chaque message. Faites d'abord un essai.
- **Rapport quotidien** : menu **Ricochet > Résumé quotidien > Activer**. L'heure se règle dans l'onglet Paramètres.

## Mises à jour

1. Serveur : remplacez `index.php` et `.htaccess` (ne touchez ni à `config.php` ni à `data/`).
2. Apps Script : remplacez `Code.gs`, `Verrou.gs`, `Certificat.gs`, `Suivi.gs`, `Campagnes.gs` (nouveau fichier), `Interface.html` et `appsscript.json`, en conservant votre clé et votre adresse dans `CFG`, puis **Nouvelle version**.
3. Extension : remplacez les fichiers (en conservant `secret.js` et vos adresses dans `config.js` et `manifest.json`), rechargez dans `chrome://extensions`, puis actualisez Gmail.

## Dépannage

- **« Service introuvable »** : ajoutez le service avec Services + dans Apps Script (Gmail API, People API).
- **Les contacts ne s'affichent pas dans Écrire** : relancez `ecrireAutoriser` et acceptez l'autorisation. Si elle n'est pas proposée, supprimez l'accès existant sur la page des connexions de votre compte Google, puis recommencez.
- **Le menu Ricochet n'apparaît pas** : lancez `onOpen` dans l'éditeur et lisez l'erreur (souvent un fichier collé au mauvais endroit).
- **Des ouvertures semblent manquer ou être en trop** : voir les limites dans le README.

## Application hors ligne (facultatif)

L'application hors ligne est la même interface que celle d'Apps Script, installable comme une appli. Elle n'héberge aucune donnée : tout reste dans votre Google Sheet et sur votre serveur.

1. Dans Apps Script, remplacez `Code.gs`, `Verrou.gs`, `Certificat.gs`, `Suivi.gs`, `Campagnes.gs` et `Interface.html` par les versions de ce dépôt, puis **Déployer > Gérer les déploiements > crayon > Nouvelle version**.
2. Publiez ce dépôt avec GitHub Pages (Settings > Pages > Branch `main`, dossier `/ (root)`). L'appli est alors à l'adresse `https://VOTRE-COMPTE.github.io/NOM-DU-DEPOT/app/`.
3. Ouvrez cette adresse, collez l'**adresse de l'interface** Apps Script (celle qui se termine par `/exec?k=VOTRE_CLE`), puis connectez-vous. L'adresse est mémorisée sur l'appareil uniquement ; elle n'est jamais envoyée à GitHub.
4. Installez l'appli (icône d'installation du navigateur, ou « Ajouter à l'écran d'accueil » sur téléphone).

Comportement hors ligne :

- Les statistiques affichées sont la dernière copie enregistrée sur l'appareil. Le bandeau « Hors ligne » l'indique.
- Si un verrou est actif, le PIN ne fonctionne hors ligne qu'après avoir été saisi une fois avec le réseau sur cet appareil. Seule une empreinte salée du PIN est conservée.
- Les messages écrits hors ligne sont envoyés automatiquement au retour du réseau, une seule fois même si la réponse du serveur se perd. Ils peuvent être supprimés de la file avant l'envoi. Les envois d'essai, les relances, les campagnes et les réglages exigent le réseau.
- Le mode démonstration permet de tester l'appli avec des données fictives, sans rien envoyer.

Précautions : la copie locale n'est pas chiffrée ; ne l'utilisez que sur des appareils personnels. Les pages d'un même compte `github.io` partagent leur stockage local : n'hébergez pas d'autre application sur le même compte, ou utilisez un domaine dédié. « Oublier cet appareil » (Paramètres) efface la copie et le PIN local.
