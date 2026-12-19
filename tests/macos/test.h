// test.h - a minimal test runner for the macOS build's re1_tests binary.
#pragma once

#include <stdio.h>

typedef void (*TestFn)(void);

struct TestRegistrar {
    TestRegistrar(const char* name, TestFn fn);
};

void test_fail(const char* file, int line, const char* expr);
void test_skip(const char* reason);
bool test_failed(void);

#define TEST(name)                                              \
    static void name(void);                                     \
    static TestRegistrar s_reg_##name(#name, name);             \
    static void name(void)

#define CHECK(cond)                                             \
    do {                                                        \
        if (!(cond)) { test_fail(__FILE__, __LINE__, #cond); return; } \
    } while (0)

#define CHECK_EQ(a, b)                                          \
    do {                                                        \
        long long va_ = (long long)(a), vb_ = (long long)(b);   \
        if (va_ != vb_) {                                       \
            char m_[256];                                       \
            snprintf(m_, sizeof(m_), "%s == %s (%lld vs %lld)", #a, #b, va_, vb_); \
            test_fail(__FILE__, __LINE__, m_);                  \
            return;                                             \
        }                                                       \
    } while (0)
