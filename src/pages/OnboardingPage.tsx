import { OnboardingOrchestrator } from "../components/OnboardingOrchestrator";
import { useApp } from "../context/AppContext";

export function OnboardingPage() {
  const { authSession, completeOnboarding, navigate, selectedProfileLabel } =
    useApp();

  const handleBackToEntry = () => {
    if (authSession && authSession.provider !== "guest") {
      navigate("auth");
    } else {
      navigate("cover");
    }
  };

  return (
    <OnboardingOrchestrator
      onComplete={(label) => completeOnboarding(label)}
      onSkip={() => completeOnboarding(selectedProfileLabel)}
      onBack={handleBackToEntry}
    />
  );
}
