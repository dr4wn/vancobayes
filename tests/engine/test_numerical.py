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


@pytest.mark.req("REQ-044")
def test_non_convergence_reported(monkeypatch: pytest.MonkeyPatch) -> None:
    import vancobayes.estimation as est

    real = est.minimize

    def no_converge(*a, **k):  # type: ignore[no-untyped-def]
        r = real(*a, **k)
        r.success = False
        return r

    monkeypatch.setattr(est, "minimize", no_converge)
    cov = {"crcl_model": 80.0, "weight_kg": 70.0, "dialysis": False}
    post = est.estimate(load_model(), cov, [(0.0, 1000.0, 1.0)], [(11.5, 8.0)], n_samples=200)
    assert any("convergence" in i for i in post.issues)


@pytest.mark.req("REQ-019", "REQ-044")
def test_low_ess_falls_back_to_laplace_with_issue(monkeypatch: pytest.MonkeyPatch) -> None:
    import vancobayes.estimation as est

    monkeypatch.setattr(est, "SIR_MIN_ESS", 1e9)
    cov = {"crcl_model": 80.0, "weight_kg": 70.0, "dialysis": False}
    post = est.estimate(load_model(), cov, [(0.0, 1000.0, 1.0)], [(11.5, 8.0)], n_samples=300)
    assert any("ESS" in i for i in post.issues)
    assert post.samples.shape == (300, 4) and np.all(np.isfinite(post.samples))


@pytest.mark.req("REQ-049")
def test_optimizer_evals_hard_capped(monkeypatch: pytest.MonkeyPatch) -> None:
    import vancobayes.estimation as est

    real = est.neg2_log_posterior
    calls = [0]
    rng = np.random.default_rng(0)

    def noisy(*a, **k):  # type: ignore[no-untyped-def]
        # jagged objective never meets tolerances, so only caps stop search
        calls[0] += 1
        return real(*a, **k) + rng.uniform(0, 50)

    monkeypatch.setattr(est, "neg2_log_posterior", noisy)
    cov = {"crcl_model": 80.0, "weight_kg": 70.0, "dialysis": False}
    est.estimate(load_model(), cov, [(0.0, 1000.0, 1.0)], [(11.5, 8.0)], n_samples=200)
    # starts + polish + hessian stencil slack
    cap = len(est.STARTS) * (est.LBFGS_MAXFUN + 10) + est.NM_MAXFEV + 50
    assert calls[0] <= cap
