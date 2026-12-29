"""Steuert die App auf dem simulierten Handy über adb und die WebView-Schnittstelle."""
import asyncio, aiohttp, json, subprocess, sys, os
ADB=os.path.expanduser("~/android/platform-tools/adb"); PKG="de.hitzler.plauderwerk"
def adb(*a,t=60): return subprocess.run([ADB,*a],capture_output=True,text=True,timeout=t).stdout
def sh(c,t=60): return adb("shell",c,t=t)
class Page:
    def __init__(s,ws): s.ws=ws; s.n=0
    async def js(s,code,t=40):
        s.n+=1; await s.ws.send_json({"id":s.n,"method":"Runtime.evaluate","params":{"expression":code,"awaitPromise":True,"returnByValue":True}})
        while True:
            r=await asyncio.wait_for(s.ws.receive_json(),t)
            if r.get("id")==s.n:
                if "exceptionDetails" in r["result"]: raise Exception(json.dumps(r["result"]["exceptionDetails"])[:500])
                return r["result"]["result"].get("value")
    async def until(s,code,t=60):
        for _ in range(int(t/1.5)):
            v=await s.js(code)
            if v: return v
            await asyncio.sleep(1.5)
        raise Exception("Zeit abgelaufen: "+code)
async def page(sess,match,t=60):
    for _ in range(int(t/2)):
        pid=sh(f"pidof {PKG}").strip()
        if pid:
            adb("forward","tcp:9333",f"localabstract:webview_devtools_remote_{pid}")
            try:
                async with sess.get("http://127.0.0.1:9333/json",timeout=aiohttp.ClientTimeout(total=8)) as r:
                    for p in await r.json(content_type=None):
                        if match in p["url"]: return Page(await sess.ws_connect(p["webSocketDebuggerUrl"],max_msg_size=0))
            except (aiohttp.ClientError,TimeoutError,ValueError): pass
        await asyncio.sleep(2)
    raise Exception("Ansicht nicht gefunden: "+match)
