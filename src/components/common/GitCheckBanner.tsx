import { useQuery } from "@tanstack/react-query";
import { gitEnvironment } from "../../services/git-api/advanced";
import { t } from "../../i18n";

/** Explains, before anything else, when Git is missing or too old. Hidden when all is well. */
export function GitCheckBanner() {
  const git = useQuery({ queryKey: ["git-environment"], queryFn: gitEnvironment, staleTime: Infinity, retry: false });
  if (!git.data || git.data.supported) return null;
  return (
    <div className="error-card" role="alert" style={{ position: "static", margin: 8 }}>
      <h4>{t("git.tooOld")}</h4>
      <p style={{ margin: "4px 0 0" }}>{git.data.message}</p>
      <p className="muted" style={{ margin: "4px 0 0" }}>Minimum supported version: Git {git.data.minimum}.</p>
    </div>
  );
}
