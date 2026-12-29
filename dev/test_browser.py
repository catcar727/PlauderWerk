"""Prüft Browser-Meldungen gegen den Test-Server. Statt Google nimmt ein eigener kleiner Server die Meldungen an."""
import asyncio, base64, json, os, sys
import aiohttp, http_ece
from aiohttp import web
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import serialization
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_bridge as T
B = T.B; b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
class Browser:
    def __init__(s, n): s.n=n; s.k=ec.generate_private_key(ec.SECP256R1()); s.auth=os.urandom(16); s.got=[]; s.raw=[]; s.gone=False
    def sub(s): return {"browser":"chrome","name":s.n,"subscription":{"endpoint":f"http://127.0.0.1:8300/{s.n}","expirationTime":None,"keys":{"auth":b64(s.auth),"p256dh":b64(s.k.public_key().public_bytes(serialization.Encoding.X962,serialization.PublicFormat.UncompressedPoint))}}}
    async def recv(s, r):
        body=await r.read(); s.raw.append(body)
        if s.gone: return web.Response(status=410)
        s.got.append(json.loads(http_ece.decrypt(body,private_key=s.k,auth_secret=s.auth,version="aes128gcm"))); return web.Response(status=201)
async def main():
    ok=T.ok; br={n:Browser(n) for n in ("ben-pc","ben-laptop","anna-pc")}
    app=web.Application(); app.router.add_post("/{n}",lambda r: br[r.match_info["n"]].recv(r)); run=web.AppRunner(app); await run.setup(); await web.TCPSite(run,"127.0.0.1",8300).start()
    async with aiohttp.ClientSession() as s:
        a,b=await T.login(s,"anna"),await T.login(s,"ben"); H={"Authorization":"Bearer "+a["access_token"]}
        wa,wb=await T.WS().open(s,a["access_token"]),await T.WS().open(s,b["access_token"])
        async def post(p,j,h=H):
            async with s.post(B+p,headers=h,json=j) as r: return r.status, await r.json()
        ent=(await wa.cmd(type="config_entries/get"))["result"]
        if not [e for e in ent if e["domain"]=="html5"]:
            f=(await post("/api/config/config_entries/flow",{"handler":"html5"}))[1]; f=(await post("/api/config/config_entries/flow/"+f["flow_id"],{"vapid_email":"test@example.com"}))[1]; print("html5:",f.get("type"))
        pw=[e for e in ent if e["domain"]=="plauderwerk"][0]["entry_id"]
        for x in br.values(): await post("/api/notify.html5",x.sub())
        hid=[e for e in (await wa.cmd(type="config_entries/get"))["result"] if e["domain"]=="html5"][0]["entry_id"]; await post(f"/api/config/config_entries/entry/{hid}/reload",{}); await asyncio.sleep(1)
        reg=(await wa.cmd(type="config/entity_registry/list"))["result"]; E={n:next(e["entity_id"] for e in reg if e["platform"]=="html5" and e["entity_id"].startswith("notify.") and n in e["unique_id"]) for n in br}; print(E)
        async def options(d):
            f=(await post("/api/config/config_entries/options/flow",{"handler":pw}))[1]; f=(await post("/api/config/config_entries/options/flow/"+f["flow_id"],{"next_step_id":"browsers"}))[1]; r=(await post("/api/config/config_entries/options/flow/"+f["flow_id"],d))[1]; await asyncio.sleep(1.5); return f,r
        async def devs(n): return [x for x in [d for d in (await wa.cmd(type="ha_chat/devices"))["result"] if d["name"]==n][0]["devices"] if x["os"]=="Browser"]
        f,r=await options({"Ben":[E["ben-pc"]],"Anna":[E["ben-pc"]]}); ok(r.get("errors")=={"base":"browser_twice"},"Ein Browser für zwei Personen wird abgelehnt: "+str([x["name"] for x in f["data_schema"]]))
        await options({"Ben":[E["ben-pc"],E["ben-laptop"]],"Anna":[E["anna-pc"]]}); d=await devs("Ben"); ok(len(d)==1 and d[0]["service"] and d[0]["push"],"HA Chat kennt Bens Browser: "+str(d))
        ben=(await wb.cmd(type="auth/current_user"))["result"]["id"]
        conv=(await wa.cmd(type="ha_chat/create",members=[ben]))["result"]["conversation_id"]; await wb.cmd(type="ha_chat/read",conversation_id=conv); await asyncio.sleep(1)
        for x in br.values(): x.got.clear(); x.raw.clear()
        send=lambda t: wa.cmd(type="ha_chat/send",conversation_id=conv,text=t)
        await send("Geheim: Topf"); await asyncio.sleep(5.5); g=br["ben-pc"].got
        ok(len(g)==1 and g[0]["body"]=="Geheim: Topf" and g[0]["title"].startswith("Anna"),"Meldung kommt genau einmal: "+json.dumps({k:v for k,v in (g or [{}])[0].items() if k!="data"},ensure_ascii=False))
        ok(len(br["ben-laptop"].got)==1 and not br["anna-pc"].got,"Beide Browser von Ben, nichts bei Anna")
        ok(b"Geheim" not in b"".join(br["ben-pc"].raw),"Text ist unterwegs verschlüsselt")
        ok(g and g[0]["data"]["url"].startswith("/") and f"ha_chat={conv}" in g[0]["data"]["url"],"Klick führt in den Chat: "+str(g and g[0]["data"]["url"]))
        await wb.cmd(type="ha_chat/read",conversation_id=conv); await asyncio.sleep(1); ok(len(g)==2 and g[1].get("dismiss") is True and g[1]["tag"]==g[0]["tag"],"Gelesen räumt die Meldung im Browser weg")
        await wb.cmd(type="ha_chat/read",conversation_id=conv); await asyncio.sleep(.8); ok(len(g)==2,"Ohne sichtbare Meldung kein leeres Signal")
        br["ben-laptop"].gone=True; await send("Nummer zwei"); await asyncio.sleep(5.5); ok(len(g)==3 and g[2]["body"]=="Nummer zwei","Abgelaufener Browser hält die anderen nicht auf")
        await post(f"/api/config/config_entries/entry/{pw}/reload",{}); await asyncio.sleep(1.5); d2=await devs("Ben"); ok(len(d2)==1 and d2[0]["service"]==d[0]["service"],"Neu laden legt kein zweites Gerät an")
        pre=len((await wa.cmd(type="config_entries/get"))["result"]); await options({}); ok(not await devs("Ben") and len((await wa.cmd(type="config_entries/get"))["result"])==pre-2,"Abwählen entfernt die Geräte wieder")
        n=len(g); await send("Nummer drei"); await asyncio.sleep(5.5); ok(len(g)==n,"Danach keine Meldung mehr")
        dt=[p for p in (await wa.cmd(type="person/list"))["result"]["storage"] if any("browser" in t for t in p["device_trackers"])]; ok(not dt,"Keine Reste an den Personen")
    await run.cleanup(); print("ERGEBNIS:","FEHLER" if T.bad else "alles in Ordnung")
if __name__ == "__main__": asyncio.run(main())
