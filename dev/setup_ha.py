"""Richtet den lokalen Test-Server ein: Benutzer Anna und Ben, HA Chat, Push-Brücke. Nur Testdaten."""
import asyncio, json, aiohttp, sys
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives import serialization
B="http://127.0.0.1:8123"; CID=B+"/"
def account(mail="push@plauder-test.iam.gserviceaccount.com", project="plauder-test"):
    k=rsa.generate_private_key(public_exponent=65537,key_size=2048)
    pem=k.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()).decode()
    return json.dumps({"type":"service_account","project_id":project,"client_email":mail,"private_key":pem})
def services(pkg="de.hitzler.plauderwerk"):
    return json.dumps({"project_info":{"project_id":"plauder-test","project_number":"123456789012"},"client":[{"client_info":{"mobilesdk_app_id":"1:123456789012:android:abcdef1234567890","android_client_info":{"package_name":pkg}},"api_key":[{"current_key":"AIzaSyTESTTESTTESTTESTTESTTESTTESTTEST0"}]}]})
async def main():
    async with aiohttp.ClientSession() as s:
        async def token(code):
            async with s.post(B+"/auth/token",data={"grant_type":"authorization_code","code":code,"client_id":CID}) as r: return await r.json()
        async with s.post(B+"/api/onboarding/users",json={"client_id":CID,"name":"Anna","username":"anna","password":"test1234","language":"de"}) as r: a=await token((await r.json())["auth_code"])
        H={"Authorization":"Bearer "+a["access_token"]}
        for st in("core_config","analytics"): await s.post(B+f"/api/onboarding/{st}",headers=H,json={})
        await s.post(B+"/api/onboarding/integration",headers=H,json={"client_id":CID,"redirect_uri":CID})
        ws=await s.ws_connect(B+"/api/websocket"); await ws.receive_json(); await ws.send_json({"type":"auth","access_token":a["access_token"]}); await ws.receive_json()
        n=0
        async def cmd(**m):
            nonlocal n; n+=1; await ws.send_json({"id":n,**m})
            while True:
                r=await ws.receive_json()
                if r.get("id")==n: return r
        users=[]
        for name in("Ben","Clara"):
            u=(await cmd(type="config/auth/create",name=name,group_ids=["system-users"]))["result"]["user"]["id"]
            await cmd(type="config/auth_provider/homeassistant/create",user_id=u,username=name.lower(),password="test1234"); users.append(u)
            await cmd(type="person/create",name=name,user_id=u,device_trackers=[])
        me=(await cmd(type="auth/current_user"))["result"]["id"]
        async def flow(h,*steps):
            async with s.post(B+"/api/config/config_entries/flow",headers=H,json={"handler":h}) as r: f=await r.json()
            for data in steps:
                d=data(f) if callable(data) else data
                async with s.post(B+"/api/config/config_entries/flow/"+f["flow_id"],headers=H,json=d) as r: f=await r.json()
                print(h,f.get("type"),f.get("step_id"),f.get("errors"),f.get("title"))
            return f
        f=await flow("ha_chat"); print(json.dumps(f)[:1500])
        await s.post(B+"/api/config/config_entries/flow/"+f["flow_id"],headers=H,json={"users":[me,*users],"push_enabled":True,"retention_days":90,"dashboard_path":"/lovelace"})
        async def up(txt):
            fd=aiohttp.FormData(); fd.add_field("file",txt.encode(),filename="x.json",content_type="application/json")
            async with s.post(B+"/api/file_upload",headers=H,data=fd) as r: return (await r.json())["file_id"]
        async with s.post(B+"/api/config/config_entries/flow",headers=H,json={"handler":"plauderwerk"}) as r: f=await r.json()
        for label,sv,ac in(("falsches paket",services("x.y"),account()),("kaputt","{",account()),("projekt",services(),account(project="anders")),("abgelehnt",services(),account("abgelehnt@x")),("vertauscht-ok",account(),services())):
            async with s.post(B+"/api/config/config_entries/flow/"+f["flow_id"],headers=H,json={"services_file":await up(sv),"account_file":await up(ac)}) as r: g=await r.json()
            print(label,"->",g.get("type"),g.get("errors"),g.get("title"))
        await ws.close()
asyncio.run(main())
