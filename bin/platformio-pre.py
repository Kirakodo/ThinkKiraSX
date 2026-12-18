#!/usr/bin/env python3
# trunk-ignore-all(ruff/F821)
# trunk-ignore-all(flake8/F821): For SConstruct imports
Import("env")
platform = env.PioPlatform()

if platform.name == "native":
    env.Replace(PROGNAME="meshtasticd")
else:
    from readprops import readProps
    prefsLoc = env["PROJECT_DIR"] + "/version.properties"
    verObj = readProps(prefsLoc)
    env.Replace(PROGNAME=f"firmware-{env.get('PIOENV')}-{verObj['long']}")
    env.Replace(ESP32_FS_IMAGE_NAME=f"littlefs-{env.get('PIOENV')}-{verObj['long']}")

# Print the new program name for verification
print(f"PROGNAME: {env.get('PROGNAME')}")
if platform.name == "espressif32":
    print(f"ESP32_FS_IMAGE_NAME: {env.get('ESP32_FS_IMAGE_NAME')}")

# ThinkKira (CI-Tempo): Dateien, die Version/Commit/Datum selbst benutzen, bekommen die echten Werte
# ($THINKKIRA_VER_REAL), alle anderen feste Platzhalter ($THINKKIRA_VER, beides in platformio-custom.py).
# So bleiben die übrigen Dateien von Bau zu Bau gleich und kommen aus dem Bau-Zwischenspeicher.
# Muss hier (pre) stehen: im post-Skript sind die Quelldateien schon eingesammelt.
_TK_VERSION_NAMES = ("APP_VERSION", "APP_ENV", "APP_REPO", "BUILD_EPOCH")
_tk_version_users = {}


def _tk_real_version(env, node):
    path = node.srcnode().get_abspath()
    if not path.startswith(env.subst("$PROJECT_SRC_DIR")):
        return node
    if path not in _tk_version_users:
        try:
            with open(path, encoding="utf-8", errors="ignore") as f:
                text = f.read()
            _tk_version_users[path] = any(n in text for n in _TK_VERSION_NAMES)
        except OSError:
            _tk_version_users[path] = True  # im Zweifel echte Werte
    if not _tk_version_users[path]:
        return node
    return env.Object(node, THINKKIRA_VER="$THINKKIRA_VER_REAL")


env.AddBuildMiddleware(_tk_real_version)
