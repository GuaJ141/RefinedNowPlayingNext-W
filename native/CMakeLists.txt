cmake_minimum_required(VERSION 3.15)
project(rnp_wasapi_visualizer LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_library(wasapi_visualizer SHARED
    wasapi_visualizer.cpp
    betterncm_plugin.h
)

target_link_libraries(wasapi_visualizer PRIVATE
    ole32
    avrt
)

set_target_properties(wasapi_visualizer PROPERTIES
    PREFIX ""
    OUTPUT_NAME "wasapi_visualizer"
)
