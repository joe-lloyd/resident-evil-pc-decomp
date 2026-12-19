// guest_context.cpp - callee-saved register switch (arm64, x86_64).
// See guest_context.h.
#include "guest_context.h"

#include <string.h>

#if defined(__aarch64__)

// AAPCS64 (and Apple's variant of it) preserves x19-x28, the frame pointer
// x29, the link register x30, sp and the low 64 bits of v8-v15 (d8-d15). x18
// is the platform register on Apple targets and is never touched.
// Layout of GuestContext::regs:
//   [0..9] x19-x28  [10] x29  [11] x30  [12] sp  [13..20] d8-d15
extern "C" __attribute__((naked)) void guest_context_switch(GuestContext*, GuestContext*)
{
    __asm__ volatile(
        "stp x19, x20, [x0, #0]\n"
        "stp x21, x22, [x0, #16]\n"
        "stp x23, x24, [x0, #32]\n"
        "stp x25, x26, [x0, #48]\n"
        "stp x27, x28, [x0, #64]\n"
        "stp x29, x30, [x0, #80]\n"
        "mov x9, sp\n"
        "str x9, [x0, #96]\n"
        "stp d8, d9, [x0, #104]\n"
        "stp d10, d11, [x0, #120]\n"
        "stp d12, d13, [x0, #136]\n"
        "stp d14, d15, [x0, #152]\n"
        "ldp x19, x20, [x1, #0]\n"
        "ldp x21, x22, [x1, #16]\n"
        "ldp x23, x24, [x1, #32]\n"
        "ldp x25, x26, [x1, #48]\n"
        "ldp x27, x28, [x1, #64]\n"
        "ldp x29, x30, [x1, #80]\n"
        "ldr x9, [x1, #96]\n"
        "mov sp, x9\n"
        "ldp d8, d9, [x1, #104]\n"
        "ldp d10, d11, [x1, #120]\n"
        "ldp d12, d13, [x1, #136]\n"
        "ldp d14, d15, [x1, #152]\n"
        "ret\n");
}

void guest_context_init(GuestContext* ctx, void* stackBase, size_t stackSize,
                        void (*entry)(void))
{
    memset(ctx, 0, sizeof(*ctx));
    uintptr_t top = ((uintptr_t)stackBase + stackSize) & ~(uintptr_t)15;
    ctx->regs[10] = 0;                     // x29: end of the frame chain
    ctx->regs[11] = (uintptr_t)entry;      // x30: `ret` lands on entry
    ctx->regs[12] = top;                   // sp, 16-byte aligned
}

#elif defined(__x86_64__)

// System V x86-64 preserves rbx, rbp, r12-r15, rsp, the MXCSR control bits
// and the x87 control word. Layout of GuestContext::regs:
//   [0] rbx [1] rbp [2] r12 [3] r13 [4] r14 [5] r15 [6] rip [7] rsp
//   [8] mxcsr (low 32 bits) / x87 control word (bits 32-47)
extern "C" __attribute__((naked)) void guest_context_switch(GuestContext*, GuestContext*)
{
    __asm__ volatile(
        "movq %rbx, 0(%rdi)\n"
        "movq %rbp, 8(%rdi)\n"
        "movq %r12, 16(%rdi)\n"
        "movq %r13, 24(%rdi)\n"
        "movq %r14, 32(%rdi)\n"
        "movq %r15, 40(%rdi)\n"
        "movq (%rsp), %rax\n"
        "movq %rax, 48(%rdi)\n"
        "leaq 8(%rsp), %rax\n"
        "movq %rax, 56(%rdi)\n"
        "stmxcsr 64(%rdi)\n"
        "fnstcw 68(%rdi)\n"
        "movq 0(%rsi), %rbx\n"
        "movq 8(%rsi), %rbp\n"
        "movq 16(%rsi), %r12\n"
        "movq 24(%rsi), %r13\n"
        "movq 32(%rsi), %r14\n"
        "movq 40(%rsi), %r15\n"
        "ldmxcsr 64(%rsi)\n"
        "fldcw 68(%rsi)\n"
        "movq 56(%rsi), %rsp\n"
        "jmpq *48(%rsi)\n");
}

void guest_context_init(GuestContext* ctx, void* stackBase, size_t stackSize,
                        void (*entry)(void))
{
    memset(ctx, 0, sizeof(*ctx));
    uintptr_t top = ((uintptr_t)stackBase + stackSize) & ~(uintptr_t)15;
    // Enter as if called: (rsp + 8) is 16-byte aligned at a function's first
    // instruction, and the slot at rsp holds a zero return address.
    top -= 16;
    *(uintptr_t*)(top + 8) = 0;
    ctx->regs[6] = (uintptr_t)entry;       // rip
    ctx->regs[7] = top + 8;                // rsp
    uint32_t mxcsr = 0x1F80;               // default: all exceptions masked
    uint16_t fpucw = 0x037F;               // default x87 control word
    memcpy((unsigned char*)&ctx->regs[8], &mxcsr, 4);
    memcpy((unsigned char*)&ctx->regs[8] + 4, &fpucw, 2);
}

#else
#error "guest_context.cpp supports arm64 and x86_64"
#endif
