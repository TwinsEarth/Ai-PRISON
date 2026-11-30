package store

import (
	"os"
	"path/filepath"
	"testing"
)

// TestBenchDir_HonoursEscapeHatch pins the fix for the store benchmarks that
// used to call b.TempDir() directly and therefore could not run on a host
// whose default temp sandbox allows writes but not deletes. With
// AIPRISON_TEST_DIR set, benchDir must create the directory under that root.
func TestBenchDir_HonoursEscapeHatch(t *testing.T) {
	// Do NOT use t.TempDir() for the base: on the very hosts this test is
	// about, t.TempDir()'s RemoveAll cleanup fails with ENOTEMPTY and fails
	// the test. Create the base by hand and ignore the removal error.
	base, err := os.MkdirTemp(os.TempDir(), "benchdir-base-")
	if err != nil {
		t.Fatalf("base dir: %v", err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(base) })
	t.Setenv("AIPRISON_TEST_DIR", base)

	// benchDir takes a *testing.B; drive it through testing.Benchmark so the
	// helper is exercised exactly as the real benchmarks use it.
	var got string
	res := testing.Benchmark(func(b *testing.B) {
		got = benchDir(b)
		b.StopTimer()
	})
	if res.N == 0 {
		t.Fatalf("benchmark did not run")
	}
	if !filepath.IsAbs(got) {
		t.Fatalf("benchDir returned a relative path %q", got)
	}
	if parent := filepath.Dir(got); parent != base {
		t.Fatalf("benchDir must create under AIPRISON_TEST_DIR=%q, got parent %q", base, parent)
	}
	// Cleanup (os.RemoveAll) has already run when testing.Benchmark returns, so
	// the directory itself may legitimately be gone by now; the parent check
	// above is what pins the escape hatch.
}

// TestBenchDir_FallsBackToTempDir verifies the default path still works when
// the escape hatch is unset.
func TestBenchDir_FallsBackToTempDir(t *testing.T) {
	t.Setenv("AIPRISON_TEST_DIR", "")
	var got string
	testing.Benchmark(func(b *testing.B) {
		got = benchDir(b)
		b.StopTimer()
	})
	if got == "" || !filepath.IsAbs(got) {
		t.Fatalf("benchDir fallback returned %q", got)
	}
}
