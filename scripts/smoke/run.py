import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

APK, OUT = sys.argv[1], Path(sys.argv[2])
PKG = "kg.orvi.launcher"
TOKEN = "smoketoken1234567890"
OUT.mkdir(parents=True, exist_ok=True)


def adb(*args, check=True):
    return subprocess.run(["adb", *args], check=check, capture_output=True, timeout=180).stdout


def sh(command):
    return adb("shell", command, check=False).decode(errors="replace")


def shot(name):
    (OUT / f"{name}.png").write_bytes(adb("exec-out", "screencap", "-p"))


def nodes():
    sh("uiautomator dump /sdcard/ui.xml")
    try:
        return list(ET.fromstring(sh("cat /sdcard/ui.xml")).iter("node"))
    except ET.ParseError:
        return []


def find(text, timeout=60, cls=None):
    end = time.time() + timeout
    while time.time() < end:
        for n in nodes():
            shown = n.get("text", "") + "|" + n.get("content-desc", "")
            if re.search(text, shown) and (cls is None or cls in n.get("class", "")):
                x1, y1, x2, y2 = map(int, re.findall(r"\d+", n.get("bounds")))
                return (x1 + x2) // 2, (y1 + y2) // 2
        time.sleep(1)
    shot("failed")
    (OUT / "failed.xml").write_text(sh("cat /sdcard/ui.xml"))
    raise SystemExit(f"not on screen: {text}")


def tap(text, **kw):
    x, y = find(text, **kw)
    sh(f"input tap {x} {y}")
    time.sleep(1)


def main():
    adb("reverse", "tcp:8787", "tcp:8787")
    adb("install", "-r", APK)
    sh("settings put secure show_ime_with_hard_keyboard 0")
    sh(f"cmd package set-home-activity {PKG}/dev.omalauncher.MainActivity")
    sh(f"am start -n {PKG}/dev.omalauncher.MainActivity")
    find("orvi", timeout=120)
    time.sleep(4)
    shot("1-setup")
    tap(r"^start\|")
    find("ask nova…", timeout=180)
    time.sleep(8)
    shot("2-home")
    tap("ask nova…")
    time.sleep(3)
    shot("3-drawer")
    sh("input text hello%sfrom%sorvi")
    time.sleep(3)
    shot("4-typed")
    sh("input keyevent 66")
    find("panel.token")
    shot("5-link")
    tap(r"^token\|")
    sh(f"input text {TOKEN}")
    tap(r"\[ save \]")
    find("online")
    time.sleep(1)
    tap(r"\[ send \]")
    find("Nova heard: hello from orvi")
    shot("6-answer")
    sh("input keyevent 3")
    time.sleep(3)
    tap("ask nova…")
    sh("input text second%squestion%shere")
    time.sleep(2)
    sh("input keyevent 66")
    find("Nova heard: second question here")
    shot("7-from-bar")
    sh("input keyevent 3")
    time.sleep(3)
    shot("8-home-again")


try:
    main()
finally:
    (OUT / "logcat.txt").write_text(sh("logcat -d -t 3000"))
crash = [line for line in (OUT / "logcat.txt").read_text().splitlines() if "FATAL EXCEPTION" in line]
if crash:
    raise SystemExit("the launcher crashed: " + crash[0])
print("ok")
