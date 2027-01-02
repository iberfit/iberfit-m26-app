#!/usr/bin/env python3
"""Regression tests against the actual frozen approval inventory; no API calls."""
import copy
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
spec = importlib.util.spec_from_file_location("hip_pilot", HERE / "a03-hip-thrust-pilot.py")
pilot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pilot)

class HipPilotTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = json.loads((REPO / pilot.CATALOG).read_text(encoding="utf-8"))
        cls.approval = json.loads((REPO / pilot.APPROVAL / pilot.SOURCE / "approved-batch.json").read_text(encoding="utf-8"))
        cls.source = pilot.source_bytes(REPO, cls.approval)

    def test_actual_inventory_and_packet(self):
        with tempfile.TemporaryDirectory() as t:
            output = Path(t) / "packet"
            report = pilot.run(REPO, output)
            self.assertEqual(report["source_sha256"], pilot.sha(self.source))
            self.assertEqual(report, json.loads((output / "pilot.json").read_text(encoding="utf-8")))
            self.assertEqual(sorted(p.name for p in output.iterdir()), ["final-reference.png", "pilot.json", "start-reference.png"])
            hashes = []
            for phase in ("start", "final"):
                data = (output / (phase + "-reference.png")).read_bytes()
                digest = pilot.sha(data)
                self.assertEqual(digest, report["phases"][phase]["input_image_0_sha256"])
                with Image.open(io.BytesIO(data)) as im:
                    self.assertEqual(im.size, (320, 800))
                hashes.append(digest)
            self.assertNotEqual(*hashes)
            self.assertEqual(report["generation_requests"], 0)
            for key in ("generation_authorized", "publishable", "human_approved", "provider_free_only_verified", "effective_pose_conditioning_verified", "exact_positive_control_verified"):
                self.assertIs(report[key], False)

    def test_tampered_reference_rejected(self):
        with self.assertRaisesRegex(ValueError, "SOURCE_NOT_VERIFIED"):
            pilot.packet(self.catalog, self.approval, self.source + b"x")

    def test_unapproved_reference_rejected(self):
        approval = copy.deepcopy(self.approval)
        for row in approval["items"]:
            row["human_approved"] = False
        with self.assertRaisesRegex(ValueError, "SOURCE_NOT_VERIFIED"):
            pilot.packet(self.catalog, approval, self.source)

    def test_target_already_covered_rejected(self):
        catalog = copy.deepcopy(self.catalog)
        target = next(x for x in catalog["items"] if x["iberfit_id"] == pilot.TARGET)
        target["image_paths"] = ["already-covered.webp"]
        with self.assertRaisesRegex(ValueError, "TARGET_NOT_UNCOVERED"):
            pilot.packet(catalog, self.approval, self.source)

    def test_repo_output_rejected(self):
        with self.assertRaisesRegex(ValueError, "OUTPUT_MUST_BE_OUTSIDE_REPO"):
            pilot.run(REPO, REPO / "no-write")

    def test_existing_output_not_overwritten(self):
        with tempfile.TemporaryDirectory() as t:
            output = Path(t) / "existing"
            output.mkdir()
            sentinel = output / "keep"
            sentinel.write_bytes(b"protected")
            with self.assertRaises(FileExistsError):
                pilot.run(REPO, output)
            self.assertEqual(sentinel.read_bytes(), b"protected")

if __name__ == "__main__":
    unittest.main(verbosity=2)
