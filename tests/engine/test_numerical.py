import numpy as np
import pytest

from vancobayes.estimation import _laplace_cov, estimate
from vancobayes.model import load_model
from vancobayes.service import _assert_finite


@pytest.mark.req("REQ-044")
def test_laplace_fallback_reported() -> None:
    cov, flagged = _laplace_cov(np.full((3, 3), np.nan))
    assert flagged and np.allclose(cov, np.eye(3))
    cov, flagged = _laplace_cov(np.diag([-1.0, 4.0, 4.0]))
    assert flagged and np.all(np.linalg.eigvalsh(cov) > 0)
    _, flagged = _laplace_cov(np.diag([4.0, 4.0, 4.0]))
    assert not flagged


@pytest.mark.req("REQ-044")
def test_estimate_at_search_bound_reports_issue() -> None:
    cov = {"crcl_model": 100.0, "weight_kg": 70.0, "dialysis": False}
    doses = [(0.0, 250.0, 1.0)]
    post = estimate(load_model(), cov, doses, [(20.0, 140.0)], n_samples=200)  # impossible level
    assert any("bound" in i for i in post.issues)


@pytest.mark.req("REQ-044")
def test_assert_finite_rejects_nan_anywhere() -> None:
    _assert_finite({"a": [1.0, {"b": 2.0}]})
    with pytest.raises(ValueError, match="a.1.b"):
        _assert_finite({"a": [1.0, {"b": float("nan")}]})
