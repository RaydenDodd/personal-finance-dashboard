"""Keep deployment console output small; tee retains the full stream in a private log."""
import re
import sys

SIGNIFICANT = re.compile(r"^(STEP:|PASS:|FAIL:|Deployed |Component inputs |Total deployment elapsed:)|\b(error|failed|unhealthy)\b", re.IGNORECASE)

def significant(line):
    # Shell xtrace remains in the log, not the concise console stream.
    return not line.startswith("+") and bool(SIGNIFICANT.search(line))

if __name__ == "__main__":
    for line in sys.stdin:
        if significant(line):
            print(line.rstrip(), flush=True)
