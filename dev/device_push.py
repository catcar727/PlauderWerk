"""Prüft auf dem simulierten Handy ohne Webansicht: Anmeldung, Geräte-Anmeldung, Meldung, direktes Antworten, Aufräumen."""
import asyncio, aiohttp, json, re, shlex, sys, time
from device import adb, sh, PKG
B="http://127.0.0.1:8123"; CID=B+"/"; bad=0
def ok(c,t):
    global bad; print("OK    " if c else "FEHLER",t,flush=True); bad+=not c
async def code(s,user):
    async with s.post(B+"/auth/login_flow",json={"client_id":CID,"handler":["homeassistant",None],"redirect_uri":B+"/plauderwerk-anmeldung"}) as r: f=await r.json()
    async with s.post(B+"/auth/login_flow/"+f["flow_id"],json={"client_id":CID,"username":user,"password":"test1234"}) as r: return (await r.json())["result"]
def cast(**x):
    e=" ".join(f"--es {k} {shlex.quote(v)}" for k,v in x.items()); sh(f"logcat -c; am broadcast --receiver-foreground -n {PKG}/.TestReceiver {e}")
def log(word,t=30):
    e=time.time()+t
    while time.time()<e:
        o=sh("logcat -d -s PWTEST AndroidRuntime")
        if word in o: return True
        if "fehler" in o or "FATAL" in o: print(o); return False
        time.sleep(1.5)
    return False
def notes(): 
    o=sh("dumpsys notification --noredact"); return o.split("Notification List:")[-1].split("Snoozed")[0]
async def main():
    async with aiohttp.ClientSession() as s:
        async with s.post(B+"/auth/token",data={"grant_type":"authorization_code","code":await code(s,"anna"),"client_id":CID}) as r: tok=(await r.json())["access_token"]
        w=await s.ws_connect(B+"/api/websocket"); await w.receive_json(); await w.send_json({"type":"auth","access_token":tok}); await w.receive_json(); n=0
        async def cmd(**m):
            nonlocal n; n+=1; await w.send_json({"id":n,**m})
            while True:
                r=await w.receive_json()
                if r.get("id")==n and r["type"]=="result": return r["result"]
        async def sent():
            async with s.get(B+"/fake/send/x") as r: return (await r.json())["sent"]
        ben=[d for d in await cmd(type="ha_chat/devices") if d["name"]=="Ben"][0]
        cast(code=await code(s,"ben")); ok(log("zugang"),"Anmeldung wird verschlüsselt gespeichert")
        t="emu"+str(int(time.time())); cast(token=t); ok(log("angemeldet"),"Handy meldet sich in Home Assistant an")
        conv=[c for c in await cmd(type="ha_chat/conversations") if "Ben" in c["name"] and not c["is_group"]][0]["id"]
        n0=len(await sent()); await cmd(type="ha_chat/send",conversation_id=conv,text="Kommst du zum Essen? Grüße 🍝"); await asyncio.sleep(5.5)
        d=[x["data"] for x in (await sent())[n0:] if x["token"]==t and x["data"]["t"]=="msg"]; ok(len(d)==1,"Ein Signal für dieses Handy")
        cast(**d[0]); ok(log("signal"),"Signal verarbeitet"); o=notes()
        ok("Kommst du zum Essen? Grüße 🍝" in o and "Anna" in o,"Meldung zeigt Absender und Text"); ok("vis=PRIVATE" in o,"Gesperrter Bildschirm zeigt den Text nicht")
        print(re.findall(r'\[\d\] "[^"]*"',o))
        cast(reply="Ja, in 10 Minuten",tag=d[0]["tag"]); ok(log("antwort"),"Antwortfeld ausgelöst"); await asyncio.sleep(3)
        m=(await cmd(type="ha_chat/messages",conversation_id=conv))[-1]; ok(m["text"]=="Ja, in 10 Minuten" and m["sender_name"]=="Ben","Antwort steht im Chat")
        await asyncio.sleep(3); ok(d[0]["tag"] not in notes(),"Meldung verschwindet nach der Antwort")
        cast(**d[0]); log("signal"); cast(t="clear",tag=d[0]["tag"]); log("signal"); ok(d[0]["tag"] not in notes(),"Anderswo gelesen räumt die Meldung weg")
        cast(logout="1"); ok(log("abgemeldet"),"Abmelden"); cast(**d[0]); log("signal"); ok(d[0]["tag"] not in notes(),"Nach dem Abmelden keine Meldung mehr")
    print("ERGEBNIS:",f"{bad} Fehler" if bad else "alles in Ordnung")
asyncio.run(main())
