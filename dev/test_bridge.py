"""Prüft die ganze Kette gegen den Test-Server: Anmelden, Push, Text abholen, Antworten, Abmelden."""
import asyncio, aiohttp, json, urllib.parse as up
B="http://127.0.0.1:8123"; CID=B+"/"; REDIR=B+"/plauderwerk-anmeldung"
def ok(c,t):
    print("OK  " if c else "FEHLER", t)
    if not c: globals().__setitem__("bad",True)
bad=False
async def login(s,user):
    async with s.post(B+"/auth/login_flow",json={"client_id":CID,"handler":["homeassistant",None],"redirect_uri":REDIR}) as r: f=await r.json()
    async with s.post(B+"/auth/login_flow/"+f["flow_id"],json={"client_id":CID,"username":user,"password":"test1234"}) as r: code=(await r.json())["result"]
    async with s.post(B+"/auth/token",data={"grant_type":"authorization_code","code":code,"client_id":CID}) as r: return await r.json()
class WS:
    async def open(self,s,tok):
        self.w=await s.ws_connect(B+"/api/websocket"); await self.w.receive_json(); await self.w.send_json({"type":"auth","access_token":tok}); assert (await self.w.receive_json())["type"]=="auth_ok"; self.n=0; return self
    async def cmd(self,**m):
        self.n+=1; await self.w.send_json({"id":self.n,**m})
        while True:
            r=await self.w.receive_json()
            if r.get("id")==self.n and r["type"]=="result": return r
async def main():
    async with aiohttp.ClientSession() as s:
        a,b=await login(s,"anna"),await login(s,"ben"); A={"Authorization":"Bearer "+a["access_token"]}; Bn={"Authorization":"Bearer "+b["access_token"]}
        wa=await WS().open(s,a["access_token"]); wb=await WS().open(s,b["access_token"])
        ok(True,"Anmeldung mit HA-Adresse als Kennung, ohne eigene Webseite")
        c=(await wb.cmd(type="plauderwerk/config"))["result"]; ok(c["ready"] and "private_key" not in json.dumps(c),"Konfiguration ohne privaten Schlüssel")
        async def reg(tok,dev="geraet-1"):
            async with s.post(B+"/api/mobile_app/registrations",headers=Bn,json={"app_id":"de.hitzler.plauderwerk","app_name":"PlauderWerk","app_version":"1.0","device_name":"PlauderWerk Pixel","device_id":dev,"manufacturer":"Google","model":"Pixel","os_name":"Android","os_version":"16","supports_encryption":False,"app_data":{"push_token":tok,"push_url":c["push_url"]}}) as r: return (await r.json())["webhook_id"]
        w1=await reg("tok1"); w2=await reg("tok2"); devs=[d for d in (await wa.cmd(type="ha_chat/devices"))["result"] if d["name"]=="Ben"][0]["devices"]
        ok(len(devs)==1 and devs[0]["service"],"Neues Push-Token ersetzt die alte Anmeldung: "+str(devs[0]["service"]))
        async def sent():
            async with s.get(B+"/fake/send/x") as r: return (await r.json())["sent"]
        me=(await wb.cmd(type="auth/current_user"))["result"]["id"]
        conv=(await wa.cmd(type="ha_chat/create",members=[me]))["result"]["conversation_id"]
        n0=len(await sent())
        mid=(await wa.cmd(type="ha_chat/send",conversation_id=conv,text="Geheim: Schlüssel liegt unterm Topf"))["result"]["message_id"]
        await asyncio.sleep(5.5); new=(await sent())[n0:]
        sig=[x for x in new if x["data"]["t"]=="msg"]
        ok(len(sig)==1 and sig[0]["token"]=="tok2","Push kommt genau einmal, ans neue Token")
        ok("Geheim" not in json.dumps(new) and "Anna" not in json.dumps(new),"Firebase sieht weder Text noch Namen: "+json.dumps(sig[0]["data"]))
        u=B+"/api/plauderwerk/message/"+sig[0]["data"]["id"]
        async with s.get(u,headers=Bn) as r: p=await r.json(); ok(r.status==200 and "Schlüssel" in p["message"] and p["title"].startswith("Anna"),"App holt Text: "+p["title"])
        async with s.get(u,headers=A) as r: ok(r.status==404,"Anderer Benutzer bekommt den Text nicht")
        async with s.get(u) as r: ok(r.status==401,"Ohne Anmeldung kein Text")
        for body in ({}, {"registration_info":{"webhook_id":"x"},"push_token":"tok2"},{"registration_info":{"webhook_id":w2},"push_token":"falsch"},{"registration_info":{"webhook_id":w1},"push_token":"tok2"}):
            async with s.post(c["push_url"],json=body) as r: ok(r.status in(400,403),f"Gefälschte Meldung abgewiesen ({r.status})")
        act=[x["action"] for x in p["data"]["actions"]]; print(act)
        async with s.post(B+"/api/webhook/"+w2,json={"type":"fire_event","data":{"event_type":"mobile_app_notification_action","event_data":{"action":act[0],"reply_text":"Danke dir"}}}) as r: ok(r.status==200,"Antwort aus der Meldung angenommen")
        await asyncio.sleep(1); m=(await wa.cmd(type="ha_chat/messages",conversation_id=conv))["result"]
        ok(m[-1]["text"]=="Danke dir" and m[-1]["sender_name"]=="Ben","Antwort steht im Chat")
        await wa.cmd(type="ha_chat/send",conversation_id=conv,text="Noch da?"); await asyncio.sleep(5.5)
        n1=len(await sent()); await wb.cmd(type="ha_chat/read",conversation_id=conv); await asyncio.sleep(1)
        cl=(await sent())[n1:]; ok(any(x["data"]["t"]=="clear" for x in cl),"Gelesen räumt die Meldung weg")
        ok((await wa.cmd(type="plauderwerk/unregister",webhook_id=w2))["success"] is False,"Fremder darf das Gerät nicht abmelden")
        ok((await wb.cmd(type="plauderwerk/unregister",webhook_id=w2))["success"],"Abmelden entfernt das Gerät")
        ok(not [d for d in (await wa.cmd(type="ha_chat/devices"))["result"] if d["name"]=="Ben"][0]["devices"],"Kein Gerät übrig")
        await wa.cmd(type="ha_chat/send",conversation_id=conv,text="@Haus wie spät ist es?"); await asyncio.sleep(4)
        m=(await wa.cmd(type="ha_chat/messages",conversation_id=conv))["result"]; print("Haus:",m[-1]["sender_name"],m[-1]["text"])
        for x in (await wa.cmd(type="ha_chat/conversations"))["result"]: print({k:x[k] for k in("id","name","is_group","is_system","personal","unread")})
    print("ERGEBNIS:", "FEHLER" if bad else "alles in Ordnung")
if __name__ == "__main__": asyncio.run(main())
