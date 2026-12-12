import numpy as np
import pytest

from vancobayes.estimation import estimate, individual, neg2_log_posterior
from vancobayes.model import load_model, omega2, typical_params
from vancobayes.pk import conc_2cmt

MODEL = load_model()
COV = {"crcl_model": 80.0, "weight_kg": 75.0, "dialysis": False}
DOSES = np.array([[12.0 * i, 1500.0, 1.5] for i in range(4)])
T_RICH = np.array([1.75, 5.0, 11.5, 47.5])


def simulate(eta: list[float], t: np.ndarray, cov: dict = COV) -> np.ndarray:
    return conc_2cmt(t, DOSES, *individual(typical_params(MODEL, **cov), eta))


@pytest.mark.req("REQ-017")
def test_objective_matches_hand_formula() -> None:
    typ = typical_params(MODEL, **COV)
    om2 = omega2(MODEL)
    t, y = np.array([2.0, 11.0]), np.array([35.0, 12.0])
    eta = np.array([0.2, -0.1, 0.3])
    cl, v1, q, v2 = typ.CL * np.exp(0.2), typ.V1 * np.exp(-0.1), typ.Q, typ.V2 * np.exp(0.3)
    f = conc_2cmt(t, DOSES, cl, v1, q, v2)
    var = (0.227 * f) ** 2 + 3.4**2
    hand = np.sum((y - f) ** 2 / var + np.log(var)) + 0.2**2 / 0.14704 + 0.1**2 / 0.51034 + 0.3**2 / 0.2822
    assert neg2_log_posterior(eta, typ, om2, DOSES, t, y, 0.227, 3.4) == pytest.approx(hand, rel=1e-12)


@pytest.mark.req("REQ-017", "REQ-018")
@pytest.mark.parametrize(
    ("eta", "cov"),
    [
        ([0.3, -0.4, 0.2], COV),
        ([-0.5, 0.6, -0.3], COV),
        ([0.4, 0.3, 0.5], {"crcl_model": 25.0, "weight_kg": 110.0, "dialysis": False}),
        ([-0.2, -0.7, 0.4], {"crcl_model": 12.0, "weight_kg": 70.0, "dialysis": True}),
    ],
)
def test_noiseless_map_recovers_truth(eta: list[float], cov: dict) -> None:
    levels = np.column_stack([T_RICH, simulate(eta, T_RICH, cov)])
    post = estimate(MODEL, cov, DOSES, levels, n_samples=200, residual_error=(1e-4, 1e-4))
    true = individual(typical_params(MODEL, **cov), eta)
    rel = [abs(post.map_params[i] / true[i] - 1) for i in (0, 1, 3)]
    print(f"MAP rel err CL/V1/V2 {rel}")
    assert max(rel) < 0.01
    assert post.method == "map"


def _post(times: np.ndarray, n: int = 4000):
    levels = np.column_stack([times, simulate([0.2, -0.2, 0.1], times)])
    return estimate(MODEL, COV, DOSES, levels, n_samples=n, seed=7)


@pytest.mark.req("REQ-019")
def test_posterior_sd_shrinks_with_more_levels() -> None:
    sd1 = np.sqrt(np.diag(_post(np.array([47.5])).cov))
    sd4 = np.sqrt(np.diag(_post(T_RICH).cov))
    sd_prior = np.sqrt(omega2(MODEL))
    assert sd1[0] < sd_prior[0]
    assert np.all(sd4 < sd1)
    # early post-infusion levels inform V1 most; a lone trough barely moves it from the prior
    assert sd4[1] < 0.5 * sd1[1]


@pytest.mark.req("REQ-019")
def test_sir_samples_near_laplace_when_data_rich_and_interval_contains_map() -> None:
    post = _post(T_RICH, n=20000)
    typ = post.typical
    eta_s = np.log(post.samples[:, [0, 1, 3]] / np.array([typ.CL, typ.V1, typ.V2]))
    # rich data: posterior near gaussian, sir draws close to laplace moments
    np.testing.assert_allclose(np.sqrt(np.diag(np.cov(eta_s.T))), np.sqrt(np.diag(post.cov)), rtol=0.2)
    # mean may sit below mode (skew), but within half a posterior sd
    assert np.all(np.abs(eta_s.mean(axis=0) - post.eta_map) < 0.5 * np.sqrt(np.diag(post.cov)))
    np.testing.assert_allclose(post.cov, post.cov.T)
    assert np.all(np.linalg.eigvalsh(post.cov) > 0)
    for col in (0, 1, 3):
        p05, p95 = np.percentile(post.samples[:, col], [5, 95])
        assert p05 < post.map_params[col] < p95
    assert np.all(post.samples[:, 2] == typ.Q)
    assert not post.issues


@pytest.mark.req("REQ-019")
def test_sir_matches_exact_posterior_on_skewed_case() -> None:
    # lone trough: skewed CL posterior, compare quantiles to brute-force importance sampling from prior
    from vancobayes.estimation import neg2_log_posterior_batch
    from vancobayes.model import residual

    times = np.array([47.5])
    levels = np.column_stack([times, simulate([0.2, -0.2, 0.1], times)])
    post = estimate(MODEL, COV, DOSES, levels, n_samples=20000, seed=11)
    typ, sd = post.typical, np.sqrt(omega2(MODEL))
    z = np.random.default_rng(5).standard_normal((200000, 3))
    prop, add = residual(MODEL)
    nll = neg2_log_posterior_batch(z, typ, sd, DOSES, levels[:, 0], levels[:, 1], prop, add) - np.sum(z**2, axis=1)
    w = np.exp(-0.5 * (nll - nll.min()))
    w /= w.sum()
    cl = typ.CL * np.exp(z[:, 0] * sd[0])
    order = np.argsort(cl)
    cdf = np.cumsum(w[order])
    exact = [cl[order][np.searchsorted(cdf, q)] for q in (0.05, 0.5, 0.95)]
    np.testing.assert_allclose(np.percentile(post.samples[:, 0], [5, 50, 95]), exact, rtol=0.03)


@pytest.mark.req("REQ-019")
def test_samples_reproducible_with_seed() -> None:
    a, b = _post(T_RICH, n=300), _post(T_RICH, n=300)
    np.testing.assert_array_equal(a.samples, b.samples)


@pytest.mark.req("REQ-020")
def test_prior_only() -> None:
    post = estimate(MODEL, COV, DOSES, [], n_samples=20000, seed=3)
    assert post.method == "prior"
    np.testing.assert_array_equal(post.eta_map, 0)
    np.testing.assert_allclose(post.cov, np.diag(omega2(MODEL)))
    assert post.map_params == typical_params(MODEL, **COV)
    sd_log_cl = np.std(np.log(post.samples[:, 0]))
    assert sd_log_cl == pytest.approx(np.sqrt(0.14704), rel=0.03)
    assert np.median(post.samples[:, 0]) == pytest.approx(post.typical.CL, rel=0.02)
    assert len(post.iwres) == 0
