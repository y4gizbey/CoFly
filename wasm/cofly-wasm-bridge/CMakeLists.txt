cmake_minimum_required(VERSION 3.20)
project(cofly_wasm_bridge LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# MSFS 2020 / 2024 SDK WASM toolchain yolu (MSFS_SDK ortam değişkeninden okunur)
if(DEFINED ENV{MSFS_SDK})
    set(MSFS_SDK_DIR "$ENV{MSFS_SDK}")
else()
    set(MSFS_SDK_DIR "C:/MSFS 2024 SDK")
endif()

add_executable(cofly-wasm-bridge.wasm src/cofly_wasm_bridge.cpp)

target_include_directories(cofly-wasm-bridge.wasm PRIVATE
    "${MSFS_SDK_DIR}/WASM/include"
    "${MSFS_SDK_DIR}/SimConnect SDK/include"
)

target_compile_definitions(cofly-wasm-bridge.wasm PRIVATE
    COFLY_WASM_VERSION="0.1.0"
    COFLY_ENABLE_MSFS2024_INPUT_EVENTS=1
)
