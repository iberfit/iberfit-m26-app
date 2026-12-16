package android.os
object SystemClock { var bootMs = 100_000L; fun elapsedRealtime() = bootMs }
