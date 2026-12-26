#!/bin/zsh
# 더블클릭하면 셀렉 화면이 열려요. 끝낼 때는 이 터미널 창을 닫으면 돼요.
cd "$(dirname "$0")"
(sleep 1; open "http://localhost:8790") &
/usr/bin/python3 tools/server.py 8790
