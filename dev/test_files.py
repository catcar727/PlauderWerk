"""Prüft den Dateibereich gegen den Test-Server: Zugriff, Ordner, Ablegen aus dem Chat, Hochladen, Ausbruchsversuche."""
import asyncio, base64, os, sys, tempfile, pathlib
import aiohttp
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_bridge as T
B=T.B; ok=T.ok
async def main():
    async with aiohttp.ClientSession() as s:
        a,b=await T.login(s,"anna"),await T.login(s,"ben"); Ha,Hb=[{"Authorization":"Bearer "+x["access_token"]} for x in(a,b)]
        wa,wb=await T.WS().open(s,a["access_token"]),await T.WS().open(s,b["access_token"]); X="t"+os.urandom(3).hex()
        async def f(w,cmd,area,path="",**k): return await w.cmd(type="plauderwerk/files/"+cmd,area=area,path=path,**k)
        names=lambda r:[e["name"] for e in r["result"]["entries"]]; code=lambda r:(r.get("error") or {}).get("code")
        async def up(H,area,path,name,data,url="/api/plauderwerk/files"):
            d=aiohttp.FormData(quote_fields=False); d.add_field("area",area); d.add_field("path",path); d.add_field("file",data,filename=name,content_type="text/plain")
            async with s.post(B+url,headers=H,data=d) as r: return r.status, (await r.json() if "json" in r.content_type else None)
        async def get(u,H=None):
            async with s.get(B+u,headers=H or {}) as r: return r.status, await r.read(), r.headers
        r=await f(wa,"mkdir","all",name=X); ok(r["success"],"Ordner anlegen: "+str(r.get("result") or r.get("error"))); ok(X in names(await f(wb,"list","all")),"Ben sieht den gemeinsamen Ordner")
        ok(code(await f(wa,"mkdir","all",name=X))=="exists","Doppelter Ordner wird abgelehnt")
        await f(wa,"mkdir","me",name=X); ok(X not in names(await f(wb,"list","me")),"Annas eigener Bereich ist für Ben unsichtbar")
        st,j=await up(Ha,"me",X,"Rechnung: März?.txt","Hallo"); ok(st==200 and j["id"]=="Rechnung_ März_.txt","Hochladen, Name passt auch für Windows: "+str(j))
        st,j=await up(Ha,"me",X,"Rechnung: März?.txt","Zwei"); ok(j["id"]=="Rechnung_ März_ (2).txt","Gleicher Name überschreibt nichts: "+str(j))
        u=(await f(wa,"url","me",X+"/Rechnung_ März_.txt"))["result"]["url"]; st,body,h=await get(u); ok(st==200 and body==b"Hallo" and "attachment" in h["Content-Disposition"],"Laden über die unterschriebene Adresse")
        st,_,_=await get(u.split("?")[0]); ok(st==401,"Ohne Unterschrift kein Zugriff"); st,_,_=await get(u.split("?")[0],Hb); ok(st==404,"Ben kommt mit Annas Adresse an seinen eigenen Bereich, nicht an ihren")
        for p in("..","../..","../Ben",X+"/../../..","..\\x","/etc","/../../configuration.yaml",".storage","a\x00b"):
            r=await f(wa,"list","me",p); ok(not r["success"],"Ausbruch per Liste geht nicht: "+repr(p))
        for p in("../../configuration.yaml","../../.storage/auth","/etc/passwd"):
            st,_,_=await get("/api/plauderwerk/file/"+base64.urlsafe_b64encode(("me/"+p).encode()).decode().rstrip("="),Ha); ok(st==404,"Ausbruch per Laden geht nicht: "+p)
        st,_=await up(Ha,"me","../..","x.txt","x"); ok(st==409,"Ausbruch per Hochladen geht nicht"); st,j=await up(Ha,"me",X,"../../boese.txt","x"); ok(st==200 and "/" not in j["id"] and not j["id"].startswith("."),"Dateiname mit Weg wird entschärft: "+str(j))
        st,_=await up({}, "me","","x.txt","x"); ok(st==401,"Hochladen nur mit Anmeldung"); st,_=await up(Ha,"alle","","x.txt","x"); ok(st==400,"Unbekannter Bereich wird abgelehnt")
        ben=(await wb.cmd(type="auth/current_user"))["result"]["id"]; conv=(await wa.cmd(type="ha_chat/create",members=[ben]))["result"]["conversation_id"]
        d=aiohttp.FormData(); d.add_field("conversation_id",str(conv)); d.add_field("file","Liste",filename="Einkauf.txt",content_type="text/plain")
        async with s.post(B+"/api/ha_chat/upload",headers=Ha,data=d) as r: att=(await r.json())["id"]
        await wa.cmd(type="ha_chat/send",conversation_id=conv,text="",attachment_id=att)
        r=await f(wb,"keep","all",X,attachment_id=att); ok(r.get("result")=={"name":"Einkauf.txt"},"Ben legt den Anhang im gemeinsamen Ordner ab: "+str(r.get("error") or ""))
        w3=await T.WS().open(s,(await T.login(s,"clara"))["access_token"]); ok(code(await f(w3,"keep","me",attachment_id=att))=="not_found","Clara ist nicht im Chat und kommt nicht an den Anhang")
        r=await f(wa,"rename","all",X+"/Einkauf.txt",name="Liste"); ok(r["result"]["name"]=="Liste.txt","Umbenennen behält die Endung"); ok(code(await f(wa,"rename","all",X+"/Liste.txt",name="..."))=="name" ,"Leerer Name wird abgelehnt")
        await f(wa,"mkdir","all",X,name="Innen"); ok(code(await f(wa,"move","all",X,to_area="all",to_path=X+"/Innen"))=="into_itself","Ordner nicht in sich selbst")
        r=await f(wa,"move","all",X+"/Liste.txt",to_area="me",to_path=X); ok(r["success"] and "Liste.txt" in names(await f(wa,"list","me",X)) and "Liste.txt" not in names(await f(wa,"list","all",X)),"Verschieben in den eigenen Bereich")
        ok(code(await f(wa,"delete","me",X))=="not_empty" and code(await f(wa,"delete","me",""))=="not_found","Voller Ordner braucht Bestätigung, ganzer Bereich ist nicht löschbar")
        st,_=await up(Ha,"me",X,"gross.bin",b"0"*(101*1024*1024)); ok(st==413,"Über 100 MB wird abgelehnt"); ok("gross.bin" not in names(await f(wa,"list","me",X)),"und hinterlässt nichts")
        cfg=pathlib.Path(os.path.expanduser("~/hatest/config")); rest=[str(p) for root in(cfg/"plauderwerk_dateien",pathlib.Path("/share/PlauderWerk")) if root.exists() for p in root.rglob(".plauderwerk-*")]; ok(not rest,"Keine halben Dateien: "+str(rest))
        root=next(p for p in(pathlib.Path("/share/PlauderWerk"),cfg/"plauderwerk_dateien") if p.exists()); print("Ablage:",sorted(p.name for p in root.iterdir()))
        link=root/"Anna"/"raus"; link.symlink_to("/etc"); r=await f(wa,"list","me","raus"); ok(not r["success"] and "raus" not in names(await f(wa,"list","me")),"Verknüpfung nach draußen wird nicht verfolgt"); link.unlink()
        await wa.cmd(type="ha_chat/delete_conversation",conversation_id=conv); ok("Liste.txt" in names(await f(wa,"list","me",X)),"Abgelegtes bleibt, wenn der Chat gelöscht wird")
        ok((await f(wa,"delete","me",X,recursive=True))["success"] and (await f(wa,"delete","all",X,recursive=True))["success"] and X not in names(await f(wb,"list","all")),"Löschen mit Inhalt")
        ent=[e for e in (await wa.cmd(type="config_entries/get"))["result"] if e["domain"]=="plauderwerk"][0]["entry_id"]
        async def post(p,j):
            async with s.post(B+p,headers=Ha,json=j) as r: return await r.json()
        async def setdir(d):
            g=await post("/api/config/config_entries/options/flow",{"handler":ent}); g=await post("/api/config/config_entries/options/flow/"+g["flow_id"],{"next_step_id":"files"}); r=await post("/api/config/config_entries/options/flow/"+g["flow_id"],{"files_dir":d}); await asyncio.sleep(1); return r
        ok((await setdir("/etc/x")).get("errors")=={"base":"folder_not_allowed"} and (await setdir("/share/../etc")).get("errors")=={"base":"folder_not_allowed"},"Fremde Speicherorte werden abgelehnt")
        ok((await setdir("/share/gibtsnicht/PlauderWerk")).get("errors")=={"base":"folder_not_writable"},"Fehlendes Netzlaufwerk wird erkannt")
        nas=pathlib.Path("/share/testnas"); nas.mkdir(parents=True,exist_ok=True); r=await setdir("/share/testnas/PlauderWerk"); ok(r.get("type")=="create_entry","Anderer Speicherort: "+str(r.get("errors")))
        await f(wa,"mkdir","all",name="Neu"); ok((nas/"PlauderWerk/Gemeinsam/Neu").is_dir(),"Ordner landet am neuen Ort")
        nas.rename("/share/weg"); r=await f(wa,"list","all"); ok(code(r)=="storage","Netzlaufwerk weg: "+str(r.get("error"))); ok(not nas.exists(),"und es wird nichts woanders angelegt")
        import shutil; shutil.rmtree("/share/weg"); await setdir("/share/PlauderWerk")
    print("ERGEBNIS:","FEHLER" if T.bad else "alles in Ordnung")
if __name__=="__main__": asyncio.run(main())
