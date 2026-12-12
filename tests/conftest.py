import pytest


@pytest.fixture(autouse=True)
def _record_requirements(request: pytest.FixtureRequest, record_property) -> None:
    # write REQ ids into junit xml for scripts/traceability.py
    ids = [i for m in request.node.iter_markers("req") for i in m.args]
    if ids:
        record_property("requirements", ",".join(sorted(set(ids))))
