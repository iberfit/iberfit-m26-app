package cl.iberfit.nativebridge.wear

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class IBERFITWearExerciseIdleTest {
    @Test
    fun onlyExplicitlyIdleStatusAllowsStart() {
        // Published AndroidX ExerciseTrackedStatus values: unknown=0,
        // other app=1, owned=2, no exercise=3. Unexpected values fail closed.
        assertTrue(isWearExerciseDefinitelyIdle(3))
        for (status in listOf(Int.MIN_VALUE, -1, 0, 1, 2, 4, Int.MAX_VALUE)) {
            assertFalse("status $status must not allow a new exercise", isWearExerciseDefinitelyIdle(status))
        }
    }
}
