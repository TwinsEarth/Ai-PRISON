package prison

import (
	"os"
	"testing"
)

// tempDir returns an isolated data directory for a test.
//
// On hosts whose sandbox allows writes but defers deletes, t.TempDir() fails at
// cleanup with ENOTEMPTY even though the test passed. AIPRISON_TEST_DIR points
// such hosts at a scratch root; the removal error is ignored there because the
// OS finishes the pending delete after the process exits.
func tempDir(t *testing.T) string {
	t.Helper()
	if base := os.Getenv("AIPRISON_TEST_DIR"); base != "" {
		dir, err := os.MkdirTemp(base, "prison-")
		if err != nil {
			t.Fatalf("scratch dir: %v", err)
		}
		t.Cleanup(func() { _ = os.RemoveAll(dir) })
		return dir
	}
	return t.TempDir()
}
