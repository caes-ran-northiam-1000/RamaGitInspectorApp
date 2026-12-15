import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { onRepoChanged } from "../services/git-api/events";

/**
 * Refreshes repository data when the backend reports a change, and when the window regains focus
 * (catching edits made in a terminal). Filesystem watching is deferred; see the roadmap.
 */
export function useRepoWatcher() {
  const queryClient = useQueryClient();

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    onRepoChanged(({ repo }) => {
      void queryClient.invalidateQueries({ queryKey: ["repo", repo] });
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });

    const onFocus = () => void queryClient.invalidateQueries({ queryKey: ["repo"] });
    window.addEventListener("focus", onFocus);
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("focus", onFocus);
    };
  }, [queryClient]);
}
