# macos.cmake - the native macOS target (included from CMakeLists.txt).
#
# One architecture per build directory: arm64 (Apple Silicon, the target) or
# x86_64 (Intel; used to run the non-graphical tests on an Intel Mac).
# Dependencies come from tools/macos/build_deps.sh, built into
# build/macos-deps/<arch>; nothing is taken from Homebrew or the system.
list(LENGTH CMAKE_OSX_ARCHITECTURES RE1_ARCH_COUNT)
if(NOT RE1_ARCH_COUNT EQUAL 1)
    message(FATAL_ERROR "Build one architecture per directory: -DCMAKE_OSX_ARCHITECTURES=arm64")
endif()

set(RE1_MACOS_DEPS "${CMAKE_SOURCE_DIR}/build/macos-deps/${CMAKE_OSX_ARCHITECTURES}"
    CACHE PATH "Prefix built by tools/macos/build_deps.sh")
set(RE1_SDL_DYLIB "${RE1_MACOS_DEPS}/lib/libSDL2-2.0.0.dylib")
foreach(dep "${RE1_SDL_DYLIB}" "${RE1_MACOS_DEPS}/lib/libavcodec.a")
    if(NOT EXISTS "${dep}")
        message(FATAL_ERROR "${dep} is missing. Run: bash tools/macos/build_deps.sh ${CMAKE_OSX_ARCHITECTURES}")
    endif()
endforeach()

# Everything except the entry point, shared by the app and the tests.
add_library(re1_game OBJECT
    ${RE1_SOURCES}
    ${RE1_SDL_BACKEND_SOURCES}
    src/platform/macos/process.cpp
    src/platform/macos/guest_memory.cpp
    src/platform/guest_context.cpp
)
target_include_directories(re1_game PUBLIC
    src
    ${RE1_MACOS_DEPS}/include
    src/third_party/khronos)
# -fno-strict-aliasing and -fwrapv: the decompiled code type-puns memory and
# relies on 32-bit wrap-around the way the original x86 code did; neither flag
# changes a well-defined program, they only stop clang optimising on the
# assumption that it does neither. -w as in the Linux build.
# The prefix maps keep this machine's paths out of the binaries: __FILE__ in
# the guest-address checks reads "src/game/...", not an absolute path.
set(RE1_MACOS_CFLAGS -fno-strict-aliasing -fwrapv
    "-fmacro-prefix-map=${CMAKE_SOURCE_DIR}/=" "-ffile-prefix-map=${CMAKE_SOURCE_DIR}/=")
target_compile_options(re1_game PUBLIC ${RE1_MACOS_CFLAGS} -w)

set(RE1_MACOS_LIBS
    "${RE1_SDL_DYLIB}"
    "${RE1_MACOS_DEPS}/lib/libavformat.a"
    "${RE1_MACOS_DEPS}/lib/libavcodec.a"
    "${RE1_MACOS_DEPS}/lib/libswresample.a"
    "${RE1_MACOS_DEPS}/lib/libavutil.a"
    "-framework CoreFoundation" "-framework CoreVideo" "-framework CoreMedia"
    m)

# ---------------------------------------------------------------------------
# The app: ResidentEvil.app, SDL2 embedded under Contents/Frameworks.
# ---------------------------------------------------------------------------
add_executable(residentevil MACOSX_BUNDLE
    $<TARGET_OBJECTS:re1_game>
    src/platform/macos/main.cpp)
target_include_directories(residentevil PRIVATE
    src ${RE1_MACOS_DEPS}/include src/third_party/khronos)
target_compile_options(residentevil PRIVATE ${RE1_MACOS_CFLAGS} -w)
target_link_libraries(residentevil PRIVATE ${RE1_MACOS_LIBS})
set_target_properties(residentevil PROPERTIES
    OUTPUT_NAME "ResidentEvil"
    MACOSX_BUNDLE_INFO_PLIST "${CMAKE_CURRENT_SOURCE_DIR}/src/platform/macos/Info.plist.in"
    BUILD_WITH_INSTALL_RPATH TRUE
    INSTALL_RPATH "@executable_path/../Frameworks")

file(READ "${CMAKE_CURRENT_SOURCE_DIR}/src/Version.h" RE1_VERSION_H)
string(REGEX MATCH "[0-9]+\\.[0-9]+\\.[0-9]+" RE1_VERSION "${RE1_VERSION_H}")
set(MACOSX_BUNDLE_BUNDLE_VERSION "${RE1_VERSION}")
set(MACOSX_BUNDLE_SHORT_VERSION_STRING "${RE1_VERSION}")

add_custom_command(TARGET residentevil POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E make_directory "$<TARGET_BUNDLE_CONTENT_DIR:residentevil>/Frameworks"
    COMMAND ${CMAKE_COMMAND} -E copy "${RE1_SDL_DYLIB}" "$<TARGET_BUNDLE_CONTENT_DIR:residentevil>/Frameworks/"
    COMMAND codesign --force --sign - --timestamp=none
            "$<TARGET_BUNDLE_CONTENT_DIR:residentevil>/Frameworks/libSDL2-2.0.0.dylib"
    COMMAND codesign --force --sign - --timestamp=none "$<TARGET_BUNDLE_DIR:residentevil>"
    COMMENT "Embedding SDL2 and ad-hoc signing ResidentEvil.app"
    VERBATIM)

# ---------------------------------------------------------------------------
# Tests: the game's own code, no window. Run build/<dir>/re1_tests.
# ---------------------------------------------------------------------------
add_executable(re1_tests
    $<TARGET_OBJECTS:re1_game>
    tests/macos/test_main.cpp
    tests/macos/test_addr32.cpp
    tests/macos/test_layout.cpp
    tests/macos/test_scheduler.cpp
    tests/macos/test_save.cpp
    tests/macos/test_rdt.cpp
    tests/macos/test_test_link.cpp
    tests/macos/test_testmode.cpp
    tests/macos/test_marni3d.cpp)
target_include_directories(re1_tests PRIVATE
    src tests/macos ${RE1_MACOS_DEPS}/include src/third_party/khronos)
target_compile_options(re1_tests PRIVATE ${RE1_MACOS_CFLAGS})
target_link_libraries(re1_tests PRIVATE ${RE1_MACOS_LIBS})
# SDL2 comes from the app beside it, in the build tree and in a kit alike.
set_target_properties(re1_tests PROPERTIES BUILD_WITH_INSTALL_RPATH TRUE
    INSTALL_RPATH "@executable_path/ResidentEvil.app/Contents/Frameworks")
add_dependencies(re1_tests residentevil)
