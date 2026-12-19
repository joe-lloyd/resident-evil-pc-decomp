// guest_context.h - stack switching for 64-bit hosts.
//
// The task scheduler (src/game/TaskScheduler.cpp) runs each task on its own
// stack until the task yields, then resumes it where it left off. On MSVC x86
// that is the original's naked-assembly ESP switch; on 32-bit Linux it is
// ucontext. 64-bit macOS deprecates ucontext and the arm64 implementation is
// not something this port can rely on, so 64-bit builds use this switch: it
// saves exactly the registers the C ABI says a call preserves, so a switch
// looks like an ordinary function call to the code on either side.
//
// It is also how the game's main loop runs on a stack inside the guest
// window (addr32.h), so the address of a local can go into a 4-byte slot.
#pragma once

#include <stddef.h>
#include <stdint.h>

struct GuestContext {
    uintptr_t regs[24];
};

// Save the running context into `from` and continue `to`. Returns when some
// later switch names `from` as its destination.
extern "C" void guest_context_switch(GuestContext* from, GuestContext* to);

// Prepare `ctx` to start `entry` on the stack [stackBase, stackBase+stackSize).
// `entry` must never return; it ends by switching away for good.
void guest_context_init(GuestContext* ctx, void* stackBase, size_t stackSize,
                        void (*entry)(void));
