package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestVersionVisibilityDatasetIsWellFormed is the gate that keeps the compiled
// table honest: ordered versions, real dates, known audiences and no empty rows.
func TestVersionVisibilityDatasetIsWellFormed(t *testing.T) {
	if len(versionVisibility) < 11 {
		t.Fatalf("expected at least 11 releases (1.9.2..2.0.3), got %d", len(versionVisibility))
	}
	previous := semver{}
	for index, release := range versionVisibility {
		current, err := parseSemver(release.Version)
		if err != nil {
			t.Fatalf("release %d: %v", index, err)
		}
		if index > 0 && !previous.less(current) {
			t.Fatalf("release %d (%s) is not newer than %s", index, release.Version, previous)
		}
		previous = current
		if len(release.Date) != len("2026-11-25") || release.Date[4] != '-' || release.Date[7] != '-' {
			t.Fatalf("%s: date %q is not YYYY-MM-DD", release.Version, release.Date)
		}
		if strings.TrimSpace(release.Headline) == "" {
			t.Fatalf("%s: empty headline", release.Version)
		}
		if len(release.Changes) == 0 {
			t.Fatalf("%s: no changes recorded", release.Version)
		}
		for _, change := range release.Changes {
			if strings.TrimSpace(change.Title) == "" || strings.TrimSpace(change.Area) == "" {
				t.Fatalf("%s: change without title/area", release.Version)
			}
			switch change.Kind {
			case "added", "fixed", "changed", "removed", "packaging":
			default:
				t.Fatalf("%s: unknown change kind %q", release.Version, change.Kind)
			}
			if len(change.Audiences) == 0 {
				t.Fatalf("%s: %q has no audience", release.Version, change.Title)
			}
			for _, audience := range change.Audiences {
				if audience != audienceUser && audience != audienceOps && audience != audienceDev {
					t.Fatalf("%s: unknown audience %q", release.Version, audience)
				}
			}
		}
	}
	if got := sortedVersions(); got[0] != "1.9.2" || got[len(got)-1] != "2.0.3" {
		t.Fatalf("sorted versions: %v", got)
	}
}

func TestVersionsTextMatrixAndTotals(t *testing.T) {
	code, stdout, stderr := captureCLI(t, func() int { return runCLI([]string{"versions"}) })
	if code != 0 {
		t.Fatalf("exit %d, stderr=%s", code, stderr)
	}
	for _, want := range []string{"version visibility", "VERSION", "TOTAL", "1.9.2", "1.9.8", "1.9.9", "2.0.0", "2.0.2", "2.0.3", "版本可见性"} {
		if !strings.Contains(stdout, want) {
			t.Fatalf("text output missing %q:\n%s", want, stdout)
		}
	}
	report, err := buildVersionsReport(options{})
	if err != nil {
		t.Fatalf("build report: %v", err)
	}
	if len(report.Releases) != 11 {
		t.Fatalf("releases: %d", len(report.Releases))
	}
	wantTotals := map[string]int{audienceUser: 21, audienceOps: 23, audienceDev: 30}
	for audience, want := range wantTotals {
		if report.Totals[audience] != want {
			t.Fatalf("%s total: got %d want %d", audience, report.Totals[audience], want)
		}
	}
	if report.Changes != 74 {
		t.Fatalf("audience-visible changes: got %d want 74", report.Changes)
	}
	// The matrix must add up: every row's per-audience counts equal its total.
	for _, row := range report.Matrix {
		sum := 0
		for _, audience := range visibilityAudiences {
			sum += row.Visible[audience]
		}
		if sum != row.Total {
			t.Fatalf("%s: row total %d != sum %d", row.Version, row.Total, sum)
		}
	}
}

func TestVersionsAudienceFilter(t *testing.T) {
	code, stdout, _ := captureCLI(t, func() int { return runCLI([]string{"versions", "--audience", "user"}) })
	if code != 0 {
		t.Fatalf("exit %d", code)
	}
	// A user-visible change is kept; a dev-only charter detail is not.
	if !strings.Contains(stdout, "aiprison versions") {
		t.Fatalf("user audience should keep the CLI visibility entry:\n%s", stdout)
	}
	if strings.Contains(stdout, "affected_node") {
		t.Fatalf("user audience leaked a dev-only change:\n%s", stdout)
	}
	report, err := buildVersionsReport(options{audience: "user"})
	if err != nil {
		t.Fatal(err)
	}
	if report.Totals[audienceDev] != 0 || report.Totals[audienceOps] != 0 {
		t.Fatalf("filtered totals: %+v", report.Totals)
	}
	if report.Totals[audienceUser] != 21 {
		t.Fatalf("user total: %d", report.Totals[audienceUser])
	}
}

func TestVersionsRangeFilter(t *testing.T) {
	report, err := buildVersionsReport(options{fromVersion: "1.9.6", toVersion: "1.9.8"})
	if err != nil {
		t.Fatal(err)
	}
	if len(report.Releases) != 3 {
		t.Fatalf("releases: %d", len(report.Releases))
	}
	if report.From != "1.9.6" || report.To != "1.9.8" {
		t.Fatalf("range: %s → %s", report.From, report.To)
	}
	if report.Releases[0].Version != "1.9.6" || report.Releases[2].Version != "1.9.8" {
		t.Fatalf("unexpected releases: %+v", report.Releases)
	}
}

func TestVersionsJSONPayload(t *testing.T) {
	code, stdout, stderr := captureCLI(t, func() int {
		return runCLI([]string{"versions", "--format", "json", "--from", "1.9.7", "--to", "2.0.0"})
	})
	if code != 0 {
		t.Fatalf("exit %d stderr=%s", code, stderr)
	}
	var report versionsReport
	if err := json.Unmarshal([]byte(stdout), &report); err != nil {
		t.Fatalf("invalid JSON: %v\n%s", err, stdout)
	}
	if report.Schema != visibilitySchema {
		t.Fatalf("schema: %d", report.Schema)
	}
	if report.Product != "@twinsearth/ai-prison-dsh-plugin" {
		t.Fatalf("product: %q", report.Product)
	}
	if len(report.Releases) != 4 || report.Releases[0].Version != "1.9.7" || report.Releases[1].Version != "1.9.8" || report.Releases[2].Version != "1.9.9" || report.Releases[3].Version != "2.0.0" {
		t.Fatalf("releases: %+v", report.Releases)
	}
	if report.Changes != 23 {
		t.Fatalf("changes 1.9.7..2.0.0: got %d want 23", report.Changes)
	}
}

func TestVersionsMarkdown(t *testing.T) {
	code, stdout, _ := captureCLI(t, func() int { return runCLI([]string{"versions", "--format", "markdown"}) })
	if code != 0 {
		t.Fatalf("exit %d", code)
	}
	for _, want := range []string{"# AI Prison version visibility", "| Version | Date |", "## 2.0.0 —", "`added`"} {
		if !strings.Contains(stdout, want) {
			head := stdout
			if len(head) > 400 {
				head = head[:400]
			}
			t.Fatalf("markdown missing %q:\n%s", want, head)
		}
	}
}

func TestVersionsHTMLIsStandalone(t *testing.T) {
	code, stdout, _ := captureCLI(t, func() int { return runCLI([]string{"versions", "--format", "html"}) })
	if code != 0 {
		t.Fatalf("exit %d", code)
	}
	for _, want := range []string{"<!doctype html>", `id="report"`, `data-audience="user"`, "版本可见性", "1.9.2"} {
		if !strings.Contains(stdout, want) {
			t.Fatalf("html missing %q", want)
		}
	}
	if strings.Contains(stdout, "https://") || strings.Contains(stdout, "http://") {
		t.Fatal("html must not fetch anything from the network")
	}
	// The embedded JSON must parse back into the same report the CLI produced.
	start := strings.Index(stdout, `<script type="application/json" id="report">`)
	if start < 0 {
		t.Fatal("missing embedded report")
	}
	start += len(`<script type="application/json" id="report">`)
	end := strings.Index(stdout[start:], "</script>")
	if end < 0 {
		t.Fatal("unterminated embedded report")
	}
	var embedded versionsReport
	if err := json.Unmarshal([]byte(stdout[start:start+end]), &embedded); err != nil {
		t.Fatalf("embedded JSON invalid: %v", err)
	}
	if len(embedded.Releases) != 11 || embedded.Changes != 74 {
		t.Fatalf("embedded report: releases=%d changes=%d", len(embedded.Releases), embedded.Changes)
	}
}

func TestVersionsUsageErrors(t *testing.T) {
	cases := []struct {
		name string
		argv []string
	}{
		{"bad format", []string{"versions", "--format", "yaml"}},
		{"bad audience", []string{"versions", "--audience", "owner"}},
		{"reversed range", []string{"versions", "--from", "1.9.8", "--to", "1.9.2"}},
		{"unknown version", []string{"versions", "--from", "9.9.9"}},
		{"malformed version", []string{"versions", "--to", "1.9"}},
	}
	for _, test := range cases {
		code, _, stderr := captureCLI(t, func() int { return runCLI(test.argv) })
		if code != 2 {
			t.Fatalf("%s: exit %d, want 2 (stderr=%s)", test.name, code, stderr)
		}
		if strings.TrimSpace(stderr) == "" {
			t.Fatalf("%s: expected an explanation on stderr", test.name)
		}
	}
}

// TestVersionsNeverTouchesTheLedger guards the promise in --help: reading the
// visibility table must not create, migrate or replay a data directory.
func TestVersionsNeverTouchesTheLedger(t *testing.T) {
	// Not t.TempDir(): on Windows a scanner can still hold the directory when
	// testing removes it, which turns a passing assertion into a cleanup error.
	dir, err := os.MkdirTemp(os.TempDir(), "aiprison-versions-")
	if err != nil {
		t.Fatalf("mkdir temp: %v", err)
	}
	defer func() { _ = os.RemoveAll(dir) }()
	dataDir := filepath.Join(dir, "ledger")
	code, _, stderr := captureCLI(t, func() int {
		return runCLI([]string{"--data-dir", dataDir, "versions", "--format", "json"})
	})
	if code != 0 {
		t.Fatalf("exit %d: %s", code, stderr)
	}
	if _, err := os.Stat(dataDir); !os.IsNotExist(err) {
		t.Fatalf("versions created the data directory (err=%v)", err)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("versions wrote %d entries into the temp dir", len(entries))
	}
}
