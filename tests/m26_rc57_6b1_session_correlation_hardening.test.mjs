import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(p, "utf8");

const manager = () =>
  read("native/android/heart-rate/IBERFITHeartRateSessionManager.kt");

const provider = () =>
  read("native/android/wear/IBERFITWearHealthServicesBridge.kt");

test("RC57.6B.1 no sustituye el contexto si llega otro start distinto", () => {
  const source = manager();

  assert.match(source, /val activeContext = sessionContext/);
  assert.match(source, /val activeProviderId = primaryProviderId/);
  assert.match(
    source,
    /activeContext\.executionId == context\.executionId/
  );
  assert.match(source, /return false/);
});

test("RC57.6B.1 un start duplicado con mismo executionId es idempotente", () => {
  const source = manager();

  assert.match(
    source,
    /activeContext\.executionId == context\.executionId/
  );
  assert.match(source, /sessionListener = listener/);
});

test("RC57.6B.1 descarta muestras con correlación antigua", () => {
  const source = manager();

  assert.match(
    source,
    /sampleExecutionId != context\.executionId/
  );
  assert.match(
    source,
    /sampleSessionId != context\.sessionId/
  );
});

test("RC57.6B.1 consulta el ejercicio actual antes de iniciar", () => {
  const source = provider();

  assert.match(source, /getCurrentExerciseInfoAsync\(\)/);
  assert.match(
    source,
    /isWearExerciseDefinitelyIdle\(info\.exerciseTrackedStatus\)/
  );
  assert.match(source, /internal fun isWearExerciseDefinitelyIdle\(status: Int\?\): Boolean\s*=\s*status == WearHealthServicesWireValues\.IDLE/);
  assert.match(source, /const val IDLE = 3/);
  assert.doesNotMatch(source, /ExerciseTrackedStatus\.[A-Z]|@android\.annotation\.SuppressLint\("RestrictedApi"\)/);
  assert.match(source, /!isWearExerciseDefinitelyIdle\(recheck\.get\(\)\.exerciseTrackedStatus\)/);
});

test("RC57.6B.1 no termina ejercicios ajenos o sin correlación antes del nuevo", () => {
  const source = provider();
  const reconcile = source.slice(source.indexOf("private fun reconcileThenBeginExercise"), source.indexOf("private fun beginFreshExercise"));
  assert.doesNotMatch(reconcile, /endExerciseAsync/);
  assert.match(reconcile, /EXERCISE_ALREADY_IN_PROGRESS/);
  assert.match(reconcile, /beginFreshExercise\(generation, context\)/);
});

test("RC57.6B.1 protege callbacks async con generación de start", () => {
  const source = provider();

  assert.match(source, /private var startGeneration = 0L/);
  assert.match(source, /generation == startGeneration/);
  assert.match(source, /sessionContext == context/);
});

test("RC57.6B.1 un ENDED previo no borra el contexto pendiente", () => {
  const source = provider();
  assert.match(source, /if \(exerciseStarted && !pendingStart && !endInFlight && !endUnconfirmed\) \{[\s\S]*?sessionContext = null/);
});

test("RC57.6B.1 mantiene arquitectura independiente de marca", () => {
  const source = `${manager()}\n${provider()}`;

  assert.doesNotMatch(
    source,
    /Samsung|Galaxy|SM-R860|SM_J600G|SM-J600G|RFATA0LSLFR|5200bf3d8d5b45a3/i
  );
});
test("Wear autónomo comprueba propiedad y permisos sin desactivar lint", () => {
  const driver = read("native/android-host/wear-app/src/debug/java/cl/iberfit/m26/wear/experience/WearHealthServicesDriver.kt");
  assert.match(driver, /done\(isWearExerciseDefinitelyIdle\(it\.getOrNull\(\)\?\.exerciseTrackedStatus\)\)/);
  assert.match(driver, /!isWearExerciseDefinitelyOwned\(result\.getOrNull\(\)\?\.exerciseTrackedStatus\)/);
  assert.match(driver, /isWearExerciseDefinitelyNotOwned\(status\)/);
  assert.match(driver, /isWearExerciseUserEnded\(info\.endReason\)/);
  assert.match(driver, /checkSelfPermission\(Manifest\.permission\.ACCESS_FINE_LOCATION\)!=PackageManager\.PERMISSION_GRANTED\)\{done\(false\);return@idle\}/);
  assert.ok(driver.indexOf("checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)") < driver.indexOf("gps.requestLocationUpdates("));
  assert.match(driver, /catch\(e:SecurityException\)\{done\(false\);return@idle\}/);
  assert.doesNotMatch(driver, /ExerciseTrackedStatus\.[A-Z]|ExerciseEndReason\.[A-Z]|SuppressLint/);
});
