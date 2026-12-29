#!/bin/bash
# Startet den Test-Server. Beenden: kill $(cat ~/hatest/hass.pid)
cd ~/hatest; nohup v/bin/hass -c config > hass.log 2>&1 & echo $! > ~/hatest/hass.pid
for i in $(seq 60); do curl -s -m 3 -o /dev/null --noproxy 127.0.0.1 http://127.0.0.1:8123/manifest.json && break; sleep 1; done
