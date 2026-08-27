import { ExitCostApp } from "@/components/exit-cost-app";

export default function Home() {
  return (
    <ExitCostApp liveAnalysisEnabled={Boolean(process.env.OPENAI_API_KEY)} />
  );
}
