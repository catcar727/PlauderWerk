"""Prüft „Meine Ablage“ im Server: anlegen, nur einmal, unsichtbar für andere, Weiterleiten samt Datei."""
import asyncio, os, sys
import aiohttp
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_bridge as T
B=T.B; ok=T.ok
async def main():
    async with aiohttp.ClientSession() as s:
        a,b=await T.login(s,"anna"),await T.login(s,"ben"); Ha={"Authorization":"Bearer "+a["access_token"]}
        wa,wa2,wb=[await T.WS().open(s,x["access_token"]) for x in(a,a,b)]
        async def own(w): return (await w.cmd(type="plauderwerk/self_chat"))
        r1,r2=await asyncio.gather(own(wa),own(wa2)); ok(r1["success"] and r2["success"],"Anlegen: "+str(r1.get("error") or r2.get("error") or "")); c=r1["result"]["conversation"]
        me=(await wa.cmd(type="auth/current_user"))["result"]["id"]; ben=(await wb.cmd(type="auth/current_user"))["result"]["id"]
        ok(c["id"]==r2["result"]["conversation"]["id"]==(await own(wa))["result"]["conversation"]["id"],"Gleichzeitig und wiederholt gefragt: nur ein Chat")
        ok(not c["is_group"] and c["other_id"]==me and len(c["members"])==1,"Einzelchat nur mit Anna")
        cb=(await own(wb))["result"]["conversation"]; ids=lambda r:[x["id"] for x in r["result"]]
        ok(cb["id"]!=c["id"] and c["id"] not in ids(await wb.cmd(type="ha_chat/conversations")),"Ben hat seine eigene und sieht Annas nicht")
        ok(not (await wb.cmd(type="ha_chat/messages",conversation_id=c["id"]))["success"] and not (await wb.cmd(type="ha_chat/send",conversation_id=c["id"],text="x"))["success"],"Ben kann dort nicht lesen und nicht schreiben")
        ok((await wa.cmd(type="ha_chat/send",conversation_id=c["id"],text="Notiz"))["success"],"Anna schreibt sich selbst")
        d=(await wa.cmd(type="ha_chat/create",members=[ben]))["result"]["conversation_id"]; ok(d!=c["id"],"Chat mit Ben bleibt ein anderer")
        f=aiohttp.FormData(); f.add_field("conversation_id",str(d)); f.add_field("file","Liste",filename="Einkauf.txt",content_type="text/plain")
        async with s.post(B+"/api/ha_chat/upload",headers=Ha,data=f) as r: att=(await r.json())["id"]
        await wa.cmd(type="ha_chat/send",conversation_id=d,text="Schau",attachment_id=att); m=(await wa.cmd(type="ha_chat/messages",conversation_id=d))["result"][-1]
        r=await wb.cmd(type="ha_chat/forward",message_id=m["id"],conversation_ids=[cb["id"]]); ok(r["result"]["count"]==1,"Ben übernimmt Annas Nachricht")
        await wa.cmd(type="ha_chat/delete_conversation",conversation_id=d)
        x=(await wb.cmd(type="ha_chat/messages",conversation_id=cb["id"]))["result"][-1]; ok(x["text"]=="Schau" and x["attachment"]["filename"]=="Einkauf.txt","Text und Datei sind da")
        async with s.get(B+x["attachment"]["url"]) as r: ok(r.status==200 and await r.read()==b"Liste","Datei bleibt, auch wenn der andere Chat gelöscht ist")
        l=[y for y in (await wb.cmd(type="ha_chat/conversations"))["result"] if y["id"]==cb["id"]][0]; ok(l["unread"]==0,"Eigenes zählt nicht als ungelesen")
        for w,i in((wa,c["id"]),(wb,cb["id"])): await w.cmd(type="ha_chat/delete_conversation",conversation_id=i)
        n=(await own(wa))["result"]["conversation"]; ok(n["id"]!=c["id"] and n["last_message"] is None,"Nach dem Leeren entsteht eine neue, leere Ablage")
    print("ERGEBNIS:","FEHLER" if T.bad else "alles in Ordnung")
if __name__=="__main__": asyncio.run(main())
