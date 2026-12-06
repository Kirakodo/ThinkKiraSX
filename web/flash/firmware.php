<?php
// ThinkKiraSX – Firmware-Proxy für den Web-Flasher (devsven.de/Key/ThinkKiraSX).
// Holt Firmware und Web-Dateien serverseitig aus dem neuesten GitHub-Release, weil der Browser
// GitHub-Downloads wegen CORS nicht direkt laden darf. Keine Firmware liegt dauerhaft
// auf dem Webserver: nur ein Zwischenspeicher im System-Temp.
// Server-Pfad: /_scripts/php/keylink/thinkkirasx/firmware.php
// Privates Repo: daneben eine Datei token.php ablegen mit Inhalt  <?php return 'github_pat_…';
// (Fine-grained Token, nur dieses Repo, Rechte: Contents = Read-only). Ohne token.php: öffentliche Links.
// SPDX-License-Identifier: GPL-3.0-only

const TK_REPO = 'Kirakodo/ThinkKiraSX';
const TK_CACHE_SECONDS = 600;
const TK_LATEST_SECONDS = 60;     // wie oft nach einem neuen Release geschaut wird
const TK_FIXED_SECONDS = 604800;  // Dateien einer bestimmten Version ändern sich nicht

$tkTokenFile = __DIR__ . '/token.php';
define('TK_TOKEN', is_file($tkTokenFile) ? trim((string) (include $tkTokenFile)) : '');

// GitHub-Abruf; mit Token über die API (privates Repo), Token geht nie an andere Server
function tk_get($url, $accept = null)
{
    $headers = [];
    if (TK_TOKEN !== '' && strpos($url, 'https://api.github.com/') === 0) {
        $headers[] = 'Authorization: Bearer ' . TK_TOKEN;
        $headers[] = 'X-GitHub-Api-Version: 2022-11-28';
        $headers[] = 'Accept: ' . ($accept ?? 'application/vnd.github+json');
    }
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,   // curl gibt den Authorization-Header nicht an fremde Hosts weiter
        CURLOPT_MAXREDIRS => 5,
        CURLOPT_TIMEOUT => 60,
        CURLOPT_USERAGENT => 'ThinkKiraSX-Flasher',
        CURLOPT_HTTPHEADER => $headers,
    ]);
    $data = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return ($data === false || $status !== 200) ? null : $data;
}

function tk_api($path)
{
    $d = tk_get('https://api.github.com/repos/' . TK_REPO . $path);
    return $d === null ? null : json_decode($d, true);
}

// Tag des neuesten Releases (z. B. v0.1.0), ohne API-Limit über die Weiterleitung von /releases/latest
function tk_latest_tag($dir)
{
    $f = $dir . '/latest-tag';
    if (is_file($f) && filemtime($f) >= time() - TK_LATEST_SECONDS) {
        return trim(file_get_contents($f));
    }
    if (TK_TOKEN !== '') {
        $r = tk_api('/releases/latest');
        if (is_array($r) && preg_match('/^v\d+\.\d+\.\d+$/', $r['tag_name'] ?? '')) {
            file_put_contents($f, $r['tag_name']);
            return $r['tag_name'];
        }
        return is_file($f) ? trim(file_get_contents($f)) : null;
    }
    $ch = curl_init('https://github.com/' . TK_REPO . '/releases/latest');
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_NOBODY => true, CURLOPT_FOLLOWLOCATION => false, CURLOPT_TIMEOUT => 15, CURLOPT_USERAGENT => 'ThinkKiraSX-Flasher']);
    curl_exec($ch);
    $loc = (string) curl_getinfo($ch, CURLINFO_REDIRECT_URL);
    curl_close($ch);
    if (preg_match('#/releases/tag/(v\d+\.\d+\.\d+)$#', $loc, $m)) {
        file_put_contents($f, $m[1]);
        return $m[1];
    }
    return is_file($f) ? trim(file_get_contents($f)) : null; // GitHub nicht erreichbar: letzter bekannter Stand
}

// Erlaubte Dateien. Neue Web-Datei → hier eintragen und firmware.php neu hochladen.
const TK_ASSETS = [
    'manifest.json'            => 'application/json',
    'thinkkira-sx.factory.bin' => 'application/octet-stream',
    'thinkkira-sx.bin'         => 'application/octet-stream',
    'thinkkira-loader.js'      => 'text/javascript; charset=utf-8',
    'thinkkira-loader.css'     => 'text/css; charset=utf-8',
    'thinkkira-config.js'      => 'text/javascript; charset=utf-8',
    'thinkkira-config.css'     => 'text/css; charset=utf-8',
    'thinkkira-designer.js'    => 'text/javascript; charset=utf-8',
    'thinkkira-designer.css'   => 'text/css; charset=utf-8',
];

$asset = $_GET['asset'] ?? '';
$tag = null;
$release = 'latest/download';
$url = null;
$transform = null;
$cacheKey = null;
$ttl = TK_CACHE_SECONDS;
$cacheDir = sys_get_temp_dir() . '/thinkkirasx-fw';
if (!is_dir($cacheDir)) {
    @mkdir($cacheDir, 0700, true);
}
if (isset($_GET['releases'])) {
    // Liste der Versionen für die Auswahl im Loader (Atom-Feed: kein API-Limit)
    $asset = 'releases.json';
    $url = TK_TOKEN !== '' ? 'https://api.github.com/repos/' . TK_REPO . '/releases?per_page=30' : 'https://github.com/' . TK_REPO . '/releases.atom';
    $mime = 'application/json; charset=utf-8';
    $ttl = TK_LATEST_SECONDS * 2;
    $transform = function ($data) {
        $list = [];
        if (TK_TOKEN !== '') {
            foreach (json_decode($data, true) ?: [] as $r) {
                if (!empty($r['draft']) || !preg_match('/^v\d+\.\d+\.\d+$/', $r['tag_name'] ?? '')) {
                    continue;
                }
                $list[] = ['tag' => $r['tag_name'], 'date' => substr((string) ($r['published_at'] ?? ''), 0, 10)];
            }
            return json_encode($list);
        }
        $xml = @simplexml_load_string($data);
        foreach ($xml ? $xml->entry : [] as $e) {
            $href = (string) $e->link['href'];
            if (!preg_match('#/releases/tag/(v\d+\.\d+\.\d+)$#', $href, $m)) {
                continue;
            }
            $list[] = ['tag' => $m[1], 'date' => substr((string) $e->updated, 0, 10)];
        }
        return json_encode($list);
    };
} elseif (isset($_GET['tag'])) {
    // ältere Version: ?tag=v0.1.0&asset=thinkkira-sx.factory.bin
    if (!preg_match('/^v\d+\.\d+\.\d+$/', $_GET['tag']) || !in_array($asset, ['manifest.json', 'thinkkira-sx.factory.bin'], true)) {
        http_response_code(404);
        exit('unbekannte Version');
    }
    $release = 'download/' . $_GET['tag'];
    $tag = $_GET['tag'];
    $mime = TK_ASSETS[$asset];
    $cacheKey = $_GET['tag'] . '-' . $asset;
    $ttl = TK_FIXED_SECONDS;
} elseif (array_key_exists($asset, TK_ASSETS)) {
    // immer die Dateien des aktuell neuesten Releases: Version und Firmware passen so zusammen
    $mime = TK_ASSETS[$asset];
    $tag = tk_latest_tag($cacheDir);
    if ($tag) {
        $release = 'download/' . $tag;
        $cacheKey = $tag . '-' . $asset;
        $ttl = TK_FIXED_SECONDS;
    }
} else {
    http_response_code(404);
    exit('unbekannte Datei');
}

$cacheFile = $cacheDir . '/' . ($cacheKey ?? $asset);

if (!is_file($cacheFile) || filemtime($cacheFile) < time() - $ttl) {
    if ($url !== null) {
        $data = tk_get($url);
    } elseif (TK_TOKEN !== '') {
        // privates Repo: Datei über die Release-API holen
        $data = null;
        $rel = $tag ? tk_api('/releases/tags/' . rawurlencode($tag)) : tk_api('/releases/latest');
        foreach (is_array($rel) ? ($rel['assets'] ?? []) : [] as $a) {
            if (($a['name'] ?? '') === $asset) {
                $data = tk_get('https://api.github.com/repos/' . TK_REPO . '/releases/assets/' . (int) $a['id'], 'application/octet-stream');
                break;
            }
        }
    } else {
        $data = tk_get('https://github.com/' . TK_REPO . '/releases/' . $release . '/' . rawurlencode($asset));
    }
    if ($data === null) {
        if (!is_file($cacheFile)) {
            // noch kein Release → 404 (Loader zeigt „noch keine Version“), sonst 502
            http_response_code($tag === null && $url === null ? 404 : 502);
            exit('GitHub-Release nicht erreichbar');
        }
    } else {
        if ($transform) {
            $data = $transform($data);
        }
        file_put_contents($cacheFile . '.tmp', $data);
        rename($cacheFile . '.tmp', $cacheFile);
    }
}

header('Content-Type: ' . $mime);
header('Content-Length: ' . filesize($cacheFile));
header('Cache-Control: no-cache');
readfile($cacheFile);
