"""Fixed declarative thermal solver. No user code, network or filesystem inputs."""
import json
import math
import sys
import scipy
from scipy.integrate import solve_ivp

def solve(p):
    initial, ambient, target, rate, horizon = (p[k] for k in ("initial","ambient","target","rate","horizon"))
    if abs(initial-ambient) < 1e-12 or not min(initial,ambient)<target<max(initial,ambient):
        raise ValueError("Target must be strictly between initial and ambient")
    direction = -1 if initial > ambient else 1
    def reached(t,y):
        return y[0]-target
    reached.terminal = True
    reached.direction = direction
    sol = solve_ivp(lambda t,y: [-rate*(y[0]-ambient)], (0,horizon), [initial], events=reached,
                    dense_output=True, rtol=1e-9, atol=1e-10, max_step=min(5,1/rate))
    if not sol.success:
        raise RuntimeError("Solver failed")
    duration = float(sol.t_events[0][0]) if len(sol.t_events[0]) else None
    stop = duration if duration is not None else horizon
    times = [stop*i/40 for i in range(41)]
    return {"engine":"scipy.solve_ivp.RK45","version":scipy.__version__,"durationMinutes":duration,
            "trajectory":[{"minute":t,"temperature":float(sol.sol(t)[0])} for t in times],
            "evaluations":sol.nfev}

if __name__ == "__main__":
    try:
        p=json.load(sys.stdin)
        print(json.dumps(solve(p),allow_nan=False))
    except Exception as e:
        print(json.dumps({"error":str(e)}))
        sys.exit(1)
