import sys


def test_check_reports_orphaned_estimates_without_writing(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("VANCOBAYES_GIT_SHA", "0" * 40)
    from scripts import gen_fixtures

    monkeypatch.setattr(sys, "argv", ["gen_fixtures.py", "--check"])
    monkeypatch.setattr(gen_fixtures, "OUT", tmp_path)
    monkeypatch.setattr(gen_fixtures, "generate", lambda: {"estimate_current.json": {}})
    for name in ("estimate_current.json", "unrelated.json"):
        (tmp_path / name).write_text("{}", encoding="utf-8")
    assert gen_fixtures.main() == 0

    orphan = tmp_path / "estimate_removed.json"
    orphan.write_text("{}", encoding="utf-8")
    assert gen_fixtures.main() == 1
    assert "estimate_removed.json" in capsys.readouterr().out
    assert orphan.read_text(encoding="utf-8") == "{}"
