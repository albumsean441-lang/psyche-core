import unittest
from companion_lab.engines.distillation_engine import distill_tier1_user_model


class FeedbackEvidenceTests(unittest.TestCase):
    def test_residual_does_not_create_preferences_or_copy_private_text(self):
        def preview(text, error, prev=None):
            return distill_tier1_user_model([dict(role="user", text=text)], prev, error, [])
        for text in ["普通聊天", "我试试机械键盘", "这次并不敷衍", "“答非所问”是什么意思"]:
            self.assertEqual(preview(text, 2)["model"], preview(text, 0)["model"])
            self.assertEqual(preview(text, 2)["model"]["frictionTriggers"], [])
        feedback = preview("你的回复太敷衍了", 0)
        self.assertEqual(feedback["model"]["frictionTriggers"], ["trigger:敷衍"])
        feedback["model"]["frictionTriggers"].append("high_pred_error_context:legacy")
        self.assertEqual(preview("早上好", 2, feedback)["model"]["frictionTriggers"], ["trigger:敷衍"])
