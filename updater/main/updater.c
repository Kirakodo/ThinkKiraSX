// ThinkKira Updater – läuft aus der Partition „flashApp“ (ota_1, 640 KB).
// Die ThinkKira-Firmware legt vor dem Neustart WLAN-Zugang und Download-Adresse in NVS ab (Namensraum „tkupd“)
// und startet dieses Programm. Es verbindet sich mit dem WLAN, lädt die Firmware per HTTPS (GitHub-Release)
// und schreibt sie in die App-Partition. Danach startet wieder ThinkKira.
// Schlägt es fehl, bevor die alte Firmware überschrieben wurde, geht es zurück zur alten Firmware.
// Sonst wird es (mit Pausen) weiter versucht – zur Not lässt sich das Gerät immer per USB über den Loader flashen.
// Ergebnis für ThinkKira: NVS „tkupd/result“ = "ok" oder "fail:<grund>".
// SPDX-License-Identifier: GPL-3.0-only
#include <string.h>

#include "esp_crt_bundle.h"
#include "esp_event.h"
#include "esp_http_client.h"
#include "esp_https_ota.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_ota_ops.h"
#include "esp_system.h"
#include "esp_wifi.h"
#include "driver/gpio.h"
#include "esp_rom_sys.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "nvs.h"
#include "nvs_flash.h"

static const char *TAG = "tkupd";
#define DEFAULT_URL "https://github.com/Kirakodo/ThinkKiraM5/releases/latest/download/thinkkira-m5.bin"

static EventGroupHandle_t events;
#define GOT_IP BIT0
static int retries = 0;

static void onWifi(void *arg, esp_event_base_t base, int32_t id, void *data)
{
    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_START) {
        esp_wifi_connect();
    } else if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
        xEventGroupClearBits(events, GOT_IP); // bis 0.8.21 blieb das Bit stehen: nach einem Abbruch wurde nicht gewartet
        retries++;
        vTaskDelay(pdMS_TO_TICKS(1000));
        esp_wifi_connect();
    } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
        xEventGroupSetBits(events, GOT_IP);
    }
}


// ---------- Blaue LED als Lebenszeichen (das E-Ink zeigt während des Updates nichts Neues) ----------
// PCA9557 @0x18 an SDA 48 / SCL 47: IO1 blaue LED, IO2 LED-Strom. Kleines Bit-Banging statt I2C-Treiber
// (die Partition hat kaum Platz). Langsam blinken = WLAN, schnell = Download, aus = fertig.
#define PIN_SDA 48
#define PIN_SCL 47
static volatile int blinkMs = 500;

static void i2cDelay(void) { esp_rom_delay_us(5); }
static void sdaSet(int v) { gpio_set_level(PIN_SDA, v); i2cDelay(); }
static void sclSet(int v) { gpio_set_level(PIN_SCL, v); i2cDelay(); }
static void i2cByte(uint8_t b)
{
    for (int i = 7; i >= 0; i--) {
        sdaSet((b >> i) & 1);
        sclSet(1);
        sclSet(0);
    }
    sdaSet(1); // ACK-Takt (ACK wird nicht ausgewertet)
    sclSet(1);
    sclSet(0);
}
static void pcaWrite(uint8_t reg, uint8_t val)
{
    sdaSet(1);
    sclSet(1);
    sdaSet(0); // Start
    sclSet(0);
    i2cByte(0x18 << 1);
    i2cByte(reg);
    i2cByte(val);
    sdaSet(0);
    sclSet(1);
    sdaSet(1); // Stop
}
static void blinkTask(void *arg)
{
    gpio_config_t io = {.pin_bit_mask = (1ULL << PIN_SDA) | (1ULL << PIN_SCL), .mode = GPIO_MODE_INPUT_OUTPUT_OD, .pull_up_en = GPIO_PULLUP_ENABLE};
    gpio_config(&io);
    pcaWrite(0x02, 0x00);               // keine Invertierung
    pcaWrite(0x03, (uint8_t)~0x06);     // IO1, IO2 als Ausgang
    for (bool on = true;; on = !on) {
        int ms = blinkMs;
        pcaWrite(0x01, ms > 0 && on ? 0x06 : 0x04);
        vTaskDelay(pdMS_TO_TICKS(ms > 0 ? ms : 500));
    }
}

// WLANs: das eingestellte zuerst, dann die gemerkten (NVS „alt“: ssid<TAB>psk je Zeile, ab 0.8.22).
// Bricht das WLAN während des Updates weg, probiert der Updater das nächste.
#define MAX_NETS 9
static char netSsid[MAX_NETS][33], netPsk[MAX_NETS][65];
static int netCount = 0, netCur = 0;

static void addNet(const char *ssid, size_t ls, const char *psk, size_t lp)
{
    if (netCount >= MAX_NETS || !ls || ls > 32 || lp > 64)
        return;
    for (int i = 0; i < netCount; i++)
        if (strlen(netSsid[i]) == ls && !memcmp(netSsid[i], ssid, ls))
            return;
    memcpy(netSsid[netCount], ssid, ls);
    netSsid[netCount][ls] = 0;
    memcpy(netPsk[netCount], psk, lp);
    netPsk[netCount][lp] = 0;
    netCount++;
}

static void useNet(int i)
{
    netCur = i;
    wifi_config_t wc = {0};
    memcpy(wc.sta.ssid, netSsid[i], strlen(netSsid[i]));
    memcpy(wc.sta.password, netPsk[i], strlen(netPsk[i]));
    ESP_LOGW(TAG, "WLAN: %s", netSsid[i]);
    esp_wifi_disconnect();
    esp_wifi_set_config(WIFI_IF_STA, &wc);
    esp_wifi_connect();
}

// Wartet auf eine Verbindung; wechselt dabei alle 30 s zum nächsten WLAN. Eine Runde über alle WLANs.
static bool waitWifi(void)
{
    for (int k = 0; k < netCount; k++) {
        if (k)
            useNet((netCur + 1) % netCount);
        if (xEventGroupWaitBits(events, GOT_IP, pdFALSE, pdTRUE, pdMS_TO_TICKS(netCount > 1 ? 30000 : 45000)) & GOT_IP)
            return true;
    }
    return false;
}

static void saveResult(const char *text)
{
    nvs_handle_t h;
    if (nvs_open("tkupd", NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_str(h, "result", text);
        if (strncmp(text, "fail:Updater", 12) != 0)
            nvs_erase_key(h, "tries"); // fertig (gut oder schlecht): Startzähler zurücksetzen
        nvs_commit(h);
        nvs_close(h);
    }
}

// Ist in der App-Partition (ota_0) noch eine startfähige Firmware?
static bool oldAppIntact(const esp_partition_t *app)
{
    esp_app_desc_t d;
    return app && esp_ota_get_partition_description(app, &d) == ESP_OK;
}

static void backToApp(const esp_partition_t *app, const char *why)
{
    char b[64];
    snprintf(b, sizeof(b), "fail:%s", why);
    saveResult(b);
    if (oldAppIntact(app) && esp_ota_set_boot_partition(app) == ESP_OK) {
        ESP_LOGW(TAG, "Abbruch (%s), zurück zur alten Firmware", why);
        esp_restart();
    }
}

// Fehlerbild für die Anzeige am Gerät (kommt per NVS zurück zu ThinkKira), z. B. "S2 HTTP 302 E7002 T-0x2700/8"
static char diag[48] = "";
static void setDiag(int step, int status, esp_err_t err, esp_http_client_handle_t c)
{
    int tls = 0, flags = 0;
    if (c)
        esp_http_client_get_and_clear_last_tls_error(c, &tls, &flags);
    snprintf(diag, sizeof(diag), "S%d HTTP %d E%x T%x/%x", step, status, (unsigned)err, (unsigned)-tls, (unsigned)flags);
    ESP_LOGE(TAG, "Schritt %d: HTTP %d, Fehler 0x%x, TLS -0x%x Flags 0x%x", step, status, (unsigned)err, (unsigned)-tls, (unsigned)flags);
}

// GitHub leitet zweimal weiter (github.com → Release → release-assets…). Die Weiterleitungen selbst auflösen,
// damit der eigentliche Download nur noch eine einzige Verbindung zum Datei-Server braucht.
static char finalUrl[1200];
static esp_err_t resolve(const char *url)
{
    strncpy(finalUrl, url, sizeof(finalUrl) - 1);
    for (int step = 1; step <= 5; step++) {
        esp_http_client_config_t cfg = {
            .url = finalUrl,
            .crt_bundle_attach = esp_crt_bundle_attach,
            .timeout_ms = 20000,
            .buffer_size = 4096,
            .buffer_size_tx = 2048,
            .disable_auto_redirect = true,
            .method = HTTP_METHOD_HEAD,
        };
        esp_http_client_handle_t c = esp_http_client_init(&cfg);
        if (!c)
            return ESP_ERR_NO_MEM;
        esp_err_t err = esp_http_client_open(c, 0);
        int status = 0;
        if (err == ESP_OK) {
            if (esp_http_client_fetch_headers(c) < 0)
                err = ESP_FAIL;
            status = esp_http_client_get_status_code(c);
        }
        ESP_LOGW(TAG, "Schritt %d: HTTP %d (%.60s)", step, status, finalUrl);
        if (err == ESP_OK && status >= 300 && status < 400 && esp_http_client_set_redirection(c) == ESP_OK &&
            esp_http_client_get_url(c, finalUrl, sizeof(finalUrl)) == ESP_OK) {
            esp_http_client_close(c);
            esp_http_client_cleanup(c);
            // Ziel ist der Datei-Server (signierte Adresse): nicht weiter abfragen, der mag kein HEAD
            if (strncmp(finalUrl, "https://github.com/", 19) != 0)
                return ESP_OK;
            continue;
        }
        // 200 (oder 403/405, weil der Datei-Server HEAD nicht mag): diese Adresse direkt laden
        bool ok = err == ESP_OK && status > 0 && status < 500 && status != 404;
        if (!ok)
            setDiag(step, status, err, c);
        esp_http_client_close(c);
        esp_http_client_cleanup(c);
        return ok ? ESP_OK : (err != ESP_OK ? err : ESP_FAIL);
    }
    snprintf(diag, sizeof(diag), "zu viele Weiterleitungen");
    return ESP_FAIL;
}

static esp_err_t download(const char *url)
{
    esp_http_client_config_t http = {
        .url = url,
        .crt_bundle_attach = esp_crt_bundle_attach,
        .timeout_ms = 20000,
        .keep_alive_enable = true,
        .buffer_size = 4096,    // GitHub schickt lange Kopfzeilen (Weiterleitung)
        .buffer_size_tx = 2048, // lange Weiterleitungs-Adresse
        .max_redirection_count = 5,
    };
    esp_https_ota_config_t cfg = {.http_config = &http};
    esp_https_ota_handle_t h = NULL;
    esp_err_t err = esp_https_ota_begin(&cfg, &h);
    if (err != ESP_OK) {
        snprintf(diag, sizeof(diag), "Laden E%x", (unsigned)err);
        ESP_LOGE(TAG, "Verbindung zum Datei-Server fehlgeschlagen: 0x%x", (unsigned)err);
        return err;
    }
    blinkMs = 120;
    int total = esp_https_ota_get_image_size(h), lastPct = -10;
    ESP_LOGW(TAG, "Verbunden, Größe %d Bytes", total);
    while ((err = esp_https_ota_perform(h)) == ESP_ERR_HTTPS_OTA_IN_PROGRESS) {
        int got = esp_https_ota_get_image_len_read(h);
        int pct = total > 0 ? (int)((int64_t)got * 100 / total) : 0;
        if (pct >= lastPct + 10) {
            lastPct = pct;
            ESP_LOGW(TAG, "%d %% (%d Bytes)", pct, got);
        }
    }
    if (err == ESP_OK && !esp_https_ota_is_complete_data_received(h)) {
        ESP_LOGE(TAG, "Daten unvollständig");
        err = ESP_FAIL;
    }
    if (err != ESP_OK) {
        snprintf(diag, sizeof(diag), "Abbruch %dK E%x", esp_https_ota_get_image_len_read(h) / 1024, (unsigned)err);
        ESP_LOGE(TAG, "Download abgebrochen bei %d Bytes: 0x%x", esp_https_ota_get_image_len_read(h), (unsigned)err);
        esp_https_ota_abort(h);
        blinkMs = 500;
        return err;
    }
    err = esp_https_ota_finish(h);
    if (err != ESP_OK) {
        snprintf(diag, sizeof(diag), "Pruefen E%x", (unsigned)err);
        ESP_LOGE(TAG, "Prüfen/Abschließen fehlgeschlagen: 0x%x", (unsigned)err);
    }
    blinkMs = 500;
    return err;
}

// Der Bootloader (aus der Meshtastic-/Arduino-Firmware) hat App-Rollback aktiv: ein Absturz des Updaters führte
// bisher still zurück zur alten Firmware, ohne Ergebnis. Darum: Updater als gültig markieren, Starts zählen und
// nach 3 Starts ohne Ergebnis aufgeben. Die Arbeit läuft in einer eigenen Task mit großem Stack
// (TLS-Handshake + Zertifikatsprüfung sprengen den 3,5-KB-Stack der Haupt-Task).
static void work(void *arg);

void app_main(void)
{
    xTaskCreate(work, "tkupd", 12288, NULL, 5, NULL);
}

static void work(void *arg)
{
    xTaskCreate(blinkTask, "tkled", 2048, NULL, 2, NULL);
    ESP_LOGW(TAG, "ThinkKira Updater gestartet");
    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        nvs_flash_erase();
        nvs_flash_init();
    }
    const esp_partition_t *app = esp_partition_find_first(ESP_PARTITION_TYPE_APP, ESP_PARTITION_SUBTYPE_APP_OTA_0, NULL);

    char ssid[33] = {0}, psk[65] = {0}, url[200] = DEFAULT_URL;
    static char alt[1024];
    alt[0] = 0;
    nvs_handle_t h;
    size_t n;
    if (nvs_open("tkupd", NVS_READONLY, &h) == ESP_OK) {
        n = sizeof(ssid);
        nvs_get_str(h, "ssid", ssid, &n);
        n = sizeof(psk);
        nvs_get_str(h, "psk", psk, &n);
        n = sizeof(url);
        if (nvs_get_str(h, "url", url, &n) != ESP_OK)
            strcpy(url, DEFAULT_URL);
        n = sizeof(alt);
        if (nvs_get_str(h, "alt", alt, &n) != ESP_OK)
            alt[0] = 0;
        nvs_close(h);
    }
    esp_ota_mark_app_valid_cancel_rollback();
    uint8_t tries = 0;
    if (nvs_open("tkupd", NVS_READWRITE, &h) == ESP_OK) {
        nvs_get_u8(h, "tries", &tries);
        nvs_set_u8(h, "tries", tries + 1);
        nvs_set_str(h, "result", "fail:Updater abgestürzt");
        nvs_commit(h);
        nvs_close(h);
    }
    if (tries >= 3)
        backToApp(app, "Updater abgestürzt");
    if (!ssid[0])
        backToApp(app, "kein WLAN");

    events = xEventGroupCreate();
    esp_netif_init();
    esp_event_loop_create_default();
    esp_netif_create_default_wifi_sta();
    wifi_init_config_t wcfg = WIFI_INIT_CONFIG_DEFAULT();
    esp_wifi_init(&wcfg);
    esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, onWifi, NULL);
    esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, onWifi, NULL);
    addNet(ssid, strlen(ssid), psk, strlen(psk));
    for (char *l = alt; *l;) {
        char *nl = strchr(l, '\n'), *tab = strchr(l, '\t');
        char *end = nl ? nl : l + strlen(l);
        if (tab && tab < end)
            addNet(l, tab - l, tab + 1, end - tab - 1);
        l = nl ? nl + 1 : end;
    }
    esp_wifi_set_mode(WIFI_MODE_STA);
    wifi_config_t wc = {0};
    memcpy(wc.sta.ssid, netSsid[0], strlen(netSsid[0]));
    memcpy(wc.sta.password, netPsk[0], strlen(netPsk[0]));
    esp_wifi_set_config(WIFI_IF_STA, &wc);
    esp_wifi_start();

    for (int attempt = 1;; attempt++) {
        if (!waitWifi()) {
            backToApp(app, "WLAN nicht erreichbar");
            vTaskDelay(pdMS_TO_TICKS(30000)); // alte Firmware schon weg: weiter versuchen
            continue;
        }
        ESP_LOGW(TAG, "Lade %s (Versuch %d)", url, attempt);
        diag[0] = 0;
        err = resolve(url);
        if (err == ESP_OK)
            err = download(finalUrl);
        if (err == ESP_OK) {
            blinkMs = 0;
            saveResult("ok");
            ESP_LOGW(TAG, "Fertig, starte neu");
            esp_restart();
        }
        ESP_LOGE(TAG, "Download fehlgeschlagen: %d", err);
        if (attempt >= 3) {
            char why[64];
            snprintf(why, sizeof(why), "Download: %s", diag[0] ? diag : "?");
            backToApp(app, why);
        }
        vTaskDelay(pdMS_TO_TICKS(attempt < 3 ? 5000 : 20000));
    }
}
