// test_scheduler.cpp - the game's cooperative task scheduler
// (src/game/TaskScheduler.cpp) on the 64-bit context switch.
#include "test.h"

#include "Globals.h"
#include "platform/addr32.h"

static int s_log[32];
static int s_logCount;
static Addr32 s_localAddr;

static void Log(int v) { if (s_logCount < 32) s_log[s_logCount++] = v; }

// Values the compiler keeps in callee-saved registers across Task_sleep, in
// both register files: a switch that loses one corrupts the sum.
static int __attribute__((noinline)) Mix(int a, double b) { return a + (int)(b * 4.0); }

static void TaskA(void)
{
    int a0 = 3, a1 = 5, a2 = 7, a3 = 11, a4 = 13, a5 = 17, a6 = 19, a7 = 23;
    double d0 = 1.25, d1 = 2.5, d2 = 3.75, d3 = 5.0;
    int local = 0x5A5A;
    s_localAddr = ToAddr32(&local);   // a task's stack is guest memory
    Log(1);
    Task_sleep(2);
    Log(Mix(a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7, d0 + d1 + d2 + d3));
    Log(*(int*)Addr32Ptr(s_localAddr) == 0x5A5A ? 3 : -3);
    Task_exit();
}

static void TaskB2(void)
{
    Log(20);
    Task_exit();
}

static void TaskB(void)
{
    Log(10);
    Task_sleep(1);
    Log(11);
    Task_chain((void*)TaskB2);
}

TEST(tasks_sleep_resume_and_chain_in_frame_order)
{
    s_logCount = 0;
    TaskScheduler_Init();
    Task_execute(0, (void*)TaskA);
    Task_execute(1, (void*)TaskB);

    for (int frame = 0; frame < 5; frame++) TaskScheduler_Update();

    // Frame 1: A starts and sleeps 2, B starts and sleeps 1.
    // Frame 2: B wakes and chains to B2, which starts next frame.
    // Frame 3: A wakes (registers intact), B2 runs and exits.
    const int expected[] = { 1, 10, 11, 98 + 50, 3, 20 };
    CHECK_EQ(s_logCount, 6);
    for (int i = 0; i < 6; i++) CHECK_EQ(s_log[i], expected[i]);
    CHECK_EQ(g_TasksTable[0].state, 0);
    CHECK_EQ(g_TasksTable[1].state, 0);
}
