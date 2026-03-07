import { useEffect, useMemo, useState } from "react";
import "@/App.css";
import { ThemeProvider } from "next-themes";
import { motion } from "framer-motion";
import {
  Activity,
  KeyRound,
  PlusCircle,
  Save,
  Share2,
  Trophy,
  Trash2,
  UserRound,
  Users,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Toaster, toast } from "@/components/ui/sonner";
import {
  createMatch,
  fetchMatchDetails,
  fetchMatches,
  fetchPredictions,
  fetchResults,
  finalizeMatch,
  submitPrediction,
  updateMatchQuestions,
} from "@/lib/api";

const entryMotion = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.2 },
  transition: { duration: 0.35 },
};

const buildAnswerMap = (questions, source = {}) =>
  questions.reduce((accumulator, question) => {
    accumulator[question.key] = source[question.key] ?? "";
    return accumulator;
  }, {});

const isMobileDevice = () =>
  /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

const makeWhatsAppUrl = (text) => {
  const encodedText = encodeURIComponent(text);
  if (isMobileDevice()) {
    return `whatsapp://send?text=${encodedText}`;
  }
  return `https://web.whatsapp.com/send?text=${encodedText}`;
};

function App() {
  const sharedMatchId = useMemo(() => new URLSearchParams(window.location.search).get("match") || "", []);
  const isParticipantMode = Boolean(sharedMatchId);

  const [matches, setMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState("");
  const [selectedMatch, setSelectedMatch] = useState(null);
  const [predictions, setPredictions] = useState([]);
  const [results, setResults] = useState(null);
  const [newMatchName, setNewMatchName] = useState("");
  const [adminPin, setAdminPin] = useState("");
  const [participantName, setParticipantName] = useState("");
  const [editableQuestions, setEditableQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [actualStats, setActualStats] = useState({});
  const [lastSubmittedPrediction, setLastSubmittedPrediction] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  const openWhatsAppWithFallback = async (messageText) => {
    const popup = window.open(makeWhatsAppUrl(messageText), "_blank", "noopener,noreferrer");
    if (popup) {
      return;
    }

    try {
      await navigator.clipboard.writeText(messageText);
      toast.info("WhatsApp is restricted in this browser/network. Message copied — paste it manually in WhatsApp.");
    } catch {
      window.prompt("Copy this message and paste in WhatsApp:", messageText);
      toast.error("Unable to open WhatsApp directly. Please share manually.");
    }
  };

  const inviteUrl = useMemo(() => {
    if (!selectedMatchId) return "";
    return `${window.location.origin}?match=${selectedMatchId}`;
  }, [selectedMatchId]);

  const isQuestionEditingLocked =
    !selectedMatch || selectedMatch.status !== "open" || predictions.length > 0;

  const loadMatches = async (preferredMatchId = "") => {
    try {
      setIsLoading(true);
      const list = await fetchMatches();
      setMatches(list);

      const candidateId =
        preferredMatchId ||
        selectedMatchId ||
        list[0]?.id ||
        "";
      setSelectedMatchId(candidateId);
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Unable to load matches");
    } finally {
      setIsLoading(false);
    }
  };

  const loadSelectedMatch = async (matchId) => {
    if (!matchId) {
      setSelectedMatch(null);
      setPredictions([]);
      setResults(null);
      return;
    }

    try {
      setIsLoading(true);
      const [detail, predictionRows] = await Promise.all([
        fetchMatchDetails(matchId),
        fetchPredictions(matchId),
      ]);
      setSelectedMatch(detail);
      setPredictions(predictionRows);
      setAnswers(buildAnswerMap(detail.questions));
      setActualStats(buildAnswerMap(detail.questions, detail.actual_stats));
      setEditableQuestions(
        detail.questions.map((question) => ({
          label: question.label,
          answer_type: question.answer_type,
          placeholder: question.placeholder,
        })),
      );

      if (detail.status === "finalized") {
        const finalizedResults = await fetchResults(matchId);
        setResults(finalizedResults);
      } else {
        setResults(null);
      }
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Unable to load match details");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isParticipantMode) {
      setSelectedMatchId(sharedMatchId);
      return;
    }

    loadMatches();
  }, [isParticipantMode, sharedMatchId]);

  useEffect(() => {
    loadSelectedMatch(selectedMatchId);
  }, [selectedMatchId]);

  const handleCreateMatch = async () => {
    if (!newMatchName.trim()) {
      toast.error("Please enter a match name");
      return;
    }
    if (!adminPin.trim()) {
      toast.error("Admin PIN is required to create a match");
      return;
    }
    try {
      setIsLoading(true);
      const created = await createMatch(newMatchName.trim(), adminPin.trim());
      setNewMatchName("");
      toast.success("Match created");
      await loadMatches(created.id);
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Unable to create match");
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuestionFieldChange = (index, field, value) => {
    setEditableQuestions((previous) =>
      previous.map((question, questionIndex) =>
        questionIndex === index ? { ...question, [field]: value } : question,
      ),
    );
  };

  const handleAddQuestion = () => {
    if (editableQuestions.length >= 10) {
      toast.error("Maximum 10 questions allowed");
      return;
    }

    setEditableQuestions((previous) => [
      ...previous,
      { label: "", answer_type: "text", placeholder: "Type your answer" },
    ]);
  };

  const handleRemoveQuestion = (index) => {
    if (editableQuestions.length <= 3) {
      toast.error("At least 3 questions are required");
      return;
    }

    setEditableQuestions((previous) => previous.filter((_, questionIndex) => questionIndex !== index));
  };

  const handleSaveQuestions = async () => {
    if (!selectedMatchId) {
      toast.error("Select a match first");
      return;
    }
    if (!adminPin.trim()) {
      toast.error("Admin PIN is required to save questions");
      return;
    }
    if (editableQuestions.length < 3 || editableQuestions.length > 10) {
      toast.error("Questions must be between 3 and 10");
      return;
    }

    const hasBlankLabel = editableQuestions.some((question) => !question.label.trim());
    if (hasBlankLabel) {
      toast.error("Every question must have a label");
      return;
    }

    try {
      setIsLoading(true);
      const updatedMatch = await updateMatchQuestions(
        selectedMatchId,
        editableQuestions.map((question) => ({
          label: question.label.trim(),
          answer_type: question.answer_type,
          placeholder: question.placeholder?.trim() || undefined,
        })),
        adminPin.trim(),
      );

      setSelectedMatch(updatedMatch);
      setEditableQuestions(
        updatedMatch.questions.map((question) => ({
          label: question.label,
          answer_type: question.answer_type,
          placeholder: question.placeholder,
        })),
      );
      setAnswers(buildAnswerMap(updatedMatch.questions));
      setActualStats(buildAnswerMap(updatedMatch.questions, updatedMatch.actual_stats));
      toast.success("Questions updated for this match");
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Unable to update questions");
    } finally {
      setIsLoading(false);
    }
  };

  const handlePredictionSubmit = async () => {
    if (!selectedMatch) return;
    if (!participantName.trim()) {
      toast.error("Participant name is required");
      return;
    }

    const allFilled = selectedMatch.questions.every((question) =>
      String(answers[question.key] ?? "").trim(),
    );
    if (!allFilled) {
      toast.error("Please answer every prediction question");
      return;
    }

    try {
      setIsLoading(true);
      const prediction = await submitPrediction(selectedMatchId, {
        participant_name: participantName.trim(),
        answers,
      });
      setLastSubmittedPrediction(prediction);
      setPredictions(await fetchPredictions(selectedMatchId));
      toast.success("Prediction submitted. You can now share your picks.");
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Unable to submit prediction");
    } finally {
      setIsLoading(false);
    }
  };

  const handleFinalize = async () => {
    if (!selectedMatch) return;
    if (!adminPin.trim()) {
      toast.error("Admin PIN is required to finalize results");
      return;
    }

    const allStatsFilled = selectedMatch.questions.every((question) =>
      String(actualStats[question.key] ?? "").trim(),
    );
    if (!allStatsFilled) {
      toast.error("Please post all actual match stats before finalizing");
      return;
    }

    try {
      setIsLoading(true);
      const finalized = await finalizeMatch(
        selectedMatchId,
        { actual_stats: actualStats },
        adminPin.trim(),
      );
      setResults(finalized);
      setSelectedMatch((previous) =>
        previous
          ? {
              ...previous,
              status: "finalized",
              actual_stats: finalized.actual_stats,
              winners: finalized.winners,
            }
          : previous,
      );
      toast.success("Results finalized and leaderboard published");
      await loadMatches(selectedMatchId);
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Unable to finalize results");
    } finally {
      setIsLoading(false);
    }
  };

  const handleInviteShare = async () => {
    if (!selectedMatch || !inviteUrl) {
      toast.error("Select a match first");
      return;
    }

    const text = `Join our Cricket Prediction Challenge!\n\nMatch: ${selectedMatch.name}\nSubmit your picks here: ${inviteUrl}`;
    await openWhatsAppWithFallback(text);
  };

  const handleShareMyPicks = async () => {
    if (!selectedMatch || !lastSubmittedPrediction || !inviteUrl) {
      toast.error("Submit your prediction first");
      return;
    }

    const picks = selectedMatch.questions
      .map((question) => `• ${question.label}: ${lastSubmittedPrediction.answers[question.key]}`)
      .join("\n");

    const text = `I submitted my picks for ${selectedMatch.name}!\n\nName: ${lastSubmittedPrediction.participant_name}\n${picks}\n\nThink you can beat me? Join here: ${inviteUrl}`;
    await openWhatsAppWithFallback(text);
  };

  const handleShareFinalResult = async () => {
    if (!results || !inviteUrl) {
      toast.error("Finalize results first");
      return;
    }

    const winnerLine = results.winners.length
      ? `Winner(s): ${results.winners.join(", ")}`
      : "No winner yet";
    const text = `Cricket Prediction Result\nMatch: ${results.match_name}\n${winnerLine}\nFull leaderboard available in app: ${inviteUrl}`;
    await openWhatsAppWithFallback(text);
  };

  const handleCopyInviteLink = async () => {
    if (!inviteUrl) {
      toast.error("Select a match first");
      return;
    }

    try {
      await navigator.clipboard.writeText(inviteUrl);
      toast.success("Invite link copied");
    } catch {
      window.prompt("Copy invite link:", inviteUrl);
      toast.info("Clipboard blocked in this browser. Use the copy popup instead.");
    }
  };

  return (
    <ThemeProvider attribute="class" forcedTheme="dark" defaultTheme="dark" enableSystem={false}>
      <div className="relative min-h-screen overflow-x-hidden bg-background text-foreground" data-testid="cricket-predictor-page">
        <div className="pointer-events-none absolute inset-0 opacity-20">
          <div className="stadium-texture-layer h-full w-full" data-testid="page-background-texture" />
        </div>
        <div className="stadium-lights pointer-events-none absolute inset-0" data-testid="stadium-lights-layer">
          <span className="stadium-light stadium-light-a" />
          <span className="stadium-light stadium-light-b" />
        </div>
        <div className="stadium-grid pointer-events-none absolute inset-0" />

        <main
          className={`relative mx-auto flex min-h-screen w-full max-w-md flex-col gap-8 px-4 pt-4 ${
            isParticipantMode ? "pb-16" : "pb-32"
          }`}
        >
          <header
            className="sticky top-0 z-30 flex items-center justify-between rounded-2xl border border-border/40 bg-background/80 px-4 py-3 backdrop-blur-xl"
            data-testid="match-header"
          >
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground" data-testid="header-caption">
                Prediction Arena
              </p>
              <h1
                className="font-heading text-2xl uppercase tracking-tight sm:text-4xl"
                data-testid="header-match-title"
              >
                {selectedMatch?.name || "Create or select a match"}
              </h1>
            </div>
            <div className="flex flex-col items-end gap-2">
              <div
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wider ${
                  selectedMatch?.status === "finalized"
                    ? "border-accent/70 bg-accent/15 text-accent"
                    : "border-primary/70 bg-primary/15 text-primary"
                }`}
                data-testid="header-match-status"
              >
                <span className="h-2 w-2 rounded-full bg-current animate-pulse" />
                {selectedMatch?.status || "idle"}
              </div>
              <div
                className="rounded-full border border-border/70 bg-muted/30 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground"
                data-testid="header-user-mode"
              >
                {isParticipantMode ? "Participant View" : "Admin View"}
              </div>
            </div>
          </header>

          {!isParticipantMode && (
            <motion.section {...entryMotion}>
            <Card className="glass-surface border-border/60 shadow-[0_8px_24px_rgba(0,0,0,0.45)]" data-testid="match-setup-card">
              <CardHeader className="space-y-2">
                <CardTitle className="font-heading text-3xl uppercase tracking-tight">Match Setup</CardTitle>
                <CardDescription data-testid="match-count-info">
                  Track multiple matches and let players submit predictions from a shareable WhatsApp link.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="admin-pin" data-testid="admin-pin-label">
                    Admin PIN (required to create match)
                  </Label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="admin-pin"
                      type="password"
                      value={adminPin}
                      onChange={(event) => setAdminPin(event.target.value)}
                      placeholder="Enter admin PIN"
                      className="h-11 border-input/90 bg-muted/50 pl-9"
                      data-testid="admin-pin-input"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground" data-testid="admin-pin-help-text">
                    Only admin should know this PIN.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="new-match" data-testid="create-match-label">
                    New Match Name
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="new-match"
                      value={newMatchName}
                      onChange={(event) => setNewMatchName(event.target.value)}
                      placeholder="India vs Australia - 2nd ODI"
                      className="h-11 border-input/90 bg-muted/50"
                      data-testid="create-match-name-input"
                    />
                    <Button
                      onClick={handleCreateMatch}
                      className="h-11 min-w-11 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
                      data-testid="create-match-button"
                    >
                      <PlusCircle className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground" data-testid="match-selector-label">
                      Select Match
                    </p>
                    <span className="text-xs text-muted-foreground" data-testid="match-total-count">
                      {matches.length} total
                    </span>
                  </div>
                  <div className="flex gap-3 overflow-x-auto pb-1" data-testid="match-selector-list">
                    {matches.map((match) => (
                      <button
                        type="button"
                        key={match.id}
                        onClick={() => setSelectedMatchId(match.id)}
                        className={`min-w-[220px] rounded-xl border px-4 py-3 text-left transition-transform duration-300 hover:-translate-y-0.5 ${
                          selectedMatchId === match.id
                            ? "border-primary bg-primary/10 shadow-[0_0_16px_rgba(223,255,0,0.18)]"
                            : "border-border/70 bg-card/70"
                        }`}
                        data-testid={`match-select-button-${match.id}`}
                      >
                        <p className="font-heading text-lg uppercase tracking-wide" data-testid={`match-name-${match.id}`}>
                          {match.name}
                        </p>
                        <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                          <span data-testid={`match-status-${match.id}`}>{match.status}</span>
                          <span data-testid={`match-predictions-count-${match.id}`}>
                            {match.predictions_count} picks
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
            </motion.section>
          )}

          {!isParticipantMode && (
            <motion.section {...entryMotion}>
            <Card className="glass-surface border-border/60" data-testid="question-builder-card">
              <CardHeader>
                <CardTitle className="font-heading text-3xl uppercase tracking-tight">Admin Question Builder</CardTitle>
                <CardDescription data-testid="question-builder-description">
                  Customize questions per match (3 to 10). Editing is allowed only before first prediction.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground" data-testid="question-builder-status-banner">
                  <span data-testid="question-builder-count">{editableQuestions.length} question(s)</span>
                  <span data-testid="question-builder-lock-status">
                    {isQuestionEditingLocked ? "Locked" : "Editable"}
                  </span>
                </div>
                {isQuestionEditingLocked && (
                  <p className="text-xs text-muted-foreground" data-testid="question-builder-lock-reason">
                    Editing is disabled because this match already has predictions or is finalized.
                  </p>
                )}

                {editableQuestions.map((question, index) => (
                  <div
                    key={`editable-question-${index}`}
                    className="space-y-2 rounded-xl border border-border/60 bg-card/70 p-4"
                    data-testid={`editable-question-row-${index}`}
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-xs uppercase tracking-[0.14em] text-muted-foreground" data-testid={`editable-question-title-${index}`}>
                        Question {index + 1}
                      </p>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveQuestion(index)}
                        disabled={isQuestionEditingLocked || editableQuestions.length <= 3}
                        data-testid={`remove-question-button-${index}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor={`editable-question-label-${index}`} data-testid={`editable-question-label-${index}`}>
                        Question label
                      </Label>
                      <Input
                        id={`editable-question-label-${index}`}
                        value={question.label}
                        onChange={(event) => handleQuestionFieldChange(index, "label", event.target.value)}
                        disabled={isQuestionEditingLocked}
                        placeholder="e.g. Total sixes by Team A"
                        className="h-11 border-input/90 bg-muted/50"
                        data-testid={`editable-question-input-${index}`}
                      />
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor={`editable-question-type-${index}`} data-testid={`editable-question-type-label-${index}`}>
                        Answer type
                      </Label>
                      <select
                        id={`editable-question-type-${index}`}
                        value={question.answer_type}
                        onChange={(event) => handleQuestionFieldChange(index, "answer_type", event.target.value)}
                        disabled={isQuestionEditingLocked}
                        className="h-11 w-full rounded-md border border-input bg-muted/50 px-3 text-sm"
                        data-testid={`editable-question-type-select-${index}`}
                      >
                        <option value="text">Text answer</option>
                        <option value="number">Number answer</option>
                      </select>
                    </div>
                  </div>
                ))}

                <div className="flex flex-wrap gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleAddQuestion}
                    disabled={isQuestionEditingLocked || editableQuestions.length >= 10}
                    className="h-11 rounded-xl"
                    data-testid="add-question-button"
                  >
                    <PlusCircle className="h-4 w-4" />
                    Add Question
                  </Button>
                  <Button
                    type="button"
                    onClick={handleSaveQuestions}
                    disabled={isQuestionEditingLocked || isLoading || !selectedMatchId}
                    className="h-11 rounded-xl bg-accent text-accent-foreground hover:bg-accent/85"
                    data-testid="save-questions-button"
                  >
                    <Save className="h-4 w-4" />
                    Save Questions
                  </Button>
                </div>
              </CardContent>
            </Card>
            </motion.section>
          )}

          <motion.section {...entryMotion}>
            <Card className="glass-surface border-border/60" data-testid="prediction-card">
              <CardHeader>
                <CardTitle className="font-heading text-3xl uppercase tracking-tight">Submit Prediction</CardTitle>
                <CardDescription data-testid="prediction-description">
                  {isParticipantMode
                    ? "Enter your prediction for this match."
                    : "Enter your name and answer all fixed match questions."}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="participant-name" data-testid="participant-name-label">
                    Participant Name
                  </Label>
                  <Input
                    id="participant-name"
                    value={participantName}
                    onChange={(event) => setParticipantName(event.target.value)}
                    placeholder="Your name"
                    className="h-11 border-input/90 bg-muted/50"
                    data-testid="participant-name-input"
                  />
                </div>

                {selectedMatch?.questions?.map((question) => (
                  <div key={question.key} className="space-y-2 rounded-xl border border-border/60 bg-card/70 p-4">
                    <Label htmlFor={`prediction-${question.key}`} data-testid={`prediction-question-label-${question.key}`}>
                      {question.label}
                    </Label>
                    <Input
                      id={`prediction-${question.key}`}
                      type={question.answer_type === "number" ? "number" : "text"}
                      value={answers[question.key] ?? ""}
                      onChange={(event) =>
                        setAnswers((previous) => ({ ...previous, [question.key]: event.target.value }))
                      }
                      placeholder={question.placeholder}
                      className="h-11 border-input/90 bg-muted/50"
                      data-testid={`prediction-input-${question.key}`}
                    />
                  </div>
                ))}

                <div className="flex flex-wrap gap-3 pt-2">
                  <Button
                    onClick={handlePredictionSubmit}
                    className="h-11 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
                    data-testid="prediction-submit-button"
                    disabled={!selectedMatch || selectedMatch.status !== "open" || isLoading}
                  >
                    <Zap className="h-4 w-4" />
                    Save My Prediction
                  </Button>
                  <Button
                    onClick={handleShareMyPicks}
                    variant="outline"
                    className="h-11 rounded-xl border-accent/60 bg-accent/10 text-accent hover:bg-accent/20"
                    data-testid="prediction-share-button"
                  >
                    <Share2 className="h-4 w-4" />
                    Share My Picks
                  </Button>
                </div>

                {isParticipantMode && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="participant-inline-share-actions">
                    <Button
                      onClick={handleInviteShare}
                      variant="outline"
                      className="h-10 rounded-xl border-primary/60 bg-primary/10 text-primary hover:bg-primary/20"
                      data-testid="participant-inline-invite-button"
                    >
                      <Share2 className="h-4 w-4" />
                      Share Invite
                    </Button>
                    <Button
                      onClick={handleCopyInviteLink}
                      variant="outline"
                      className="h-10 rounded-xl border-border/70 bg-muted/40 text-xs uppercase tracking-[0.12em]"
                      data-testid="participant-inline-copy-link-button"
                    >
                      Copy Invite Link
                    </Button>
                  </div>
                )}

                {!isParticipantMode && (
                  <div
                    className="inline-flex items-center gap-2 text-sm text-muted-foreground"
                    data-testid="selected-match-participants-count"
                  >
                    <Users className="h-4 w-4" />
                    {predictions.length} participant(s) submitted
                  </div>
                )}

                {!!predictions.length && !isParticipantMode && (
                  <div className="space-y-2" data-testid="participant-preview-list">
                    {predictions.map((prediction) => (
                      <div
                        key={prediction.id}
                        className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-sm"
                        data-testid={`prediction-participant-row-${prediction.id}`}
                      >
                        <span className="inline-flex items-center gap-2" data-testid={`prediction-participant-name-${prediction.id}`}>
                          <UserRound className="h-3.5 w-3.5 text-primary" />
                          {prediction.participant_name}
                        </span>
                        <span className="text-xs text-muted-foreground" data-testid={`prediction-submitted-at-${prediction.id}`}>
                          {new Date(prediction.submitted_at).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.section>

          {!isParticipantMode && (
            <motion.section {...entryMotion}>
            <Card className="glass-surface border-border/60" data-testid="admin-results-card">
              <CardHeader>
                <CardTitle className="font-heading text-3xl uppercase tracking-tight">Post Actual Stats</CardTitle>
                <CardDescription data-testid="admin-results-description">
                  After match ends, post final stats to calculate winners based on closest picks.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {selectedMatch?.questions?.map((question) => (
                  <div key={`actual-${question.key}`} className="space-y-2">
                    <Label htmlFor={`actual-${question.key}`} data-testid={`actual-stat-label-${question.key}`}>
                      Actual: {question.label}
                    </Label>
                    <Input
                      id={`actual-${question.key}`}
                      type={question.answer_type === "number" ? "number" : "text"}
                      value={actualStats[question.key] ?? ""}
                      onChange={(event) =>
                        setActualStats((previous) => ({ ...previous, [question.key]: event.target.value }))
                      }
                      placeholder={question.placeholder}
                      className="h-11 border-input/90 bg-muted/50"
                      data-testid={`actual-stat-input-${question.key}`}
                    />
                  </div>
                ))}
                <Button
                  onClick={handleFinalize}
                  className="h-11 rounded-xl bg-accent text-accent-foreground hover:bg-accent/85"
                  data-testid="publish-results-button"
                  disabled={!selectedMatch || isLoading}
                >
                  <Activity className="h-4 w-4" />
                  Finalize Results
                </Button>
              </CardContent>
            </Card>
            </motion.section>
          )}

          <motion.section {...entryMotion}>
            <Card className="glass-surface border-border/60" data-testid="leaderboard-card">
              <CardHeader>
                <CardTitle className="font-heading text-3xl uppercase tracking-tight">Leaderboard</CardTitle>
                <CardDescription data-testid="leaderboard-description">
                  Closest prediction for each question gets one point.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {!results && (
                  <div className="rounded-lg border border-border/60 bg-muted/30 px-4 py-6 text-sm text-muted-foreground" data-testid="leaderboard-empty-state">
                    Finalize a match to view winners and points.
                  </div>
                )}

                {results?.winners?.length > 0 && (
                  <div className="rounded-xl border border-primary/60 bg-primary/10 p-4" data-testid="winner-banner">
                    <p className="text-xs uppercase tracking-[0.16em] text-primary">Winner</p>
                    <p className="mt-1 font-heading text-2xl uppercase" data-testid="winner-names">
                      {results.winners.join(", ")}
                    </p>
                  </div>
                )}

                {results?.leaderboard?.map((entry, index) => (
                  <div
                    key={`${entry.participant_name}-${index}`}
                    className="rounded-xl border border-border/70 bg-card/70 px-4 py-3"
                    data-testid={`leaderboard-row-${index}`}
                  >
                    <div className="flex items-center justify-between">
                      <p className="inline-flex items-center gap-2 text-base" data-testid={`leaderboard-name-${index}`}>
                        <Trophy className={`h-4 w-4 ${index === 0 ? "text-primary" : "text-accent"}`} />
                        {entry.participant_name}
                      </p>
                      <p className="font-semibold" data-testid={`leaderboard-score-${index}`}>
                        {entry.points} pts
                      </p>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground" data-testid={`leaderboard-won-questions-${index}`}>
                      Won: {entry.won_questions.join(", ") || "-"}
                    </p>
                  </div>
                ))}

                {!!results && (
                  <Button
                    onClick={handleShareFinalResult}
                    variant="outline"
                    className="h-11 rounded-xl border-accent/60 bg-accent/10 text-accent hover:bg-accent/20"
                    data-testid="share-final-results-button"
                  >
                    <Share2 className="h-4 w-4" />
                    Share Final Result
                  </Button>
                )}
              </CardContent>
            </Card>
          </motion.section>
        </main>

        {!isParticipantMode && (
          <div className="fixed bottom-6 left-1/2 z-40 w-[90%] max-w-sm -translate-x-1/2" data-testid="floating-share-container">
            <div className="space-y-2">
              <Button
                onClick={handleInviteShare}
                className="h-12 w-full rounded-2xl bg-primary text-sm font-semibold text-primary-foreground shadow-[0_0_20px_rgba(223,255,0,0.25)] hover:bg-primary/90"
                data-testid="floating-share-invite-button"
              >
                <Share2 className="h-4 w-4" />
                Challenge Friends on WhatsApp
              </Button>
              <Button
                onClick={handleCopyInviteLink}
                variant="outline"
                className="h-10 w-full rounded-2xl border-border/70 bg-background/80 text-xs uppercase tracking-[0.12em]"
                data-testid="floating-copy-invite-link-button"
              >
                Copy Invite Link
              </Button>
            </div>
          </div>
        )}

        <Toaster richColors position="top-center" />
        {isLoading && (
          <div className="fixed right-4 top-4 z-50 rounded-full border border-primary/40 bg-background/90 px-4 py-2 text-xs uppercase tracking-[0.14em] text-primary" data-testid="loading-indicator">
            syncing...
          </div>
        )}
      </div>
    </ThemeProvider>
  );
}

export default App;
