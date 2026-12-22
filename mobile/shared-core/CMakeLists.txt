cmake_minimum_required(VERSION 3.22.1)
project(sentinels_shared_core LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(sentinels_core INTERFACE)
target_include_directories(sentinels_core INTERFACE ${CMAKE_CURRENT_SOURCE_DIR})

# Android 16 KB page-size alignment flag (Google Play Target SDK 35 requirement)
if(ANDROID)
  target_link_options(sentinels_core INTERFACE "-Wl,-z,max-page-size=16384")
  add_library(sentinels_jni SHARED
    ../android/app/src/main/cpp/sentinels_jni.cpp
  )
  target_link_libraries(sentinels_jni PRIVATE sentinels_core)
else()
  enable_testing()
  add_executable(sentinels_golden_tests tests/golden_parity_test.cpp)
  target_link_libraries(sentinels_golden_tests PRIVATE sentinels_core)
  add_test(NAME GoldenParityTests COMMAND sentinels_golden_tests)
endif()
