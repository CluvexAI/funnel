"use client";

import { useState } from "react";
import { Finder } from "./finder";
import { Prospects } from "./prospects";
import { row, type Act, type Snap } from "./api";

type Props = Omit<Parameters<typeof Prospects>[0], "snap" | "act"> & { snap: Snap; act: Act; startView?: "search" | "lists" };

/** Prospects: the search form first (find who you want), and your lists (manage who you have) one click away. */
export function ProspectsHome(props: Props) {
  const [view, setView] = useState<"search" | "lists">(props.startView ?? "search");
  return (
    <div>
      <div style={{ ...row, marginBottom: 12 }}>
        <button className={view === "search" ? "btn btn-primary" : "btn btn-secondary"} onClick={() => setView("search")}>Search prospects</button>
        <button className={view === "lists" ? "btn btn-primary" : "btn btn-secondary"} onClick={() => setView("lists")}>My lists ({props.snap.lists.reduce((n, l) => n + l.count, 0)})</button>
      </div>
      {view === "search" ? <Finder snap={props.snap} act={props.act} /> : <Prospects {...props} goSearch={() => setView("search")} />}
    </div>
  );
}
