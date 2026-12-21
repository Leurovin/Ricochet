# Ricochet

Suivi des ouvertures et des clics pour Gmail, hébergé chez soi. Ricochet ajoute un pixel invisible et des liens de suivi à vos courriels, enregistre les ouvertures et les clics sur **votre propre serveur**, et les affiche dans un tableau de bord Google Sheets et une interface web.

Les données ne passent par aucun service tiers : le serveur PHP, le Google Sheet et le script Apps Script sont les vôtres.

> Ricochet n'est affilié à aucun éditeur d'outil de suivi de courriels ni à Google.

## Ce que fait Ricochet

- **Ouvertures** : un pixel par message (ou par destinataire). Les chargements automatiques juste après l'envoi et vos propres consultations sont écartés.
- **Clics** : chaque lien web devient un lien Ricochet qui redirige vers le site. Les clics automatiques d'antivirus juste après l'envoi sont écartés.
- **Extension Chrome pour Gmail (ordinateur)** : au clic sur Envoyer, une fenêtre propose les options de suivi (ouvertures, clics, copies individuelles).
- **Copies individuelles** : un courriel par destinataire, chacun avec son suivi, pour savoir qui a lu.
- **Onglet Écrire** dans l'interface web : rédiger et envoyer avec suivi depuis un ordinateur, un téléphone ou une tablette. Expéditeurs et signatures Gmail, contacts Google, pièces jointes.
- **Tableau de bord** : envois par jour, heures de lecture, meilleurs destinataires, liens les plus cliqués, filtres, export CSV.
- **Relances** : liste des courriels non lus depuis N jours, avec création d'un **brouillon** Gmail. Rien n'est jamais envoyé automatiquement.
- **Campagnes** : publipostage par lots à partir d'une feuille, avec lien de désinscription et mention RGPD dans chaque message. Création dans Écrire > Campagne (images insérées dans le message, départ immédiat ou programmé), suivi dans Suivi > Campagne.
- **Certificat PDF** : pour un courriel (ou un envoi en copies individuelles), un PDF listant les ouvertures et les clics, personne par personne, avec dates et heures.
- **Envoi programmé**, **modèles de messages** et **publipostage** avec variables (`{{prénom}}`, `{{prénom|défaut}}`, blocs `{{si …}}`).
- **Détection des réponses et des rebonds**, **pièces jointes en lien suivi** (Google Drive), option « ignorer mes lectures ».
- **Fiche par destinataire**, **certificats PDF en lot**, recherche multicritère et sous-onglets.
- **Rapport quotidien** et **rapport hebdomadaire des courriels non lus** par courriel à soi-même.
- **Réglages dans l'appli** : suivi, rapports, campagne, verrou.
- **Verrou d'accès** : identifiant, mot de passe et PIN pour l'interface web.
- **Appli hors ligne (PWA)** : la même interface, installable sur ordinateur, téléphone et tablette, servie par GitHub Pages (`app/`). Elle consulte une copie locale des statistiques sans réseau et met en file d'attente les messages écrits hors ligne, envoyés au retour du réseau. Voir `docs/INSTALLATION.md`.

## Architecture

| Dossier | Rôle |
|---|---|
| `serveur/` | PHP sur un hébergement mutualisé : pixel, redirection des liens, API, journal des événements |
| `extension/` | Extension Chrome (Manifest V3) pour Gmail sur ordinateur |
| `app/` | Appli hors ligne (PWA) : fichiers statiques à publier avec GitHub Pages ; elle parle à votre script Apps Script |
| `appsscript/` | Script Google Apps Script lié à un Google Sheet : interface web, synchronisation, envois, relances, campagnes, verrou |

## Installation

Pas à pas dans [docs/INSTALLATION.md](docs/INSTALLATION.md). Il faut :

- un hébergement PHP 7.4 ou plus récent avec Apache (fichiers `.htaccess`), un sous-domaine et HTTPS ;
- un compte Google (Gmail et Google Sheets) ;
- Google Chrome, pour l'extension.

## Limites à connaître

- **Les ouvertures ne sont jamais certaines.** Le proxy d'images de Gmail et la protection de la vie privée de certains clients de messagerie peuvent charger le pixel sans lecture, ou le bloquer. Les clics sont plus fiables.
- **Le bouton Envoyer de l'application Gmail mobile ne peut pas être remplacé.** Sur téléphone et tablette, on passe par l'onglet Écrire de l'interface web.
- **Quotas Google** : environ 100 destinataires par jour avec un compte Gmail gratuit, 1 500 avec Google Workspace, pour les copies individuelles, l'onglet Écrire et les campagnes.
- **Maturité** : le suivi, le tableau de bord et l'onglet Écrire sont utilisés au quotidien par l'auteur. Les relances, les campagnes et les déclencheurs horaires ont surtout été vérifiés avec des simulations : essayez-les d'abord avec quelques adresses à vous.
- **Les extensions chargées en « mode développeur »** ne sont pas publiées sur le Chrome Web Store : chaque utilisateur charge le dossier `extension/` lui-même.

## Vie privée et RGPD

Suivre l'ouverture d'un courriel est un traitement de données personnelles. Informez vos destinataires (mention dans vos signatures ou votre politique de confidentialité) et respectez les désinscriptions. Les campagnes incluent un lien de désinscription et une mention d'information.

## Sécurité

Voir [SECURITY.md](SECURITY.md). Le point essentiel : **la clé secrète ne doit jamais être publiée**. Ce dépôt n'en contient aucune.

## Licence

[MIT](LICENSE).
