"use client";

import dynamic from "next/dynamic";
export type {Project} from "./WorldRoot";

// Only ?original, ?stage and ?review render the earlier world and its controls.
export const WorldPreview = dynamic(() => import("./WorldRoot").then(module => module.WorldRoot));
