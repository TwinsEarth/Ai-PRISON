package prison

import (
	"os"
	"testing"
)

// tempDir returns an isolated data directory for a test or benchmark.
//
// On hosts whose sandbox allows writes but defers deletes, t.TempDir() fails at
// cleanup with ENOTEMPTY even though the test passed. AIPRISON_TEST_DIR points
// such hosts at a scratch root; the removal error is ignored there because the
// OS finishes the pending delete after the process exits.
//
// It takes testing.TB so both *testing.T and *testing.B can use the same
// escape hatch — before this, the benchmarks called b.TempDir() directly and
// could not run on such hosts at all.
func tempDir(tb testing.TB) string {
	tb.Helper()
	if base := os.Getenv("AIPRISON_TEST_DIR"); base != "" {
		dir, err := os.MkdirTemp(base, "prison-")
		if err != nil {
			tb.Fatalf("scratch dir: %v", err)
		}
		tb.Cleanup(func() { _ = os.RemoveAll(dir) })
		return dir
	}
	return tb.TempDir()
}
