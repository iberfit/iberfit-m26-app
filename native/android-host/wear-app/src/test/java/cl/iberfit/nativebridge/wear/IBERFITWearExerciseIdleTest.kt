package cl.iberfit.nativebridge.wear

import android.annotation.SuppressLint
import androidx.health.services.client.data.ExerciseEndReason
import androidx.health.services.client.data.ExerciseTrackedStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class IBERFITWearExerciseIdleTest {
    @Test
    fun onlyExplicitlyIdleStatusAllowsStart() {
        assertTrue(isWearExerciseDefinitelyIdle(3))
        for (status in listOf(null, Int.MIN_VALUE, -1, 0, 1, 2, 4, Int.MAX_VALUE)) {
            assertFalse("status $status must not allow a new exercise", isWearExerciseDefinitelyIdle(status))
        }
    }

    @Test
    fun ownershipAndCleanupRemainDistinctFromStart() {
        for (status in listOf(null, Int.MIN_VALUE, -1, 0, 1, 2, 3, 4, Int.MAX_VALUE)) {
            assertEquals(status == 2, isWearExerciseDefinitelyOwned(status))
            assertEquals(status == 1 || status == 3, isWearExerciseDefinitelyNotOwned(status))
        }
        assertFalse(isWearExerciseDefinitelyIdle(1)) // Foreign exercise is not globally idle.
    }

    @Test
    fun onlyExplicitUserEndIsSuccessfulCompletion() {
        for (reason in listOf(null, Int.MIN_VALUE, -1, 0, 1, 2, 3, 4, 5, 6, Int.MAX_VALUE)) {
            assertEquals(reason == 4, isWearExerciseUserEnded(reason))
        }
    }

    // Test-only comparison against the pinned dependency, including any
    // future SDK update. Production code must not access restricted constants.
    @Test
    @SuppressLint("RestrictedApi")
    fun mappingMatchesPinnedHealthServicesSdk() {
        assertTrue(isWearExerciseDefinitelyIdle(ExerciseTrackedStatus.NO_EXERCISE_IN_PROGRESS))
        assertTrue(isWearExerciseDefinitelyOwned(ExerciseTrackedStatus.OWNED_EXERCISE_IN_PROGRESS))
        assertTrue(isWearExerciseDefinitelyNotOwned(ExerciseTrackedStatus.OTHER_APP_IN_PROGRESS))
        assertFalse(isWearExerciseDefinitelyIdle(ExerciseTrackedStatus.OTHER_APP_IN_PROGRESS))
        assertFalse(isWearExerciseDefinitelyOwned(ExerciseTrackedStatus.OTHER_APP_IN_PROGRESS))
        assertTrue(isWearExerciseUserEnded(ExerciseEndReason.USER_END))
        assertFalse(isWearExerciseUserEnded(ExerciseEndReason.AUTO_END_SUPERSEDED))
    }
}
