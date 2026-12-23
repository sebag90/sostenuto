import unittest

from pydantic import ValidationError

from .schemas import AnnotationUpdate, Point, Stroke


class SchemaChecks(unittest.TestCase):
    def test_annotation_round_trip(self):
        payload = AnnotationUpdate.model_validate({
            "strokes": [{"tool": "pen", "points": [{"x": 0.1, "y": 0.2}, {"x": 0.3, "y": 0.4}]}]
        })
        self.assertEqual(payload.strokes[0].tool, "pen")
        self.assertEqual(payload.strokes[0].points[1].x, 0.3)

    def test_coordinates_are_bounded(self):
        with self.assertRaises(ValidationError):
            Point(x=1.1, y=0.2)

    def test_unknown_tools_are_rejected(self):
        with self.assertRaises(ValidationError):
            Stroke(tool="marker", points=[Point(x=0, y=0)])


if __name__ == "__main__":
    unittest.main()
