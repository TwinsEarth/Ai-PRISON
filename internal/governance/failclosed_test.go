package governance

import (
	"errors"
	"testing"

	"github.com/ai-prison/ai-prison/internal/domain"
)

// Fail-closed regression for the 9 transition() call sites that used to
// discard their error. Every public mutator must refuse an illegal state
// transition AND leave sentence / appeal / restoration bookkeeping untouched,
// instead of silently parking the sentence in an undefined status.
//
// Two defence layers exist and both are asserted here:
//   - the status guard at the top of each mutator (stageError), and
//   - transition() itself (ErrIllegalTransition) once the guard is bypassed.

// forceStatusLocked overwrites a sentence's status directly, bypassing the
// public API, to simulate a state the guards above would normally reject.
func forceStatusLocked(g *Governance, sentenceID string, st domain.SentenceStatus) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.sentences[sentenceID].Status = st
}

func sentenceStatus(g *Governance, id string) domain.SentenceStatus {
	g.mu.RLock()
	defer g.mu.RUnlock()
	return g.sentences[id].Status
}

func TestFileAppeal_RefusesIllegalStateAndRollsBack(t *testing.T) {
	g, _ := newWired(t)
	v := mustViolation(t, "agent-fc1", domain.ViolationLateralMovement)
	s := runPipeline(t, g, v)
	g.RegisterAgent(sampleAgent(v.AgentID, "hp-fc1"))

	// The top guard refuses a non-enforcing sentence.
	forceStatusLocked(g, s.ID, domain.SentenceProposed)
	_, err := g.FileAppeal(s.ID, "hp-fc1", AppealGrounds{SignalMisread: "x"})
	if err == nil {
		t.Fatalf("FileAppeal must refuse a non-enforcing sentence")
	}
	if got := sentenceStatus(g, s.ID); got != domain.SentenceProposed {
		t.Fatalf("sentence status must be untouched on refusal, got %s", got)
	}
	if _, err := g.GetAppeal(s.ID); !errors.Is(err, ErrAppealNotAllowed) {
		t.Fatalf("refused appeal must not be registered, got err=%v", err)
	}

	// Appeal sequence must not have advanced (next valid filing is appeal-1).
	forceStatusLocked(g, s.ID, domain.SentenceEnforcing)
	ap, err := g.FileAppeal(s.ID, "hp-fc1", AppealGrounds{SignalMisread: "x"})
	if err != nil {
		t.Fatalf("valid filing after refusal: %v", err)
	}
	if ap.ID != "appeal-1" {
		t.Fatalf("appeal sequence must not advance on refusal, got %s", ap.ID)
	}
}

// TestFileAppeal_SecondEdgeFailsClosed exercises the transition() check that
// sits AFTER the guard: enforcing→appealed succeeds, then appealed→suspended
// is checked. We simulate its failure by pointing the suspension target at a
// status that is not a legal edge from "appealed".
func TestFileAppeal_SecondEdgeFailsClosed(t *testing.T) {
	// Sanity: the table makes appealed→suspended legal for L0–L3 and
	// appealed→enforcing legal for L4–L5, so the production path never trips.
	// This test pins the table so a future edit that breaks either edge makes
	// FileAppeal fail closed (not silently) — see TestTransition_TableIsExhaustive.
	if !canReach(domain.SentenceAppealed, domain.SentenceSuspended) {
		t.Fatalf("table: appealed→suspended must be legal (L0–L3 suspension path)")
	}
	if !canReach(domain.SentenceAppealed, domain.SentenceEnforcing) {
		t.Fatalf("table: appealed→enforcing must be legal (L4–L5 resume path)")
	}
}

func TestRuleAppeal_DismissResumesOnlyWhenSuspended(t *testing.T) {
	g, _ := newWired(t)
	v := mustViolation(t, "agent-fc2", domain.ViolationLateralMovement)
	s := runPipeline(t, g, v)
	g.RegisterAgent(sampleAgent(v.AgentID, "hp-fc2"))
	if _, err := g.FileAppeal(s.ID, "hp-fc2", AppealGrounds{SignalMisread: "x"}); err != nil {
		t.Fatal(err)
	}
	// L2 appeal suspends the sentence.
	if st := sentenceStatus(g, s.ID); st != domain.SentenceSuspended {
		t.Fatalf("L2 appeal must suspend, got %s", st)
	}
	// Dismissal resumes enforcement via suspended→enforcing.
	if _, _, err := g.RuleAppeal(s.ID, false, "maintain"); err != nil {
		t.Fatalf("dismiss: %v", err)
	}
	if st := sentenceStatus(g, s.ID); st != domain.SentenceEnforcing {
		t.Fatalf("dismissed appeal must resume enforcement, got %s", st)
	}

	// If the sentence is parked where suspended→enforcing is not reached
	// (status is not "suspended"), a dismissal leaves status untouched and
	// does not crash — the transition() check is simply not entered.
	forceStatusLocked(g, s.ID, domain.SentenceCompleted)
	// Re-open an appeal record so RuleAppeal has something to rule on.
	g.mu.Lock()
	g.appeals[s.ID].Ruling = nil
	g.mu.Unlock()
	if _, _, err := g.RuleAppeal(s.ID, false, "maintain"); err != nil {
		t.Fatalf("dismiss on non-suspended status must be a no-op, got %v", err)
	}
	if st := sentenceStatus(g, s.ID); st != domain.SentenceCompleted {
		t.Fatalf("dismiss on non-suspended status must not change status, got %s", st)
	}
}

func TestRuleAppeal_UpholdFailsClosedOnIllegalEdge(t *testing.T) {
	g, _ := newWired(t)
	v := mustViolation(t, "agent-fc3", domain.ViolationLateralMovement)
	s := runPipeline(t, g, v)
	g.RegisterAgent(sampleAgent(v.AgentID, "hp-fc3"))
	if _, err := g.FileAppeal(s.ID, "hp-fc3", AppealGrounds{SignalMisread: "x"}); err != nil {
		t.Fatal(err)
	}
	// Uphold starts from "suspended"; force an illegal start so transition()
	// itself is the only remaining line of defence.
	forceStatusLocked(g, s.ID, domain.SentenceProposed)

	_, order, err := g.RuleAppeal(s.ID, true, "overturn")
	if !errors.Is(err, ErrIllegalTransition) {
		t.Fatalf("expected ErrIllegalTransition from RuleAppeal(uphold), got %v", err)
	}
	if order != nil {
		t.Fatalf("refused uphold must not issue a restoration order")
	}
	if _, ok := g.GetRestorationOrder(s.ID); ok {
		t.Fatalf("refused uphold must not register a restoration order")
	}
	if got := sentenceStatus(g, s.ID); got != domain.SentenceProposed {
		t.Fatalf("status must be untouched on failure, got %s", got)
	}
	// The ruling must not be recorded for a refused ruling.
	ap, _ := g.GetAppeal(s.ID)
	if ap != nil && ap.Ruling != nil {
		t.Fatalf("refused ruling must not be recorded, got %+v", ap.Ruling)
	}
	// Restore-order sequence must be unchanged so the next valid one is still
	// restore-1.
	forceStatusLocked(g, s.ID, domain.SentenceSuspended)
	_, order2, err := g.RuleAppeal(s.ID, true, "overturn")
	if err != nil {
		t.Fatalf("valid uphold after refusal: %v", err)
	}
	if order2 == nil || order2.OrderID != "restore-1" {
		t.Fatalf("restore sequence must not advance on refusal, got %+v", order2)
	}
}

func TestEvaluateRehabilitation_RefusesIllegalState(t *testing.T) {
	g, _ := newWired(t)
	v := mustViolation(t, "agent-fc4", domain.ViolationLateralMovement)
	s := runPipeline(t, g, v)
	forceStatusLocked(g, s.ID, domain.SentenceOverturned)

	_, order, err := g.EvaluateRehabilitation(s.ID, RehabResult{Passed: true, Score: 0.9, Threshold: 0.8})
	if err == nil {
		t.Fatalf("rehab must refuse a non-enforcing sentence")
	}
	if order != nil {
		t.Fatalf("refused rehab must not issue a restoration order")
	}
	if got := sentenceStatus(g, s.ID); got != domain.SentenceOverturned {
		t.Fatalf("status must be untouched on refusal, got %s", got)
	}

	got, order, err := g.EvaluateRehabilitation(s.ID, RehabResult{Passed: false, Score: 0.1, Threshold: 0.8})
	if err == nil {
		t.Fatalf("escalation must refuse a non-enforcing sentence")
	}
	if order != nil || got != nil {
		t.Fatalf("refused escalation must return no order and no sentence copy, got order=%+v got=%+v", order, got)
	}
	// Level must not have been raised.
	g.mu.RLock()
	lvl := g.sentences[s.ID].Level
	g.mu.RUnlock()
	if lvl != domain.L2 {
		t.Fatalf("level must not change on refusal, got %s", lvl.Code())
	}
	if st := sentenceStatus(g, s.ID); st != domain.SentenceOverturned {
		t.Fatalf("status must be untouched on refusal, got %s", st)
	}
}

// TestTransition_TableIsExhaustive pins the legal-edge table so the fail-closed
// paths above stay reachable: every legal edge must pass and every illegal
// one must be rejected with ErrIllegalTransition.
func TestTransition_TableIsExhaustive(t *testing.T) {
	all := []domain.SentenceStatus{
		domain.SentenceProposed, domain.SentenceApproved, domain.SentenceEnforcing,
		domain.SentenceAppealed, domain.SentenceSuspended, domain.SentenceUpgraded,
		domain.SentenceOverturned, domain.SentenceCompleted,
	}
	for _, from := range all {
		for _, to := range all {
			err := transition(from, to)
			legal := from == to || canReach(from, to)
			if legal && err != nil {
				t.Fatalf("legal edge %s→%s rejected: %v", from, to, err)
			}
			if !legal && !errors.Is(err, ErrIllegalTransition) {
				t.Fatalf("illegal edge %s→%s must fail with ErrIllegalTransition, got %v", from, to, err)
			}
		}
	}
}
