#!/bin/sh
# Compiles the engine to WebAssembly and writes docs/engine.js.
# Needs Emscripten: https://emscripten.org/docs/getting_started/downloads.html
set -e
cd "$(dirname "$0")/.."
em++ -std=c++17 -O3 -fexceptions -Iengine \
  engine/battery.cpp engine/optimizer.cpp engine/strategy.cpp engine/water_heater.cpp engine/home.cpp \
  web/battery_api.cpp web/heater_api.cpp web/home_api.cpp \
  -sSINGLE_FILE -sALLOW_MEMORY_GROWTH -sMODULARIZE -sEXPORT_NAME=createEngine \
  -sENVIRONMENT=worker,node \
  -sEXPORTED_FUNCTIONS=_plan_battery,_compare_heater,_compare_home,_malloc,_free \
  -sEXPORTED_RUNTIME_METHODS=HEAPF64,HEAP32 \
  -o docs/engine.js
