<?php
// Ricochet – configuration du serveur (version 181226-1720)
// Copiez ce fichier en config.php et remplacez la clé et le sel. Ne publiez JAMAIS config.php.
// La clé doit être identique dans extension/secret.js (RICOCHET_KEY) et appsscript/Code.gs (CFG.KEY).
return [
    'key'      => 'REMPLACER_PAR_VOTRE_CLE_SECRETE',
    'salt'     => 'REMPLACER_PAR_UN_SEL_ALEATOIRE',
    'data_dir' => __DIR__ . '/data',
    'version'  => '181226-1720',
    'settle_ms'      => 15000,   // les événements ne sont publiés qu'après ce délai (laisse arriver les "selfview")
    'auto_window_ms' => 60000,   // ouvertures dans les 60 s suivant l'envoi = chargements automatiques (ignorées)
    'self_before_ms' => 30000,   // ouverture dans les 30 s après une consultation par l'expéditeur = "self"
    'self_after_ms'  => 5000,
    'click_dedupe_ms' => 120000, // clics répétés sur le même lien dans ce délai = un seul clic
    'max_log_bytes'  => 30 * 1024 * 1024,
];
