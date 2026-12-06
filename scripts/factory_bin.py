# Baut nach dem Kompilieren firmware.factory.bin (Bootloader + Partitionen + App, Adresse 0x0)
# für den Web-Flasher und das Release.
Import("env")
import os, subprocess, sys


def merge_bin(source, target, env):
    build_dir = env.subst("$BUILD_DIR")
    app = os.path.join(build_dir, env.subst("${PROGNAME}.bin"))
    out = os.path.join(build_dir, env.subst("${PROGNAME}.factory.bin"))
    images = []
    for offset, image in env.get("FLASH_EXTRA_IMAGES", []):
        images += [env.subst(offset), env.subst(image)]
    images += [env.subst("$ESP32_APP_OFFSET"), app]
    esptool = os.path.join(env.PioPlatform().get_package_dir("tool-esptoolpy"), "esptool.py")
    cmd = [env.subst("$PYTHONEXE"), esptool, "--chip", "esp32s3", "merge_bin", "-o", out,
           "--flash_mode", "dio", "--flash_freq", "80m", "--flash_size", "16MB"] + images
    print("factory.bin:", " ".join(cmd))
    subprocess.check_call(cmd)


env.AddPostAction("$BUILD_DIR/${PROGNAME}.bin", merge_bin)
