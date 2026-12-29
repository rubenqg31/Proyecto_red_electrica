cmake_minimum_required(VERSION 3.16)
project(energy_storage CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

add_library(engine
  engine/battery.cpp
  engine/home.cpp
  engine/optimizer.cpp
  engine/strategy.cpp
  engine/water_heater.cpp)
target_include_directories(engine PUBLIC engine)
target_compile_options(engine PRIVATE -Wall -Wextra -Wpedantic)

add_executable(battery_year tools/battery_year.cpp)
target_link_libraries(battery_year engine)

enable_testing()
add_executable(engine_tests tests/engine_tests.cpp)
target_link_libraries(engine_tests engine)
add_test(NAME engine COMMAND engine_tests)
