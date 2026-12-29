"""Prüft auf dem simulierten Handy die Standortsuche (Locator.java) ohne Webansicht. Die Testversion muss installiert sein."""
import time
from device import adb, sh, PKG
bad = 0
def ok(c, t):
    global bad; print("OK    " if c else "FEHLER", t, flush=True); bad += not c
def suche(warten, t=60):
    sh(f"am force-stop {PKG}; logcat -c; am start -n {PKG}/.LocActivity"); e = time.time() + t; o = ""
    while time.time() < e:
        o = sh("logcat -d -s PWTEST AndroidRuntime")
        if warten in o or "FATAL" in o: break
        time.sleep(1.5)
    return o
P = "android.permission.ACCESS_"
sh("cmd location set-location-enabled true")
sh(f"pm grant {PKG} {P}COARSE_LOCATION; pm grant {PKG} {P}FINE_LOCATION; input keyevent 82")
adb("emu", "geo", "fix", "8.682099", "50.110511"); o = suche("'end'")
ok("FATAL" not in o and "lat:50.1105" in o and "lon:8.68" in o and "fine:true" in o, "Genauer Standort gefunden"); print(o[-500:])
sh("cmd location set-location-enabled false"); ok("'off'" in suche("'off'"), "Ausgeschalteter Standort wird gemeldet"); sh("cmd location set-location-enabled true")
sh(f"pm revoke {PKG} {P}FINE_LOCATION"); o = suche("'end'"); ok("FATAL" not in o and ("fine:false" in o or "'end'" in o), "Nur ungefähr erlaubt: kein Absturz"); print(o[-400:])
print("ERGEBNIS:", f"{bad} Fehler" if bad else "alles in Ordnung")
