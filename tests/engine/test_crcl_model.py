import math

import numpy as np
import pytest

from vancobayes.crcl import adjbw_kg, cockcroft_gault, ibw_kg
from vancobayes.model import load_model, omega2, residual, typical_params


@pytest.mark.req("REQ-011")
def test_ibw_adjbw_hand_values() -> None:
    # 178 cm = 70.079 in -> 10.079 in over 60; male 50 + 2.3*10.079 = 73.181; female 45.5 + 23.181 = 68.681
    assert ibw_kg("male", 178) == pytest.approx(73.181, abs=1e-3)
    assert ibw_kg("female", 178) == pytest.approx(68.681, abs=1e-3)
    # 150 cm = 59.06 in: floored at 0 in over 60
    assert ibw_kg("male", 150) == 50.0
    assert ibw_kg("female", 150) == 45.5
    # adjbw = 73.181 + 0.4*(80 - 73.181) = 75.909
    assert adjbw_kg("male", 178, 80) == pytest.approx(75.909, abs=1e-3)
    # TBW < IBW -> TBW
    assert adjbw_kg("male", 178, 60) == 60


@pytest.mark.req("REQ-012")
def test_cockcroft_gault_hand_values_and_weight_basis() -> None:
    # 60 y male 80 kg SCr 1.0: (140-60)*80/(72*1) = 88.889
    r = cockcroft_gault(60, "male", 80, 178, 1.0)
    assert r["crcl_ml_min"] == pytest.approx(88.889, abs=1e-3)
    assert r["crcl_model_ml_min"] == r["crcl_ml_min"]
    assert r["weight_basis"] == "actual" and r["weight_used_kg"] == 80
    assert not r["floor_applied"] and not r["cap_applied"]
    # female x0.85: 75.556
    assert cockcroft_gault(60, "female", 80, 178, 1.0)["crcl_ml_min"] == pytest.approx(75.556, abs=1e-3)
    # ideal: 80*73.181/72 = 81.312; adjusted: 80*75.909/72 = 84.343
    ideal = cockcroft_gault(60, "male", 80, 178, 1.0, "ideal")
    assert ideal["weight_used_kg"] == pytest.approx(73.181, abs=1e-3)
    assert ideal["crcl_ml_min"] == pytest.approx(81.312, abs=1e-3)
    assert cockcroft_gault(60, "male", 80, 178, 1.0, "adjusted")["crcl_ml_min"] == pytest.approx(84.343, abs=1e-3)


@pytest.mark.req("REQ-012")
def test_scr_floor_elderly() -> None:
    # 70 y SCr 0.7: raw 70*70/(72*0.7) = 97.222; model uses SCr 1.0 -> 70*70/72 = 68.056
    r = cockcroft_gault(70, "male", 70, 175, 0.7)
    assert r["crcl_ml_min"] == pytest.approx(97.222, abs=1e-3)
    assert r["crcl_model_ml_min"] == pytest.approx(68.056, abs=1e-3)
    assert r["floor_applied"]
    # boundary: >= 65 floors, 64 does not
    assert cockcroft_gault(65, "male", 70, 175, 0.7)["floor_applied"]
    r64 = cockcroft_gault(64, "male", 70, 175, 0.7)
    assert not r64["floor_applied"] and r64["crcl_model_ml_min"] == r64["crcl_ml_min"]


@pytest.mark.req("REQ-012")
def test_crcl_cap_150() -> None:
    # 20 y 100 kg SCr 0.6: 120*100/43.2 = 277.78 -> capped 150
    r = cockcroft_gault(20, "male", 100, 180, 0.6)
    assert r["crcl_ml_min"] == pytest.approx(277.78, abs=1e-2)
    assert r["crcl_model_ml_min"] == 150
    assert r["cap_applied"] and not r["floor_applied"]


@pytest.mark.req("REQ-016")
def test_typical_params_hand_cases() -> None:
    m = load_model()
    # non-HD, CrCl 60, 90 kg: CL = 4.5*(60/120)^0.8, V1 = 58.4*90/70
    p = typical_params(m, 60, 90, False)
    assert p.CL == pytest.approx(4.5 * 0.5**0.8, rel=1e-12)
    assert p.CL == pytest.approx(2.58457, abs=1e-5)
    assert p.V1 == pytest.approx(75.0857, abs=1e-4)
    assert (p.Q, p.V2) == (6.5, 38.4)
    # HD, CrCl 10, 80 kg: spec worked values CL 0.4315, V1 33.371
    hd = typical_params(m, 10, 80, True)
    assert hd.CL == pytest.approx(0.4315, abs=1e-4)
    assert hd.V1 == pytest.approx(33.371, abs=1e-3)
    assert hd.CL == pytest.approx(4.5 * (10 / 120) ** 0.8 * 0.7, rel=1e-12)
    # cap: CrCl 200 treated as 150
    assert typical_params(m, 200, 70, False).CL == pytest.approx(4.5 * math.exp(0.8 * math.log(1.25)), rel=1e-12)
    # typical patient reproduces thetas
    assert typical_params(m, 120, 70, False) == (4.5, 58.4, 6.5, 38.4)


@pytest.mark.req("REQ-016", "REQ-017")
def test_omega_and_residual_from_model_file() -> None:
    m = load_model()
    np.testing.assert_allclose(omega2(m), [0.14704, 0.51034, 0.2822])
    np.testing.assert_allclose(omega2(m), np.log(np.array([0.398, 0.816, 0.571]) ** 2 + 1), atol=1e-5)
    assert residual(m) == (0.227, 3.4)


@pytest.mark.req("REQ-011", "REQ-012")
def test_ideal_basis_capped_at_actual_weight() -> None:
    # female 140 cm: ibw 45.5 kg > tbw 45 kg, so ideal basis uses 45 kg
    r = cockcroft_gault(50, "female", 45, 140, 1.0, "ideal")
    assert r["ibw_kg"] == pytest.approx(45.5) and r["weight_used_kg"] == pytest.approx(45.0)
