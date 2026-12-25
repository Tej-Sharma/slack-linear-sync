import { T, useGT, Var } from "gt-react";
import { RefreshCwIcon } from "lucide-react";

import { useClientSettings } from "~/hooks/useSettings";
import { formatShortTimestamp } from "~/timestampFormat";
import { SidebarHeaderIconButton } from "../sidebar/SidebarThreadHeader";
import { checkIncomingNow, useIncoming } from "./workStore";

const SETUP_PAGE = "https://www.constella.app/t3";

/** When Slack, Linear and GitHub are read next, and what could not be read. */
export function IncomingStatus() {
  const gt = useGT();
  const { answer, isChecking, machine, problem } = useIncoming();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  if (answer === null && problem === "none") return null;
  const problems = answer?.problems ?? [];
  return (
    <div className="flex items-center gap-1 ps-2 text-xs text-muted-foreground">
      <span className="min-w-0 flex-1">
        {isChecking ? (
          <T>Checking Slack, Linear and GitHub</T>
        ) : problem === "noHelper" ? (
          <T>
            Slack, Linear and GitHub are off. No connected computer reads them.{" "}
            <a
              className="underline underline-offset-2"
              href={SETUP_PAGE}
              target="_blank"
              rel="noreferrer"
            >
              Set it up
            </a>
          </T>
        ) : problem === "away" ? (
          <T>
            <Var>{machine}</Var> is not connected. This is the last list it sent.
          </T>
        ) : problem === "stopped" ? (
          <T>
            The work helper on <Var>{machine}</Var> stopped. This is the last list it sent.
          </T>
        ) : (
          <>
            <T>
              Next update <Var>{formatShortTimestamp(answer?.nextAt ?? "", timestampFormat)}</Var>
            </T>
            {problems.map(({ source, message }) => (
              <span key={source} className="block text-warning-foreground">
                {source}: {message}
              </span>
            ))}
          </>
        )}
      </span>
      <SidebarHeaderIconButton
        label={gt`Check now`}
        disabled={isChecking}
        onClick={() => void checkIncomingNow()}
      >
        <RefreshCwIcon />
      </SidebarHeaderIconButton>
    </div>
  );
}
