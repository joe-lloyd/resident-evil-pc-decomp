# Khronos OpenGL headers

`GL/glcorearb.h` and `KHR/khrplatform.h`, unmodified, for the macOS build. The
macOS SDK ships `<OpenGL/gl3.h>`, whose function prototypes clash with the
function-pointer loader in `src/marni/MarniGLFuncs.h`; Linux distributions
ship these two headers, macOS does not.

| File | Source | SHA-256 |
|---|---|---|
| `GL/glcorearb.h` | KhronosGroup/OpenGL-Registry `6af574a14089ccfee87efe230ebcdd8742859813` `api/GL/glcorearb.h` | `65fae555a8b3b5709099837001e0c14228b3e45651e2d0fa2ad22649833921e1` |
| `KHR/khrplatform.h` | KhronosGroup/EGL-Registry `aa39a34729e6d20b0b982e279c351976a5c91075` `api/KHR/khrplatform.h` | `7b1e01aaa7ad8f6fc34b5c7bdf79ebf5189bb09e2c4d2e79fc5d350623d11e83` |

Both are MIT-licensed (see each file's header).
