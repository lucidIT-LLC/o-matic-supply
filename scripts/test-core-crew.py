#!/usr/bin/env python3
"""Check the distribution boundary on the assembled Supply marketplace."""
import json
from pathlib import Path
import sys
import unittest


MARKETPLACE = Path(sys.argv.pop(1))
CREW = MARKETPLACE / "omatic-core-crew"
CATALOGS = (
    ".agents/plugins/marketplace.json",
    ".claude-plugin/marketplace.json",
    ".cursor-plugin/marketplace.json",
)
RETIRED_PACKS = {"agency", "firm", "studio", "o-matic-agency", "o-matic-firm", "o-matic-studio"}
DATA_SKILLS = (
    "data-pgvector",
    "data-postgres-admin",
    "data-sql-analytics",
    "data-vector-rag",
)


class CoreCrewPackageTests(unittest.TestCase):
    def test_retired_packs_and_optional_crew_are_absent_from_default_catalogs(self):
        for path in CATALOGS:
            with self.subTest(catalog=path):
                catalog = json.loads((MARKETPLACE / path).read_text())
                names = {entry["name"] for entry in catalog["plugins"]}
                self.assertFalse(names & (RETIRED_PACKS | {"omatic-core-crew"}))
        for name in RETIRED_PACKS:
            self.assertFalse((MARKETPLACE / name).exists(), name)

    def test_retired_agency_role_does_not_ship_in_compatibility_crew(self):
        self.assertEqual({path.stem for path in (CREW / "agents").glob("*.md")}, {"probot", "data"})
        self.assertFalse(any("fred" in path.name.lower() for path in CREW.rglob("*")))

    def test_each_specialist_skill_has_one_canonical_copy(self):
        for name in DATA_SKILLS:
            with self.subTest(skill=name):
                expected = CREW / "skills" / name / "SKILL.md"
                copies = [path for path in MARKETPLACE.rglob("SKILL.md") if path.parent.name == name]
                self.assertEqual(copies, [expected])
                self.assertIn("owner_agent: data", expected.read_text())

    def test_compatibility_projections_reference_current_published_gold(self):
        probot = (CREW / "skills/probot-orchestrator/SKILL.md").read_text()
        data = (CREW / "skills/data-analyst/SKILL.md").read_text()
        data_agent = (CREW / "agents/data.md").read_text()
        self.assertIn("Gold Probot v4 (persona 133)", probot)
        self.assertIn("Gold Data v4 (persona 127)", data)
        self.assertIn("Gold Data v4 (persona 127)", data_agent)
        self.assertIn("Data is opt-in", data)
        for projection in (probot, data, data_agent):
            self.assertNotIn("persona_version 67", projection)
            self.assertNotIn("start the factory", projection.lower())


if __name__ == "__main__":
    unittest.main()
