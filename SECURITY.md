# Sécurité

## La clé secrète

Ricochet repose sur une clé secrète partagée entre le serveur PHP, l'extension Chrome et le script Google Apps Script. Elle se trouve dans trois fichiers :

- `serveur/config.php`
- `extension/secret.js`
- `appsscript/Code.gs`

Ne publiez jamais ces fichiers avec la vraie clé. Ce dépôt ne contient que des valeurs d'exemple (`REMPLACER_PAR_VOTRE_CLE_SECRETE`) et un `.gitignore` qui exclut `config.php` et `secret.js`. Si vous forkez ce dépôt et le rendez public, vérifiez avec `git log -p | grep -i "cle"` qu'aucune vraie clé n'a été validée, même dans un ancien commit. Si c'est arrivé, changez la clé partout.

## Le verrou de l'interface

L'interface web (Apps Script) peut être protégée par un identifiant, un mot de passe et un PIN : voir `docs/INSTALLATION.md`. Sans verrou, l'interface est accessible à toute personne qui connaît l'adresse complète du déploiement (qui contient la clé).

## Signaler un problème

Pour une faille, ouvrez un signalement privé de sécurité sur GitHub (onglet Security du dépôt) plutôt qu'un ticket public.
