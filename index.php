<?php
// Ricochet – serveur de pixel et d'API (version 181226-1720)
declare(strict_types=1);
$cfg = require __DIR__ . '/config.php';
$route = $_GET['route'] ?? '';
$logFile = rtrim($cfg['data_dir'], '/') . '/events.ndjson';

function now_ms(): int { return (int) round(microtime(true) * 1000); }

function append_event(string $file, array $ev, int $maxBytes): void {
    if (is_file($file) && filesize($file) > $maxBytes) { return; }
    @file_put_contents($file, json_encode($ev, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n", FILE_APPEND | LOCK_EX);
}

function json_out(array $data, int $code = 200): void {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function require_key(array $cfg): void {
    $k = $_SERVER['HTTP_X_RICOCHET_KEY'] ?? '';
    if (!is_string($k) || !hash_equals($cfg['key'], $k)) { json_out(['ok' => false, 'error' => 'forbidden'], 403); }
}

function read_body(): array {
    $raw = file_get_contents('php://input', false, null, 0, 20000);
    $d = json_decode((string) $raw, true);
    return is_array($d) ? $d : [];
}

function clean_id($id): string {
    $id = (string) $id;
    return preg_match('/^[A-Za-z0-9_-]{8,32}$/', $id) ? $id : '';
}

if ($route === 'pixel') {
    $id = clean_id($_GET['id'] ?? '');
    if ($id !== '' && ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
        $ua = substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 200);
        $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
        append_event($logFile, [
            't' => 'hit', 'ts' => now_ms(), 'id' => $id, 'ua' => $ua,
            'ip' => substr(sha1($ip . $cfg['salt']), 0, 10),
            'proxy' => (stripos($ua, 'GoogleImageProxy') !== false || stripos($ua, 'ggpht') !== false),
        ], (int) $cfg['max_log_bytes']);
    }
    header('Content-Type: image/gif');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
    header('Expires: 0');
    $gif = base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');
    header('Content-Length: ' . strlen($gif));
    echo $gif;
    exit;
}

function page_out(string $title, string $html, int $code = 200): void {
    http_response_code($code);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex, nofollow');
    echo '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' . htmlspecialchars($title) . '</title>'
       . '<style>body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#f5f3ee;color:#1f2430;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center}'
       . '.c{background:#fff;border-radius:14px;box-shadow:0 6px 24px rgba(0,0,0,.08);padding:28px 30px;max-width:440px;margin:16px}h1{font-size:19px;margin:0 0 10px}p{line-height:1.5;color:#444}'
       . 'button{font:inherit;font-weight:600;background:#cf8933;color:#fff;border:0;border-radius:8px;padding:10px 18px;cursor:pointer}</style></head><body><div class="c">' . $html . '</div></body></html>';
    exit;
}

if ($route === 'click') {
    $id = clean_id($_GET['id'] ?? '');
    $n = (int) ($_GET['n'] ?? -1);
    $file = rtrim($cfg['data_dir'], '/') . '/links/' . $id . '.json';
    $links = ($id !== '' && is_file($file)) ? json_decode((string) file_get_contents($file), true) : null;
    if (!is_array($links) || !isset($links[$n]) || !is_string($links[$n]) || !preg_match('#^https?://#i', $links[$n])) {
        page_out('Lien indisponible', '<h1>Lien indisponible</h1><p>Ce lien n’est plus disponible. Merci de contacter l’expéditeur du message.</p>', 404);
    }
    $ua = substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 200);
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    append_event($logFile, [
        't' => 'click', 'ts' => now_ms(), 'id' => $id, 'n' => $n, 'url' => substr($links[$n], 0, 300), 'ua' => $ua,
        'ip' => substr(sha1($ip . $cfg['salt']), 0, 10),
        'proxy' => (stripos($ua, 'GoogleImageProxy') !== false || stripos($ua, 'ggpht') !== false),
    ], (int) $cfg['max_log_bytes']);
    header('Cache-Control: no-store');
    header('Referrer-Policy: no-referrer');
    header('Location: ' . $links[$n], true, 302);
    exit;
}

// Désinscription : la page de confirmation (GET) n'enregistre rien ; seul le bouton (POST) valide.
// Les scanners de liens des messageries ouvrent le GET : ils ne peuvent donc pas désinscrire quelqu'un à son insu.
if ($route === 'unsub') {
    $id = clean_id($_GET['id'] ?? '');
    if ($id === '') { page_out('Lien invalide', '<h1>Lien invalide</h1><p>Ce lien de désinscription n’est pas valide.</p>', 404); }
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
        append_event($logFile, ['t' => 'unsub', 'ts' => now_ms(), 'id' => $id], (int) $cfg['max_log_bytes']);
        page_out('Désinscription', '<h1>C’est fait</h1><p>Vous ne recevrez plus de messages de ce type. Merci.</p>');
    }
    page_out('Désinscription', '<h1>Se désinscrire ?</h1><p>Confirmez que vous ne souhaitez plus recevoir ces messages.</p><form method="post"><button type="submit">Je me désinscris</button></form>');
}

if ($route === 'ping') {
    json_out(['ok' => true, 'v' => $cfg['version']]);
}

if ($route === 'register' || $route === 'selfview') {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { json_out(['ok' => false, 'error' => 'method'], 405); }
    require_key($cfg);
    $b = read_body();
    $id = clean_id($b['id'] ?? '');
    if ($id === '') { json_out(['ok' => false, 'error' => 'id'], 400); }
    if ($route === 'selfview') {
        append_event($logFile, ['t' => 'self', 'ts' => now_ms(), 'id' => $id], (int) $cfg['max_log_bytes']);
        json_out(['ok' => true]);
    }
    // Liens suivis : seules les adresses enregistrées ici (avec la clé) peuvent servir de destination (pas de redirection ouverte)
    $links = [];
    foreach ((array) ($b['links'] ?? []) as $u) {
        $u = (string) $u;
        $links[] = (strlen($u) <= 2000 && preg_match('#^https?://#i', $u)) ? $u : '';   // les positions sont conservées
        if (count($links) >= 60) { break; }
    }
    if (array_filter($links) !== []) {
        $dir = rtrim($cfg['data_dir'], '/') . '/links';
        if (!is_dir($dir)) { @mkdir($dir, 0755, true); }
        @file_put_contents($dir . '/' . $id . '.json', json_encode($links, JSON_UNESCAPED_SLASHES), LOCK_EX);
    }
    $to = [];
    foreach ((array) ($b['to'] ?? []) as $a) { $to[] = substr((string) $a, 0, 200); if (count($to) >= 50) break; }
    append_event($logFile, [
        't' => 'reg', 'ts' => now_ms(), 'id' => $id,
        'sentAt' => (int) ($b['sentAt'] ?? 0),
        'from' => substr((string) ($b['from'] ?? ''), 0, 200),
        'to' => $to,
        'subject' => substr((string) ($b['subject'] ?? ''), 0, 300),
        'dev' => substr((string) ($b['dev'] ?? 'web'), 0, 10),
    ], (int) $cfg['max_log_bytes']);
    json_out(['ok' => true]);
}

if ($route === 'events') {
    require_key($cfg);
    $since = max(0, (int) ($_GET['since'] ?? 0));
    $lines = is_file($logFile) ? file($logFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) : [];
    $all = [];
    foreach ($lines as $l) { $e = json_decode($l, true); if (is_array($e)) { $all[] = $e; } else { $all[] = ['t' => 'bad', 'ts' => 0, 'id' => '']; } }
    $regTs = []; $selfTs = [];
    foreach ($all as $e) {
        if (($e['t'] ?? '') === 'reg') { $regTs[$e['id']] = $e['ts']; }
        if (($e['t'] ?? '') === 'self') { $selfTs[$e['id']][] = $e['ts']; }
    }
    $cut = now_ms() - (int) $cfg['settle_ms'];
    $out = []; $seq = $since; $lastClk = [];
    $dedupe = (int) ($cfg['click_dedupe_ms'] ?? 120000);
    for ($i = 0; $i < count($all); $i++) {
        $e = $all[$i];
        if (($e['ts'] ?? 0) > $cut) { break; }
        if (($e['t'] ?? '') === 'hit' || ($e['t'] ?? '') === 'click') {
            $id = $e['id'];
            $good = ($e['t'] === 'click') ? 'click' : 'open';
            if (!isset($regTs[$id])) { $e['cls'] = 'orphan'; }
            elseif ($e['ts'] < $regTs[$id] + (int) $cfg['auto_window_ms']) { $e['cls'] = 'auto'; }
            else {
                $e['cls'] = $good;
                foreach ($selfTs[$id] ?? [] as $s) {
                    if ($e['ts'] >= $s - (int) $cfg['self_after_ms'] && $e['ts'] <= $s + (int) $cfg['self_before_ms']) { $e['cls'] = 'self'; break; }
                }
                // Clics répétés sur le même lien dans un court délai (rechargement, rescan) : un seul compte.
                if ($e['cls'] === 'click') {
                    $k = $id . '/' . ($e['n'] ?? '');
                    if (isset($lastClk[$k]) && $e['ts'] - $lastClk[$k] < $dedupe) { $e['cls'] = 'dup'; }
                    else { $lastClk[$k] = $e['ts']; }
                }
            }
        }
        if ($i >= $since) {
            if (($e['t'] ?? '') !== 'bad') { $out[] = $e; }
            $seq = $i + 1;
        }
    }
    json_out(['ok' => true, 'seq' => $seq, 'events' => $out]);
}

http_response_code(404);
header('Content-Type: text/plain; charset=utf-8');
echo "Ricochet";
